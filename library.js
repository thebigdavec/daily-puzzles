import { endpoint, request } from './suggestions.js';
import { DEFAULT_GAMES, LIBRARY_GAMES } from './library-games.js?v=7';

export function puzzleUrlKey(value) {
    try {
        const url = new URL(value);
        if (
            !['https:', 'http:'].includes(url.protocol) ||
            url.username ||
            url.password
        )
            return null;
        return `${url.host.replace(/^www\./, '')}${url.pathname.replace(/\/(?:index\.html)?$/, '')}${url.search}${url.hash}`;
    } catch {
        return null;
    }
}

export function hasPuzzle(games, candidate) {
    const key = puzzleUrlKey(candidate.url);
    return games.some((game) => (candidate.id != null && game.id === candidate.id) ||
        (key !== null && puzzleUrlKey(game.url) === key));
}

export function isInLibrary(url) {
    const key = puzzleUrlKey(url);
    return LIBRARY_GAMES.some((game) => puzzleUrlKey(game.url) === key);
}

export function filterLibrary(search, category) {
    const query = search.trim().toLowerCase();
    return LIBRARY_GAMES.filter(
        (game) =>
            (!category || game.category === category) &&
            `${game.name} ${game.description} ${game.category}`
                .toLowerCase()
                .includes(query)
    );
}

const newPeriod = 7 * 24 * 60 * 60 * 1000;

export function libraryCards(games, savedGames, now = Date.now()) {
    return games.map(game => {
        const addedAt = Date.parse(game.addedAt);
        const isNew = addedAt <= now && now - addedAt < newPeriod;
        return { game, added: hasPuzzle(savedGames, game), isNew, addedAt };
    }).sort((a, b) => {
        if (a.isNew !== b.isNew) return a.isNew ? -1 : 1;
        if (a.isNew) return b.addedAt - a.addedAt;
        return Number(a.added) - Number(b.added);
    });
}

export function suggestionEmail(name, url, notes) {
    if (!name.trim() || !puzzleUrlKey(url))
        throw new Error('Enter a name and a valid http or https puzzle link.');
    if (isInLibrary(url))
        throw new Error('This puzzle is already in the library.');
    const body = `Puzzle suggestion\n\nName: ${name.trim()}\nLink: ${new URL(url).href}\n\nFree to play in a browser: yes\nSuitable for a daily routine: yes\n\nNotes: ${notes.trim() || 'None'}\n\nPlease review before adding to the puzzle library.`;
    return {
        body,
        href: `mailto:dave@davecollison.dev?subject=${encodeURIComponent(`Puzzle suggestion: ${name.trim()}`)}&body=${encodeURIComponent(body)}`
    };
}

export function openPuzzleSuggestion(game) {
    const form = document.getElementById('suggest-puzzle-form');
    form.reset();
    document.getElementById('suggest-name').value = game.name;
    document.getElementById('suggest-url').value = game.url;
    document.getElementById('suggest-status').textContent = '';
    document.getElementById('suggest-fallback').hidden = true;
    document.getElementById('suggest-email-text').value = '';
    form.closest('details').open = true;
    document.getElementById('suggest-notes').focus();
}

export const catalogueKey = 'daily_puzzles_catalogue_v1';
export const seenKey = 'daily_puzzles_library_seen';

function useCatalogue(games) {
    if (!Array.isArray(games) || !games.every(game =>
        game && ['id', 'name', 'category', 'description', 'url'].every(field =>
            typeof game[field] === 'string' && game[field].trim()) &&
        puzzleUrlKey(game.url) &&
        (game.defaultOrder === undefined || (Number.isInteger(game.defaultOrder) && game.defaultOrder > 0))
    ) || new Set(games.map(game => game.id)).size !== games.length) return false;
    const defaults = games.filter(game => game.defaultOrder)
        .sort((a, b) => a.defaultOrder - b.defaultOrder)
        .map(({ id, name, url }) => ({ id, name, url }));
    if (!defaults.length || new Set(games.map(game => puzzleUrlKey(game.url))).size !== games.length) return false;
    LIBRARY_GAMES.splice(0, LIBRARY_GAMES.length, ...games);
    DEFAULT_GAMES.splice(0, DEFAULT_GAMES.length, ...defaults);
    return true;
}

export function restoreCatalogue() {
    try {
        const saved = JSON.parse(localStorage.getItem(catalogueKey));
        return useCatalogue(saved?.games ?? saved);
    } catch {
        return false;
    }
}

export function libraryIndicator(visited = false) {
    const latest = LIBRARY_GAMES.reduce((time, game) => {
        const added = Date.parse(game.addedAt);
        return added <= Date.now() ? Math.max(time, added) : time;
    }, 0);
    try {
        const seen = Number(localStorage.getItem(seenKey)) || 0;
        if (visited) {
            if (latest > seen) localStorage.setItem(seenKey, String(latest));
            return;
        }
        const link = document.getElementById('open-library');
        const unseen = latest > seen && (seen > 0 || Date.now() - latest < newPeriod);
        link.classList.toggle('has-new', unseen);
        link.setAttribute('aria-label', unseen ? 'Library, new puzzles available' : 'Library');
    } catch {
        // Tracking visits is optional when storage is unavailable.
    }
}

