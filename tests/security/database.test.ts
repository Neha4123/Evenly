// Attacks on the database rules, using real signed-in sessions for each test user.
// Run: bash tests/security/stack.sh up fresh && npx tsx --test tests/security/database.test.ts   (then the same with "existing")
import assert from 'node:assert/strict';
import { before, describe, it, type TestContext } from 'node:test';
import { expense, id, makeGroup, makeUser, payment, refused, signIn, signJwt, sql, User, visitor, why, type Reply } from './helpers';

let A: User, B: User, C: User, D: User, admin: User;
let trip: { gid: string; code: string; m: string[] };
let a = 'me', b = '', c = '';
const TABLES = ['groups', 'members', 'member_contacts', 'expenses', 'expense_shares', 'share_changes', 'settlements', 'reminders', 'notices', 'group_log', 'join_requests', 'private_docs', 'plus_answers', 'user_consents', 'notification_preferences', 'notification_events', 'error_reports', 'test_accounts'];
const no = (t: TestContext, r: Reply) => { t.diagnostic(`actual: ${why(r)}`); assert.ok(refused(r), `should be refused, got ${why(r)}`); };
const yes = (t: TestContext, r: Reply) => { t.diagnostic(`actual: ${r.status}`); assert.ok(!refused(r), `should work, got ${why(r)}`); };
const nothing = (t: TestContext, r: Reply) => { t.diagnostic(`actual: ${r.status}, ${Array.isArray(r.body) ? r.body.length + ' rows' : why(r)}`); assert.ok(refused(r) || (Array.isArray(r.body) && r.body.length === 0), `leaked: ${JSON.stringify(r.body).slice(0, 200)}`); };

before(async () => {
  [A, B, C, D] = await Promise.all(['a', 'b', 'c', 'd'].map((n) => makeUser(n)));
  admin = await makeUser('admin', { email: 'neha.r.connect@gmail.com' }).catch(() => signIn('neha.r.connect@gmail.com'));
  trip = await makeGroup(A, [B, C]);
  [a, b, c] = trip.m;
});

