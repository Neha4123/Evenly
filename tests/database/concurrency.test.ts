// Two people at the same moment, retries, and work that is cut off halfway. Real parallel connections; the order is forced with locks.
import assert from 'node:assert/strict';
import { before, describe } from 'node:test';
import { expense, id, makeGroup, makeUser, payment, refused, sql, why, type User } from '../security/helpers';
import { check as record, firstError, keep, recalc, refusedText, Session, waitForQueue, type Case } from './kit';

const FILE = 'concurrency';
keep(FILE);
const check = (c: Omit<Case, 'area'>, fn: Parameters<typeof record>[2]) => record(`${FILE}.test.ts`, { area: 'Concurrency', ...c }, fn);
let A: User, B: User, C: User;
before(async () => { [A, B, C] = await Promise.all(['xa', 'xb', 'xc'].map((n) => makeUser(n))); });
const ok = (r: { status: number; body: any }) => assert.ok(!refused(r), why(r));
const cab = async () => {
  const g = await makeGroup(A, [B, C]);
  const e = expense('me', 60000, { me: 30000, [g.m[1]]: 30000 }, { desc: 'Cab' });
  ok(await A.ops(g.gid, [e]));
  return { ...g, bm: g.m[1], cm: g.m[2], e };
};
const sums = (gid: string) => sql(`select count(*) from expenses e where group_id='${gid}' and amount <> (select coalesce(sum(amount),0) from expense_shares s where s.group_id=e.group_id and s.expense_id=e.id)`);
const versions = (e: { id: string }) => Number(sql(`select coalesce(edited_at,0) from expenses where id='${e.id}'`));