export async function loadCatalogue(cached = false) {
    if (!endpoint) return false;
    try {
        const started = performance.timeOrigin + performance.now();
        const { games } = await request('list');
        return await navigator.locks.request(catalogueKey, () => {
            try {
                const saved = JSON.parse(localStorage.getItem(catalogueKey));
                if (saved?.started > started && useCatalogue(saved.games)) return true;
            } catch {
                // A missing or damaged cache can be replaced by the live result.
            }
            if (!useCatalogue(games)) throw new Error('Invalid catalogue');
            try {
                localStorage.setItem(catalogueKey, JSON.stringify({ started, games }));
            } catch {
                // A full cache must not prevent using the live catalogue.
            }
            return true;
        });
    } catch {
        const warning = document.getElementById('library-warning');
        if (warning) warning.textContent = cached
            ? 'Showing the last saved Library. The latest update is unavailable.'
            : 'The latest library is unavailable. Showing built-in puzzles.';
        return false;
    }
}

export function initLibrary({ getGames, addGame }) {
    const search = document.getElementById('library-search');
    const category = document.getElementById('library-category');
    const status = document.getElementById('library-status');
    for (const name of new Set(LIBRARY_GAMES.map((game) => game.category))) {
        category.append(element('option', '', name));
    }

    let expiryTimer;

    function renderLibrary() {
        clearTimeout(expiryTimer);
        const matches = libraryCards(filterLibrary(search.value, category.value), getGames());
        const oldestNew = matches.findLast(card => card.isNew);
        if (oldestNew) {
            expiryTimer = setTimeout(() => {
                const focused = document.activeElement?.closest?.('[data-game-id]');
                const tag = document.activeElement?.tagName;
                renderLibrary();
                if (focused) {
                    const card = [...list.children].find(node => node.dataset.gameId === focused.dataset.gameId);
                    card?.querySelector(tag)?.focus({ preventScroll: true });
                }
            }, oldestNew.addedAt + newPeriod - Date.now());
        }
        document.getElementById('library-count').textContent =
            `${matches.length} of ${LIBRARY_GAMES.length} puzzles`;
        const list = document.getElementById('library-games');
        list.replaceChildren();
        if (!matches.length)
            list.append(
                element(
                    'p',
                    'library-copy',
                    'No puzzles match. Try another search or category.'
                )
            );
        for (const { game, added, isNew } of matches) {
            const card = element('article', 'library-card');
            card.dataset.gameId = game.id;
            const header = element('div', 'library-card-header');
            const meta = element('p', 'library-meta', game.category);
            if (isNew) meta.append(element('span', 'library-new', 'New'));
            header.append(meta);
            const link = element('a', 'library-link', 'Try it ↗');
            Object.assign(link, {
                href: game.url,
                title: game.url,
                target: '_blank',
                rel: 'noopener noreferrer'
            });
            link.setAttribute(
                'aria-label',
                `Try ${game.name} in a new tab`
            );
            header.append(link);
            const title = element('h2', 'library-card-title', game.name);
            card.append(
                header,
                title,
                element('p', 'library-copy', game.description)
            );
            const button = element('button', '');
            button.type = 'button';
            setAddButton(button, game.name, added);
            button.addEventListener('click', async () => {
                const restoreFocus = document.activeElement === button;
                button.disabled = true;
                if (!await addGame(game)) {
                    button.disabled = false;
                    status.textContent = 'Could not add this puzzle. Please try again.';
                    return;
                }
                button.textContent = '✓ Added';
                status.textContent = `${game.name} added to your list.`;
                button.setAttribute('aria-label', `${game.name} is in your list`);
                title.tabIndex = -1;
                if (restoreFocus && button.isConnected &&
                    (document.activeElement === button || document.activeElement === document.body)) {
                    title.focus({ preventScroll: true });
                }
            });
            if (added) title.append(button);
            else card.append(button);
            list.append(card);
        }
    }

    status.textContent = '';
    renderLibrary();
    search.addEventListener('input', renderLibrary);
    category.addEventListener('change', renderLibrary);
    document
        .getElementById('suggest-puzzle-form')
        .addEventListener('submit', async event => {
            event.preventDefault();
            const form = event.currentTarget;
            const button = form.querySelector('button');
            const feedback = document.getElementById('suggest-status');
            const fallback = document.getElementById('suggest-fallback');
            fallback.hidden = true;
            const name = document.getElementById('suggest-name').value.trim();
            const url = document.getElementById('suggest-url').value;
            const notes = document.getElementById('suggest-notes').value.trim();
            let email;
            try {
                email = suggestionEmail(name, url, notes);
                button.disabled = true;
                feedback.textContent = 'Sending suggestion…';
                await request('suggest', {
                    name, url: new URL(url).href, notes,
                    confirmed: document.getElementById('suggest-confirm').checked,
                    website: form.elements.website.value
                });
                feedback.textContent = 'Thank you! Your suggestion has been sent to Dave for review.';
                form.reset();
            } catch (error) {
                feedback.textContent = error.message;
                if (email) {
                    document.getElementById('suggest-email-text').value = email.body;
                    document.getElementById('email-link').href = email.href;
                    fallback.hidden = false;
                }
            } finally {
                button.disabled = false;
            }
        });
    return renderLibrary;
}

function element(tag, className, text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

function setAddButton(button, name, added) {
    button.className = added ? 'library-added' : 'btn btn-pill btn-primary';
    button.textContent = added ? '✓' : '+ Add to my list';
    button.disabled = added;
    button.setAttribute(
        'aria-label',
        added ? `${name} is in your list` : `Add ${name} to my list`
    );
    button.title = added ? 'In your list' : 'Add to my list';
}