describe('Groups and invitations', () => {
  it('GRP-01 creator makes Weekend Trip and B and C join through requests', async (t) => {
    const g = await B.group(trip.gid);
    t.diagnostic(`actual: ${g?.name}, ${g?.members.length} members`);
    assert.equal(g?.members.length, 3);
  });
  it('GRP-02 empty group name is refused', async (t) => no(t, await A.rpc('create_group', { p_id: id('grp'), p_name: '   ', p_members: [{ id: 'me', name: 'A' }] })));
  it('GRP-03 over-long group name is refused', async (t) => no(t, await A.rpc('create_group', { p_id: id('grp'), p_name: 'x'.repeat(5000), p_members: [{ id: 'me', name: 'A' }] })));
  it('GRP-04 a group with 500 people is refused', async (t) => no(t, await A.rpc('create_group', { p_id: id('grp'), p_name: 'Big', p_members: Array.from({ length: 500 }, (_, i) => ({ id: `m${i}`, name: 'x' })) })));
  it('GRP-05 a very long group id is refused', async (t) => no(t, await A.rpc('create_group', { p_id: 'g'.repeat(5000), p_name: 'Long', p_members: [{ id: 'me', name: 'A' }] })));
  it('GRP-06 outsider sees nothing of the group in any table', async (t) => {
    const seen: string[] = [];
    for (const tb of TABLES.filter((x) => !['private_docs', 'plus_answers', 'user_consents', 'notification_preferences', 'notification_events', 'error_reports', 'test_accounts', 'groups'].includes(x))) {
      const r = await D.get(`${tb}?group_id=eq.${trip.gid}`);
      if (Array.isArray(r.body) && r.body.length) seen.push(tb);
    }
    const g = await D.get(`groups?id=eq.${trip.gid}`);
    if (Array.isArray(g.body) && g.body.length) seen.push('groups');
    t.diagnostic(`actual: tables with rows visible to D: ${seen.join(', ') || 'none'}`);
    assert.deepEqual(seen, []);
  });
  it('GRP-07 outsider cannot change the group', async (t) => no(t, await D.ops(trip.gid, [{ op: 'group', name: 'Hacked' }])));
  it('GRP-08 outsider cannot add people', async (t) => no(t, await D.ops(trip.gid, [{ op: 'member', id: id('m'), name: 'Mallory' }])));
  it('GRP-09 member who is not the creator cannot rename the group', async (t) => no(t, await B.ops(trip.gid, [{ op: 'group', name: 'Mine now' }])));
  it('GRP-10 member cannot delete the group', async (t) => no(t, await B.rpc('delete_group', { p_group_id: trip.gid })));
  it('GRP-11 member cannot remove another joined member', async (t) => no(t, await B.ops(trip.gid, [{ op: 'member_del', id: c }])));
  it('GRP-12 member cannot take over ownership by writing to the table', async (t) => no(t, await B.write('PATCH', `groups?id=eq.${trip.gid}`, { owner: B.id }).then((r) => (Array.isArray(r.body) && !r.body.length ? { status: 403, body: 'no rows changed' } : r))));
  it('GRP-13 member cannot manage the invite link', async (t) => no(t, await B.rpc('new_invite', { p_group_id: trip.gid })));
  it('GRP-14 asking to join does not give access before the creator says yes', async (t) => {
    const g = await makeGroup(A);
    yes(t, await D.rpc('request_join_group', { p_code: g.code, p_name: 'D' }));
    assert.equal(await D.group(g.gid), null);
    const again = await D.rpc('request_join_group', { p_code: g.code, p_name: 'D' });
    assert.ok(!refused(again));
    assert.equal(sql(`select count(*) from join_requests where group_id='${g.gid}'`), '1');
    const req = (await D.get(`join_requests?group_id=eq.${g.gid}`)).body[0].id;
    assert.ok(refused(await D.rpc('answer_request', { p_req_id: req, p_accept: true })), 'D let themselves in');
    assert.ok(!refused(await A.rpc('answer_request', { p_req_id: req, p_accept: false })));
    assert.equal(await D.group(g.gid), null);
  });
  it('GRP-15 nobody can join with only the code, skipping the creator', async (t) => {
    const g = await makeGroup(A);
    const r = await D.rpc('join_group', { p_code: g.code, p_member: null, p_name: 'D', p_upi: '', p_phone: '', p_avatar: null });
    const inside = await D.group(g.gid);
    t.diagnostic(`actual: ${why(r)}; D can read the group: ${Boolean(inside)}`);
    assert.equal(inside, null);
  });
  it('GRP-16 a blocked person cannot ask again', async (t) => {
    const g = await makeGroup(A);
    await D.rpc('request_join_group', { p_code: g.code, p_name: 'D' });
    const req = (await A.get(`join_requests?group_id=eq.${g.gid}`)).body[0].id;
    assert.ok(!refused(await A.rpc('block_request', { p_req_id: req })));
    no(t, await D.rpc('request_join_group', { p_code: g.code, p_name: 'D' }));
  });
  it('GRP-17 expired, paused, replaced and made-up invite codes do not work', async (t) => {
    const g = await makeGroup(A);
    sql(`update groups set invite_until = 1000 where id='${g.gid}'`);
    no(t, await D.rpc('request_join_group', { p_code: g.code, p_name: 'D' }));
    const fresh = await A.rpc('new_invite', { p_group_id: g.gid });
    assert.ok(!refused(fresh), why(fresh));
    assert.notEqual(fresh.body.code, g.code);
    assert.ok(refused(await D.rpc('request_join_group', { p_code: g.code, p_name: 'D' })), 'old code still works');
    await A.rpc('new_invite', { p_group_id: g.gid, p_enable: false, p_rotate: false });
    assert.ok(refused(await D.rpc('request_join_group', { p_code: fresh.body.code, p_name: 'D' })), 'paused code still works');
    assert.ok(refused(await D.rpc('request_join_group', { p_code: 'ABCD2345', p_name: 'D' })), 'made-up code works');
  });
  it('GRP-18 someone marked as having left can no longer read anything', async (t) => {
    const g = await makeGroup(A, [B]);
    await A.ops(g.gid, [expense('me', 60000, { me: 30000, [g.m[1]]: 30000 })]);
    assert.ok(!refused(await A.ops(g.gid, [{ op: 'member', id: g.m[1], name: 'Friend 1', inactive: true }])));
    const seen: string[] = [];
    for (const tb of ['members', 'expenses', 'expense_shares', 'settlements', 'member_contacts', 'group_log']) {
      const r = await B.get(`${tb}?group_id=eq.${g.gid}`);
      if (r.body.length) seen.push(tb);
    }
    t.diagnostic(`actual: tables still readable: ${seen.join(', ') || 'none'}`);
    assert.deepEqual(seen, []);
    assert.ok(refused(await B.ops(g.gid, [expense(g.m[1], 100, { me: 100 })])));
  });
  it('GRP-19 leaving is refused while a payment waits, then works and ends access', async (t) => {
    const g = await makeGroup(A, [B]);
    const m = g.m[1];
    await A.ops(g.gid, [expense('me', 60000, { me: 30000, [m]: 30000 })]);
    const p = payment(m, 'me', 30000);
    await B.ops(g.gid, [p]);
    no(t, await B.rpc('leave_group', { p_group_id: g.gid }));
    assert.ok(!refused(await A.ops(g.gid, [{ ...p, status: 'confirmed' }])));
    assert.ok(!refused(await B.rpc('leave_group', { p_group_id: g.gid })));
    assert.equal(await B.group(g.gid), null);
  });
  it('GRP-20 the creator can delete a group that has expenses and payments', async (t) => {
    const g = await makeGroup(A, [B]);
    const m = g.m[1];
    await A.ops(g.gid, [expense('me', 60000, { me: 30000, [m]: 30000 })]);
    await B.ops(g.gid, [payment(m, 'me', 10000)]);
    yes(t, await A.rpc('delete_group', { p_group_id: g.gid }));
    assert.equal(sql(`select count(*) from expenses where group_id='${g.gid}'`), '0');
  });
});

