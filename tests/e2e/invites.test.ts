// Adding people with a number, the WhatsApp invite, and a new friend joining as the person already added.
// Needs: npm run build, bash tests/security/stack.sh up existing. Pictures go to $SHOTS when it is set.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import { mailCode, makeUser, PASSWORD, RUN_ID, sql } from '../security/helpers';

const SITE = 'http://localhost:3103';
const RUN = process.env.STACK_DIR || '/tmp/evenly-stack';
let browser: Browser, server: ChildProcess, A: Page, K: Page, gid = '', code = '', link = '';
const until = async (what: string, ok: () => boolean) => { for (let i = 0; i < 60; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`waited for: ${what}`); };
const shot = async (p: Page, name: string) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const opened = (p: Page) => p.evaluate(() => (window as any).opened as string[]);
const phoneOf = (name: string) => sql(`select c.phone from members m join member_contacts c on c.group_id=m.group_id and c.member_id=m.id where m.group_id='${gid}' and m.name='${name}'`);

async function page() {
  const p = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: 'dark', reducedMotion: 'reduce' })).newPage();
  p.setDefaultTimeout(8000);
  await p.addInitScript(() => { (window as any).opened = []; window.open = (u) => { (window as any).opened.push(String(u)); return (window as any).blocked ? null : ({} as Window); }; });
  return p;
}

