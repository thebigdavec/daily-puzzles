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
    assert.equal(run('publish', { ...puzzle, token, id, name: 'Changed' }, 60000).reply.ok, true);
    assert.equal(run('list').reply.games.at(-1).addedAt, game.addedAt);
    assert.equal(run('list').reply.games.at(-1).name, 'Changed');
    assert.equal(run('remove', { id, token }).reply.ok, true);
    assert.equal(run('remove', { id: 'mergesaw', token }).reply.ok, true);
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
