// Structure, money rules and consistency. Run after: bash tests/security/stack.sh up fresh   (then again with "existing")
import assert from 'node:assert/strict';
import { before, describe } from 'node:test';
import { computeShares, itemShares, ledger } from '../../src/utils/ledger';
import { diffGroup, stampVersions } from '../../src/utils/sync';
import { expense, id, makeGroup, makeUser, payment, refused, sql, why, type User } from '../security/helpers';
import { check as record, firstError, keep, kind, random, recalc, refusedText, Session, type Case } from './kit';

const FILE = 'integrity';
keep(FILE);
const check = (c: Case, fn: Parameters<typeof record>[2]) => record(`${FILE}.test.ts`, c, fn);
let A: User, B: User, C: User, D: User;
before(async () => { [A, B, C, D] = await Promise.all(['ia', 'ib', 'ic', 'id'].map((n) => makeUser(n))); });
const cab = async () => {
  const g = await makeGroup(A, [B, C]);
  const e = expense('me', 60000, { me: 30000, [g.m[1]]: 30000 }, { desc: 'Cab' });
  const r = await A.ops(g.gid, [e]);
  assert.ok(!refused(r), why(r));
  return { ...g, bm: g.m[1], cm: g.m[2], e };
};
const ok = (r: { status: number; body: any }) => assert.ok(!refused(r), why(r));
/** Tries a statement as the database owner and always undoes it. */
const attempt = async (q: string) => { const s = new Session(); await s.run('begin'); let out = await s.run(q); if (!refusedText(out)) out += await s.run('set constraints all immediate'); await s.run('rollback'); s.end(); return out; };

