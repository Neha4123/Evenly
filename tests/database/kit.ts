// Shared pieces for the database tests: a recorder that writes evidence, and raw sessions for exact timing.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import { after, it } from 'node:test';
import { sql, type User } from '../security/helpers';

const RUN = process.env.STACK_DIR || '/tmp/evenly-stack';
export const kind = sql(`select case when to_regclass('app.admins') is null then 'new' else 'older' end`);

export interface Case {
  id: string; area: string; scenario: string; pre: string; op: string; expected: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
}
interface Row extends Case { actual: string; status: 'Pass' | 'Fail' | 'Not Run'; evidence: string }
const rows: Row[] = [];

/** Runs one test and keeps what really happened. `say` records the actual result; a string returned means Not Run, with the reason. */
export function check(file: string, c: Case, fn: (say: (s: string) => void) => Promise<string | void>) {
  it(`${c.id} ${c.scenario}`, async (t) => {
    let actual = '';
    const say = (s: string) => { actual = s; t.diagnostic(`actual: ${s}`); };
    try {
      const why = await fn(say);
      if (typeof why === 'string') { rows.push({ ...c, actual: why, status: 'Not Run', evidence: file }); t.skip(why); return; }
      rows.push({ ...c, actual, status: 'Pass', evidence: file });
    } catch (e) {
      const m = (e as Error).message.split('\n')[0].slice(0, 200);
      rows.push({ ...c, actual: actual ? `${actual}. ${m}` : m, status: 'Fail', evidence: file });
      throw e;
    }
  });
}
export function keep(file: string) {
  after(() => fs.writeFileSync(`${RUN}/results-${process.env.LABEL || 'after'}-${kind}-${file}.json`, JSON.stringify(rows, null, 1)));
}

/** Repeatable random whole numbers below n. */
export function random(seed: number) {
  return (n: number) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
}

/** One open database connection, so that a test can stop halfway through a transaction. */
export class Session {
  private p: ChildProcessWithoutNullStreams;
  private buf = '';
  private n = 0;
  constructor() {
    this.p = spawn('psql', ['-h', '127.0.0.1', '-p', '5544', '-U', 'boss', '-d', 'app', '-Atq'], { stdio: 'pipe' });
    this.p.stdout.on('data', (d) => { this.buf += d; });
    this.p.stderr.on('data', (d) => { this.buf += d; });
    this.p.stdin.write('\\set VERBOSITY verbose\n');
  }
  /** Starts a transaction as this signed-in user, the way the web API does. */
  async begin(u?: User) {
    await this.run('begin');
    if (u) await this.run(`set local role authenticated; set local request.jwt.claims = '${JSON.stringify({ sub: u.id, role: 'authenticated' })}'`);
  }
  async run(q: string): Promise<string> {
    const mark = `__end${++this.n}__`;
    this.buf = '';
    this.p.stdin.write(`${q};\n\\warn ${mark}\n\\echo ${mark}\n`);
    for (let i = 0; i < 6000; i++) {
      if (this.buf.split(mark).length > 2) return this.buf.replaceAll(mark, '').trim();
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error('the database did not answer');
  }
  ops(group: string, ops: unknown[]) { return this.run(`select public.change_group('${group}', $q$${JSON.stringify(ops)}$q$::jsonb)`); }
  pid() { return this.run('select pg_backend_pid()'); }
  kill() { this.p.kill('SIGKILL'); }
  end() { this.p.stdin.end('\\q\n'); }
}
/** Waits until somebody is really queued behind a lock, instead of guessing with a pause. */
export async function waitForQueue(n = 1) {
  for (let i = 0; i < 400; i++) {
    if (Number(sql(`select count(*) from pg_stat_activity where datname='app' and wait_event_type='Lock'`)) >= n) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('nobody was waiting for the lock');
}

/** What everybody owes, worked out in SQL directly from expenses, shares and confirmed payments, without any Evenly function. */
export const RECALC = (g: string) => `
  with moves as (
    select s.member_id as debtor, e.paid_by as creditor, s.amount::numeric as amt
      from expenses e join expense_shares s using (group_id) where s.expense_id = e.id and e.group_id = '${g}' and not e.cancelled and s.member_id <> e.paid_by
    union all
    select to_member, from_member, amount from settlements where group_id = '${g}' and status = 'confirmed')
  select debtor, creditor, sum(amt) from moves group by 1, 2`;
export function recalc(g: string) {
  const m = new Map<string, number>();
  for (const l of sql(RECALC(g)).split('\n').filter(Boolean)) { const [d, c, a] = l.split('|'); m.set(`${d}>${c}`, Number(a)); }
  return (from: string, to: string) => (m.get(`${from}>${to}`) || 0) - (m.get(`${to}>${from}`) || 0);
}
export const refusedText = (s: string) => /ERROR/.test(s);
export const firstError = (s: string) => (/ERROR:\s+\w+:\s*(.*)/.exec(s)?.[1] || s).slice(0, 140);
