// Two people with Evenly open at the same time, through the real Supabase Realtime service.
// Needs: npm run build, LIVE=1 bash tests/security/stack.sh up existing.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import { expense, makeGroup, makeUser, PASSWORD, payment, sql, type User } from '../security/helpers';

const SITE = 'http://localhost:3101';
const RUN = process.env.STACK_DIR || '/tmp/evenly-stack';
let browser: Browser, server: ChildProcess;
let a: User, b: User, d: User, A: Page, B: Page, D: Page;
let g: Awaited<ReturnType<typeof makeGroup>>, bm = '';
const problems: string[] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Signs in through the page. Every sound and device notification is counted, not just assumed. */
async function person(u: User, name: string, permission = 'default') {
  sql(`insert into private_docs (user_id, doc_id, data) values ('${u.id}', 'profile', '{"name":"${name}","onboarded":true}') on conflict do nothing`);
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await ctx.addInitScript('globalThis.__name = (f) => f'); // a helper the test compiler adds
  // The daily offer of Plus would cover the page.
  await ctx.addInitScript((id) => { const d = new Date(); localStorage.setItem(`evenly_plus_daily_pop_v1:${id}`, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); }, u.id);
  await ctx.addInitScript((perm) => {
    const w = window as any;
    w.notes = 0; w.shown = []; w.asked = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, ...x: any) { w.notes++; return start.apply(this, x); };
    let now = perm;
    Object.defineProperty(Notification, 'permission', { get: () => now });
    Notification.requestPermission = async () => { w.asked++; now = 'denied'; return 'denied'; };
    ServiceWorkerRegistration.prototype.showNotification = async (title: string, o: any) => { w.shown.push(`${title}: ${o.body}`); };
  }, permission);
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  await p.goto(`${SITE}/login`); await p.fill('#auth-email', u.email); await p.fill('#auth-pw', PASSWORD);
  await p.locator('form button[type=submit]').click(); await p.locator('.nav').waitFor();
  return p;
}
const chimes = (p: Page) => p.evaluate(() => (window as any).notes / 2);
const toast = async (p: Page, text: RegExp, ms = 5000) => { const t = p.locator('.livetoast', { hasText: text }); await t.waitFor({ timeout: ms }); };
const quiet = async (p: Page) => { await p.locator('.livetoast').getByLabel('Dismiss notification').click({ timeout: 1000 }).catch(() => {}); };
const ok = (r: { status: number; body: any }) => assert.ok(r.status < 400, JSON.stringify(r.body));
const hide = (p: Page, on: boolean) => p.evaluate((v) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, on);

