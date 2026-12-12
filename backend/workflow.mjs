import { randomUUID } from 'node:crypto';
import { prepareWrite, expiredRejections } from './library-writes.mjs';
import { decide } from './decide.mjs';
import { LIBRARY_GAMES } from '../library-games.js';

const [table, credential] = process.argv.slice(2);
if (!table || !credential) throw new Error('Supply table and Gmail credential IDs');
const nodes = [];
const connections = {};
function add(name, type, typeVersion, x, y, parameters, extras = {}) {
    nodes.push({ name, type: 'n8n-nodes-base.' + type, typeVersion, position: [x, y],
        id: randomUUID(), parameters, ...extras });
}
function connect(from, ...to) {
    connections[from] = { main: to.map(node => [{ node, type: 'main', index: 0 }]) };
}
function branch(name, x, expression) {
    add(name, 'if', 2.2, x, 0, {
        conditions: { options: { caseSensitive: true, typeValidation: 'strict', version: 2 },
            conditions: [{ id: randomUUID(), leftValue: expression, rightValue: '',
                operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' },
        options: {}
    });
}
const dataTableId = { __rl: true, value: table, mode: 'id' };
add('Puzzles', 'webhook', 2.1, 0, 0, {
    httpMethod: 'POST', path: 'daily-puzzles-v1', responseMode: 'responseNode',
    options: { allowedOrigins: 'https://thebigdavec.github.io' }
}, { webhookId: randomUUID() });
add('Random', 'crypto', 1, 220, 0, {
    action: 'generate', encodingType: 'hex', stringLength: 96, dataPropertyName: 'entropy'
});
const condition = (keyName, keyValue) => ({ keyName, condition: 'eq', keyValue });
function write(name, x, operation, slot, record, expected) {
    const conditions = [condition('slot', slot)];
    if (expected) conditions.push(condition('record', expected));
    add(name, 'dataTable', 1, x, 0, {
        operation, dataTableId, matchType: 'allConditions', filters: { conditions },
        columns: { mappingMode: 'defineBelow', value: { slot, record },
            matchingColumns: [], schema: ['slot', 'record'].map(id => ({
                id, displayName: id, required: false, defaultMatch: false, display: true, type: 'string', readOnly: false
            })) }, options: {}
    }, { alwaysOutputData: true });
}

// Read the revision before the catalogue so even a paginated snapshot cannot
// authorise a write after another request has claimed and released the gate.
add('Read revision', 'dataTable', 1, 440, 0, {
    operation: 'get', dataTableId, returnAll: true,
    filters: { conditions: [condition('slot', 'library-write')] }
}, { alwaysOutputData: true });
add('Read library', 'dataTable', 1, 660, 0, { operation: 'get', dataTableId, returnAll: true },
    { alwaysOutputData: true, executeOnce: true });
add('Decide', 'code', 2, 880, 0, { jsCode: `${decide.toString()}
${prepareWrite.toString()}
const base = ${JSON.stringify(LIBRARY_GAMES)};
const raw = $('Puzzles').first().json.body;
const input = typeof raw === 'string' ? JSON.parse(raw) : raw;
const rows = $input.all().filter(item => item.json.record).map(item => JSON.parse(item.json.record));
const entropy = $('Random').first().json.entropy;
const now = Date.now();
const decision = decide(input, rows, base, entropy, now);
return [{json: prepareWrite(decision, $('Read revision').all().map(item => item.json), entropy, now)}];` });
branch('Write needed', 1100, '={{ !!$json.row }}');
write('Claim revision', 1320, 'update', 'library-write', '={{ $json.claimed }}', '={{ $json.previous }}');
branch('Claim won', 1540, "={{ $json.record === $('Decide').first().json.claimed }}");
write('Save record', 1760, 'upsert', "={{ $('Decide').first().json.row.id }}",
    "={{ JSON.stringify($('Decide').first().json.row) }}");
write('Release revision', 1980, 'update', 'library-write',
    "={{ $('Decide').first().json.released }}", "={{ $('Decide').first().json.claimed }}");
branch('Email needed', 2200, "={{ !!$('Decide').first().json.email }}");
add('Email Dave', 'gmail', 2.1, 2420, 0, {
    operation: 'send', sendTo: 'dave@davecollison.dev', emailType: 'text',
    subject: "={{ $('Decide').first().json.email.subject }}",
    message: "=Daily Puzzles - Private link\nhttps://thebigdavec.github.io/daily-puzzles/review.html#{{ $('Decide').first().json.email.token }}\n\nDo not forward this link.\n{{ $('Decide').first().json.email.message }}",
    options: { appendAttribution: false }
}, { credentials: { gmailOAuth2: { id: credential, name: 'auto@davesroyorbison.com' } } });
add('Conflict', 'respondToWebhook', 1.4, 1760, 230, {
    respondWith: 'json', responseBody: JSON.stringify({ ok: false, error: 'The Library changed. Please try again.' }),
    options: { responseHeaders: { entries: [{ name: 'Cache-Control', value: 'no-store' }] } }
});
add('Reply', 'respondToWebhook', 1.4, 2640, 380, {
    respondWith: 'json', responseBody: "={{ $('Decide').first().json.reply }}",
    options: { responseHeaders: { entries: [{ name: 'Cache-Control', value: 'no-store' }] } }
});
connect('Puzzles', 'Random');
connect('Random', 'Read revision');
connect('Read revision', 'Read library');
connect('Read library', 'Decide');
connect('Decide', 'Write needed');
connect('Write needed', 'Claim revision', 'Reply');
connect('Claim revision', 'Claim won');
connect('Claim won', 'Save record', 'Conflict');
connect('Save record', 'Release revision');
connect('Release revision', 'Email needed');
connect('Email needed', 'Email Dave', 'Reply');
connect('Email Dave', 'Reply');
// Daily maintenance is independent from the webhook. Match both fields so a
// later replacement of a selected record cannot be deleted by an old run.
add('Daily cleanup', 'scheduleTrigger', 1.2, 0, 640, {
    rule: { interval: [{ field: 'days', daysInterval: 1, triggerAtHour: 3, triggerAtMinute: 15 }] }
});
add('Read for cleanup', 'dataTable', 1, 220, 640, { operation: 'get', dataTableId, returnAll: true });
add('Expired rejections', 'code', 2, 440, 640, { jsCode: `${expiredRejections.toString()}
return expiredRejections($input.all().map(item => item.json), Date.now()).map(json => ({json}));` });
add('Delete expired rejections', 'dataTable', 1, 660, 640, {
    operation: 'deleteRows', dataTableId, matchType: 'allConditions', filters: { conditions: [
        condition('slot', '={{ $json.slot }}'), condition('record', '={{ $json.record }}')
    ] }, options: {}
});
connect('Daily cleanup', 'Read for cleanup');
connect('Read for cleanup', 'Expired rejections');
connect('Expired rejections', 'Delete expired rejections');
console.log(JSON.stringify({ name: 'Daily Puzzles library', nodes, connections, active: false,
    settings: { executionOrder: 'v1', timezone: 'Europe/London', executionTimeout: 60, saveDataErrorExecution: 'none', saveDataSuccessExecution: 'none',
        saveManualExecutions: false, saveExecutionProgress: false } }, null, 2).replaceAll('•', '\\u2022'));
