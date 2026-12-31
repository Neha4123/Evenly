// The four ways to split, correcting and cancelling, declining a settlement, and an ended session.
// Needs: npm run build, bash tests/security/stack.sh up existing (or fresh).
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import { makeGroup, makeUser, PASSWORD, signIn, sql, type User } from '../security/helpers';

const SITE = 'http://localhost:3102';
const RUN = process.env.STACK_DIR || '/tmp/evenly-stack';
let browser: Browser, server: ChildProcess, a: User, b: User, c: User, A: Page, B: Page, C: Page, gid = '';
const problems: string[] = [];

async function person(u: User, name: string) {
  sql(`insert into private_docs (user_id, doc_id, data) values ('${u.id}', 'profile', '{"name":"${name}","phone":"+919811122233","onboarded":true}') on conflict do nothing`);
  const p = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })).newPage();
  p.setDefaultTimeout(8000); p.on('pageerror', (e) => problems.push(e.message));
  await p.goto(`${SITE}/login`); await p.fill('#auth-email', u.email); await p.fill('#auth-pw', PASSWORD);
  await p.locator('form button[type=submit]').click(); await p.locator('.nav').waitFor();
  return p;
}
const open = async (p: Page, path: string) => { await p.goto(`${SITE}${path}`); await p.waitForLoadState('networkidle'); };
async function until(what: string, ready: () => boolean) { for (let i = 0; i < 40; i++) { if (ready()) return; await new Promise((r) => setTimeout(r, 200)); } throw new Error(`waited too long for ${what}`); }
const parts = (desc: string) => sql(`select string_agg(s.amount::text, ',' order by s.amount) from expense_shares s join expenses e on e.id=s.expense_id and e.group_id=s.group_id where e.group_id='${gid}' and e.description='${desc}'`);
const count = (desc: string) => sql(`select count(*) from expenses where group_id='${gid}' and description='${desc}'`);

/** Fills the form in, tries wrong parts first, then the right ones. */
async function bill(desc: string, amount: string, how: string, field: string, wrong: string[] | null, right: string[]) {
  await open(A, `/groups/${gid}/add`); await A.fill('#exp-desc', desc); await A.getByLabel('Total amount in rupees').fill(amount);
  await A.getByRole('radio', { name: how, exact: true }).click();
  const boxes = A.locator(`input[aria-label$=" ${field}"]`); assert.equal(await boxes.count(), 3);
  const save = A.locator('.savebar button');
  if (wrong) {
    for (const [i, v] of wrong.entries()) await boxes.nth(i).fill(v);
    await save.click(); await A.waitForTimeout(700); assert.equal(count(desc), '0', 'parts that do not add up were saved');
  }
  for (const [i, v] of right.entries()) await boxes.nth(i).fill(v);
  await save.click(); await until(desc, () => count(desc) === '1');
}

