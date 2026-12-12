// Embedded in the n8n Code nodes by workflow.mjs. The data table supplies the
// conditional write. Changing the revision on release invalidates stale readers.
export function prepareWrite(decision, gates, entropy, now) {
    if (!decision.row) return decision;
    const busy = { reply: { ok: false, error: 'The Library is busy. Please try again shortly.' } };
    if (gates.length !== 1 || gates[0].slot !== 'library-write') return busy;
    const previous = gates[0].record;
    const gate = JSON.parse(previous);
    if (gate.type !== 'gate' || !Number.isFinite(gate.until) || gate.until > now) return busy;
    const revision = entropy.slice(0, 32);
    return {
        ...decision, previous,
        claimed: JSON.stringify({ type: 'gate', revision, until: now + 300000 }),
        released: JSON.stringify({ type: 'gate', revision, until: 0 })
    };
}

export function expiredRejections(rows, now) {
    return rows.filter(({ slot, record }) => {
        if (!record) return false;
        const row = JSON.parse(record);
        return row.type === 'rejected' && row.id === slot && Number.isFinite(row.submitted) &&
            row.submitted <= now - 86400000;
    });
}
