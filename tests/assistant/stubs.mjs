// Stand-ins for Gemini and Supabase, so the assistant can be tested without real accounts or a real model.
import http from 'node:http';

const read = (q) => new Promise((ok) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => ok(b)); });
const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s.address().port)));

/** Gemini stand-in. `reply(text, body)` decides the answer; `seen` keeps every request body. */
export async function geminiStub() {
  const stub = { seen: [], reply: () => 'ok', port: 0 };
  const server = http.createServer(async (q, r) => {
    const raw = await read(q);
    stub.seen.push(raw);
    let body = {};
    try { body = JSON.parse(raw); } catch { /* kept raw */ }
    const input = typeof body.input === 'string' ? body.input : JSON.stringify(body.input ?? '');
    const out = await stub.reply(input, body);
    if (out === null) return; // never answers
    const status = out.status || 200;
    const text = typeof out === 'string' ? out : out.text || '';
    if (r.destroyed) return;
    r.writeHead(status, { 'content-type': 'application/json' });
    r.end(JSON.stringify(status === 200
      ? { id: 'x', status: 'completed', output_text: text, outputs: [{ type: 'text', text }], steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }
      : { error: { code: status, status: 'RESOURCE_EXHAUSTED', message: 'internal detail' } }));
  });
  stub.port = await listen(server);
  stub.close = () => { server.closeAllConnections(); server.close(); };
  return stub;
}

/** Only answers "whose token is this?", which is all the Evenly server asks Supabase before an AI call. */
export async function authStub() {
  const stub = { valid: true, port: 0 };
  const server = http.createServer((q, r) => {
    const ok = stub.valid && q.headers.authorization === 'Bearer good-token';
    r.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' });
    r.end(JSON.stringify(ok ? { id: '11111111-1111-4111-8111-111111111111', email: 'asha@example.com' } : { msg: 'expired' }));
  });
  stub.port = await listen(server);
  stub.close = () => { server.closeAllConnections(); server.close(); };
  return stub;
}
