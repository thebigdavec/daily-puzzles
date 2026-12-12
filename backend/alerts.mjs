import { randomUUID } from 'node:crypto';

const [gmail, header] = process.argv.slice(2);
if (!gmail) throw new Error('Supply the existing Gmail credential ID');
const node = (name, type, typeVersion, x, parameters, extras = {}) => ({
    id: randomUUID(), name, type: 'n8n-nodes-base.' + type, typeVersion, position: [x, 0], parameters, ...extras
});
const nodes = [
    node('Private link report', 'webhook', 2.1, 0, {
        httpMethod: 'POST', path: 'daily-puzzles-links-v1', authentication: 'headerAuth',
        responseMode: 'responseNode', options: {}
    }, { webhookId: randomUUID(), ...(header && {
        credentials: { httpHeaderAuth: { id: header, name: 'Daily Puzzles link reports' } }
    }) }),
    node('Check report', 'code', 2, 240, {
        jsCode: `const report = $input.first().json.body?.report;
if (typeof report !== 'string' || !report.trim() || report.length > 50000) throw new Error('Invalid report');
return [{json: {report}}];`
    }),
    node('Email Dave', 'gmail', 2.1, 480, {
        operation: 'send', sendTo: 'dave@davecollison.dev', emailType: 'text',
        subject: 'Daily Puzzles — Library links to review',
        message: '={{ $json.report }}', options: { appendAttribution: false }
    }, { credentials: { gmailOAuth2: { id: gmail, name: 'auto@davesroyorbison.com' } } }),
    node('Confirm send', 'respondToWebhook', 1.4, 720, {
        respondWith: 'json', responseBody: '={{ { sent: !!$json.id } }}', options: {}
    })
];
const connections = Object.fromEntries(nodes.slice(1).map((target, index) => [
    nodes[index].name, { main: [[{ node: target.name, type: 'main', index: 0 }]] }
]));
console.log(JSON.stringify({ name: 'Daily Puzzles link reports', active: false, nodes, connections,
    settings: { executionOrder: 'v1', saveDataErrorExecution: 'none', saveDataSuccessExecution: 'none',
        saveManualExecutions: false, saveExecutionProgress: false } }, null, 2));
