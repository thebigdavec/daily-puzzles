import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { decide } from '../backend/decide.mjs';
import { LIBRARY_GAMES } from '../library-games.js';

const puzzle = {
    name: 'Test Puzzle', url: 'https://example.org/', notes: 'private note', confirmed: true,
    category: 'Visual', description: 'Swap tiles.', cadence: 'New puzzle daily'
};

function setup() {
    const rows = new Map();
    return (action, data = {}, delay = 0) => {
        const result = decide({ action, ...data }, [...rows.values()], LIBRARY_GAMES,
            randomBytes(48).toString('hex'), Date.now() + delay);
        if (result.row) rows.set(result.row.id, result.row);
        return result;
    };
}

test('review links are scoped, expiring and consumed on approval', () => {
    const run = setup();
    const first = run('suggest', puzzle);
    const token = first.email.token;
    assert.equal(JSON.stringify(first.reply).includes(token), false);
    assert.equal(run('suggest', puzzle).reply.ok, false);
    const second = run('suggest', { ...puzzle, name: 'Other', url: 'https://other.org' });
    assert.equal(run('review', { token }).reply.pending.length, 1);
    assert.equal(run('review', { token }, 15 * 86400000).reply.ok, false);
    assert.equal(run('remove', { token, id: 'wordle' }).reply.ok, false);
    assert.equal(run('review', { token }).reply.pending[0].notes, puzzle.notes);
    assert.equal(run('publish', { ...puzzle, token, id: second.row.id }).row.id, first.row.id);
    assert.equal(run('review', { token }).reply.ok, false);
    const catalogue = run('list').reply;
    assert.ok(Date.parse(catalogue.games.at(-1).addedAt));
    assert.equal(catalogue.games.at(-1).name, puzzle.name);
    assert.equal(catalogue.games.at(-1).defaultOrder, undefined);
    assert.doesNotMatch(JSON.stringify(catalogue), /private note|token|Other/);
});

test('owner can reject, publish, change defaults, edit and remove', () => {
    const run = setup();
    const token = run('login').email.token;
    assert.equal(run('login').reply.ok, false);
    assert.equal(run('review', { token }, 3600001).reply.ok, false);
    const pending = run('suggest', puzzle);
    assert.equal(run('reject', { id: pending.row.id, token }).reply.ok, true);
    assert.equal(run('review', { token: pending.email.token }).reply.ok, false);
    const { id, game } = run('publish', { ...puzzle, token, include: true }).row;
    assert.ok(Date.parse(game.addedAt));
    assert.equal(run('list').reply.games.at(-1).defaultOrder, 11);
    const revision = () => run('review', { token }).reply.games.at(-1).revision;
    const original = revision();
    assert.equal(run('publish', { ...puzzle, token, id, revision: original, name: 'Changed' }, 60000).reply.ok, true);
    assert.equal(run('publish', { ...puzzle, token, id, revision: original }).reply.ok, false);
    assert.equal(run('remove', { id, token, revision: original }).reply.ok, false);
    assert.equal(run('list').reply.games.at(-1).addedAt, game.addedAt);
    assert.equal(run('list').reply.games.at(-1).name, 'Changed');
    assert.equal(run('remove', { id, token, revision: revision() }).reply.ok, true);
    assert.equal(run('remove', { id: 'mergesaw', token, revision: 'original' }).reply.ok, true);
    assert.equal(run('list').reply.games.length, LIBRARY_GAMES.length - 1);
});

test('invalid, duplicate and excessive submissions never trigger mail', () => {
    const run = setup();
    for (const url of ['javascript:alert(1)', 'http://www.mergesaw.com/index.html', 'https://user:pass@host.net']) {
        assert.equal(run('suggest', { ...puzzle, url }).email, undefined);
    }
    assert.equal(run('publish', puzzle).reply.ok, false);
    for (let i = 0; i < 4; i++) {
        assert.equal(run('suggest', { ...puzzle, url: 'https://example.org/' + i }).reply.ok, i < 3);
    }
});

test('distinct puzzle routes on the same website can be suggested separately', () => {
    const run = setup();
    const suggest = route => run('suggest', { ...puzzle, url: 'https://example.org/#/' + route }).reply.ok;
    assert.equal(suggest('daily'), true);
    assert.equal(suggest('weekly'), true);
    assert.equal(suggest('daily'), false);
});

test('stale approval cannot overwrite a publication and edits and removals retain submission limits', () => {
    const run = setup();
    const token = run('login').email.token;
    const pending = run('suggest', puzzle);
    const { id } = pending.row;
    const suggest = n => run('suggest', { ...puzzle, url: puzzle.url + n, name: 'Puzzle ' + n });
    suggest(2);
    suggest(3);
    const approved = run('publish', { ...puzzle, token: pending.email.token, name: 'Corrected' });
    for (const revision of ['pending', undefined]) {
        assert.equal(run('publish', { ...puzzle, id, token, revision }).reply.ok, false);
    }
    assert.equal(run('list').reply.games.at(-1).name, 'Corrected');
    const edit = run('publish', { ...puzzle, id, token, revision: approved.row.revision });
    assert.equal(edit.row.submitted, pending.row.submitted);
    assert.equal(suggest(4).reply.ok, false);
    const removed = run('remove', { id, token, revision: edit.row.revision });
    assert.equal(removed.row.submitted, pending.row.submitted);
    assert.equal(suggest(4).reply.ok, false);
});
