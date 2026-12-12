import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { dashboard } from './helpers/dashboard.js';
import { shareLink, readList } from '../sharing.js';
import { libraryIndicator, restoreCatalogue, catalogueKey, seenKey } from '../library.js';
import { DEFAULT_GAMES, LIBRARY_GAMES } from '../library-games.js?v=7';

test('a pending catalogue request never blocks a saved dashboard', async () => {
    const app = dashboard();
    app.context.loadCatalogue = () => new Promise(() => {});
    await app.context.init();
    assert.equal(app.fields.toolbar.inert, false);
    assert.equal(app.state().games[0].name, 'Wordle');
    assert.equal(app.storage.writes, 0);
});

test('the last valid catalogue restores defaults and the Library visit clears the dot', t => {
    const entries = [...LIBRARY_GAMES];
    const defaults = [...DEFAULT_GAMES];
    const cache = new Map();
    let marked;
    t.after(() => {
        delete globalThis.document;
        delete globalThis.localStorage;
        LIBRARY_GAMES.splice(0, LIBRARY_GAMES.length, ...entries);
        DEFAULT_GAMES.splice(0, DEFAULT_GAMES.length, ...defaults);
    });
    globalThis.localStorage = { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) };
    globalThis.document = { getElementById: () => ({
        classList: { toggle(name, value) { marked = value; } }, setAttribute() {}
    }) };
    const fresh = { ...entries[0], name: 'A fresh puzzle', addedAt: new Date().toISOString() };
    cache.set(catalogueKey, JSON.stringify([fresh]));
    assert.equal(restoreCatalogue(), true);
    assert.equal(DEFAULT_GAMES[0].name, fresh.name);
    libraryIndicator();
    assert.equal(marked, true);
    libraryIndicator(true);
    assert.ok(cache.has(seenKey));
    libraryIndicator();
    assert.equal(marked, false);
    for (const invalid of ['broken', '[]', JSON.stringify([{ ...fresh, url: 'javascript:void(0)' }])]) {
        cache.set(catalogueKey, invalid);
        assert.equal(restoreCatalogue(), false);
        assert.equal(LIBRARY_GAMES[0].name, fresh.name);
    }
});

test('manual Add and Edit reject equivalent links, including muted puzzles', async () => {
    const app = dashboard();
    app.context.loadData();
    const field = app.context.document.getElementById;
    const duplicate = 'http://nytimes.com/games/wordle/index.html';
    field('new-game-name').value = 'Again';
    field('new-game-url').value = duplicate;
    await app.context.addNewGame();
    assert.match(field('new-game-url').validationMessage, /already/);
    app.state().games[0].mutedUntil = Date.now() + 86400000;
    app.state().games.push({ id: 'other', name: 'Other', url: 'https://example.org/' });
    app.context.window.selectGame('other');
    field('edit-game-url').value = duplicate;
    field('edit-game-name').value = 'Other';
    await app.context.savePuzzleEdit();
    assert.match(field('edit-game-url').validationMessage, /muted/);
    assert.equal(app.storage.writes, 0);
});

test('Undo restores visits without losing later visits and expires after ten seconds', async () => {
    const app = dashboard();
    app.context.loadData();
    app.state().games.push({ id: 'second', name: 'Second', url: 'https://example.org/' });
    await app.context.resetManual();
    app.state().playedIds.push('second');
    await app.fields['undo-button'].onclick();
    assert.deepEqual(JSON.parse(app.storage.value).playedIds, ['second', 'wordle']);
    await app.context.resetManual();
    assert.equal(app.timers.at(-1).delay, 10000);
    app.timers.at(-1).run();
    await app.fields['undo-button'].onclick();
    assert.deepEqual(JSON.parse(app.storage.value).playedIds, []);
});

