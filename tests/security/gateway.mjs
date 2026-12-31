// Test only: one HTTPS address that looks like a Supabase project, plus a fake mailbox.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const RUN = process.env.RUN;

const proxy = (q, r) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
  if (q.method === 'OPTIONS') { r.writeHead(204, cors); return r.end(); }
  const m = /^\/(auth|rest)\/v1(.*)$/.exec(q.url);
  if (!m) { r.writeHead(404, cors); return r.end('{}'); }
  const headers = { ...q.headers };
  // Hosted Supabase turns the public key into the anon role; a signed-in token passes through.
  if ((headers.authorization || '').includes('sb_publishable')) delete headers.authorization;
  const p = http.request({ host: '127.0.0.1', port: m[1] === 'auth' ? 9999 : 3001, path: m[2] || '/', method: q.method, headers }, (a) => {
    r.writeHead(a.statusCode, { ...a.headers, ...cors });
    a.pipe(r);
  });
  p.on('error', () => { r.writeHead(502, cors); r.end('{}'); });
  q.pipe(p);
};
const gate = https.createServer({ key: fs.readFileSync(`${RUN}/key.pem`), cert: fs.readFileSync(`${RUN}/cert.pem`) }, proxy).listen(8443, '127.0.0.1');
// Live updates. The hosted service finds the project by address and swaps the public key for an anon token; so does this.
const enc = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const anon = () => {
  const body = `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ role: 'anon', exp: Math.floor(Date.now() / 1000) + 36000 })}`;
  return `${body}.${crypto.createHmac('sha256', process.env.SECRET).update(body).digest('base64url')}`;
};
gate.on('upgrade', (q, s) => {
  s.on('error', () => {});
  const url = new URL(q.url, 'http://x');
  if (!url.pathname.startsWith('/realtime/v1/')) return s.destroy();
  url.searchParams.set('apikey', anon());
  const up = net.connect(4000, '127.0.0.1', () => {
    const lines = Object.entries({ ...q.headers, host: 'realtime-dev.localhost' }).map(([k, v]) => `${k}: ${v}`);
    up.write(`GET /socket/${url.pathname.slice(13)}${url.search} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
    s.pipe(up).pipe(s);
  });
  up.on('error', () => s.destroy());
});

http.createServer((_q, r) => r.end('<p>code={{ .Token }}</p>')).listen(8090, '127.0.0.1');

net.createServer((s) => {
  let data = false, buf = '', to = '';
  s.write('220 test\r\n');
  s.on('error', () => {});
  s.on('data', (d) => {
    buf += d;
    for (;;) {
      if (data) {
        const i = buf.indexOf('\r\n.\r\n');
        if (i < 0) return;
        fs.writeFileSync(`${RUN}/mail/${to.replace(/[^\w@.+-]/g, '')}.txt`, buf.slice(0, i).replace(/=\r\n/g, '').replace(/=3D/g, '='));
        buf = buf.slice(i + 5); data = false; s.write('250 ok\r\n');
        continue;
      }
      const i = buf.indexOf('\r\n');
      if (i < 0) return;
      const l = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (/^RCPT/i.test(l)) to = /<(.*)>/.exec(l)[1];
      if (/^DATA/i.test(l)) { data = true; s.write('354 go\r\n'); }
      else if (/^QUIT/i.test(l)) s.end('221 bye\r\n');
      else if (/^EHLO/i.test(l)) s.write('250-test\r\n250 8BITMIME\r\n');
      else s.write('250 ok\r\n');
    }
  });
}).listen(2525, '127.0.0.1');