describe('Profiles and personal data', () => {
  it('PRO-01 private profile documents are only readable and writable by their owner', async (t) => {
    await A.write('POST', 'private_docs', { user_id: A.id, doc_id: 'profile', data: { name: 'A' } });
    nothing(t, await B.get(`private_docs?user_id=eq.${A.id}`));
    nothing(t, await B.write('PATCH', `private_docs?user_id=eq.${A.id}`, { data: { name: 'x' } }));
    assert.ok(refused(await B.write('POST', 'private_docs', { user_id: A.id, doc_id: 'evil', data: {} })));
  });
  it('PRO-02 another user\'s consent, preferences and answers are hidden', async (t) => {
    for (const tb of ['user_consents', 'notification_preferences', 'plus_answers', 'notification_events']) nothing(t, await B.get(`${tb}?user_id=eq.${A.id}`));
  });
  it('PRO-03 a member cannot change another joined member\'s name', async (t) => no(t, await B.ops(trip.gid, [{ op: 'member', id: c, name: 'Changed' }])));
  it('PRO-04 a member cannot change another joined member\'s UPI ID', async (t) => no(t, await B.ops(trip.gid, [{ op: 'member', id: c, name: 'Friend 2', upi: 'thief@bank' }])));
  it('PRO-05 the group creator cannot swap a joined member\'s UPI ID', async (t) => {
    const g = await makeGroup(A, [B]);
    await B.ops(g.gid, [{ op: 'member', id: g.m[1], name: 'Friend 1', upi: 'realb@bank' }]);
    const r = await A.ops(g.gid, [{ op: 'member', id: g.m[1], name: 'Friend 1', upi: 'thief@bank' }]);
    const upi = (await B.group(g.gid))?.members.find((x) => x.id === g.m[1])?.upi;
    t.diagnostic(`actual: ${why(r)}; stored UPI is now ${upi}`);
    assert.equal(upi, 'realb@bank');
  });
  it('PRO-06 a member cannot swap a UPI ID somebody else typed for a friend without an account', async (t) => {
    const g = await makeGroup(A, [B]);
    const p = id('m');
    await A.ops(g.gid, [{ op: 'member', id: p, name: 'Ravi', upi: 'ravi@bank' }]);
    const r = await B.ops(g.gid, [{ op: 'member', id: p, name: 'Ravi', upi: 'thief@bank' }]);
    const upi = (await A.group(g.gid))?.members.find((x) => x.id === p)?.upi;
    t.diagnostic(`actual: ${why(r)}; stored UPI is now ${upi}`);
    assert.equal(upi, 'ravi@bank');
  });
  it('PRO-07 people can still set their own UPI ID, and the creator can still mark someone as left', async (t) => {
    const g = await makeGroup(A, [B]);
    yes(t, await B.ops(g.gid, [{ op: 'member', id: g.m[1], name: 'Bea', upi: 'bea@bank', phone: '9876543210', avatar: { k: 3 } }]));
    yes(t, await A.ops(g.gid, [{ op: 'member', id: g.m[1], name: 'Bea', avatar: { k: 3 }, inactive: true }]));
    yes(t, await A.ops(g.gid, [{ op: 'member', id: g.m[1], name: 'Bea', avatar: { k: 3 }, inactive: false }]));
  });
  it('PRO-14 the creator can add a missing phone number of a joined member, but not replace it', async (t) => {
    const g = await makeGroup(A, [B]);
    const m = { op: 'member', id: g.m[1], name: 'Friend 1' };
    yes(t, await A.ops(g.gid, [{ ...m, phone: '9876543210' }]));
    no(t, await A.ops(g.gid, [{ ...m, phone: '9999999999' }]));
    no(t, await A.ops(g.gid, [{ ...m, name: 'Renamed' }]));
  });
  it('PRO-08 a normal user cannot become admin', async (t) => {
    assert.equal((await B.rpc('is_admin')).body, false);
    for (const [tb, row] of [['app_admins', { user_id: B.id, email: B.email }], ['admin_allowlist', { email: B.email }], ['test_accounts', { user_id: B.id }]] as const) no(t, await B.write('POST', tb, row));
    const { auth } = await import('./helpers');
    await auth('/user', { data: { role: 'admin', is_admin: true, email: 'neha.r.connect@gmail.com' } }, B.token, 'PUT');
    assert.equal((await (await signIn(B.email)).rpc('is_admin')).body, false);
  });
  it('PRO-09 admin figures are for the admin only', async (t) => {
    for (const f of ['scoreboard_totals', 'admin_notification_overview']) {
      no(t, await B.rpc(f));
      assert.ok(refused(await visitor.rpc(f)));
      const r = await admin.rpc(f);
      assert.ok(!refused(r), `${f}: ${why(r)}`);
      assert.ok(!/@/.test(JSON.stringify(r.body)), 'contains an address');
    }
  });
  it('PRO-10 even the admin cannot read other people\'s groups', async (t) => nothing(t, await admin.get(`expenses?group_id=eq.${trip.gid}`)));
  it('PRO-11 a UPI ID that is really a script is refused', async (t) => no(t, await B.ops(trip.gid, [{ op: 'member', id: b, name: 'Friend 1', upi: '<script>alert(1)</script>@x' }])));
  it('PRO-12 a user cannot fill the database through their own documents', async (t) => no(t, await D.write('POST', 'private_docs', { user_id: D.id, doc_id: 'big', data: { x: Array.from({ length: 60000 }, () => Math.random().toString(36)) } })));
  it('PRO-13 a user cannot flood error reports', async (t) => {
    let last: Reply = { status: 0, body: null };
    for (let i = 0; i < 40 && !refused(last); i++) last = await D.send('error_reports', Array.from({ length: 5 }, () => ({ user_id: D.id, context: 'x', message: 'x' })));
    const rows = Number(sql(`select count(*) from error_reports where user_id='${D.id}'`));
    t.diagnostic(`actual: ${rows} rows stored from 200 tries, last answer ${why(last)}`);
    assert.ok(rows > 0 && rows <= 50);
  });
});

