import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fromRow, GROUP_SELECT } from '../../src/utils/sync';
import { ledger } from '../../src/utils/ledger';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../src/utils/legal';

// Everything here talks to the throwaway local stack from stack.sh. No address can be passed in on purpose.
const REST = 'http://127.0.0.1:3001';
const AUTH = 'http://127.0.0.1:9999';
const SECRET = 'local-test-secret-local-test-secret-123';
const RUN = process.env.STACK_DIR || '/tmp/evenly-stack';
export const PASSWORD = 'Dummy-pass-4471';
export const RUN_ID = Date.now().toString(36);

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
export function signJwt(claims: Record<string, unknown>, secret = SECRET): string {
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}`;
  return `${head}.${createHmac('sha256', secret).update(head).digest('base64url')}`;
}
const now = () => Math.floor(Date.now() / 1000);
/** Used only to create test users, never to stand in for a normal user. */
const serviceToken = () => signJwt({ role: 'service_role', aud: 'authenticated', exp: now() + 600 });

export interface Reply { status: number; body: any }
export async function call(url: string, method: string, token: string | null, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  const r = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let parsed: any = text;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { status: r.status, body: parsed };
}

export class User {
  constructor(public email: string, public id: string, public token: string | null, public refresh = '') {}
  rpc(fn: string, args: Record<string, unknown> = {}) { return call(`${REST}/rpc/${fn}`, 'POST', this.token, args); }
  get(path: string) { return call(`${REST}/${path}`, 'GET', this.token); }
  write(method: string, path: string, body?: unknown) {
    return call(`${REST}/${path}`, method, this.token, body, { prefer: 'return=representation' });
  }
  /** A plain insert that does not ask for the row back, as the app does. */
  send(path: string, body: unknown) { return call(`${REST}/${path}`, 'POST', this.token, body); }
  ops(group: string, ops: unknown[]) { return this.rpc('change_group', { p_group: group, p_ops: ops }); }
  /** Loads a group exactly the way the app does. */
  async group(id: string) {
    const r = await this.get(`groups?select=${encodeURIComponent(GROUP_SELECT)}&id=eq.${id}`);
    if (r.status !== 200) throw new Error(`group read ${r.status} ${JSON.stringify(r.body)}`);
    return r.body[0] ? fromRow(r.body[0]) : null;
  }
  /** What `from` owes `to`, in paise, worked out by the app's own ledger. */
  async owes(group: string, from: string, to: string) {
    const g = await this.group(group);
    return g ? ledger(g).net(from, to) : NaN;
  }
}
export const visitor = new User('', '', null);

export const auth = (path: string, body: unknown, token: string | null = null, method = 'POST') => call(`${AUTH}${path}`, method, token, body);

export async function makeUser(name: string, opts: { email?: string; consent?: boolean; confirmed?: boolean } = {}): Promise<User> {
  const email = opts.email || `${name}.${RUN_ID}@example.com`;
  const made = await auth('/admin/users', { email, password: PASSWORD, email_confirm: opts.confirmed !== false }, serviceToken());
  if (made.status !== 200) throw new Error(`create ${email}: ${made.status} ${JSON.stringify(made.body)}`);
  const u = await signIn(email);
  if (opts.consent !== false && !process.env.SKIP_CONSENT) {
    const r = await u.rpc('record_user_consent', { p_terms_version: TERMS_VERSION, p_privacy_version: PRIVACY_VERSION, p_age_confirmed: true });
    if (r.status !== 200) throw new Error(`consent: ${JSON.stringify(r.body)}`);
  }
  return u;
}
export async function signIn(email: string, password = PASSWORD): Promise<User> {
  const r = await auth('/token?grant_type=password', { email, password });
  if (r.status !== 200) throw new Error(`sign in ${email}: ${r.status} ${JSON.stringify(r.body)}`);
  return new User(email, r.body.user.id, r.body.access_token, r.body.refresh_token);
}

let n = 0;
export const id = (p = 'x') => `${p}${RUN_ID}${(n++).toString(36)}`;

/** Owner makes a group; every other user asks to join and is let in. Returns the group id and each person's member id. */
export async function makeGroup(owner: User, others: User[] = [], name = 'Weekend Trip') {
  const gid = id('grp');
  const made = await owner.rpc('create_group', { p_id: gid, p_name: name, p_members: [{ id: 'me', name: 'A' }] });
  if (made.status !== 200) throw new Error(`create_group: ${JSON.stringify(made.body)}`);
  const m: string[] = ['me'];
  for (const [i, u] of others.entries()) {
    const asked = await u.rpc('request_join_group', { p_code: made.body, p_name: `Friend ${i + 1}` });
    if (asked.status !== 200) throw new Error(`request_join_group: ${JSON.stringify(asked.body)}`);
    const req = await owner.get(`join_requests?select=id&group_id=eq.${gid}&user_id=eq.${u.id}`);
    const ok = await owner.rpc('answer_request', { p_req_id: req.body[0].id, p_accept: true });
    if (ok.status !== 200) throw new Error(`answer_request: ${JSON.stringify(ok.body)}`);
    m.push(ok.body);
  }
  return { gid, code: made.body as string, m };
}
export const expense = (paidBy: string, amount: number, shares: Record<string, number>, extra: Record<string, unknown> = {}) => ({
  op: 'expense', id: id('exp'), desc: 'Dinner', amount, paidBy, mode: 'equal', date: '2026-12-30', at: Date.now(), shares, weights: null, pcts: null, cancelled: false, ...extra,
});
export const payment = (from: string, to: string, amount: number, status = 'claimed', extra: Record<string, unknown> = {}) => ({
  op: 'settlement', id: id('pay'), from, to, amount, status, note: '', ...extra,
});
/** Database owner access, only to look at or age test rows. */
export function sql(q: string): string {
  return execFileSync('psql', ['-h', '127.0.0.1', '-p', '5544', '-U', 'boss', '-d', 'app', '-Atq', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
}
export async function mailCode(email: string, notThis = ''): Promise<string> {
  for (let i = 0; i < 40; i++) {
    try {
      const m = /code=(\d{6})/.exec(fs.readFileSync(`${RUN}/mail/${email}.txt`, 'utf8'));
      if (m && m[1] !== notThis) return m[1];
    } catch { /* not there yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no code mailed to ${email}`);
}
export const refused = (r: Reply) => r.status >= 400;
export const why = (r: Reply) => `${r.status} ${String(r.body?.message ?? r.body?.msg ?? r.body?.error_code ?? JSON.stringify(r.body)).slice(0, 140)}`;