test('list links keep distinct puzzles without sharing IDs, settings or mute dates', () => {
    const games = [
        { name: 'Pêche 🧩', url: 'https://a.example.org/?a=1&b=2' },
        { name: 'Two', url: 'https://b.example.org/' }
    ];
    const url = new URL(shareLink([...games, games[0]].map(game =>
        ({ ...game, id: 'private', mutedUntil: 123 })), 'https://example.com/daily-puzzles/?private=1#private'));
    assert.equal(url.search, '');
    assert.equal(url.pathname, '/daily-puzzles/');
    assert.deepEqual(readList(url.hash), games);
    assert.doesNotMatch(atob(url.hash.slice(6).replaceAll('-', '+').replaceAll('_', '/')), /private|123/);
    assert.throws(() => readList('#list=garbage'));
    for (const link of ['javascript:void(0)', 'https://user:pass@site.com']) {
        assert.throws(() => readList('#list=' + btoa(JSON.stringify([['Bad', link]]))));
    }
});

test('offline shell covers both pages and all local dependencies inside the deployment path', () => {
    const scope = 'https://example.org/daily-puzzles/';
    const files = runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8') + '\nfiles',
        { URL, self: { registration: { scope }, addEventListener() {} } });
    assert.ok(files.includes(scope) && files.includes(scope + 'library/'));
    for (const url of files) {
        assert.ok(url.startsWith(scope) && !url.includes('review'));
        const path = url.slice(scope.length) + (url.endsWith('/') ? 'index.html' : '');
        const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
        if (!/\.(html|js|css)(\?|$)/.test(path) || path.startsWith('vendor/')) continue;
        for (const [, dep] of source.matchAll(/(?:from '|src="|href="|url\(')([^'"]+\.(?:js|css|ttf|webmanifest|svg|png)(?:\?v=\d+)?)/g)) {
            assert.ok(files.includes(new URL(dep, url).href), dep);
        }
    }
});

test('older backups with repeated links need consent before merging or replacing the list', async () => {
    const games = [
        { id: 'old', name: 'First', url: 'https://example.org/one', mutedUntil: Date.now() + 86400000 },
        { id: 'copy', name: 'Second', url: 'http://www.example.org/one/index.html' }
    ];
    for (const answers of [[false], [true, false], [true, true]]) {
        const app = dashboard();
        app.context.loadData();
        const saved = app.storage.value;
        const prompts = [];
        app.context.window.confirm = text => answers[prompts.push(text) - 1];
        let finished;
        app.context.FileReader = class {
            readAsText() {
                this.result = JSON.stringify({ version: 1, games });
                finished = this.onload();
            }
        };
        app.context.handleImportFileChange({ target: { files: [{ size: 200 }] } });
        await finished;
        assert.match(prompts[0], /first copy/);
        assert.equal(prompts.length, answers.length);
        if (answers.every(Boolean)) assert.deepEqual(JSON.parse(app.storage.value).games, [games[0]]);
        else assert.equal(app.storage.value, saved);
    }
});

test('share links preserve puzzle routes and reject login details and oversized selections', () => {
    const page = 'https://example.org/';
    const puzzles = ['#/one', '#/two'].map(name => ({ name, url: page + name }));
    assert.deepEqual(readList(new URL(shareLink(puzzles, page)).hash), puzzles);
    assert.throws(() => shareLink([{ name: 'Private', url: 'https://user:pass@example.org/' }], page));
    const name = 'a'.repeat(12000 - JSON.stringify([['', page]]).length);
    const hash = new URL(shareLink([{ name, url: page }], page)).hash;
    assert.equal(readList(hash)[0].name, name);
    assert.throws(() => shareLink([{ name: name + 'a', url: page }], page));
    assert.throws(() => readList(hash + 'A'));
});

test('Undo gets a full ten seconds after a slow save and expires even when timers pause', async () => {
    for (const elapsed of [9999, 10000, 10001]) {
        const app = dashboard();
        let now = Date.now();
        app.context.Date = class extends Date { static now() { return now; } };
        app.context.loadData();
        app.context.navigator.locks.request = async (_, save) => {
            now += 12000;
            save();
        };
        await app.context.resetManual();
        now += elapsed;
        await app.fields['undo-button'].onclick();
        assert.deepEqual(JSON.parse(app.storage.value).playedIds, elapsed < 10000 ? ['wordle'] : []);
    }
});

test('worker upgrades leave offline caches belonging to nested sites intact', async () => {
    const scope = 'https://example.org/';
    const prefix = 'daily-puzzles-shell-' + scope;
    const deleted = [];
    const events = {};
    runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), {
        URL,
        self: { registration: { scope }, clients: { claim() {} }, addEventListener(name, fn) { events[name] = fn; } },
        caches: { keys: () => [prefix + '1', prefix + 'child/1', 'other'], delete: key => deleted.push(key) }
    });
    let finished;
    events.activate({ waitUntil(work) { finished = work; } });
    await finished;
    assert.deepEqual(deleted, [prefix + '1']);
});