describe('Expenses', () => {
  let g: { gid: string; code: string; m: string[] };
  before(async () => { g = await makeGroup(A, [B, C]); });
  const third = (v: number) => ({ me: v, [g.m[1]]: v, [g.m[2]]: v });
  it('EXP-01 Dinner of 1,200 paid by B is 400 each', async (t) => {
    yes(t, await A.ops(g.gid, [expense(g.m[1], 120000, third(40000))]));
    assert.equal(await A.owes(g.gid, 'me', g.m[1]), 40000);
    assert.equal(await C.owes(g.gid, g.m[2], g.m[1]), 40000);
    assert.equal(await B.owes(g.gid, 'me', g.m[1]), 40000);
  });
  const bad: Array<[string, string, () => Record<string, unknown>]> = [
    ['EXP-02', 'zero amount', () => expense('me', 0, {})],
    ['EXP-03', 'negative amount', () => expense('me', -300, { me: -300 })],
    ['EXP-04', 'text amount', () => expense('me', 'lots' as never, third(1))],
    ['EXP-05', 'fraction of a paisa', () => expense('me', 100.5, { me: 100.5 })],
    ['EXP-06', 'more paise than can be stored exactly', () => expense('me', 2 ** 53, { me: 2 ** 53 })],
    ['EXP-07', 'shares that do not add up', () => expense('me', 90000, third(20000))],
    ['EXP-08', 'one negative share that balances the sum', () => expense('me', 30000, { me: 60000, [g.m[1]]: -30000 })],
    ['EXP-09', 'empty description', () => expense('me', 300, third(100), { desc: '  ' })],
    ['EXP-10', 'share for someone outside the group', () => expense('me', 300, { stranger: 300 })],
    ['EXP-11', 'payer outside the group', () => expense('stranger', 300, third(100))],
    ['EXP-12', 'a date that does not exist', () => expense('me', 300, third(100), { date: '2026-13-45' })],
    ['EXP-13', 'unknown split type', () => expense('me', 300, third(100), { mode: 'magic' })],
  ];
  for (const [tid, what, make] of bad) it(`${tid} refused: ${what}`, async (t) => no(t, await A.ops(g.gid, [make()])));
  it('EXP-14 outsider cannot add, read, edit or delete an expense', async (t) => {
    const e = expense('me', 300, third(100));
    await A.ops(g.gid, [e]);
    no(t, await D.ops(g.gid, [expense('me', 300, third(100))]));
    no(t, await D.ops(g.gid, [{ ...e, amount: 600 }]));
    no(t, await D.ops(g.gid, [{ op: 'expense_del', id: e.id }]));
    nothing(t, await D.get(`expenses?id=eq.${e.id}`));
  });
  it('EXP-15 a member who neither added nor paid cannot edit or delete it', async (t) => {
    const e = expense('me', 300, third(100));
    await A.ops(g.gid, [e]);
    no(t, await C.ops(g.gid, [{ ...e, amount: 600, shares: third(200) }]));
    no(t, await C.ops(g.gid, [{ op: 'expense_del', id: e.id }]));
    const adder = expense('me', 300, third(100));
    await C.ops(g.gid, [adder]);
    assert.equal(sql(`select added_by from expenses where id='${adder.id}'`), g.m[2], 'added_by is taken from the session');
  });
  it('EXP-16 rows cannot be written past the checks', async (t) => {
    const before = sql(`select md5(string_agg(s::text, '' order by s::text)) from expense_shares s where group_id='${g.gid}'`);
    for (const [m, p, body] of [
      ['POST', 'expenses', { group_id: g.gid, id: 'x', description: 'x', amount: 1, paid_by: 'me', added_by: 'me', mode: 'equal', expense_date: '2026-01-01', at: 1 }],
      ['PATCH', `expense_shares?group_id=eq.${g.gid}`, { amount: 1 }], ['DELETE', `expense_shares?group_id=eq.${g.gid}`, undefined],
      ['PATCH', `expenses?group_id=eq.${g.gid}`, { amount: 1 }], ['DELETE', `expenses?group_id=eq.${g.gid}`, undefined],
    ] as const) nothing(t, await B.write(m, p, body));
    assert.equal(sql(`select md5(string_agg(s::text, '' order by s::text)) from expense_shares s where group_id='${g.gid}'`), before);
  });
  it('EXP-17 sending the same expense twice counts once', async (t) => {
    const e = expense(g.m[1], 90000, third(30000));
    const was = await A.owes(g.gid, 'me', g.m[1]);
    await Promise.all([A.ops(g.gid, [e]), A.ops(g.gid, [e]), A.ops(g.gid, [e])]);
    const is = await A.owes(g.gid, 'me', g.m[1]);
    t.diagnostic(`actual: balance grew by ${(is - was) / 100}`);
    assert.equal(is - was, 30000);
  });
  it('EXP-18 editing an outdated copy is refused', async (t) => {
    const e = expense('me', 300, third(100));
    await A.ops(g.gid, [e]);
    assert.ok(!refused(await A.ops(g.gid, [{ ...e, amount: 600, shares: third(200), ver: 0 }])));
    no(t, await A.ops(g.gid, [{ ...e, amount: 900, shares: third(300), ver: 0 }]));
  });
  it('EXP-19 one bad change in a list undoes the whole list', async (t) => {
    const e = expense('me', 300, third(100));
    no(t, await A.ops(g.gid, [e, expense('me', -1, {})]));
    assert.equal(sql(`select count(*) from expenses where id='${e.id}'`), '0');
  });
  it('EXP-20 someone who left cannot be put on a new expense', async (t) => {
    const h = await makeGroup(A, [B, C]);
    await A.ops(h.gid, [{ op: 'member', id: h.m[2], name: 'Friend 2', inactive: true }]);
    no(t, await A.ops(h.gid, [expense('me', 200, { me: 100, [h.m[2]]: 100 })]));
    no(t, await A.ops(h.gid, [expense(h.m[2], 200, { me: 200 })]));
  });
  it('EXP-21 an old expense with someone who left can still be corrected', async (t) => {
    const h = await makeGroup(A, [B]);
    const e = expense('me', 200, { me: 100, [h.m[1]]: 100 });
    await A.ops(h.gid, [e]);
    await A.ops(h.gid, [{ op: 'member', id: h.m[1], name: 'Friend 1', inactive: true }]);
    yes(t, await A.ops(h.gid, [{ ...e, amount: 300, shares: { me: 100, [h.m[1]]: 200 }, ver: 0 }]));
  });
  const count = (eid: string) => sql(`select count(*) from expenses where id='${eid}'`);
  it('EXP-23 each bad bill amount is refused with its own message, for new bills and for edits', async (t) => {
    const saved = expense('me', 300, third(100));
    await A.ops(g.gid, [saved]);
    const small = 'Enter a bill amount greater than ₹1.', invalid = 'Enter a valid bill amount.';
    const cases: Array<[unknown, string]> = [
      [100, small], [99, small], [1, small], [0, small], [-1, small], [-500, small], [null, 'Enter a bill amount.'], [undefined, 'Enter a bill amount.'],
      [100.5, invalid], [150.25, invalid], ['300', invalid], ['', invalid], ['1e5', invalid], ['NaN', invalid], [true, invalid], [[300], invalid], [2 ** 53, invalid], [1e30, invalid],
    ];
    for (const [amount, message] of cases) {
      const shares = typeof amount === 'number' ? { me: amount } : { me: 300 };
      const e = { ...expense('me', 1, shares), amount };
      for (const op of [e, { ...e, id: saved.id, ver: 0 }]) {
        const r = await A.ops(g.gid, [op]);
        assert.equal(r.body?.message, message, `${JSON.stringify(amount)}: ${why(r)}`);
      }
      assert.equal(count(e.id), '0');
    }
    assert.equal(sql(`select amount from expenses where id='${saved.id}'`), '300');
    t.diagnostic(`actual: ${cases.length} amounts refused, twice each`);
  });
  it('EXP-24 ₹1.01 is accepted, with parts under ₹1', async (t) => {
    const e = expense('me', 101, { me: 51, [g.m[1]]: 50 });
    yes(t, await A.ops(g.gid, [e]));
    assert.equal(count(e.id), '1');
  });
  it('EXP-25 very large bills are saved, edited, paid, confirmed and cancelled to the exact paisa', async (t) => {
    for (const total of [100000000100, Number.MAX_SAFE_INTEGER]) {
      const h = await makeGroup(A, [B]); const m = h.m[1];
      const half = Math.floor(total / 2);
      const e = expense('me', 30000000000, { me: 15000000000, [m]: 15000000000 });
      yes(t, await A.ops(h.gid, [e]));
      yes(t, await A.ops(h.gid, [{ ...e, amount: total, shares: { me: total - half, [m]: half }, ver: 0 }]));
      assert.equal(await B.owes(h.gid, m, 'me'), half);
      const p = payment(m, 'me', half);
      yes(t, await B.ops(h.gid, [p]));
      yes(t, await A.ops(h.gid, [{ ...p, status: 'confirmed' }]));
      assert.equal(await A.owes(h.gid, m, 'me'), 0);
      const now = (await A.group(h.gid))!.expenses[0];
      assert.equal(now.amount, total);
      yes(t, await A.ops(h.gid, [{ ...e, amount: total, shares: { me: total - half, [m]: half }, cancelled: true, ver: now.editedAt }]));
    }
  });
  it('EXP-26 an older bill of ₹1 or less can still be cancelled, or corrected to more than ₹1, but not to another small amount', async (t) => {
    const old = [expense('me', 300, { me: 300 }), expense('me', 300, { me: 300 })];
    await A.ops(g.gid, old);
    sql(`alter table expenses disable trigger evenly_bill_minimum; begin; update expense_shares set amount=50 where expense_id in ('${old[0].id}','${old[1].id}'); update expenses set amount=50 where id in ('${old[0].id}','${old[1].id}'); commit; alter table expenses enable trigger evenly_bill_minimum`);
    yes(t, await A.ops(g.gid, [{ ...old[0], amount: 50, shares: { me: 50 }, cancelled: true, ver: 0 }]));
    no(t, await A.ops(g.gid, [{ ...old[1], amount: 60, shares: { me: 60 }, ver: 0 }]));
    yes(t, await A.ops(g.gid, [{ ...old[1], amount: 200, shares: { me: 200 }, ver: 0 }]));
  });
  it('EXP-27 the table itself refuses a small or oversized bill, also for the database owner', (t) => {
    for (const v of ['100', '0', '-5', '9007199254740992']) {
      assert.throws(() => sql(`insert into expenses (group_id, id, description, amount, paid_by, added_by, mode, expense_date, at) values ('${g.gid}', 'direct${v}', 'x', ${v}, 'me', 'me', 'equal', '2026-01-01', 1)`), v);
    }
    t.diagnostic('actual: all refused');
  });
  it('EXP-22 a script in the description is stored as plain text', async (t) => {
    const e = expense('me', 300, third(100), { desc: '<img src=x onerror=alert(1)>' });
    yes(t, await A.ops(g.gid, [e]));
    assert.equal(sql(`select description from expenses where id='${e.id}'`), '<img src=x onerror=alert(1)>');
  });
});

