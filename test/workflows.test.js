import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { expiredRejections, prepareWrite } from '../backend/library-writes.mjs';

function generate(file) {
    const output = execFileSync(process.execPath, ['--no-warnings', 'backend/' + file, 'table', 'example']);
    return JSON.parse(output);
}
const flow = generate('workflow.mjs');
const node = name => flow.nodes.find(entry => entry.name === name);
const targets = name => flow.connections[name].main.map(branch => branch[0].node);
const now = Date.now();
const gate = { slot: 'library-write', record: '{"type":"gate","until":0}' };

test('simultaneous decisions using the same revision have one winner even after release', t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    db.exec('CREATE TABLE library (slot TEXT, record TEXT)');
    db.prepare('INSERT INTO library VALUES (?, ?)').run(gate.slot, gate.record);
    const input = { action: 'suggest', confirmed: true, name: 'Puzzle', url: 'https://example.org/' };
    function proposal(letter) {
        const source = {
            Puzzles: { body: input }, Random: { entropy: letter.repeat(96) }, 'Read revision': gate
        };
        const [result] = runInNewContext('(function(){' + node('Decide').parameters.jsCode + '})()', {
            $: name => ({ first: () => ({ json: source[name] }), all: () => [{ json: source[name] }] }),
            $input: { all: () => [{ json: gate }] }
        });
        return result.json;
    }
    function update(name, decision) {
        const params = node(name).parameters;
        assert.equal(params.operation, 'update');
        assert.equal(params.matchType, 'allConditions');
        const values = expr => expr.startsWith('=') ? runInNewContext(expr.slice(3, -2), {
            $json: decision, $: () => ({ first: () => ({ json: decision }) })
        }) : expr;
        const { conditions } = params.filters;
        assert.deepEqual(conditions.map(c => c.keyName), ['slot', 'record']);
        return db.prepare('UPDATE library SET record=? WHERE slot=? AND record=? RETURNING record')
            .get(values(params.columns.value.record), ...conditions.map(c => values(c.keyValue)));
    }
    const a = proposal('a');
    const b = proposal('b');
    assert.ok(a.email && b.email);
    assert.equal(update('Claim revision', a).record, a.claimed);
    assert.equal(update('Claim revision', b), undefined);
    assert.equal(update('Release revision', b), undefined);
    assert.equal(update('Release revision', a).record, a.released);
    assert.equal(update('Claim revision', b), undefined);
    assert.deepEqual(targets('Claim won'), ['Save record', 'Conflict']);
    assert.equal(node('Claim revision').alwaysOutputData, true);
    assert.equal(JSON.parse(node('Conflict').parameters.responseBody).ok, false);
    assert.equal(flow.connections.Conflict, undefined);
    assert.deepEqual(targets('Save record'), ['Release revision']);
    assert.deepEqual(targets('Release revision'), ['Email needed']);
});

test('missing, duplicate and active gates fail closed, abandoned claims expire', () => {
    const decision = { row: { id: 'test' }, email: {} };
    const claim = gates => prepareWrite(decision, gates, 'b'.repeat(96), now);
    for (const gates of [[], [gate, gate], [{ ...gate, record: claim([gate]).claimed }]]) {
        assert.equal(claim(gates).reply.ok, false);
        assert.equal(claim(gates).email, undefined);
    }
    const locked = { ...gate, record: claim([gate]).claimed };
    assert.ok(prepareWrite(decision, [locked], 'c'.repeat(96), now + 300000).row);
});

test('cleanup only selects exact expired rejection records and protects replacements', () => {
    const row = (type, age) => ({ slot: 'one', record: JSON.stringify({ id: 'one', type, submitted: now - age }) });
    const day = 86400000;
    const old = row('rejected', day);
    const rows = [old, row('rejected', day - 1), gate, row('pending', day * 20),
        row('removed', day * 3), row('published', day * 2), row('admin', day), { ...old, slot: 'other' }];
    assert.deepEqual(expiredRejections(rows, now), [old]);
    const remove = node('Delete expired rejections').parameters;
    assert.equal(remove.operation, 'deleteRows');
    assert.equal(remove.matchType, 'allConditions');
    assert.deepEqual(remove.filters.conditions.map(c => c.keyValue), ['={{ $json.slot }}', '={{ $json.record }}']);
});

test('alert workflow requires header auth and fixes the destination and Gmail confirmation', () => {
    const alerts = generate('alerts.mjs');
    const [hook, check, mail, reply] = alerts.nodes;
    assert.equal(hook.parameters.authentication, 'headerAuth');
    assert.equal(hook.credentials.httpHeaderAuth.id, 'example');
    assert.equal(hook.parameters.responseMode, 'responseNode');
    const validate = report => runInNewContext('(function(){' + check.parameters.jsCode + '})()', {
        $input: { first: () => ({ json: { body: { report } } }) }
    });
    assert.throws(() => validate(''));
    assert.throws(() => validate('a'.repeat(50001)));
    assert.equal(validate('a'.repeat(50000))[0].json.report.length, 50000);
    assert.equal(mail.parameters.sendTo, 'dave@davecollison.dev');
    assert.equal(mail.parameters.emailType, 'text');
    assert.match(reply.parameters.responseBody, /!!\$json.id/);
    for (const workflow of [alerts, flow]) {
        assert.equal(workflow.settings.saveDataSuccessExecution, 'none');
        assert.equal(workflow.settings.saveDataErrorExecution, 'none');
        assert.equal(workflow.settings.saveManualExecutions, false);
        assert.equal(workflow.settings.saveExecutionProgress, false);
    }
});