describe('Structure', () => {
  check({ id: 'DBS-01', area: 'Schema', severity: 'High', scenario: 'every table has a primary key', pre: 'Schema installed', op: 'Read pg_constraint', expected: 'No table without one' }, async (say) => {
    const r = sql(`select string_agg(c.relname, ', ') from pg_class c where c.relnamespace in ('public'::regnamespace, coalesce(to_regnamespace('app'), 'public'::regnamespace)) and c.relkind='r' and not exists (select 1 from pg_constraint k where k.conrelid=c.oid and k.contype='p')`);
    say(`without a primary key: ${r || 'none'}`); assert.equal(r, '');
  });
  check({ id: 'DBS-02', area: 'Schema', severity: 'High', scenario: 'money columns are whole numbers, never floating point', pre: 'Schema installed', op: 'Read information_schema', expected: 'integer or bigint only' }, async (say) => {
    const r = sql(`select string_agg(distinct data_type, ', ') from information_schema.columns where table_schema='public' and column_name in ('amount','was','became') and table_name in ('expenses','expense_shares','settlements','share_changes')`);
    say(r); assert.ok(r.split(', ').every((x) => ['integer', 'bigint'].includes(x)));
  });
  for (const [n, what, q] of [
    ['03', 'an expense of zero', `update expenses set amount = 0 where group_id='G'`],
    ['04', 'a negative share', `update expense_shares set amount = -1 where group_id='G'`],
    ['05', 'an unknown payment status', `update settlements set status = 'done' where group_id='G'`],
    ['06', 'a share for somebody outside the group', `insert into expense_shares(group_id, expense_id, member_id, amount) select 'G', id, 'ghost', 5 from expenses where group_id='G' limit 1`],
    ['07', 'a payment to yourself', `update settlements set to_member = from_member where group_id='G'`],
    ['08', 'removing a person who is part of an expense', `delete from members where group_id='G' and id='me'`],
    ['09', 'the same account twice in one group', `insert into members(group_id, id, name, uid) select 'G', 'twin', 'Twin', uid from members where group_id='G' and id='me'`],
    ['10', 'an expense without a description', `update expenses set description = '  ' where group_id='G'`],
    ['11', 'shares that no longer add up, written directly in SQL', `update expense_shares set amount = amount + 1 where group_id='G' and member_id='me'`],
    ['12', 'an expense total changed without its shares', `update expenses set amount = amount + 1 where group_id='G'`],
    ['13', 'a confirmed payment without a confirmation time', `update settlements set confirmed_at = null where group_id='G' and status='confirmed'`],
    ['14', 'changing the amount of a recorded payment', `update settlements set amount = amount - 1 where group_id='G'`],
    ['15', 'an expense recorded by somebody who is not in the group', `update expenses set added_by = 'ghost' where group_id='G'`],
  ] as const) {
    check({ id: `DBS-${n}`, area: 'Schema', severity: Number(n) >= 11 ? 'Medium' : 'High', scenario: `the database itself refuses ${what}`, pre: 'Group with one expense and one confirmed payment', op: q.replace(/G'/g, "…'").slice(0, 90), expected: 'Refused, also for direct SQL' }, async (say) => {
      const g = await cab(); const p = payment(g.bm, 'me', 10000);
      ok(await B.ops(g.gid, [p])); ok(await A.ops(g.gid, [{ ...p, status: 'confirmed' }]));
      const out = await attempt(q.replaceAll("'G'", `'${g.gid}'`));
      say(refusedText(out) ? firstError(out) : 'accepted'); assert.ok(refusedText(out), 'the database accepted it');
    });
  }
  check({ id: 'DBS-16', area: 'Schema', severity: 'Medium', scenario: 'a group cannot be created without anybody in it', pre: 'Signed-in user', op: 'create_group with no people', expected: 'Refused, nothing stored' }, async (say) => {
    const gid = id('grp'); const r = await A.rpc('create_group', { p_id: gid, p_name: 'Empty', p_members: [] });
    const n = sql(`select count(*) from groups where id='${gid}'`);
    say(`${why(r)}; ${n} groups stored`); assert.equal(n, '0');
  });
  check({ id: 'DBS-17', area: 'Schema', severity: 'Medium', scenario: 'deleting a creator’s login does not freeze the group for the others', pre: 'A created the group, B is in it, A’s login is deleted in the dashboard', op: 'delete from auth.users, then B adds an expense', expected: 'B takes over and can go on' }, async (say) => {
    const x = await makeUser(id('gone')); const g = await makeGroup(x, [B]);
    sql(`delete from auth.users where id='${x.id}'`);
    const r = await B.ops(g.gid, [expense(g.m[1], 200, { [g.m[1]]: 200 })]);
    say(`${why(r)}; owner is B: ${sql(`select owner='${B.id}' from groups where id='${g.gid}'`) || 'no owner'}; old name kept: ${sql(`select name from members where group_id='${g.gid}' and id='me'`)}`);
    ok(r); assert.equal(sql(`select owner from groups where id='${g.gid}'`), B.id);
    assert.equal(sql(`select name from members where group_id='${g.gid}' and id='me'`), 'Former member');
  });
  check({ id: 'DBS-18', area: 'Schema', severity: 'Low', scenario: 'no two indexes do the same job', pre: 'Schema installed', op: 'Compare indexes on the same columns', expected: 'None' }, async (say) => {
    const r = sql(`select string_agg(a.indexrelid::regclass || ' = ' || b.indexrelid::regclass, ', ') from pg_index a join pg_index b on a.indrelid=b.indrelid and a.indexrelid<b.indexrelid and a.indkey::text=b.indkey::text join pg_class c on c.oid=a.indrelid where c.relnamespace='public'::regnamespace`);
    say(r || 'none'); assert.equal(r, '');
  });
  check({ id: 'DBS-19', area: 'Schema', severity: 'Low', scenario: 'every link between tables has an index to follow it', pre: 'Schema installed', op: 'Compare foreign keys with index prefixes', expected: 'None missing' }, async (say) => {
    const r = sql(`select string_agg(k.conrelid::regclass || '.' || k.conname, ', ') from pg_constraint k where k.contype='f' and k.connamespace='public'::regnamespace and not exists (select 1 from pg_index i where i.indrelid=k.conrelid and (i.indkey::smallint[])[0] = k.conkey[1])`);
    say(r || 'none missing'); assert.equal(r, '');
  });
});

describe('Access', () => {
  check({ id: 'DBA-01', area: 'Security', severity: 'Critical', scenario: 'row rules are on for every table', pre: 'Schema installed', op: 'Read pg_class', expected: 'No table without them' }, async (say) => {
    const r = sql(`select string_agg(c.oid::regclass::text, ', ') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','app') and c.relkind='r' and not c.relrowsecurity`);
    say(`off for: ${r || 'none'}`); assert.equal(r, '');
  });
  check({ id: 'DBA-02', area: 'Security', severity: 'Critical', scenario: 'visitors have no right on any table or function', pre: 'Schema installed', op: 'has_table_privilege, has_function_privilege for anon', expected: 'None' }, async (say) => {
    const r = sql(`select string_agg(x, ', ') from (select c.relname x from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','v','m') and has_table_privilege('anon', c.oid, 'select,insert,update,delete') union all select p.proname from pg_proc p where p.pronamespace in (select oid from pg_namespace where nspname in ('public','app')) and has_function_privilege('anon', p.oid, 'execute')) q`);
    say(r || 'none'); assert.equal(r, '');
  });
  check({ id: 'DBA-03', area: 'Security', severity: 'High', scenario: 'every function that runs with owner rights has a fixed search path', pre: 'Schema installed', op: 'Read pg_proc', expected: 'No function without one' }, async (say) => {
    const r = sql(`select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app') and p.prosecdef and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')`);
    say(r || 'none missing'); assert.equal(r, '');
  });
  check({ id: 'DBA-04', area: 'Security', severity: 'High', scenario: 'no function builds SQL from what people type', pre: 'Schema installed', op: 'Search function bodies for EXECUTE', expected: 'None' }, async (say) => {
    const r = sql(`select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app') and p.prosrc ~* '\\mexecute\\M\\s+(format|''|v_|p_)'`);
    say(r || 'none'); assert.equal(r, '');
  });
  check({ id: 'DBA-05', area: 'Security', severity: 'High', scenario: 'SQL typed into names, notes and ids stays text', pre: 'Group with an expense', op: `change_group with '; drop table …`, expected: 'Stored as text or refused, all tables still there' }, async (say) => {
    const g = await cab(); const evil = `x'); drop table public.expenses; --`;
    const r1 = await A.ops(g.gid, [expense('me', 200, { me: 200 }, { desc: evil })]);
    const r2 = await A.ops(g.gid, [{ op: 'expense_del', id: evil }]);
    const r3 = await A.get(`expenses?group_id=eq.${encodeURIComponent(`${g.gid}' or '1'='1`)}`);
    say(`${r1.status}; ${r2.status}; ${r3.status} with ${r3.body.length} rows`);
    assert.equal(sql(`select to_regclass('public.expenses')`), 'expenses'); assert.equal(r3.body.length, 0);
  });
  check({ id: 'DBA-06', area: 'Security', severity: 'High', scenario: 'the inner functions and the money log cannot be reached by the app', pre: 'Signed-in member', op: 'Privileges of authenticated on the inner objects', expected: 'No right to use them' }, async (say) => {
    if (!sql(`select to_regclass('app.money_log')`)) { say('money log does not exist'); assert.fail('there is no money log'); }
    const r = sql(`select string_agg(p.proname, ', ') from pg_proc p where p.pronamespace='app'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute') and p.proname not in ('me','sees_expense','runs_expense','my_members','my_groups','my_run_expenses','my_expenses')`);
    const t = sql(`select has_table_privilege('authenticated','app.money_log','select,insert,update,delete')`);
    const web = await A.get('money_log');
    say(`functions: ${r || 'none'}; table right: ${t}; over the web: ${web.status}`);
    assert.equal(r, ''); assert.equal(t, 'f'); assert.equal(web.status, 404);
  });
  check({ id: 'DBA-07', area: 'Security', severity: 'Medium', scenario: 'the creator cannot lock themselves out, and nobody can skip the leaving rules', pre: 'B has a payment waiting', op: `change_group member inactive=true on yourself`, expected: 'Refused for both' }, async (say) => {
    const g = await cab(); ok(await B.ops(g.gid, [payment(g.bm, 'me', 30000)]));
    const r1 = await B.ops(g.gid, [{ op: 'member', id: g.bm, name: 'Friend 1', inactive: true }]);
    const r2 = await A.ops(g.gid, [{ op: 'member', id: 'me', name: 'A', inactive: true }]);
    say(`B: ${why(r1)}; A: ${why(r2)}`); assert.ok(refused(r1) && refused(r2));
  });
  check({ id: 'DBA-08', area: 'Security', severity: 'Low', scenario: 'the creator cannot rewrite the note on a payment between two other people', pre: 'B paid C in A’s group', op: 'change_group settlement with a new note, as A', expected: 'Refused' }, async (say) => {
    const g = await makeGroup(A, [B, C]); const [, bm, cm] = g.m;
    ok(await C.ops(g.gid, [expense(cm, 200, { [bm]: 100, [cm]: 100 })])); const p = payment(bm, cm, 100, 'claimed', { note: 'cash' });
    ok(await B.ops(g.gid, [p])); const r = await A.ops(g.gid, [{ ...p, note: 'changed by A' }]);
    say(`${why(r)}; note is ${sql(`select note from settlements where id='${p.id}'`)}`);
    assert.equal(sql(`select note from settlements where id='${p.id}'`), 'cash');
  });
});

describe('Money rules', () => {
  check({ id: 'DBF-01', area: 'Financial', severity: 'Critical', scenario: '10,000 random splits add up exactly', pre: 'The app’s own split code', op: 'computeShares and itemShares, 1 to 50 people', expected: 'Sum equals the total; equal parts differ by 1 paisa at most; same input, same result' }, async (say) => {
    const rnd = random(7);
    let spread = 0, bad = 0, done = 0;
    for (let i = 0; i < 10000; i++) {
      const total = 101 + rnd(i % 3 ? 100000 : 1000000000), n = 1 + rnd(50);
      const list = Array.from({ length: n }, (_, k) => ({ id: `p${k}`, on: true, val: String(1 + rnd(9)) }));
      const mode = (['equal', 'shares', 'percent', 'items'] as const)[i % 4];
      const run = () => mode === 'items'
        ? itemShares(total, list.map((p) => ({ name: p.id, price: `${1 + (total % 97)}.${10 + n}`, who: [p.id, 'p0'] })))
        : computeShares(total, mode, mode === 'percent' ? list.map((p, k) => ({ ...p, val: String(k ? Math.floor(10000 / n) / 100 : Math.round((100 - (n - 1) * (Math.floor(10000 / n) / 100)) * 100) / 100) })) : list);
      const r = run(); if (!r.shares) { bad++; continue; } done++;
      const v = Object.values(r.shares);
      if (v.reduce((a, b) => a + b, 0) !== total || v.some((x) => !Number.isInteger(x) || x <= 0) || JSON.stringify(run()) !== JSON.stringify(r)) bad++;
      if (mode === 'equal' && total >= n) spread = Math.max(spread, Math.max(...v) - Math.min(...v));
    }
    say(`${done} splits, ${bad} wrong, largest difference in an equal split ${spread} paisa`); assert.equal(bad, 0); assert.ok(spread <= 1);
  });
  for (const [n, name, total, parts] of [
    ['02', '₹100 between three people', 10000, [3334, 3333, 3333]], ['03', '₹1.01 between three people', 101, [34, 34, 33]],
    ['04', 'the largest amount, ₹1 crore', 1000000000, [333333334, 333333333, 333333333]], ['05', 'an uneven split', 10000, [5000, 3000, 2000]],
  ] as const) {
    check({ id: `DBF-${n}`, area: 'Financial', severity: 'High', scenario: `${name} is stored to the paisa`, pre: 'Group of three', op: 'change_group expense', expected: `${parts.join(' + ')} = ${total}` }, async (say) => {
      const g = await makeGroup(A, [B, C]); const s = Object.fromEntries(g.m.map((m, i) => [m, parts[i]]).filter((x) => x[1]));
      if (n !== '05') assert.deepEqual(computeShares(total, 'equal', g.m.map((m) => ({ id: m, on: true, val: '' }))).shares, s);
      ok(await A.ops(g.gid, [expense('me', total, s)]));
      const r = sql(`select string_agg(amount::text, ' + ' order by amount desc) || ' = ' || sum(amount) from expense_shares where group_id='${g.gid}'`);
      say(r); assert.equal(r, `${parts.filter(Boolean).join(' + ')} = ${total}`);
    });
  }
  check({ id: 'DBF-06', area: 'Financial', severity: 'Critical', scenario: '400 random changes by four people: four ways of adding up agree', pre: 'Two groups, four accounts', op: 'Random expenses, edits, cancellations, deletions, payments, confirmations, refusals and undos', expected: 'A hand-kept book, plain SQL, the database’s own sum and the app’s ledger give the same balance; every group nets to zero' }, async (say) => {
    const rnd = random(Number(process.env.SEED || 42));
    const us = [A, B, C, D]; let done = 0, no = 0, pairs = 0;
    for (const g of await Promise.all([makeGroup(A, [B, C, D]), makeGroup(B, [A, C, D])])) {
      const who = sql(`select string_agg(id || '=' || uid, ',') from members where group_id='${g.gid}'`).split(',').map((x) => x.split('='));
      const m = us.map((u) => who.find((x) => x[1] === u.id)![0]);
      const book = { e: new Map<string, any>(), s: new Map<string, any>() };
      const owes = (x: string, y: string) => {
        let t = 0;
        for (const e of book.e.values()) if (!e.cancelled) t += (e.paidBy === y ? e.shares[x] || 0 : 0) - (e.paidBy === x ? e.shares[y] || 0 : 0);
        for (const s of book.s.values()) if (s.status === 'confirmed') t += (s.from === y && s.to === x ? s.amount : 0) - (s.from === x && s.to === y ? s.amount : 0);
        return t;
      };
      for (let i = 0; i < 200; i++) {
        const w = rnd(4), x = rnd(10); let op: any, apply = () => {};
        const mine = [...book.e.values()].filter((e) => e.paidBy === m[w]);
        const split = (total: number) => computeShares(total, 'shares', m.map((k) => ({ id: k, on: rnd(4) > 0, val: String(1 + rnd(5)) }))).shares;
        if (x < 4) { const total = 101 + rnd(500000), s = split(total); if (!s) continue; op = expense(m[w], total, s, { mode: 'shares' }); apply = () => book.e.set(op.id, op); }
        else if (x === 4 && mine.length) { const e = mine[rnd(mine.length)], total = 101 + rnd(500000), s = split(total); if (!s || e.cancelled) continue; op = { ...e, amount: total, shares: s, ver: Number(sql(`select coalesce(edited_at,0) from expenses where group_id='${g.gid}' and id='${e.id}'`)) }; apply = () => { const { ver, ...rest } = op; book.e.set(e.id, rest); }; }
        else if (x === 5 && mine.length) { const e = mine[rnd(mine.length)]; op = { op: 'expense_del', id: e.id }; apply = () => book.e.delete(e.id); }
        else if (x < 8) { const o = (w + 1 + rnd(3)) % 4, open = owes(m[w], m[o]); if (open <= 0) continue; op = payment(m[w], m[o], 1 + rnd(open)); apply = () => book.s.set(op.id, op); }
        else { const l = [...book.s.values()].filter((s) => s.to === m[w] && s.status !== 'rejected'); if (!l.length) continue; const s = l[rnd(l.length)]; op = { ...s, status: s.status === 'confirmed' ? 'claimed' : rnd(4) ? 'confirmed' : 'rejected' }; apply = () => book.s.set(s.id, op); }
        const r = await us[w].ops(g.gid, [op]); if (refused(r)) { no++; continue; } done++; apply();
      }
      const plain = recalc(g.gid); const nets = m.map(() => 0);
      for (const [i, u] of us.entries()) {
        const app = ledger((await u.group(g.gid))!);
        for (const [j, o] of m.entries()) if (i !== j) {
          const want = owes(m[i], o), own = Number(sql(`select evenly_open_debt('${g.gid}','${m[i]}','${o}')`));
          assert.deepEqual([plain(m[i], o), own, app.net(m[i], o)], [want, want, want], `balance ${i} to ${j}`); nets[i] += want; pairs++;
        }
      }
      assert.equal(nets.reduce((a, b) => a + b, 0), 0);
    }
    say(`${done} changes kept, ${no} refused by the rules, ${pairs} balances compared, all equal, both groups net to 0`);
    assert.ok(done > 200);
  });
  check({ id: 'DBF-07', area: 'Financial', severity: 'High', scenario: 'removing an expense that was already paid for keeps the record', pre: 'B paid A for the cab and A confirmed', op: 'expense_del as A', expected: 'The expense stays as cancelled, the payment stays confirmed' }, async (say) => {
    const g = await cab(); const p = payment(g.bm, 'me', 30000); ok(await B.ops(g.gid, [p])); ok(await A.ops(g.gid, [{ ...p, status: 'confirmed' }]));
    ok(await A.ops(g.gid, [{ op: 'expense_del', id: g.e.id }]));
    const r = sql(`select coalesce((select case when cancelled then 'cancelled' else 'active' end from expenses where id='${g.e.id}'),'gone') || ', payment ' || (select status from settlements where id='${p.id}')`);
    say(r); assert.equal(r, 'cancelled, payment confirmed');
    ok(await A.ops(g.gid, [{ op: 'expense_del', id: g.e.id }]));
    assert.equal(sql(`select count(*) from expenses where id='${g.e.id}'`), '1');
  });
  check({ id: 'DBF-08', area: 'Financial', severity: 'Low', scenario: 'an expense nobody paid for can still be removed, and Undo brings it back', pre: 'Cab expense, no payment', op: 'expense_del, then the same expense again', expected: 'Removed, then restored once' }, async (say) => {
    const g = await cab(); ok(await A.ops(g.gid, [{ op: 'expense_del', id: g.e.id }])); const gone = sql(`select count(*) from expenses where id='${g.e.id}'`);
    ok(await A.ops(g.gid, [g.e])); say(`${gone} left, then ${sql(`select count(*) from expenses where id='${g.e.id}'`)}`);
    assert.equal(gone, '0'); assert.equal(await A.owes(g.gid, g.bm, 'me'), 30000);
  });
  check({ id: 'DBF-09', area: 'Financial', severity: 'Medium', scenario: 'Undo after removing a paid expense brings it back', pre: 'Expense with a confirmed payment, just removed', op: 'the same expense again, as the app’s Undo sends it', expected: 'Active again, balance 0' }, async (say) => {
    const g = await cab(); const p = payment(g.bm, 'me', 30000); ok(await B.ops(g.gid, [p])); ok(await A.ops(g.gid, [{ ...p, status: 'confirmed' }]));
    ok(await A.ops(g.gid, [{ op: 'expense_del', id: g.e.id }])); const r = await A.ops(g.gid, [g.e]);
    const left = await A.owes(g.gid, g.bm, 'me'); say(`${r.status}; balance ${left}; ${sql(`select cancelled, cancelled_at is null from expenses where id='${g.e.id}'`)}`);
    ok(r); assert.equal(left, 0); assert.equal(sql(`select cancelled, cancelled_at is null from expenses where id='${g.e.id}'`), 'f|t');
  });
  check({ id: 'DBF-10', area: 'Financial', severity: 'High', scenario: 'a payment that was confirmed always leaves a trace', pre: 'A confirmed B’s payment, then took it back; B withdrew it', op: 'settlement confirmed, claimed, then settlement_del', expected: 'Every step can still be read by the owner of the app' }, async (say) => {
    const g = await cab(); const p = payment(g.bm, 'me', 30000); ok(await B.ops(g.gid, [p])); ok(await A.ops(g.gid, [{ ...p, status: 'confirmed' }]));
    ok(await A.ops(g.gid, [{ ...p, status: 'claimed' }])); ok(await B.ops(g.gid, [{ op: 'settlement_del', id: p.id }]));
    const log = sql(`select to_regclass('app.money_log')`) ? sql(`select string_agg(action || ' ' || coalesce(new_status, old_status), ', ' order by id) from app.money_log where record_id='${p.id}'`) : '';
    say(log || 'no trace anywhere'); assert.equal(log, 'insert claimed, update confirmed, update claimed, delete claimed');
  });
  check({ id: 'DBF-11', area: 'Financial', severity: 'Medium', scenario: 'the money log cannot be rewritten', pre: 'Money log with rows', op: 'update and delete as the database owner role', expected: 'Refused' }, async (say) => {
    if (!sql(`select to_regclass('app.money_log')`)) { say('there is no money log'); assert.fail('there is no money log'); }
    const out = [await attempt('update app.money_log set new_amount = 1'), await attempt('delete from app.money_log')];
    say(out.map(firstError).join('; ')); assert.ok(out.every(refusedText));
  });
  check({ id: 'DBF-12', area: 'Financial', severity: 'Medium', scenario: 'partial and full settlement over several expenses between the same people', pre: 'A paid 600 and B paid 200, both split in two', op: 'B pays 50, then the rest', expected: 'Open 200, then 150, then 0; nothing more accepted' }, async (say) => {
    const g = await cab(); ok(await B.ops(g.gid, [expense(g.bm, 20000, { me: 10000, [g.bm]: 10000 })])); const seen = [await B.owes(g.gid, g.bm, 'me')];
    for (const v of [5000, 15000]) { const p = payment(g.bm, 'me', v); ok(await B.ops(g.gid, [p])); ok(await A.ops(g.gid, [{ ...p, status: 'confirmed' }])); seen.push(await A.owes(g.gid, g.bm, 'me')); }
    const r = await B.ops(g.gid, [payment(g.bm, 'me', 1)]); say(`${seen.join(', ')}; one paisa more: ${why(r)}`); assert.deepEqual(seen, [20000, 15000, 0]); assert.ok(refused(r));
  });
  check({ id: 'DBF-13', area: 'Financial', severity: 'Medium', scenario: 'the same two people in two groups keep separate balances', pre: 'Two groups with one debt each', op: 'Settle one group', expected: 'The other group is unchanged' }, async (say) => {
    const g = await cab(), h = await cab(); const p = payment(g.bm, 'me', 30000); ok(await B.ops(g.gid, [p])); ok(await A.ops(g.gid, [{ ...p, status: 'confirmed' }]));
    const r = [await B.owes(g.gid, g.bm, 'me'), await B.owes(h.gid, h.bm, 'me')]; say(r.join(' and ')); assert.deepEqual(r, [0, 30000]);
  });
  check({ id: 'DBF-14', area: 'Financial', severity: 'High', scenario: 'the owner’s health check is clean on good data and finds planted errors', pre: 'Data from the tests above', op: 'app.health_check(), then break rows with the checks switched off', expected: '0 problems, then each planted error is counted' }, async (say) => {
    if (!sql(`select to_regprocedure('app.health_check()')`)) { say('there is no health check'); assert.fail('there is no health check'); }
    const q = `select coalesce(string_agg(check_name || '=' || problems, ', ' order by check_name), 'clean') from app.health_check() where problems > 0`;
    const clean = sql(q); const g = await cab(); const s = new Session();
    await s.run('begin'); await s.run(`set local session_replication_role = replica`);
    await s.run(`update expense_shares set amount = amount + 5 where group_id='${g.gid}' and member_id='me'`);
    await s.run(`insert into settlements(group_id,id,from_member,to_member,amount,status,at,confirmed_at) values ('${g.gid}','bad','${g.bm}','ghost',5,'confirmed',1,1)`);
    const found = await s.run(q); await s.run('rollback'); s.end(); say(`before: ${clean}; planted: ${found}`);
    assert.equal(clean, 'clean'); assert.match(found, /expense_total_differs_from_shares=1/); assert.match(found, /orphan/);
  });
});

describe('Consistency between app and database', () => {
  check({ id: 'DBC-01', area: 'Consistency', severity: 'High', scenario: 'the same person can change an expense twice without reloading', pre: 'The app’s own change list and saved copy', op: 'Edit, save, edit again, save', expected: 'Both edits are kept' }, async (say) => {
    const g = await cab(); let saved = (await A.group(g.gid))!;
    const edit = async (amount: number) => {
      const next = structuredClone(saved); const e = next.expenses[0]; e.amount = amount; e.shares = { me: amount / 2, [g.bm]: amount / 2 }; e.editedAt = Date.now() + 5;
      const r = await A.ops(g.gid, diffGroup(saved, next)); if (!refused(r)) { saved = next; stampVersions(saved, r.body); } return r;
    };
    const r = [await edit(40000), await edit(50000)]; say(r.map(why).join('; ')); r.forEach(ok);
    assert.equal(sql(`select amount from expenses where id='${g.e.id}'`), '50000');
  });
  check({ id: 'DBC-02', area: 'Consistency', severity: 'Critical', scenario: 'a group with more than 1,000 expenses shows the right balance', pre: '1,300 expenses of ₹2, split in two', op: 'Load the group the way the app does', expected: '₹1,300 owed, the same as in the database' }, async (say) => {
    const { loadAll } = await import('./load'); const g = await makeGroup(A, [B]); const bm = g.m[1];
    for (let i = 0; i < 1300; i += 100) ok(await A.ops(g.gid, Array.from({ length: 100 }, () => expense('me', 200, { me: 100, [bm]: 100 }))));
    const shown = ledger((await (process.env.LABEL === 'before' ? A.group(g.gid) : loadAll(A, g.gid)))!).net(bm, 'me'), real = recalc(g.gid)(bm, 'me'); say(`shown ${shown / 100}, real ${real / 100}`); assert.equal(shown, real);
  });
  check({ id: 'DBC-03', area: 'Consistency', severity: 'Medium', scenario: 'an invitation: asked, accepted, and expired', pre: 'Group with an invite', op: 'request_join_group, answer_request, twice; then an expired link', expected: 'One membership; the second answer and the expired link are refused' }, async (say) => {
    const g = await makeGroup(A); ok(await D.rpc('request_join_group', { p_code: g.code, p_name: 'D' })); const q = sql(`select id from join_requests where group_id='${g.gid}'`);
    const r = await Promise.all([1, 2, 3].map(() => A.rpc('answer_request', { p_req_id: q, p_accept: true }))); sql(`update groups set invite_until=1 where id='${g.gid}'`);
    const late = await C.rpc('request_join_group', { p_code: g.code, p_name: 'C' });
    say(`${r.filter((x) => !refused(x)).length} of 3 answers kept, ${sql(`select count(*) from members where group_id='${g.gid}' and uid='${D.id}'`)} membership; expired: ${why(late)}`);
    assert.equal(sql(`select count(*) from members where group_id='${g.gid}' and uid='${D.id}'`), '1'); assert.ok(refused(late));
  });
  check({ id: 'DBC-04', area: 'Consistency', severity: 'Low', scenario: 'UPI ID and phone are the same in both places they are stored', pre: 'Older projects keep them on the person and on the contact row', op: 'Change them, then compare', expected: 'No difference' }, async (say) => {
    if (kind === 'new') return 'New projects store contact details only once';
    const g = await cab(); ok(await B.ops(g.gid, [{ op: 'member', id: g.bm, name: 'Friend 1', upi: 'bee@bank', phone: '9000000000' }]));
    const n = sql(`select count(*) from members m join member_contacts c on c.group_id=m.group_id and c.member_id=m.id where m.upi<>c.upi or m.phone<>c.phone`); say(`${n} differences`); assert.equal(n, '0');
  });
  check({ id: 'DBC-05', area: 'Consistency', severity: 'Medium', scenario: 'scheduled reminders and their completion', pre: 'A debt', op: 'none', expected: 'A reminder is sent at its time' }, async () => 'Evenly has no scheduled reminders: it only records that a reminder was opened or copied. That record is tested in REM-01 to REM-08 and DBX-11');
});
