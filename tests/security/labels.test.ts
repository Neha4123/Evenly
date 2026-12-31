// Categories, group pictures and usage counts: who may read and write them.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { expense, makeGroup, makeUser, refused, sql, visitor, type User } from './helpers';

describe('Categories, pictures and pilot numbers', () => {
  let a: User, b: User, d: User, g: Awaited<ReturnType<typeof makeGroup>>, e: ReturnType<typeof expense>;
  const set = (u: User, cats: unknown, pic: number | null = null) => u.rpc('set_group_labels', { p_group: g.gid, p_categories: cats, p_picture: pic });
  before(async () => {
    [a, b, d] = await Promise.all([makeUser('lab-a'), makeUser('lab-b'), makeUser('lab-d')]);
    g = await makeGroup(a, [b]); e = expense('me', 20000, { me: 10000, [g.m[1]]: 10000 });
    assert.ok(!refused(await a.ops(g.gid, [e])));
  });
  it('LAB-01 whoever may edit the expense sets a category, an unknown one is refused, and the money and its log do not move', async () => {
    const money = () => sql(`select amount||' '||coalesce(edited_at,0) from expenses where group_id='${g.gid}' and id='${e.id}'`); const was = money();
    assert.ok(refused(await set(b, { [e.id]: 'fun' })), 'a member who may not edit it set the category');
    assert.ok(!refused(await set(a, { [e.id]: 'food' }))); assert.ok(refused(await set(a, { [e.id]: 'gold' })));
    const own = expense(g.m[1], 5000, { me: 2500, [g.m[1]]: 2500 }); await b.ops(g.gid, [own]); assert.ok(!refused(await set(b, { [own.id]: 'food' })));
    assert.equal(sql(`select category from expense_labels where group_id='${g.gid}' and expense_id='${e.id}'`), 'food'); assert.equal(money(), was);
  });
  it('LAB-02 a stranger and a visitor can neither read nor write them', async () => {
    for (const u of [d, visitor]) { assert.ok(refused(await set(u, { [e.id]: 'rent' }))); const r = await u.get(`expense_labels?group_id=eq.${g.gid}`); assert.ok(refused(r) || r.body.length === 0); }
    assert.equal((await b.get(`expense_labels?group_id=eq.${g.gid}`)).body.length, 2);
  });
  it('LAB-03 nobody writes to the tables directly', async () => {
    for (const [t, row] of [['expense_labels', { group_id: g.gid, expense_id: e.id, category: 'fun' }], ['group_pictures', { group_id: g.gid, k: 1 }], ['usage_counts', { user_id: a.id, kind: 'app_open' }]] as const) assert.ok(refused(await a.write('POST', t, row)), t);
  });
  it('LAB-04 only the creator changes the picture', async () => {
    assert.ok(refused(await set(b, {}, 3))); assert.ok(!refused(await set(a, {}, 4))); assert.ok(refused(await set(a, {}, -1)));
    assert.equal(sql(`select k from group_pictures where group_id='${g.gid}'`), '4');
  });
  it('LAB-05 an expense of another group cannot be labelled through mine', async () => {
    const h = await makeGroup(d, [], 'Other'); const x = expense('me', 5000, { me: 5000 }); await d.ops(h.gid, [x]);
    await set(a, { [x.id]: 'fun' }); assert.equal(sql(`select count(*) from expense_labels where expense_id='${x.id}'`), '0');
  });
  it('LAB-06 counts stop at 500 a day, unknown kinds are refused, and nobody reads them', async () => {
    assert.ok(!refused(await a.rpc('count_usage', { p_kind: 'app_open' }))); assert.ok(refused(await a.rpc('count_usage', { p_kind: 'secret' }))); assert.ok(refused(await visitor.rpc('count_usage', { p_kind: 'app_open' })));
    sql(`update usage_counts set n=500 where user_id='${a.id}'`); await a.rpc('count_usage', { p_kind: 'app_open' }); assert.equal(sql(`select n from usage_counts where user_id='${a.id}'`), '500');
    assert.ok(refused(await a.get('usage_counts')));
  });
  it('LAB-07 the pilot numbers are refused to everyone but an administrator', async () => { for (const u of [a, visitor]) assert.ok(refused(await u.rpc('admin_pilot_numbers'))); });
  it('LAB-08 deleting an expense removes its category', async () => {
    assert.ok(!refused(await a.ops(g.gid, [{ op: 'expense_del', id: e.id }]))); assert.equal(sql(`select count(*) from expense_labels where group_id='${g.gid}' and expense_id='${e.id}'`), '0');
  });
});