before(async () => {
  server = spawn('node', ['server.ts'], { stdio: 'ignore', env: { PATH: process.env.PATH!, NODE_ENV: 'production', PORT: '3101', SUPABASE_URL: 'https://localhost:8443', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', NODE_EXTRA_CA_CERTS: `${RUN}/cert.pem`, RENDER: 'true' } });
  for (let i = 0; i < 60; i++) { try { await fetch(`${SITE}/api/health`); break; } catch { await wait(200); } }
  browser = await chromium.launch();
  [a, b, d] = await Promise.all([makeUser('live-a'), makeUser('live-b'), makeUser('live-d')]);
  g = await makeGroup(a, [b], 'Goa Trip'); bm = g.m[1];
  ok(await a.ops(g.gid, [expense('me', 20000, { me: 10000, [bm]: 10000 }, { desc: 'Old bill' })]));
  [A, B, D] = await Promise.all([person(a, 'Asha'), person(b, 'Bala'), person(d, 'Dev')]);
  // The live service sets itself up when the first person connects.
  for (let i = 0; i < 60 && sql(`select count(*) from pg_replication_slots where plugin='wal2json' and active`) !== '1'; i++) await wait(500);
  await wait(3000);
});
after(async () => { await browser?.close(); server?.kill(); });

describe('Live notifications', () => {
  let cab: ReturnType<typeof expense>;
  it('LIV-01 opening the app is silent, although older unread notifications are counted', async () => {
    assert.equal(await chimes(B), 0); assert.equal(await B.locator('.livetoast').count(), 0);
    assert.match((await B.locator('.bell').getAttribute('aria-label'))!, /unread/);
  });
  it('LIV-02 a new expense arrives within 3 seconds, without a refresh, with one sound', async (t) => {
    cab = expense('me', 60000, { me: 30000, [bm]: 30000 }, { desc: 'Cab' });
    const t0 = Date.now(); ok(await a.ops(g.gid, [cab])); await toast(B, /added “Cab” in Goa Trip/); t.diagnostic(`took ${Date.now() - t0} ms`);
    assert.ok(Date.now() - t0 < 3000); await wait(1500); assert.equal(await chimes(B), 1);
    if (process.env.SHOTS) await B.screenshot({ path: `${process.env.SHOTS}/toast.png` });
    await quiet(B);
  });
  it('LIV-03 the same change never notifies twice, and the person who made it hears nothing', async () => {
    await hide(B, false); await wait(1500); assert.equal(await chimes(B), 1); assert.equal(await B.locator('.livetoast').count(), 0);
    assert.equal(await chimes(A), 0);
  });
  it('LIV-04 an edited and a cancelled expense are announced', async () => {
    const saved = (await a.group(g.gid))!.expenses.find((e) => e.id === cab.id)!;
    ok(await a.ops(g.gid, [{ ...cab, amount: 80000, shares: { me: 40000, [bm]: 40000 }, ver: saved.editedAt || 0 }])); await toast(B, /edited “Cab”/); await quiet(B);
    const again = (await a.group(g.gid))!.expenses.find((e) => e.id === cab.id)!;
    ok(await a.ops(g.gid, [{ ...cab, amount: 80000, shares: { me: 40000, [bm]: 40000 }, cancelled: true, ver: again.editedAt || 0 }])); await toast(B, /cancelled “Cab”/); await quiet(B);
  });
  it('LIV-05 a simulated settlement and its confirmation reach the other person, labelled as simulated, and both balances follow', async () => {
    const p = payment(bm, 'me', 4000); ok(await b.ops(g.gid, [p])); await toast(A, /simulated a settlement of ₹40/); await quiet(A);
    ok(await a.ops(g.gid, [{ ...p, status: 'confirmed' }])); await toast(B, /confirmed your simulated settlement of ₹40/); await quiet(B);
    for (const x of [A, B]) { await x.locator('.nav button').nth(1).click(); await x.getByText('Goa Trip').first().click(); await x.getByText('₹60').first().waitFor(); }
  });
  it('LIV-06 a reminder sent in Evenly reaches only the person reminded, and only once a day', async () => {
    await A.goto(`${SITE}/assistant/remind`); await A.getByRole('button', { name: 'Write the reminder' }).click();
    await A.getByText(/please don’t send real money/).waitFor();
    await A.getByRole('button', { name: 'Send in Evenly' }).click(); await toast(B, /sent you a friendly test reminder about ₹60/); await quiet(B);
    await A.getByText(/already sent a reminder today/).first().waitFor(); assert.ok(await A.getByRole('button', { name: 'Send in Evenly' }).isDisabled());
    assert.equal(sql(`select count(*) from reminders where group_id='${g.gid}'`), '1');
  });
  it('LIV-07 asking to join, being declined and being let in are announced to the right person', async () => {
    const ask = async () => { await D.goto(`${SITE}/groups`); await D.getByLabel('Invite code').fill(g.code); await D.getByRole('button', { name: 'Find' }).click(); await D.getByRole('button', { name: 'Ask to join' }).click(); await D.getByText('Waiting for the creator').waitFor(); };
    await ask(); assert.equal(await D.getByRole('button', { name: 'Let them in' }).count(), 0, 'offered to answer their own request');
    await toast(A, /asked to join Goa Trip/); await quiet(A);
    const id = () => sql(`select id from join_requests where user_id='${d.id}' and status='pending'`);
    ok(await a.rpc('answer_request', { p_req_id: id(), p_accept: false })); await toast(D, /request to join Goa Trip was declined/); await quiet(D);
    await ask(); await wait(500); ok(await a.rpc('answer_request', { p_req_id: id(), p_accept: true })); await toast(D, /let into Goa Trip/); await D.getByText('Accepted').first().waitFor(); await quiet(D);
  });
  it('LIV-08 muted: the notification still comes, the sound does not, also after a refresh; unmuted it is back', async () => {
    await B.goto(`${SITE}/profile/settings`); await B.locator('#pref-sound').click({ force: true }); await wait(800); await B.reload(); await B.locator('#pref-sound').waitFor(); await wait(2500); await B.locator('.testbar').click({ force: true });
    ok(await a.ops(g.gid, [expense('me', 1000, { me: 500, [bm]: 500 }, { desc: 'Tea' })])); await toast(B, /“Tea”/); await wait(500); assert.equal(await chimes(B), 0); await quiet(B);
    if (process.env.SHOTS) { await B.locator('#pref-sound').scrollIntoViewIfNeeded(); await B.screenshot({ path: `${process.env.SHOTS}/sound-settings.png` }); }
    await B.locator('#pref-sound').click({ force: true }); await wait(500);
    ok(await a.ops(g.gid, [expense('me', 1000, { me: 500, [bm]: 500 }, { desc: 'Coffee' })])); await toast(B, /“Coffee”/); await wait(500); assert.equal(await chimes(B), 1); await quiet(B);
  });
  it('LIV-09 nobody is asked for permission by themselves; after a refusal the app stops asking and still notifies', async () => {
    await B.goto(`${SITE}/`); await B.getByText('Want to know when a friend adds').waitFor(); assert.equal(await B.evaluate(() => (window as any).asked), 0);
    await wait(2500); await B.getByRole('button', { name: 'Turn on' }).click(); await B.getByText('Want to know when a friend adds').waitFor({ state: 'detached' }); assert.equal(await B.evaluate(() => (window as any).asked), 1);
    ok(await a.ops(g.gid, [expense('me', 1000, { me: 500, [bm]: 500 }, { desc: 'Snacks' })])); await toast(B, /“Snacks”/); await quiet(B);
  });
  it('LIV-10 in the background it is shown once on the device, and not doubled with the app’s own sound', async () => {
    const B2 = await person(b, 'Bala', 'granted'); await wait(3000); await hide(B2, true); const before = await chimes(B2);
    ok(await a.ops(g.gid, [expense('me', 1000, { me: 500, [bm]: 500 }, { desc: 'Lunch' })])); await wait(3000);
    const shown = await B2.evaluate(() => (window as any).shown); assert.equal(shown.length, 1); assert.match(shown[0], /Test Mode: Asha|Test Mode: A added “Lunch”/); assert.equal(await chimes(B2), before);
    await B2.context().close();
  });
  it('LIV-11 read and unread can be switched, and the count follows', async () => {
    await B.goto(`${SITE}/alerts`); await B.getByRole('button', { name: 'Mark all as read' }).click(); await B.getByRole('button', { name: 'Mark as unread' }).first().click();
    assert.match((await B.locator('.bell').getAttribute('aria-label'))!, /\(1 unread\)/); await wait(800); await B.reload(); await B.locator('.nav').waitFor(); assert.match((await B.locator('.bell').getAttribute('aria-label'))!, /\(1 unread\)/);
    if (process.env.SHOTS) await B.screenshot({ path: `${process.env.SHOTS}/alerts.png` });
  });
  it('LIV-12 Undo right after a friend’s change removes only my own change', async () => {
    await A.goto(`${SITE}/groups/${g.gid}/add`); await wait(2500); await A.fill('#exp-desc', 'Mistake'); await A.getByLabel('Total amount in rupees').fill('90'); await A.locator('.savebar button').click();
    await A.getByRole('button', { name: 'Undo' }).waitFor(); await wait(500); ok(await b.ops(g.gid, [expense(bm, 2000, { me: 1000, [bm]: 1000 }, { desc: 'Juice' })])); await toast(A, /“Juice”/); await A.getByRole('button', { name: 'Undo' }).click(); await wait(3500);
    assert.equal(sql(`select count(*) from expenses where group_id='${g.gid}' and description='Juice' and not cancelled`), '1');
    assert.equal(sql(`select count(*) from expenses where group_id='${g.gid}' and description='Mistake' and not cancelled`), '0'); await A.getByText('Juice').first().waitFor();
  });
  it('LIV-13 the pulse gives nothing away: only my own row, no writing, nothing when signed out', async () => {
    const mine = await d.get('user_pulse?select=*'); assert.deepEqual(mine.body.map((r: any) => r.user_id), [d.id]); assert.deepEqual(Object.keys(mine.body[0]).sort(), ['at', 'n', 'user_id']);
    assert.ok((await d.write('PATCH', `user_pulse?user_id=eq.${a.id}`, { n: 9 })).status >= 400); assert.ok((await d.rpc('evenly_pulse', { p_users: [a.id] })).status >= 400);
    const seen = await d.get(`reminders?group_id=eq.${g.gid}`); assert.equal(seen.body.length, 0, 'a member can read a reminder between two others');
    assert.equal((await d.rpc('my_join_requests')).body.length, 2 - Number(sql(`select 2 - count(*) from join_requests where user_id='${d.id}'`)));
  });
  it('LIV-14 no page errors', () => assert.deepEqual(problems, []));
});