before(async () => {
  server = spawn('node', ['server.ts'], { stdio: 'ignore', env: { PATH: process.env.PATH!, NODE_ENV: 'production', PORT: '3103', SUPABASE_URL: 'https://localhost:8443', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', NODE_EXTRA_CA_CERTS: `${RUN}/cert.pem`, RENDER: 'true' } });
  for (let i = 0; i < 60; i++) { try { await fetch(`${SITE}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  browser = await chromium.launch();
  [A, K] = await Promise.all([page(), page()]);
});
after(async () => { await browser?.close(); server?.kill(); });

describe('Adding and inviting people', () => {
  it('INV-01 someone from before numbers were required is asked once, and it is kept', async () => {
    const u = await makeUser('inv-a');
    sql(`insert into private_docs (user_id, doc_id, data) values ('${u.id}', 'profile', '{"name":"Asha","onboarded":true}')`);
    await A.goto(`${SITE}/login`); await A.fill('#auth-email', u.email); await A.fill('#auth-pw', PASSWORD); await A.locator('form button[type=submit]').click();
    await A.locator('#gate-phone').waitFor(); await shot(A, 'number-gate');
    assert.equal(await A.locator('.nav').count(), 0);
    await A.getByRole('button', { name: 'Save and continue' }).click(); await A.getByText('Enter your WhatsApp number').waitFor();
    await A.fill('#gate-phone', '98111 22233'); await A.getByRole('button', { name: 'Save and continue' }).click(); await A.locator('.nav').waitFor();
    await until('the number', () => sql(`select data->>'phone' from private_docs where user_id='${u.id}'`) === '+919811122233');
    await A.goto(`${SITE}/groups`); await A.locator('#grp-name').waitFor(); assert.equal(await A.locator('#gate-phone').count(), 0);
  });
  it('INV-02 a friend needs a number, and one who is typed but not added is not lost', async () => {
    await A.fill('#grp-name', 'New year party'); await A.fill('#friend-name', 'Kabir');
    const addFriend = A.getByRole('button', { name: '+ Add friend' });
    await addFriend.click(); await A.getByText('Enter their WhatsApp number').waitFor();
    await A.fill('#friend-phone', '98765 43210');
    await A.getByRole('button', { name: 'Create group', exact: true }).click(); await A.getByText(/to add Kabir first/).waitFor();
    await addFriend.click(); await A.getByRole('button', { name: 'Create group', exact: true }).click();
    const invite = A.getByRole('link', { name: 'Open again: Kabir, on WhatsApp' }); await invite.waitFor(); await shot(A, 'after-creating');
    [gid, code] = sql(`select id||' '||code from groups where name='New year party' order by created_at desc limit 1`).split(' ');
    assert.deepEqual(await opened(A), [await invite.getAttribute('href')], 'the chat did not open by itself');
    await A.getByText(`${code.slice(0, 4)}-${code.slice(4)}`).waitFor(); await A.getByRole('button', { name: 'Copy invite link' }).waitFor();
    if (process.env.SHOTS) await A.screenshot({ path: `${process.env.SHOTS}/new-link.png`, fullPage: true });
    const url = new URL((await invite.getAttribute('href'))!);
    assert.equal(`${url.host}${url.pathname}`, 'wa.me/919876543210');
    const text = url.searchParams.get('text')!; assert.match(text, /^Hi Kabir! This is Asha\. Welcome/);
    link = /https?:\/\/\S+#join=\w+/.exec(text)![0]; assert.equal(link, `${SITE}/#join=${code}`);
  });
  it('INV-03 a person added later is saved and WhatsApp opens on their chat in the same tap', async () => {
    await A.getByRole('button', { name: 'Add a person' }).click(); await A.fill('#m-name', 'Meera'); await shot(A, 'add-person');
    await A.setViewportSize({ width: 1280, height: 800 }); await shot(A, 'add-person-laptop'); await A.setViewportSize({ width: 360, height: 780 });
    await A.getByText(`${code.slice(0, 4)}-${code.slice(4)}`).waitFor(); await A.getByRole('button', { name: 'Copy invite link' }).waitFor(); await A.getByRole('link', { name: 'Share on WhatsApp' }).waitFor();
    if (process.env.SHOTS) await A.screenshot({ path: `${process.env.SHOTS}/add-link.png`, fullPage: true });
    const add = A.getByRole('button', { name: 'Add and invite' });
    await add.click(); await A.getByText('Enter their WhatsApp number').waitFor(); assert.equal((await opened(A)).length, 1);
    await A.fill('#m-phone', '9876543210'); await add.click(); await A.getByText('Kabir is already in this group with that number.').waitFor();
    await A.fill('#m-phone', '98200 11122'); await add.click(); await A.getByText('is in the group').waitFor(); await shot(A, 'added');
    const [, url, more] = await opened(A); assert.equal(more, undefined); assert.match(url, /^https:\/\/wa\.me\/919820011122\?text=Hi%20Meera/);
    await until('Meera', () => phoneOf('Meera') === '+919820011122'); assert.equal(phoneOf('Kabir'), '+919876543210');
    await A.getByRole('button', { name: 'Done' }).click(); await A.getByRole('button', { name: 'People (3)' }).click();
    assert.equal(await A.getByRole('link', { name: /Invite on WhatsApp/ }).count(), 2); await shot(A, 'people');
    assert.ok(await A.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'wider than the phone');
  });
  it('INV-04 a new friend opens the link, must give a number, and asks to join', async () => {
    const mail = `inv-k.${RUN_ID}@example.com`;
    await K.goto(link); await K.getByText('A friend invited you').waitFor(); await K.getByRole('button', { name: 'Get started' }).click();
    await K.fill('#auth-name', 'Kabir Shah'); await K.fill('#auth-email', mail); await K.fill('#auth-pw', 'Dummy-pass-4471'); await K.check('#auth-legal-consent', { force: true });
    const send = K.getByRole('button', { name: 'Create account & send code' });
    await send.click(); await K.waitForTimeout(300); assert.match(K.url(), /signup/, 'signed up without a number');
    await K.fill('#auth-phone', '12345'); await send.click(); await K.getByText(/Enter a valid/).waitFor();
    await K.fill('#auth-phone', '98765 43210'); await send.click(); await K.waitForURL(/verify-otp/);
    const digits = await mailCode(mail); await K.waitForTimeout(400);
    for (let i = 0; i < 6; i++) await K.getByLabel(`Digit ${i + 1} of 6`).fill(digits[i]);
    await K.locator('button[type=submit]').click(); await K.getByRole('button', { name: 'Continue', exact: true }).click();
    await K.getByRole('button', { name: 'Skip & join invited group' }).click(); const askIn = K.getByRole('button', { name: 'Ask to join' }); await askIn.waitFor(); await shot(K, 'invited-first');
    const box = (await askIn.boundingBox())!; assert.ok(box.y + box.height < 680, 'Ask to join is hidden until the person scrolls');
    await askIn.click(); await K.getByText('Request sent!').waitFor();
  });
  it('INV-05 Kabir takes the place already made for them, and is not listed twice', async () => {
    await A.goto(`${SITE}/`); const who = A.getByLabel('Who is this?'); await who.waitFor(); await shot(A, 'who-is-this');
    assert.equal(await who.locator('option:checked').innerText(), 'Kabir, already in the group');
    await A.getByRole('button', { name: 'Let them in' }).click();
    await until('Kabir joined', () => sql(`select count(*) from members where group_id='${gid}' and uid is not null`) === '2');
    assert.equal(sql(`select count(*) from members where group_id='${gid}'`), '3');
    assert.equal(sql(`select name from members where group_id='${gid}' and uid is not null and id<>'me'`), 'Kabir');
    await K.goto(`${SITE}/groups/${gid}`); await K.getByRole('button', { name: 'People (3)' }).waitFor();
  });
});