before(async () => {
  server = spawn('node', ['server.ts'], { stdio: 'ignore', env: { PATH: process.env.PATH!, NODE_ENV: 'production', PORT: '3102', SUPABASE_URL: 'https://localhost:8443', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', NODE_EXTRA_CA_CERTS: `${RUN}/cert.pem`, RENDER: 'true' } });
  for (let i = 0; i < 60; i++) { try { await fetch(`${SITE}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  browser = await chromium.launch();
  [a, b, c] = await Promise.all([makeUser('split-a'), makeUser('split-b'), makeUser('split-c')]);
  gid = (await makeGroup(a, [b, c], 'Flat')).gid;
  [A, B, C] = await Promise.all([person(a, 'Asha'), person(b, 'Bala'), person(c, 'Chitra')]);
});
after(async () => { await browser?.close(); server?.kill(); });

describe('Splits, corrections and an ended session', () => {
  it('SPL-01 equally, with the odd paisa given to someone', async () => {
    await open(A, `/groups/${gid}/add`); await A.fill('#exp-desc', 'Milk'); await A.getByLabel('Total amount in rupees').fill('100');
    await A.locator('.savebar button').click(); await until('Milk', () => count('Milk') === '1'); assert.equal(parts('Milk'), '3333,3333,3334');
  });
  it('SPL-02 by amount; parts that do not add up are refused', async () => { await bill('Rent', '1000', 'By amount', 'exact', ['500', '300', '100'], ['500', '300', '200']); assert.equal(parts('Rent'), '20000,30000,50000'); });
  it('SPL-03 by percentage; 90% is refused', async () => { await bill('Wifi', '1000', 'By %', 'percent', ['50', '30', '10'], ['50', '30', '20']); assert.equal(parts('Wifi'), '20000,30000,50000'); });
  it('SPL-04 by shares, 2 to 1 to 1', async () => { await bill('Cook', '1000', 'By shares', 'shares', null, ['2', '1', '1']); assert.equal(parts('Cook'), '25000,25000,50000'); });
  it('SPL-05 a cancelled expense leaves the balances and stays in the history', async () => {
    await open(A, `/groups/${gid}`); await A.getByText('Rent', { exact: false }).last().click();
    await A.getByRole('button', { name: 'Cancel this expense' }).click(); await A.getByRole('button', { name: 'Yes, cancel expense' }).first().click();
    await until('the cancellation', () => sql(`select cancelled from expenses where group_id='${gid}' and description='Rent'`) === 't');
    await open(B, `/groups/${gid}`); await B.getByText('Rent').first().waitFor();
    // Milk 33.33, Wifi 300 and Cook 250 are left for B.
    await B.getByText(/₹583\.3[34]/).first().waitFor();
  });
  it('SPL-06 a settlement the other person says did not happen is declined and the balance stays', async () => {
    await open(B, `/groups/${gid}`); await B.getByRole('button', { name: 'Mark as paid', exact: true }).first().click();
    await B.locator('.panel button.btn').first().click(); await until('the settlement', () => sql(`select count(*) from settlements where group_id='${gid}'`) === '1');
    await open(A, `/groups/${gid}`); await A.getByRole('button', { name: 'Not yet', exact: true }).first().click(); await A.locator('.panel button.btn').first().click();
    await until('declined', () => !['claimed', 'confirmed'].includes(sql(`select status from settlements where group_id='${gid}'`)));
    await open(B, `/groups/${gid}`); await B.getByText(/₹583\.3[34]/).first().waitFor(); await B.getByRole('button', { name: 'Mark as paid', exact: true }).first().waitFor();
  });
  it('SPL-10 a bill only its payer shares says so while adding and in the list, and can be split later', async () => {
    const hint = A.getByText('Only you are part of this, so nobody will owe anything.');
    await open(A, `/groups/${gid}/add`); await A.fill('#exp-desc', 'Shoes'); await A.getByLabel('Total amount in rupees').fill('670');
    assert.equal(await hint.count(), 0);
    const others = A.locator('.faces button[aria-checked=true]').filter({ hasText: 'Friend' });
    while (await others.count()) await others.first().click();
    await hint.waitFor(); if (process.env.SHOTS) await hint.scrollIntoViewIfNeeded().then(() => A.screenshot({ path: `${process.env.SHOTS}/only-you.png` }));
    await A.locator('.savebar button').click(); await until('Shoes', () => count('Shoes') === '1'); assert.equal(parts('Shoes'), '67000');
    await open(A, `/groups/${gid}`); const row = A.getByRole('button', { name: 'View Shoes' });
    await row.getByText('Only your share').waitFor(); assert.equal(await A.getByText('Not involved').count(), 0);
    if (process.env.SHOTS) await row.scrollIntoViewIfNeeded().then(() => A.screenshot({ path: `${process.env.SHOTS}/only-your-share.png` }));
    await row.click(); await A.getByRole('button', { name: 'Edit this expense' }).click(); await hint.waitFor();
    await A.locator('.faces button').filter({ hasText: 'Friend 1' }).click(); assert.equal(await hint.count(), 0);
    await A.locator('.savebar button').click(); await until('the split', () => parts('Shoes') === '33500,33500');
    sql(`delete from expenses where group_id='${gid}' and description='Shoes'`);
  });
  it('SPL-07 Back closes one page at a time and a refresh keeps the page', async () => {
    await open(A, '/groups'); await A.getByText('Flat').first().click(); await A.waitForURL(`**/groups/${gid}`); await A.reload(); await A.getByText('Wifi').first().waitFor();
    await A.goBack(); await A.waitForURL('**/groups'); await A.getByText('Flat').first().waitFor();
  });
  it('SPL-08 when the session has ended, private pages ask to sign in again', async () => {
    sql(`delete from auth.sessions where user_id='${b.id}'`);
    await B.evaluate(() => { for (const k of Object.keys(localStorage)) if (/auth-token/.test(k)) { const s = JSON.parse(localStorage[k]); s.expires_at = 1; localStorage[k] = JSON.stringify(s); } });
    await open(B, `/groups/${gid}`); await B.waitForTimeout(1500); const text = await B.locator('body').innerText();
    assert.ok(!/Wifi|Cook/.test(text), 'the group is still shown'); assert.match(text, /Sign in|Log in|Create account|Get started/i);
  });
  it('SPL-09 a category and a group picture are saved, seen by the friend and kept after a refresh; a correction of the category leaves the money alone', async () => {
    await A.goto(`${SITE}/groups/${gid}/add`); await A.fill('#exp-desc', 'Bus'); await A.getByLabel('Total amount in rupees').fill('90'); await A.selectOption('#exp-category', 'travel');
    await A.locator('.savebar button').click(); const cat = () => sql(`select category from expense_labels l join expenses e on e.group_id=l.group_id and e.id=l.expense_id where e.group_id='${gid}' and e.description='Bus'`);
    await until('the category', () => cat() === 'travel');
    await open(C, `/groups/${gid}`); await C.getByText('Travel').first().waitFor();
    await C.getByText('Bus', { exact: true }).first().click(); assert.equal(await C.getByRole('button', { name: 'Edit this expense' }).count(), 0);
    await open(A, `/groups/${gid}`); await A.getByText('Bus', { exact: true }).first().click(); await A.getByRole('button', { name: 'Edit this expense' }).click(); assert.equal(await A.locator('#exp-category').inputValue(), 'travel');
    await A.selectOption('#exp-category', 'fun'); await A.locator('.savebar button').click(); await until('the new category', () => cat() === 'fun'); assert.equal(parts('Bus'), '3000,3000,3000');
    await open(A, `/groups/${gid}/members`); await A.getByRole('button', { name: 'Change group picture' }).click(); await A.getByRole('button', { name: 'Avatar 7', exact: true }).click();
    await until('the picture', () => sql(`select k from group_pictures where group_id='${gid}'`) === '6');
    await open(C, `/groups/${gid}/members`); assert.equal(await C.getByRole('button', { name: 'Change group picture' }).count(), 0);
    if (process.env.SHOTS) for (const [n, path] of [['group', `/groups/${gid}`], ['add', `/groups/${gid}/add`], ['groups', '/groups']] as const) { await open(A, path); await A.screenshot({ path: `${process.env.SHOTS}/part3-${n}.png` }); }
  });
  it('SPL-10 a new group keeps the picture chosen while creating it', async () => {
    await open(A, '/groups'); await A.fill('#grp-name', 'Trek'); await A.getByRole('button', { name: /Choose a group picture/ }).click(); await A.getByRole('button', { name: 'Avatar 3', exact: true }).click();
    await A.getByRole('button', { name: 'Create group', exact: true }).click(); await until('the picture', () => sql(`select p.k from group_pictures p join groups g on g.id=p.group_id where g.name='Trek' and g.owner='${a.id}'`) === '2');
  });
  it('SPL-11 only the administrator sees the pilot numbers, and they match the records', async () => {
    await open(A, '/profile/analytics'); assert.equal(await A.getByText('Everyone in numbers').count(), 0);
    const boss = await makeUser('admin', { email: 'neha.r.connect@gmail.com' }).catch(() => signIn('neha.r.connect@gmail.com')); const M = await person(boss, 'Admin'); await open(M, '/profile'); await M.getByText('Product analytics').first().click();
    await M.getByText('Everyone in numbers').waitFor(); const row = (name: string) => M.locator('tr', { hasText: name }).first().locator('td').last().innerText();
    assert.equal(await row('Groups created'), sql('select count(*) from groups')); assert.equal(await row('Registered users'), sql('select count(*) from auth.users'));
    if (process.env.SHOTS) await M.screenshot({ path: `${process.env.SHOTS}/part3-admin.png`, fullPage: true });
  });
  it('SPL-12 no page errors', () => assert.deepEqual(problems, []));
});
