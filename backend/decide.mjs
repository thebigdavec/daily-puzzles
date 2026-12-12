// This function also runs inside the n8n Code node. Keep it self-contained.
export function decide(input, rows, base, random, now) {
    const day = 86400000;
    const fail = error => ({ reply: { ok: false, error } });
    const success = (data = {}, row, email) => ({ reply: { ok: true, ...data }, row, email });
    const clean = (value, max) => typeof value === 'string' && value.length <= max ? value.trim() : '';
    function key(url) {
        const parts = /^https?:\/\/(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})(?::(\d+))?(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i.exec(url);
        if (!parts || /[\s\\]/.test(url) || Number(parts[2]) > 65535) return '';
        return parts[1].toLowerCase() + (parts[2] ? ':' + parts[2] : '') +
            (parts[3] || '').replace(/\/(?:index\.html)?$/, '') + (parts[4] || '') + (parts[5] === '#' ? '' : parts[5] || '');
    }

    const games = new Map(base.map(game => [game.id, game]));
    for (const row of rows) {
        if (row.type === 'published') games.set(row.id, row.game);
        if (row.type === 'removed') games.delete(row.id);
    }
    const catalogue = [...games.values()];
    const { action, token, id } = input;
    if (action === 'list') return success({ games: catalogue });
    if (!/^[a-f0-9]{96}$/.test(random)) return fail('Review service unavailable.');
    const newId = 'puzzle-' + random.slice(0, 32);
    const secret = random.slice(32);
    const pending = rows.filter(row => row.type === 'pending');
    const duplicate = (name, url, except) => catalogue.some(game => game.id !== except &&
        (game.name.toLowerCase() === name.toLowerCase() || key(game.url) === key(url)));
    const name = clean(input.name, 100);
    const url = clean(input.url, 500);
    const valid = name && !/[\r\n]/.test(name) && key(url);
    const admin = rows.find(row => row.type === 'admin' && row.expires > now && row.token === token);
    const expired = 'This link is invalid, expired or already used. Request a new admin link.';

    if (action === 'login') {
        if (rows.some(row => row.type === 'admin' && now - row.created < 600000)) {
            return fail('An admin link was requested recently. Check your inbox or wait ten minutes.');
        }
        return success({}, { id: 'admin', type: 'admin', token: secret, created: now, expires: now + 3600000 },
            { subject: 'Daily Puzzles admin access', token: secret, message: 'This private admin link lasts one hour.' });
    }
    if (action === 'suggest') {
        if (!valid || input.confirmed !== true || input.website) return fail('Check the name, link and confirmation.');
        if (duplicate(name, url)) return fail('Already in the library.');
        if (pending.some(row => key(row.url) === key(url))) return fail('Already awaiting review.');
        const recent = rows.filter(row => row.submitted > now - day);
        if (recent.length >= 20 || recent.filter(row => row.submitted > now - 60000).length >= 3) {
            return fail('Too many suggestions. Try again later.');
        }
        const notes = clean(input.notes, 1000);
        return success({}, {
            id: newId, type: 'pending', name, url, notes, token: secret, submitted: now, expires: now + 14 * day
        }, { subject: 'Daily Puzzles suggestion - ' + name, token: secret,
            message: 'Review within 14 days. Opening this link does not publish anything.\n\nVisitor submission\n' +
                name + '\n' + url + '\n\n' + notes });
    }
    const item = pending.find(row => admin ? row.id === id : row.token === token && row.expires > now);
    if (!/^[a-f0-9]{64}$/.test(token || '') || (!admin && !item)) return fail(expired);
    const revisions = new Map(rows.filter(row => row.type === 'published').map(row => [row.id, row.revision]));
    const version = id => revisions.get(id) || 'original';
    if (action === 'review') {
        const queue = (admin ? pending : [item]).map(({ id, name, url, notes }) => ({ id, name, url, notes }));
        return success({ admin: !!admin, pending: queue, games: admin ? catalogue.map(game => ({ ...game, revision: version(game.id) })) : catalogue });
    }
    if (admin && id && ['publish', 'remove'].includes(action)) {
        const expected = item ? 'pending' : version(id);
        if (input.revision !== expected) return fail('This puzzle changed. Reload the page before editing it again.');
    }
    const submitted = rows.find(row => row.id === id)?.submitted;
    if (action === 'reject' && item) {
        return success({}, { id: item.id, type: 'rejected', submitted: item.submitted });
    }
    if (action === 'remove' && admin && games.has(id)) {
        if (games.size === 1 || (games.get(id).defaultOrder && catalogue.filter(g => g.defaultOrder).length === 1)) {
            return fail('Keep at least one default puzzle.');
        }
        return success({}, { id, type: 'removed', submitted });
    }
    if (action !== 'publish' || (id && !item && !(admin && games.has(id)))) return fail(expired);
    const category = clean(input.category, 40);
    const description = clean(input.description, 240);
    const cadence = input.cadence;
    if (!valid || !category || !description || !['New puzzle daily', 'Unlimited • play once daily'].includes(cadence)) {
        return fail('Check the name, link, category, description and frequency.');
    }
    const gameId = item?.id || id || newId;
    if (duplicate(name, url, gameId)) return fail('The name or link is already in the library.');
    const game = { id: gameId, name, url, category, description, cadence, source: url,
        checkedOn: new Date(now).toISOString().slice(0, 10) };
    const original = games.get(gameId);
    if (!original) game.addedAt = new Date(now).toISOString();
    else if (original.addedAt) game.addedAt = original.addedAt;
    if (input.include === true) {
        game.defaultOrder = games.get(gameId)?.defaultOrder || Math.max(0, ...catalogue.map(g => g.defaultOrder || 0)) + 1;
    } else if (!catalogue.some(g => g.id !== gameId && g.defaultOrder)) {
        return fail('Keep at least one default puzzle.');
    }
    return success({}, { id: gameId, type: 'published', game, revision: newId, submitted: item?.submitted ?? submitted });
}
