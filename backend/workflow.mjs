import { randomUUID } from 'node:crypto';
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
add('Read library', 'dataTable', 1, 440, 0, { operation: 'get', dataTableId, returnAll: true },
    { alwaysOutputData: true });
add('Decide', 'code', 2, 660, 0, { jsCode: `${decide.toString()}
const base = ${JSON.stringify(LIBRARY_GAMES)};
const raw = $('Puzzles').first().json.body;
const input = typeof raw === 'string' ? JSON.parse(raw) : raw;
const rows = $input.all().filter(item => item.json.record).map(item => JSON.parse(item.json.record));
return [{json: decide(input, rows, base, $('Random').first().json.entropy, Date.now())}];` });
branch('Write needed', 880, '={{ !!$json.row }}');
add('Save record', 'dataTable', 1, 1100, 0, {
    operation: 'upsert', dataTableId, filters: { conditions: [{ keyName: 'slot', condition: 'eq', keyValue: '={{ $json.row.id }}' }] },
    columns: { mappingMode: 'defineBelow', value: { slot: '={{ $json.row.id }}', record: '={{ JSON.stringify($json.row) }}' },
        matchingColumns: [], schema: ['slot', 'record'].map(id => ({
            id, displayName: id, required: false, defaultMatch: false, display: true, type: 'string', readOnly: false
        })) }, options: {}
});
branch('Email needed', 1320, "={{ !!$('Decide').first().json.email }}");
add('Email Dave', 'gmail', 2.1, 1540, 0, {
    operation: 'send', sendTo: 'dave@davecollison.dev', emailType: 'text',
    subject: "={{ $('Decide').first().json.email.subject }}",
    message: "=Daily Puzzles - Private link\nhttps://thebigdavec.github.io/daily-puzzles/review.html#{{ $('Decide').first().json.email.token }}\n\nDo not forward this link.\n{{ $('Decide').first().json.email.message }}",
    options: { appendAttribution: false }
}, { credentials: { gmailOAuth2: { id: credential, name: 'auto@davesroyorbison.com' } } });
add('Reply', 'respondToWebhook', 1.4, 1760, 275, {
    respondWith: 'json', responseBody: "={{ $('Decide').first().json.reply }}",
    options: { responseHeaders: { entries: [{ name: 'Cache-Control', value: 'no-store' }] } }
});
connect('Puzzles', 'Random');
connect('Random', 'Read library');
connect('Read library', 'Decide');
connect('Decide', 'Write needed');
connect('Write needed', 'Save record', 'Reply');
connect('Save record', 'Email needed');
connect('Email needed', 'Email Dave', 'Reply');
connect('Email Dave', 'Reply');
console.log(JSON.stringify({ name: 'Daily Puzzles library', nodes, connections, active: false,
    settings: { executionOrder: 'v1', saveDataErrorExecution: 'none', saveDataSuccessExecution: 'none',
        saveManualExecutions: false, saveExecutionProgress: false } }, null, 2).replaceAll('•', '\\u2022'));
