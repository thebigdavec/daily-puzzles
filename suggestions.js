// Local previews use a same-origin test service and never send production mail.
export const endpoint = locationForService();

function locationForService() {
    if (typeof location === 'undefined') return '';
    return location.origin === 'https://thebigdavec.github.io'
        ? 'https://n8n.davesroyorbison.com/webhook/daily-puzzles-v1'
        : '/api/puzzles';
}

export async function request(action, data = {}) {
    if (!endpoint) throw new Error('Online review is not connected yet.');
    let reply;
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            body: JSON.stringify({ ...data, action }),
            signal: AbortSignal.timeout(action === 'list' ? 4000 : 30000)
        });
        if (!response.ok) throw new Error();
        reply = await response.json();
    } catch {
        throw new Error('Could not confirm the result. Please check your connection and try again.');
    }
    if (!reply?.ok) throw new Error(reply?.error || 'Please try again later.');
    return reply;
}