test('invalid stored mute dates cannot break rendering or delete the puzzle', () => {
    const app = dashboard();
    const saved = JSON.parse(app.storage.value);
    saved.games[0].mutedUntil = 1e20;
    app.storage.value = JSON.stringify(saved);
    assert.equal(app.context.loadData(), true);
    assert.equal(app.state().games[0].id, 'wordle');
    assert.equal(app.state().games[0].mutedUntil, null);
    assert.equal(app.storage.writes, 0);
    assert.equal(app.context.validMuteDate(8640000000000000), true);
    assert.equal(app.context.validMuteDate(8640000000000001), false);
});

test('an open edit cannot undo a link correction from another tab', async () => {
    const app = dashboard();
    await app.context.init();
    app.context.openPuzzleEditDialog('wordle');
    app.fields['edit-game-name'].value = 'Rename';
    const other = JSON.parse(app.storage.value);
    other.games[0].url = 'https://example.org/corrected';
    app.storage.value = JSON.stringify(other);
    await app.events.storage({ storageArea: app.storage, key: 'puzzle_dashboard_v3' });
    await app.context.savePuzzleEdit();
    assert.equal(app.storage.writes, 0);
    assert.equal(app.state().games[0].url, other.games[0].url);
    assert.match(app.fields['storage-status'].textContent, /another tab/);
});

test('changing a Library link frees the original card and keeps today’s visit', async () => {
    const app = dashboard();
    await app.context.init();
    app.context.focusPuzzleActions = () => {};
    const original = { ...app.state().games[0] };
    const replacement = { id: 'other', url: 'https://example.org/other' };
    app.context.openPuzzleEditDialog('wordle');
    app.fields['edit-game-url'].value = original.url + '/';
    await app.context.savePuzzleEdit();
    assert.equal(app.state().games[0].id, original.id);
    app.context.openPuzzleEditDialog('wordle');
    app.fields['edit-game-url'].value = replacement.url;
    await app.context.savePuzzleEdit();
    const { games, playedIds } = JSON.parse(app.storage.value);
    assert.equal(app.context.hasPuzzle(games, original), false);
    assert.equal(app.context.hasPuzzle(games, replacement), true);
    assert.deepEqual(playedIds, [games[0].id]);
});

test('a late response cannot replace a newer successful catalogue', async () => {
    const pending = [];
    const snapshot = [...LIBRARY_GAMES];
    const defaults = [...DEFAULT_GAMES];
    let cache = null;
    let now = 0;
    const source = readFileSync(new URL('../library.js', import.meta.url), 'utf8')
        .replace(/^import .*$/gm, '').replace(/^export /gm, '');
    const context = {
        DEFAULT_GAMES, LIBRARY_GAMES, URL, endpoint: '/test',
        request: () => new Promise(resolve => pending.push(resolve)),
        performance: { timeOrigin: 10, now: () => ++now },
        localStorage: { getItem: () => cache, setItem: (_, value) => { cache = value; } },
        navigator: { locks: { request: (_, run) => run() } }
    };
    try {
        const load = runInNewContext(source + '\nloadCatalogue', context);
        const first = load();
        const second = load();
        pending[1]({ games: [{ ...defaults[0], ...snapshot[0], defaultOrder: 1, name: 'Latest' }] });
        await second;
        pending[0]({ games: snapshot });
        await first;
        assert.equal(JSON.parse(cache).games[0].name, 'Latest');
        assert.equal(LIBRARY_GAMES[0].name, 'Latest');
    } finally {
        LIBRARY_GAMES.splice(0, LIBRARY_GAMES.length, ...snapshot);
        DEFAULT_GAMES.splice(0, DEFAULT_GAMES.length, ...defaults);
    }
});
