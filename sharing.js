import { hasPuzzle, puzzleUrlKey } from './library.js?v=15';

// The fragment travels with the link but is never part of the HTTP request.
export function shareLink(games, page) {
    const url = new URL(page);
    url.search = '';
    if (!games.length || games.some(game => !puzzleUrlKey(game.url))) {
        throw new Error('Choose valid puzzle links without login details.');
    }
    const pairs = games.map(({ name, url }) => [name, url]);
    const bytes = new TextEncoder().encode(JSON.stringify(pairs));
    if (bytes.length > 12000) throw new Error('Choose fewer puzzles for a shorter link.');
    url.hash = 'list=' + btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
    return url.href;
}

export function readList(hash) {
    if (!hash.startsWith('#list=') || hash.length > 16006) throw new Error('Invalid list link');
    const binary = atob(hash.slice(6).replaceAll('-', '+').replaceAll('_', '/'));
    const pairs = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, char => char.charCodeAt(0))));
    if (!Array.isArray(pairs) || !pairs.length) throw new Error('Empty list');
    const result = [];
    const seen = new Set();
    for (const pair of pairs) {
        if (!Array.isArray(pair) || pair.length !== 2 || pair.some(value => typeof value !== 'string')) {
            throw new Error('Invalid puzzle');
        }
        const [name, url] = pair;
        const key = puzzleUrlKey(url);
        if (!name.trim() || !key) throw new Error('Invalid link');
        if (seen.has(key)) continue;
        seen.add(key);
        result.push({ name: name.trim(), url: new URL(url).href });
    }
    return result;
}

export function setupSharing({ getGames, addGames, showLink }) {
    const dialog = document.getElementById('list-dialog');
    const title = document.getElementById('list-title');
    const copy = document.getElementById('list-copy');
    const choices = document.getElementById('list-choices');
    const submit = document.getElementById('list-submit');
    const message = document.getElementById('list-feedback');

    function preview(games, receiving) {
        title.textContent = receiving ? 'Shared puzzles' : 'Share my list';
        copy.textContent = receiving
            ? 'Choose puzzles to add to your list. Check the websites before adding them.'
            : 'Anyone with the link can see the selected names and links. Leave out private links.';
        message.textContent = '';
        choices.replaceChildren();
        const rows = games.map(game => {
            const label = document.createElement('label');
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.disabled = receiving ? hasPuzzle(getGames(), game) : !puzzleUrlKey(game.url);
            box.checked = !receiving && !box.disabled && !(game.mutedUntil > Date.now());
            const text = document.createElement('span');
            text.textContent = game.name;
            if (box.disabled) text.textContent += receiving ? ' · Already added' : ' · Edit link before sharing';
            const address = document.createElement('small');
            address.dir = 'ltr';
            address.textContent = !receiving && box.disabled ? 'Link contains login details' : game.url;
            text.append(address);
            label.append(box, text);
            choices.append(label);
            return { game, box };
        });
        const selected = () => rows.filter(row => row.box.checked).map(row => row.game);
        function update() {
            const count = selected().length;
            submit.disabled = !count;
            submit.textContent = (receiving ? 'Add to my list' : 'Share link') + (count ? ' (' + count + ')' : '');
        }
        choices.onchange = update;
        update();
        if (!games.length) message.textContent = 'Add a puzzle to your list first.';
        submit.onclick = async () => {
            const selection = selected();
            if (!selection.length) return;
            if (receiving) {
                submit.disabled = true;
                if (await addGames(selection)) dialog.close();
                else {
                    message.textContent = 'Could not save. Check your list and try again.';
                    update();
                }
                return;
            }
            let url;
            try {
                url = shareLink(selection, location.href);
            } catch (error) {
                message.textContent = error.message;
                return;
            }
            if (navigator.share) {
                try {
                    await navigator.share({ title: 'Daily Puzzles', url });
                    dialog.close();
                    return;
                } catch (error) {
                    if (error.name === 'AbortError') return;
                }
            }
            dialog.close();
            showLink({ name: 'Share my list', url }, 'Copy this link so friends can choose puzzles from your list.');
        };
        dialog.showModal();
    }

    document.getElementById('share-list').onclick = () => {
        document.getElementById('settings-menu').close();
        preview(getGames(), false);
    };
    function receive() {
        const hash = location.hash;
        if (!hash.startsWith('#list=')) return;
        history.replaceState(null, '', location.pathname + location.search);
        try {
            preview(readList(hash), true);
        } catch {
            preview([], true);
            message.textContent = 'This link is incomplete or invalid. Ask for a new link.';
        }
    }
    window.addEventListener('hashchange', receive);
    receive();
}
