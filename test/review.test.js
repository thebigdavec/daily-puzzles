import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

test('retry after a successful publication refreshes the list without publishing twice', async () => {
    const fields = {};
    const field = id => fields[id] ??= {
        hidden: true, append() {}, replaceChildren() {}, scrollIntoView() {}, addEventListener() {}
    };
    const form = field('review');
    form.querySelector = () => field('publish');
    form.elements = { url: field('url') };
    const calls = [];
    const source = readFileSync(new URL('../review.js', import.meta.url), 'utf8')
        .replace(/^import .*$/gm, '').replace(/load\(\);\s*$/, '');
    const run = runInNewContext(source + `
        (async () => {
            await load();
            current = {};
            await save('publish', {}, 'Puzzle saved.');
        })()`, {
        location: { hash: '#test' },
        document: { getElementById: field, querySelectorAll: () => [] },
        Option: class {},
        async request(action) {
            calls.push(action);
            if (calls.length === 3) throw new Error('Session expired. Request a new admin link.');
            return { admin: true, games: [], pending: [] };
        }
    });
    await run;
    assert.match(fields.result.textContent, /Puzzle saved.*could not refresh/);
    assert.equal(fields.login.hidden, false);
    assert.match(fields.result.textContent, /Request a new admin link/);
    assert.equal(fields.admin.hidden, true);
    assert.equal(fields.retry.hidden, false);
    await fields.retry.onclick();
    assert.deepEqual(calls, ['review', 'publish', 'review', 'review']);
    assert.equal(fields.admin.hidden, false);
    assert.equal(fields.retry.hidden, true);
    assert.equal(fields.result.textContent, 'Puzzle saved.');
});