describe('Settlements', () => {
  // Cab of 600 paid by A, split with B: B owes A 300.
  const cab = async () => {
    const g = await makeGroup(A, [B, C]);
    const e = expense('me', 60000, { me: 30000, [g.m[1]]: 30000 }, { desc: 'Cab' });
    const r = await A.ops(g.gid, [e]);
    assert.ok(!refused(r), why(r));
    return { ...g, bm: g.m[1], cm: g.m[2], e };
  };
  it('SET-01 B owes A 300, marks it paid, A confirms once, balance is zero for both', async (t) => {
    const g = await cab();
    assert.equal(await B.owes(g.gid, g.bm, 'me'), 30000);
    const p = payment(g.bm, 'me', 30000);
    yes(t, await B.ops(g.gid, [p]));
    assert.equal(await A.owes(g.gid, g.bm, 'me'), 30000, 'waiting does not change the balance');
    yes(t, await A.ops(g.gid, [{ ...p, status: 'confirmed' }]));
    assert.equal(await A.owes(g.gid, g.bm, 'me'), 0);
    assert.equal(await B.owes(g.gid, g.bm, 'me'), 0);
  });
  it('TST-01 records are marked as simulated and nobody can save or turn one into a real one', async (t) => {
    const g = await cab();
    yes(t, await A.ops(g.gid, [{ ...expense('me', 20000, { me: 10000, [g.bm]: 10000 }), simulated: false }]));
    yes(t, await B.ops(g.gid, [{ ...payment(g.bm, 'me', 30000), simulated: false }]));
    await A.write('PATCH', `settlements?group_id=eq.${g.gid}`, { simulated: false });
    sql(`update expenses set simulated=false where group_id='${g.gid}'`);
    assert.equal(sql(`select bool_and(simulated) from (select simulated from expenses where group_id='${g.gid}' union all select simulated from settlements where group_id='${g.gid}') x`), 't');
  });
  it('SET-02 part payment leaves the rest open', async (t) => {
    const g = await cab();
    const p = payment(g.bm, 'me', 10000);
    yes(t, await B.ops(g.gid, [p]));
    await A.ops(g.gid, [{ ...p, status: 'confirmed' }]);
    assert.equal(await B.owes(g.gid, g.bm, 'me'), 20000);
  });
  it('SET-03 payer, other member and outsider cannot confirm', async (t) => {
    const g = await cab();
    const p = payment(g.bm, 'me', 30000);
    await B.ops(g.gid, [p]);
    for (const u of [B, C, D]) no(t, await u.ops(g.gid, [{ ...p, status: 'confirmed' }]));
    assert.equal(await A.owes(g.gid, g.bm, 'me'), 30000);
  });
  it('SET-04 payer cannot create an already confirmed payment', async (t) => {
    const g = await cab();
    no(t, await B.ops(g.gid, [payment(g.bm, 'me', 30000, 'confirmed')]));
    no(t, await C.ops(g.gid, [payment(g.bm, 'me', 30000, 'confirmed')]));
  });
  it('SET-05 nobody can mark a payment as somebody else', async (t) => {
    const g = await cab();
    no(t, await C.ops(g.gid, [payment(g.bm, 'me', 30000)]));
  });
  it('SET-06 confirming twice, also at the same moment, counts once', async (t) => {
    const g = await cab();
    const p = payment(g.bm, 'me', 30000);
    await B.ops(g.gid, [p]);
    await Promise.all(Array.from({ length: 6 }, () => A.ops(g.gid, [{ ...p, status: 'confirmed' }])));
    await A.ops(g.gid, [{ ...p, status: 'confirmed' }]);
    const left = await A.owes(g.gid, g.bm, 'me');
    t.diagnostic(`actual: open balance after 7 confirmations: ${left / 100}`);
    assert.equal(left, 0);
  });
  it('SET-07 zero, negative and text amounts are refused', async (t) => {
    const g = await cab();
    for (const v of [0, -500, 'all', 1.5]) no(t, await B.ops(g.gid, [payment(g.bm, 'me', v as number)]));
  });
  it('SET-08 paying more than is owed is refused', async (t) => {
    const g = await cab();
    no(t, await B.ops(g.gid, [payment(g.bm, 'me', 500000)]));
    no(t, await A.ops(g.gid, [payment(g.bm, 'me', 500000, 'confirmed')]));
  });
  it('SET-09 six payments of the full amount sent together are kept once', async (t) => {
    const g = await cab();
    await Promise.all(Array.from({ length: 6 }, () => B.ops(g.gid, [payment(g.bm, 'me', 30000)])));
    const rows = sql(`select count(*) from settlements where group_id='${g.gid}'`);
    t.diagnostic(`actual: ${rows} payments of 300 recorded for one debt of 300`);
    assert.equal(rows, '1');
  });
  it('SET-10 a debt cannot be marked paid and also recorded as received', async (t) => {
    const g = await cab();
    const p = payment(g.bm, 'me', 30000);
    await B.ops(g.gid, [p]);
    await A.ops(g.gid, [payment(g.bm, 'me', 30000, 'confirmed')]);
    await A.ops(g.gid, [{ ...p, status: 'confirmed' }]);
    const left = await A.owes(g.gid, g.bm, 'me');
    t.diagnostic(`actual: open balance ${left / 100}`);
    assert.equal(left, 0);
  });
  it('SET-11 the amount, payer and receiver of a payment cannot be changed while confirming', async (t) => {
    const g = await cab();
    const p = payment(g.bm, 'me', 10000);
    await B.ops(g.gid, [p]);
    await A.ops(g.gid, [{ ...p, status: 'confirmed', amount: 30000, from: g.cm }]);
    const row = sql(`select from_member='${g.bm}', amount from settlements where id='${p.id}'`);
    t.diagnostic(`actual: stored amount ${row}`);
    assert.equal(row, 't|10000');
  });
  it('SET-12 a payment id from one group cannot be confirmed through another group', async (t) => {
    const g = await cab(); const h = await cab();
    const p = payment(g.bm, 'me', 30000);
    await B.ops(g.gid, [p]);
    await A.ops(h.gid, [{ ...p, from: h.bm, status: 'confirmed' }]);
    assert.equal(sql(`select status from settlements where group_id='${g.gid}' and id='${p.id}'`), 'claimed');
    t.diagnostic('actual: still waiting in its own group');
  });
  it('SET-13 confirmed payments cannot be deleted, and claims only by the payer or creator', async (t) => {
    const g = await cab();
    const p = payment(g.bm, 'me', 30000);
    await B.ops(g.gid, [p]);
    no(t, await C.ops(g.gid, [{ op: 'settlement_del', id: p.id }]));
    await A.ops(g.gid, [{ ...p, status: 'confirmed' }]);
    no(t, await B.ops(g.gid, [{ op: 'settlement_del', id: p.id }]));
    for (const u of [A, B]) nothing(t, await u.write('DELETE', `settlements?id=eq.${p.id}`));
  });
  it('SET-14 receiver can say not received, payer can then mark it again', async (t) => {
    const g = await cab();
    const p = payment(g.bm, 'me', 30000);
    await B.ops(g.gid, [p]);
    yes(t, await A.ops(g.gid, [{ ...p, status: 'rejected', note: 'Not yet' }]));
    yes(t, await B.ops(g.gid, [payment(g.bm, 'me', 30000)]));
  });
  it('SET-15 a confirmation can be taken back within the hour, not after', async (t) => {
    const g = await cab();
    const p = payment(g.bm, 'me', 30000);
    await B.ops(g.gid, [p]);
    await A.ops(g.gid, [{ ...p, status: 'confirmed' }]);
    yes(t, await A.ops(g.gid, [{ ...p, status: 'claimed' }]));
    await A.ops(g.gid, [{ ...p, status: 'confirmed' }]);
    sql(`update settlements set confirmed_at = confirmed_at - 7200000 where id='${p.id}'`);
    no(t, await A.ops(g.gid, [{ ...p, status: 'claimed' }]));
  });
  it('SET-16 a claim is confirmable after the expense was reduced', async (t) => {
    const g = await cab();
    const p = payment(g.bm, 'me', 30000);
    await B.ops(g.gid, [p]);
    await A.ops(g.gid, [{ ...g.e, amount: 20000, shares: { me: 10000, [g.bm]: 10000 }, ver: 0 }]);
    yes(t, await A.ops(g.gid, [{ ...p, status: 'confirmed' }]));
    assert.equal(await A.owes(g.gid, 'me', g.bm), 20000);
  });
});