describe('Concurrency', () => {
  check({ id: 'DBX-01', severity: 'Critical', scenario: 'payer marks paid while the receiver records the same money', pre: 'B owes A 300', op: '10 rounds: both requests sent together', expected: 'One payment for one debt every time' }, async (say) => {
    const n: string[] = [];
    for (let i = 0; i < 10; i++) { const g = await cab(); await Promise.all([B.ops(g.gid, [payment(g.bm, 'me', 30000)]), A.ops(g.gid, [payment(g.bm, 'me', 30000, 'confirmed')])]); n.push(sql(`select count(*) from settlements where group_id='${g.gid}'`)); }
    say(`payments kept per round: ${n.join(' ')}`); assert.ok(n.every((x) => x === '1'));
  });
  check({ id: 'DBX-02', severity: 'High', scenario: 'the pay button pressed twice, with the same and with a new payment id', pre: 'B owes A 300', op: '20 parallel requests', expected: 'One payment' }, async (say) => {
    const g = await cab(); const p = payment(g.bm, 'me', 30000);
    const r = await Promise.all(Array.from({ length: 20 }, (_, i) => B.ops(g.gid, [i % 2 ? p : payment(g.bm, 'me', 30000)])));
    const n = sql(`select count(*) from settlements where group_id='${g.gid}'`); say(`${n} kept, ${r.filter(refused).length} refused`); assert.equal(n, '1');
  });
  check({ id: 'DBX-03', severity: 'High', scenario: 'a payment repeated after a lost answer', pre: 'The first request was saved but the phone never heard back', op: 'The same payment again, also after it was confirmed', expected: 'Still one payment, still confirmed' }, async (say) => {
    const g = await cab(); const p = payment(g.bm, 'me', 30000); ok(await B.ops(g.gid, [p])); const again = await B.ops(g.gid, [p]);
    ok(await A.ops(g.gid, [{ ...p, status: 'confirmed' }])); const late = await B.ops(g.gid, [p]);
    const s = sql(`select count(*), min(status) from settlements where group_id='${g.gid}'`); say(`${again.status}, then ${why(late)}; stored ${s}`); assert.equal(s, '1|confirmed');
  });
  check({ id: 'DBX-04', severity: 'High', scenario: 'a new expense repeated after somebody corrected it', pre: 'A added it, the answer was lost, B (who paid) corrected the amount', op: 'A’s phone sends the first version again', expected: 'B’s correction survives' }, async (say) => {
    const g = await cab(); const e = expense(g.bm, 1000, { me: 500, [g.bm]: 500 }); ok(await A.ops(g.gid, [e]));
    ok(await B.ops(g.gid, [{ ...e, amount: 2000, shares: { me: 1000, [g.bm]: 1000 }, ver: 0 }])); const r = await A.ops(g.gid, [e]);
    const v = sql(`select amount from expenses where id='${e.id}'`); say(`${why(r)}; stored amount ${v}`); assert.equal(v, '2000');
  });
  check({ id: 'DBX-05', severity: 'Low', scenario: 'an expense sent twice is not marked as edited', pre: 'Nothing', op: 'The same new expense twice, then the same edit twice', expected: 'No edit recorded for the first repeat, one edit for the second' }, async (say) => {
    const g = await cab(); const e = expense('me', 1000, { me: 1000 }); ok(await A.ops(g.gid, [e])); ok(await A.ops(g.gid, [e])); const n1 = sql(`select jsonb_array_length(history) from expenses where id='${e.id}'`);
    const f = { ...e, amount: 1200, shares: { me: 1200 }, ver: versions(e) }; ok(await A.ops(g.gid, [f])); const r = await A.ops(g.gid, [f]); const n2 = sql(`select jsonb_array_length(history) from expenses where id='${e.id}'`);
    say(`${n1} edits, then ${n2}; repeat: ${why(r)}`); assert.deepEqual([n1, n2, r.status < 400], ['0', '1', true]);
  });
  check({ id: 'DBX-06', severity: 'Critical', scenario: 'two people change the same expense at once', pre: 'Both opened the same version', op: '10 rounds: both save together', expected: 'One wins, the other is told; the shares fit the winner' }, async (say) => {
    let both = 0, none = 0;
    for (let i = 0; i < 10; i++) {
      const g = await cab(); const e = expense(g.bm, 1000, { me: 500, [g.bm]: 500 }); ok(await A.ops(g.gid, [e]));
      const r = await Promise.all([A.ops(g.gid, [{ ...e, amount: 2000, shares: { me: 2000 }, ver: 0 }]), B.ops(g.gid, [{ ...e, amount: 3000, shares: { me: 1000, [g.bm]: 2000 }, ver: 0 }])]);
      const w = r.filter((x) => !refused(x)).length; if (w > 1) both++; if (!w) none++; assert.equal(sums(g.gid), '0');
    }
    say(`rounds with two winners ${both}, with none ${none}`); assert.deepEqual([both, none], [0, 0]);
  });
  check({ id: 'DBX-07', severity: 'Critical', scenario: 'a payment while the expense is being made smaller', pre: 'B owes A 300; A is halfway through lowering it to 100', op: 'B pays 300 while A’s change is still open, then A saves', expected: 'The payment is checked against 100 and refused' }, async (say) => {
    const g = await cab(); const s = new Session(); await s.begin(A); const out = await s.ops(g.gid, [{ ...g.e, amount: 40000, shares: { me: 30000, [g.bm]: 10000 }, ver: 0 }]); assert.ok(!refusedText(out), out);
    const pay = B.ops(g.gid, [payment(g.bm, 'me', 30000)]); await waitForQueue(); await s.run('commit'); s.end(); const r = await pay;
    say(why(r)); assert.ok(refused(r)); assert.equal(recalc(g.gid)(g.bm, 'me'), 10000);
  });
  check({ id: 'DBX-08', severity: 'High', scenario: 'somebody is removed while their change is on its way', pre: 'A is halfway through marking B as having left', op: 'B adds an expense while A’s change is still open, then A saves', expected: 'B’s change is refused' }, async (say) => {
    const g = await cab(); const s = new Session(); await s.begin(A); const out = await s.ops(g.gid, [{ op: 'member', id: g.bm, name: 'Friend 1', inactive: true }]); assert.ok(!refusedText(out), out);
    const e = expense('me', 500, { me: 500 }); const add = B.ops(g.gid, [e]); await waitForQueue(); await s.run('commit'); s.end(); const r = await add;
    say(`${why(r)}; stored: ${sql(`select count(*) from expenses where id='${e.id}'`)}`); assert.ok(refused(r));
  });
  check({ id: 'DBX-09', severity: 'Medium', scenario: 'an account is deleted while others put that person on an expense', pre: 'X is halfway through deleting their account', op: 'A adds an expense with X, then X’s deletion is saved', expected: 'The expense waits and is refused' }, async (say) => {
    const x = await makeUser(id('era')); const g = await makeGroup(A, [x]); const s = new Session(); await s.begin(x); const out = await s.run('select public.erase_me()'); assert.ok(!refusedText(out), out);
    const add = A.ops(g.gid, [expense('me', 200, { me: 100, [g.m[1]]: 100 })]); const queued = await waitForQueue().then(() => true, () => false); await s.run('commit'); s.end(); const r = await add;
    say(`waited: ${queued}; ${why(r)}`); assert.ok(refused(r));
  });
  check({ id: 'DBX-10', severity: 'High', scenario: 'twelve people join and pay in one group at once', pre: '12 members, one expense', op: '12 parallel payments and confirmations with 12 new expenses', expected: 'No error, every balance right' }, async (say) => {
    const us = await Promise.all(Array.from({ length: 11 }, () => makeUser(id('many')))); const g = await makeGroup(A, us);
    ok(await A.ops(g.gid, [expense('me', 12000, Object.fromEntries(g.m.map((m) => [m, 1000])))]));
    const pays = us.map((_, i) => payment(g.m[i + 1], 'me', 900));
    const r = await Promise.all([...us.map((u, i) => u.ops(g.gid, [pays[i]])), ...us.map((u, i) => u.ops(g.gid, [expense(g.m[i + 1], 200, { [g.m[i + 1]]: 100, me: 100 })]))]); const c = await Promise.all(pays.map((p) => A.ops(g.gid, [{ ...p, status: 'confirmed' }])));
    const bal = us.map((_, i) => recalc(g.gid)(g.m[i + 1], 'me')); say(`${[...r, ...c].filter(refused).length} errors; balances ${[...new Set(bal)].join(', ')}`); assert.equal([...r, ...c].filter(refused).length, 0); assert.ok(bal.every((x) => x === 0));
  });
  check({ id: 'DBX-11', severity: 'Medium', scenario: 'reminders created at the same moment', pre: 'B owes A 300', op: '15 parallel reminders with different ids', expected: 'One is kept' }, async (say) => {
    const g = await cab(); await Promise.all(Array.from({ length: 15 }, () => A.ops(g.gid, [{ op: 'reminder', id: id('rem'), to: g.bm, tone: 'friendly', via: 'wa', at: Date.now() }]))); const n = sql(`select count(*) from reminders where group_id='${g.gid}'`); say(`${n} kept`); assert.equal(n, '1');
  });
  check({ id: 'DBX-12', severity: 'Critical', scenario: 'the connection dies halfway through a change', pre: 'B owes A 300', op: 'New expense and payment written, connection killed before saving', expected: 'Nothing of it is left and the group is not blocked' }, async (say) => {
    const g = await cab(); const before = sql(`select md5(string_agg(x::text,'' order by x::text)) from (select e::text x from expenses e where group_id='${g.gid}' union all select s::text from settlements s where group_id='${g.gid}') q`);
    const s = new Session(); await s.begin(A); const out = await s.ops(g.gid, [expense('me', 900, { me: 900 }), payment(g.bm, 'me', 30000, 'confirmed')]); assert.ok(!refusedText(out), out); const pid = await s.pid(); sql(`select pg_terminate_backend(${pid.split('\n').pop()})`); s.kill();
    const after = sql(`select md5(string_agg(x::text,'' order by x::text)) from (select e::text x from expenses e where group_id='${g.gid}' union all select s::text from settlements s where group_id='${g.gid}') q`);
    const next = await A.ops(g.gid, [expense('me', 200, { me: 200 })]); say(`unchanged: ${before === after}; next change: ${next.status}`); assert.equal(after, before); ok(next);
  });
  check({ id: 'DBX-13', severity: 'Critical', scenario: 'the last of many changes is wrong', pre: 'B owes A 300', op: 'New person, expense, group name and a payment that is too large, in one request', expected: 'None of them is kept' }, async (say) => {
    const g = await cab(); const m = id('m'); const r = await A.ops(g.gid, [{ op: 'member', id: m, name: 'New' }, expense('me', 200, { [m]: 200 }), { op: 'group', name: 'Renamed' }, payment(g.bm, 'me', 999999, 'confirmed')]);
    const n = sql(`select (select count(*) from members where group_id='${g.gid}' and id='${m}'), (select count(*) from expenses where group_id='${g.gid}'), (select name from groups where id='${g.gid}'), (select count(*) from group_log where group_id='${g.gid}' and what='group_name')`);
    say(`${why(r)}; left: ${n}`); assert.equal(n, '0|1|Weekend Trip|0');
  });
  check({ id: 'DBX-14', severity: 'Medium', scenario: 'creating a group is repeated after a lost answer', pre: 'Nothing', op: 'create_group with the same id, 5 at once and once later; then by somebody else', expected: 'One group, the same code each time; the other person is refused' }, async (say) => {
    const gid = id('grp'); const make = (u: User) => u.rpc('create_group', { p_id: gid, p_name: 'Trip', p_members: [{ id: 'me', name: 'A' }] });
    const r = [...(await Promise.all([1, 2, 3, 4, 5].map(() => make(A)))), await make(A)]; const other = await make(B);
    say(`answers ${r.map((x) => x.status).join(' ')}; codes ${new Set(r.map((x) => x.body)).size}; other person: ${why(other)}`); r.forEach(ok); assert.equal(new Set(r.map((x) => x.body)).size, 1); assert.ok(refused(other));
  });
  check({ id: 'DBX-15', severity: 'Medium', scenario: 'many changes to two groups in opposite order do not block each other for good', pre: 'Two groups shared by A and B', op: '60 parallel changes', expected: 'All finish, no deadlock' }, async (say) => {
    const g = await makeGroup(A, [B]), h = await makeGroup(B, [A]); const dl = () => Number(sql(`select deadlocks from pg_stat_database where datname='app'`)); const d0 = dl();
    const r = await Promise.all(Array.from({ length: 60 }, (_, i) => (i % 2 ? A : B).ops(i % 4 < 2 ? g.gid : h.gid, [expense('me', 200, { me: 200 })]))); say(`${r.filter(refused).length} errors, ${dl() - d0} deadlocks`); assert.equal(r.filter(refused).length, 0); assert.equal(dl(), d0);
  });
});
