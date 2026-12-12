import { puzzleUrlKey } from './library.js?v=15';
import { request } from './suggestions.js';

const $ = id => document.getElementById(id);
const form = $('review');
const token = location.hash.slice(1);
const publish = form.querySelector('[type=submit]');
let current;
let admin = false;

function updateLink() {
    const url = form.elements.url.value;
    if (puzzleUrlKey(url)) $('try').href = url;
    else $('try').removeAttribute('href');
}

function edit(game, pending = false) {
    current = { id: game.id, pending, revision: pending ? 'pending' : game.revision };
    form.reset();
    for (const field of ['name', 'url', 'category', 'description', 'cadence']) {
        if (game[field]) form.elements[field].value = game[field];
    }
    form.elements.include.checked = !!game.defaultOrder;
    $('published').value = pending ? '' : game.id || '';
    $('title').textContent = pending ? 'Review suggestion' : game.id ? 'Edit puzzle' : 'Add puzzle';
    $('private').hidden = !pending;
    $('notes').textContent = game.notes || 'No notes supplied.';
    $('discard').hidden = !game.id;
    $('discard').textContent = pending ? 'Reject suggestion' : 'Remove from library';
    publish.textContent = pending || !game.id ? 'Publish to library' : 'Save changes';
    $('feedback').textContent = '';
    updateLink();
    form.hidden = false;
    form.scrollIntoView();
}

async function load(savedMessage = '') {
    if (!token) {
        $('result').textContent = 'Only Dave can manage the public library. A private link will go to the owner’s inbox.';
        $('login').hidden = false;
        return;
    }
    try {
        const data = await request('review', { token });
        admin = data.admin;
        $('admin').hidden = !admin;
        $('categories').replaceChildren();
        for (const category of new Set(data.games.map(game => game.category))) {
            $('categories').append(new Option(category));
        }
        $('retry').hidden = true;
        $('result').textContent = savedMessage || 'Changes are public. Existing personal lists stay unchanged.';
        if (!admin) return edit(data.pending[0], true);
        $('queue').replaceChildren();
        if (!data.pending.length) $('queue').textContent = 'No puzzles awaiting review.';
        for (const item of data.pending) {
            const button = document.createElement('button');
            button.className = 'btn btn-secondary';
            button.textContent = 'Review ' + item.name;
            button.onclick = () => edit(item, true);
            $('queue').append(button);
        }
        $('published').replaceChildren(new Option('Choose a puzzle…', ''));
        for (const game of data.games.sort((a, b) => a.name.localeCompare(b.name))) {
            $('published').append(new Option(game.name, game.id));
        }
        $('published').onchange = event => {
            const game = data.games.find(game => game.id === event.target.value);
            if (game) edit(game);
            else form.hidden = true;
        };
    } catch (error) {
        $('admin').hidden = true;
        $('result').textContent = savedMessage
            ? savedMessage + ' The Library could not refresh. ' + error.message
            : error.message;
        $('retry').hidden = false;
        $('retry').onclick = () => load(savedMessage);
        $('login').hidden = false;
    }
}

$('login').onclick = async () => {
    $('login').disabled = true;
    $('result').textContent = 'Requesting link…';
    try {
        await request('login');
        $('result').textContent = 'Check the owner’s inbox for a private link valid for one hour.';
    } catch (error) {
        $('result').textContent = error.message;
        $('login').disabled = false;
    }
};

async function save(action, fields, message) {
    const controls = document.querySelectorAll('main button, main input, main select, main textarea');
    controls.forEach(control => control.disabled = true);
    $('feedback').textContent = 'Saving…';
    try {
        await request(action, { token, id: current.id, revision: current.revision, ...fields });
        form.hidden = true;
        if (admin) await load(message);
        else {
            history.replaceState(null, '', location.pathname);
            $('result').textContent = message;
        }
        $('result').scrollIntoView();
    } catch (error) {
        $('feedback').textContent = error.message;
    } finally {
        controls.forEach(control => control.disabled = false);
    }
}

$('add').onclick = () => edit({});
$('discard').onclick = () => {
    if (!confirm($('discard').textContent + '?')) return;
    if (current.pending) save('reject', {}, 'Suggestion rejected.');
    else save('remove', {}, 'Puzzle removed from the library.');
};
form.elements.url.addEventListener('input', updateLink);
form.addEventListener('submit', event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    if (!puzzleUrlKey(fields.url)) {
        $('feedback').textContent = 'Enter a valid HTTP or HTTPS link.';
        return;
    }
    fields.url = new URL(fields.url).href;
    fields.include = form.elements.include.checked;
    save('publish', fields, fields.name + ' saved to the public library.');
});

load();