describe('Reminders', () => {
  const cab = async () => {
    const g = await makeGroup(A, [B, C]);
    await A.ops(g.gid, [expense('me', 60000, { me: 30000, [g.m[1]]: 30000 })]);
    return { ...g, bm: g.m[1], cm: g.m[2] };
  };
  const rem = (to: string) => ({ op: 'reminder', id: id('rem'), to, tone: 'friendly', via: 'wa', at: Date.now() });
  const count = (gid: string) => sql(`select count(*) from reminders where group_id='${gid}'`);
  it('REM-01 the person who is owed can log a reminder', async (t) => { const g = await cab(); yes(t, await A.ops(g.gid, [rem(g.bm)])); assert.equal(count(g.gid), '1'); });
  it('REM-02 outsider cannot', async (t) => { const g = await cab(); no(t, await D.ops(g.gid, [rem(g.bm)])); });
  it('REM-03 a member who is owed nothing by that person cannot', async (t) => { const g = await cab(); no(t, await C.ops(g.gid, [rem(g.bm)])); });
  it('REM-04 cannot remind someone outside the group', async (t) => { const g = await cab(); no(t, await A.ops(g.gid, [rem('stranger')])); });
  it('REM-05 cannot remind after the debt is settled', async (t) => {
    const g = await cab();
    await A.ops(g.gid, [payment(g.bm, 'me', 30000, 'confirmed')]);
    no(t, await A.ops(g.gid, [rem(g.bm)]));
  });
  it('REM-06 ten reminders in a row are kept as one', async (t) => {
    const g = await cab();
    for (let i = 0; i < 10; i++) await A.ops(g.gid, [rem(g.bm)]);
    t.diagnostic(`actual: ${count(g.gid)} stored`);
    assert.equal(count(g.gid), '1');
  });
  it('REM-07 a second reminder the same day and a fourth in a week are refused', async (t) => {
    const g = await cab();
    const age = (h: number) => sql(`update reminders set at = at - ${h * 3600000}::bigint where group_id='${g.gid}'`);
    await A.ops(g.gid, [rem(g.bm)]); age(2);
    no(t, await A.ops(g.gid, [rem(g.bm)])); age(24);
    yes(t, await A.ops(g.gid, [rem(g.bm)])); age(25);
    yes(t, await A.ops(g.gid, [rem(g.bm)])); age(25);
    no(t, await A.ops(g.gid, [rem(g.bm)]));
  });
  it('REM-08 a failed reminder leaves the money untouched', async (t) => {
    const g = await cab();
    await A.ops(g.gid, [rem('stranger')]);
    const left = await A.owes(g.gid, g.bm, 'me');
    t.diagnostic(`actual: still ${left / 100}`);
    assert.equal(left, 30000);
  });
});

