// Speed with about 220,000 invented expenses. Fills the throwaway stack itself; run it last, because the data stays.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { before, describe } from 'node:test';
import { GROUP_SELECT } from '../../src/utils/sync';
import { expense, payment, refused, signJwt, sql, User, why } from '../security/helpers';
import { check as record, keep, Session, type Case } from './kit';

const FILE = 'performance';
keep(FILE);
const check = (c: Omit<Case, 'area'>, fn: Parameters<typeof record>[2]) => record(`${FILE}.test.ts`, { area: 'Performance', ...c }, fn);
const as = (i: number) => { const uid = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`; return new User('', uid, signJwt({ sub: uid, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })); };
const BIG = 'perf-big-group';
const u = as(1);
const ms = async (fn: () => Promise<unknown>, n = 5) => { const v: number[] = []; for (let i = 0; i < n; i++) { const t = performance.now(); await fn(); v.push(performance.now() - t); } return Math.round(v.sort((a, b) => a - b)[Math.floor(n / 2)]); };
/** Runs a query as a signed-in user and returns the time the database itself needed. */
const plan = async (q: string) => { const s = new Session(); await s.begin(u); const out = await s.run(`explain (analyze, buffers) ${q}`); await s.run('rollback'); s.end(); const t = Number(/Execution Time: ([\d.]+)/.exec(out)?.[1]); assert.ok(t, out); return { t: Math.round(t), out }; };

before(() => {
  if (sql(`select count(*) from groups where id='${BIG}'`) === '0') execFileSync('psql', ['-h', '127.0.0.1', '-p', '5544', '-U', 'boss', '-d', 'app', '-q', '-f', new URL('./seed.sql', import.meta.url).pathname], { stdio: ['ignore', 'ignore', 'inherit'] });
  sql(`insert into user_consents(user_id, terms_version, privacy_version, age_confirmed) values ('${u.id}','v1.0','v1.0',true) on conflict do nothing`);
});

describe('Performance', () => {
  for (const [n, name, q, limit] of [
    ['01', 'all expenses of a group with 20,000', `select * from public.expenses where group_id='${BIG}'`, 300],
    ['02', 'all 100,000 shares of that group', `select * from public.expense_shares where group_id='${BIG}'`, 800],
    ['03', 'the newest 50 expenses', `select * from public.expenses where group_id='${BIG}' order by at desc limit 50`, 50],
    ['04', 'the list of my groups among 2,001', `select * from public.groups`, 50],
    ['05', 'the people in all my groups', `select * from public.members`, 100],
    ['06', 'open join requests', `select * from public.join_requests where status='pending'`, 50],
  ] as const) check({ id: `DBP-${n}`, severity: n < '04' ? 'High' : 'Medium', scenario: `reading ${name}`, pre: '220,000 expenses in 2,001 groups', op: q, expected: `Under ${limit} ms in the database` }, async (say) => {
    const r = await plan(q); say(`${r.t} ms${/Seq Scan on (\w+)/.test(r.out) ? `, reads all of ${/Seq Scan on (\w+)/.exec(r.out)![1]}` : ''}`); assert.ok(r.t < limit);
  });
  check({ id: 'DBP-07', severity: 'High', scenario: 'opening the app with the 20,000-expense group', pre: 'As above', op: 'The app’s own first request, over the web API', expected: 'Under 3 s, below Supabase’s 8 s limit' }, async (say) => {
    let size = 0; const t = await ms(async () => { const r = await u.get(`groups?select=${encodeURIComponent(GROUP_SELECT)}`); assert.equal(r.status, 200, why(r)); size = JSON.stringify(r.body).length; }, 3);
    say(`${t} ms, ${(size / 1e6).toFixed(1)} MB`); assert.ok(t < 3000);
  });
  check({ id: 'DBP-08', severity: 'High', scenario: 'adding an expense to the 20,000-expense group', pre: 'As above', op: 'change_group expense', expected: 'Under 150 ms' }, async (say) => {
    const t = await ms(async () => { const r = await u.ops(BIG, [expense('p1', 500, { p1: 100, p2: 100, p3: 100, p4: 100, p5: 100 })]); assert.ok(!refused(r), why(r)); }); say(`${t} ms`); assert.ok(t < 150);
  });
  check({ id: 'DBP-09', severity: 'High', scenario: 'marking a payment in the 20,000-expense group', pre: 'As above', op: 'change_group settlement', expected: 'Under 300 ms' }, async (say) => {
    const from = Number(sql(`select evenly_open_debt('${BIG}','p1','p2')`)) > 0 ? u : as(2); const [f, to] = from === u ? ['p1', 'p2'] : ['p2', 'p1'];
    if (from !== u) sql(`insert into user_consents(user_id, terms_version, privacy_version, age_confirmed) values ('${from.id}','v1.0','v1.0',true) on conflict do nothing`);
    if (Number(sql(`select evenly_open_debt('${BIG}','${f}','${to}')`)) <= 100) for (let i = 0; i < 5; i++) await as(from === u ? 2 : 1).ops(BIG, [expense(to, 1000, { [f]: 1000 })]);
    const t = await ms(async () => { const r = await from.ops(BIG, [payment(f, to, 1)]); assert.ok(!refused(r), why(r)); }); say(`${t} ms`); assert.ok(t < 300);
  });
  check({ id: 'DBP-10', severity: 'Medium', scenario: '200 people saving in different groups at once', pre: 'As above, 10 database connections', op: '200 parallel change_group calls', expected: 'No error, all within 5 s' }, async (say) => {
    const us = Array.from({ length: 200 }, (_, i) => as(i + 10)); const t0 = performance.now(); const r = await Promise.all(us.map((x, i) => x.ops(`perf-group-${i + 9}`, [expense('p1', 200, { p1: 100, p2: 100 })]))); const t = Math.round(performance.now() - t0);
    say(`${t} ms, ${r.filter(refused).length} errors`); assert.equal(r.filter(refused).length, 0); assert.ok(t < 5000);
  });
  check({ id: 'DBP-11', severity: 'Medium', scenario: 'the owner’s health check over everything', pre: 'As above', op: 'app.health_check()', expected: '0 problems, under 20 s' }, async (say) => {
    if (!sql(`select to_regprocedure('app.health_check()')`)) { say('there is no health check'); assert.fail('there is no health check'); }
    const t0 = performance.now(); const r = sql(`select coalesce(sum(problems),0) from app.health_check()`); const t = Math.round(performance.now() - t0); say(`${r} problems, ${t} ms`); assert.equal(r, '0'); assert.ok(t < 20000);
  });
});