describe('Consent and erasing an account', () => {
  it('CON-01 without agreeing to the terms and 18+, groups cannot be made or joined', async (t) => {
    const E = await makeUser('noconsent', { consent: false });
    const mk = await E.rpc('create_group', { p_id: id('grp'), p_name: 'x', p_members: [{ id: 'me', name: 'E' }] });
    const jn = await E.rpc('request_join_group', { p_code: trip.code, p_name: 'E' });
    t.diagnostic(`actual: create ${why(mk)}; join ${why(jn)}`);
    assert.ok(refused(mk) && refused(jn));
  });
  it('CON-02 saying no to the age question is not stored as consent', async (t) => {
    const E = await makeUser('underage', { consent: false });
    no(t, await E.rpc('record_user_consent', { p_terms_version: 'v1.0', p_privacy_version: 'v1.0', p_age_confirmed: false }));
  });
  it('CON-03 a consent record cannot be backdated, changed or removed by the user', async (t) => {
    no(t, await B.write('POST', 'user_consents', { user_id: B.id, terms_version: 'v0.1', privacy_version: 'v0.1', age_confirmed: true, consent_status: 'accepted', accepted_at: '2020-01-01' }));
    nothing(t, await B.write('PATCH', `user_consents?user_id=eq.${B.id}`, { accepted_at: '2020-01-01' }));
    nothing(t, await B.write('DELETE', `user_consents?user_id=eq.${B.id}`));
  });
  it('CON-04 made-up policy versions are refused', async (t) => no(t, await B.rpc('record_user_consent', { p_terms_version: 'whatever', p_privacy_version: 'whatever', p_age_confirmed: true })));
  it('ERA-01 erasing an account works and removes name, UPI and phone everywhere, also from the change log', async (t) => {
    const E = await makeUser('leaver');
    const g = await makeGroup(A, [E]);
    await E.ops(g.gid, [{ op: 'member', id: g.m[1], name: 'Secret Name', upi: 'secret@bank', phone: '9876500000' }]);
    await A.ops(g.gid, [expense('me', 200, { me: 100, [g.m[1]]: 100 })]);
    yes(t, await E.rpc('erase_me'));
    const left = JSON.stringify(await A.group(g.gid));
    t.diagnostic(`actual: traces left for the group: ${['Secret Name', 'secret@bank', '9876500000'].filter((x) => left.includes(x)).join(', ') || 'none'}`);
    assert.ok(!/Secret Name|secret@bank|9876500000/.test(left));
    assert.equal(await A.owes(g.gid, g.m[1], 'me'), 100, 'the shared record stays');
  });
  it('ERA-02 when the creator erases their account, the group passes to someone who is still in it', async (t) => {
    const E = await makeUser('owner');
    const g = await makeGroup(E, [B]);
    yes(t, await E.rpc('erase_me'));
    const owner = sql(`select owner from groups where id='${g.gid}'`);
    t.diagnostic(`actual: new owner is ${owner === B.id ? 'the remaining member' : owner === E.id ? 'still the erased person' : 'other'}`);
    assert.equal(owner, B.id);
    assert.ok(refused(await E.rpc('delete_group', { p_group_id: g.gid })), 'the erased creator can still delete the group');
  });
  it('ERA-04 a group nobody else can open goes with its creator, and the login itself can be deleted', async (t) => {
    const E = await makeUser('solo');
    const g = await makeGroup(E);
    const p = id('m');
    await E.ops(g.gid, [{ op: 'member', id: p, name: 'Ravi' }, expense('me', 200, { me: 100, [p]: 100 })]);
    const h = await makeGroup(E, [B]);
    yes(t, await E.rpc('erase_me'));
    assert.equal(sql(`select count(*) from groups where id='${g.gid}'`), '0');
    sql(`delete from auth.users where id='${E.id}'`);
    assert.equal(sql(`select count(*) from groups where id='${h.gid}'`), '1', 'the shared group stays');
  });
  it('ERA-03 leaving a group takes your UPI ID and phone number with you', async (t) => {
    const g = await makeGroup(A, [B]);
    await B.ops(g.gid, [{ op: 'member', id: g.m[1], name: 'Friend 1', upi: 'bee@bank', phone: '9876511111' }]);
    yes(t, await B.rpc('leave_group', { p_group_id: g.gid }));
    const left = JSON.stringify(await A.group(g.gid));
    t.diagnostic(`actual: still visible: ${/bee@bank|9876511111/.test(left)}`);
    assert.ok(!/bee@bank|9876511111/.test(left));
  });
});

describe('Visitors, tokens and grants', () => {
  it('DB-01 a visitor without an account reads no table', async (t) => {
    const open: string[] = [];
    for (const tb of [...TABLES, 'app_admins', 'admin_allowlist']) { const r = await visitor.get(tb); if (Array.isArray(r.body) && r.body.length) open.push(tb); }
    t.diagnostic(`actual: tables with rows for a visitor: ${open.join(', ') || 'none'}`);
    assert.deepEqual(open, []);
  });
  it('DB-02 a visitor cannot call any function', async (t) => {
    for (const [f, args] of [['find_group', { p_code: trip.code }], ['create_group', { p_id: 'x', p_name: 'x' }], ['change_group', { p_group: trip.gid, p_ops: [] }], ['is_admin', {}], ['erase_me', {}], ['record_user_consent', { p_terms_version: 'v1.0', p_privacy_version: 'v1.0', p_age_confirmed: true }]] as const) no(t, await visitor.rpc(f, args));
  });
  it('DB-03 expired, wrongly signed and unsigned tokens are refused', async (t) => {
    const claims = { sub: A.id, role: 'authenticated', aud: 'authenticated' };
    const exp = Math.floor(Date.now() / 1000);
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify({ ...claims, exp: exp + 600 })).toString('base64url')}.`;
    for (const tk of [signJwt({ ...claims, exp: exp - 600 }), signJwt({ ...claims, exp: exp + 600 }, 'some-other-secret-some-other-secret-1'), none, 'garbage']) no(t, await new User('', A.id, tk).get('groups'));
  });
  it('DB-04 row level security is on for every table', (t) => {
    const off = sql(`select string_agg(relname, ', ') from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity`);
    t.diagnostic(`actual: tables without it: ${off || 'none'}`);
    assert.equal(off, '');
  });
  it('DB-05 visitors hold no table rights at all, and signed-in users cannot write to shared tables', (t) => {
    const extra = sql(`select string_agg(distinct grantee || ' ' || privilege_type || ' ' || table_name, ', ') from information_schema.role_table_grants where table_schema='public' and (grantee='anon' or (grantee='authenticated' and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES')) or (grantee='authenticated' and privilege_type in ('INSERT','UPDATE','DELETE') and table_name not in ('private_docs','plus_answers','notification_preferences','error_reports')))`);
    t.diagnostic(`actual: ${extra ? extra.split(', ').length + ' unneeded grants' : 'none'}`);
    assert.equal(extra, '');
  });
  it('DB-06 every privileged function has a fixed search path and is closed to visitors', (t) => {
    const bad = sql(`select string_agg(p.proname, ', ') from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and (p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%') or has_function_privilege('anon', p.oid, 'execute'))`);
    t.diagnostic(`actual: ${bad || 'none open'}`);
    assert.equal(bad, '');
  });
  it('DB-07 mass assignment: extra fields in a request are ignored', async (t) => {
    const e = expense('me', 200, { [a]: 100, [b]: 100 }, { added_by: c, by: c, group_id: 'other', is_test: true, history: [{ x: 1 }], cancelled_by: c });
    yes(t, await B.ops(trip.gid, [e]));
    assert.equal(sql(`select added_by || ' ' || group_id from expenses where id='${e.id}'`), `${b} ${trip.gid}`);
  });
  it('DB-08 SQL inside values is only text', async (t) => {
    const r = await B.rpc('find_group', { p_code: "x'; drop table groups;--" });
    t.diagnostic(`actual: ${r.status}, ${JSON.stringify(r.body)}`);
    assert.deepEqual(r.body, []);
    assert.ok(Number(sql('select count(*) from groups')) > 0);
  });
});
