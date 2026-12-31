// The whole journey in a real browser: four people, one group, one expense, one payment.
// Needs: npm run build, bash tests/security/stack.sh up existing. Pictures go to $SHOTS when it is set.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import { mailCode, RUN_ID, sql } from '../security/helpers';

const SITE = 'http://localhost:3100';
const RUN = process.env.STACK_DIR || '/tmp/evenly-stack';
const PASS = 'Dummy-pass-4471';
let browser: Browser, server: ChildProcess;
let A: Page, B: Page, C: Page, D: Page;
let gid = '', code = '';
const problems: string[] = [];
const mail = (n: string) => `e2e-${n}.${RUN_ID}@example.com`;
const db = (q: string) => sql(q);
const until = async (what: string, ok: () => boolean) => { for (let i = 0; i < 50; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`waited for: ${what}`); };

async function person(n: string) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => problems.push(`${n}: ${e.message}`));
  p.on('dialog', (d) => { problems.push(`${n}: a dialog opened: ${d.message()}`); void d.dismiss(); });
  return p;
}
async function register(p: Page, n: string, name: string) {
  await p.goto(`${SITE}/signup`);
  await p.getByText('Test Evenly with your friends. All payments are simulated, and no real money will be transferred.').waitFor();
  await p.fill('#auth-name', name); await p.fill('#auth-email', mail(n)); await p.fill('#auth-pw', PASS);
  const send = p.getByRole('button', { name: 'Create account & send code' });
  await send.click(); await p.waitForTimeout(300);
  assert.match(p.url(), /signup/, 'sign-up is possible without agreeing');
  await p.check('#auth-legal-consent', { force: true }); await send.click();
  await p.waitForURL('**/verify-otp');
  const digits = await mailCode(mail(n));
  const enter = async (c: string) => {
    await p.waitForTimeout(400); // the boxes are emptied and focused just after the page opens
    for (let i = 0; i < 6; i++) await p.getByLabel(`Digit ${i + 1} of 6`).fill(c[i]);
    await p.locator('button[type=submit]').click();
  };
  if (n === 'a') { await enter(String((Number(digits) + 1) % 1e6).padStart(6, '0')); await p.waitForTimeout(800); assert.match(p.url(), /verify-otp/, 'a wrong code was accepted'); }
  await enter(digits);
  await p.getByRole('button', { name: 'Continue', exact: true }).click();
  await p.getByRole('button', { name: 'Skip for now' }).click(); await p.waitForLoadState('networkidle'); await p.waitForTimeout(500);
}
const open = async (p: Page, path: string) => { await p.goto(`${SITE}${path}`); await p.waitForLoadState('networkidle'); };
const shot = async (p: Page, name: string) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

before(async () => {
  server = spawn('node', ['server.ts'], { stdio: 'ignore', env: { PATH: process.env.PATH!, NODE_ENV: 'production', PORT: '3100', SUPABASE_URL: 'https://localhost:8443', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', NODE_EXTRA_CA_CERTS: `${RUN}/cert.pem`, RENDER: 'true' } });
  for (let i = 0; i < 60; i++) { try { await fetch(`${SITE}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  browser = await chromium.launch();
  [A, B, C, D] = await Promise.all(['a', 'b', 'c', 'd'].map(person));
});
after(async () => { await browser?.close(); server?.kill(); });

// Each step needs the one before it, so after a failure the rest is skipped instead of waiting.
let broken = false;
const step = (name: string, run: () => unknown) => it(name, async (t) => {
  if (broken) return t.skip('an earlier step failed');
  try { await run(); } catch (e) {
    broken = true;
    if (process.env.SHOTS) for (const [n, p] of [['a', A], ['b', B], ['c', C], ['d', D]] as const) await p.screenshot({ path: `${process.env.SHOTS}/fail-${n}.png` });
    throw e;
  }
});

describe('Acceptance journey', () => {
  step('E2E-01 A, B, C and D register with a code (a wrong one is refused) and their agreement is saved', async () => {
    await Promise.all([register(A, 'a', 'Asha'), register(B, 'b', 'Bala'), register(C, 'c', 'Chitra'), register(D, 'd', 'Dev')]);
    assert.equal(db(`select count(*) from user_consents c join auth.users u on u.id=c.user_id where u.email like 'e2e-%.${RUN_ID}@example.com'`), '4');
  });
  step('E2E-02 A creates Weekend Trip', async () => {
    await open(A, '/groups'); await A.fill('#grp-name', 'Weekend Trip'); await A.getByRole('button', { name: 'Create group', exact: true }).click();
    await until('the group in the database', () => Boolean(db(`select g.id from groups g join auth.users u on u.id=g.owner where u.email='${mail('a')}'`)));
    [gid, code] = db(`select g.id||' '||g.code from groups g join auth.users u on u.id=g.owner where u.email='${mail('a')}'`).split(' ');
  });
  step('E2E-03 B and C ask to join and A lets them in', async () => {
    for (const p of [B, C]) {
      await open(p, '/groups'); await p.getByLabel('Invite code').fill(code); await p.getByRole('button', { name: 'Find' }).click();
      await p.getByRole('button', { name: 'Ask to join' }).click(); await p.getByText('Request sent!').waitFor();
    }
    await open(A, '/');
    for (let i = 0; i < 2; i++) { await A.getByRole('button', { name: 'Let them in' }).first().click(); await until('member', () => db(`select count(*) from members where group_id='${gid}' and uid is not null`) === String(i + 2)); await A.waitForTimeout(700); }
  });
  step('E2E-04 A adds Dinner of 1,200 paid by B; bad amounts are refused first, each with its message', async () => {
    await open(A, `/groups/${gid}/add`);
    await A.fill('#exp-desc', 'Dinner <img src=x onerror=alert(1)>'); const total = A.getByLabel('Total amount in rupees');
    const save = A.locator('button.btn.wide').last();
    for (const [typed, message] of [['', 'Enter a bill amount.'], ['0', 'Enter a bill amount greater than ₹1.'], ['1', 'Enter a bill amount greater than ₹1.'], ['-50', 'Enter a bill amount greater than ₹1.'], ['12.345', 'Enter a valid bill amount.'], ['12abc', 'Enter a valid bill amount.'], ['1e5', 'Enter a valid bill amount.']]) {
      await total.fill(typed); await save.click(); await A.getByText(message, { exact: true }).waitFor();
      assert.ok(await A.getByText(message, { exact: true }).evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight - 80; }), `not in view: ${message}`);
    }
    await shot(A, 'amount-refused');
    assert.equal(db(`select count(*) from expenses where group_id='${gid}'`), '0');
    await A.getByLabel('Total amount in rupees').fill('1200'); await A.selectOption('#exp-paidby', { label: 'Bala' });
    await save.dblclick();
    await until('the expense', () => db(`select count(*) from expenses where group_id='${gid}'`) !== '0'); await A.waitForTimeout(800);
    assert.equal(db(`select count(*)||' '||sum(amount) from expenses where group_id='${gid}'`), '1 120000', 'a double click saved it twice');
    assert.equal(db(`select string_agg(distinct amount::text, ',') from expense_shares where group_id='${gid}'`), '40000');
  });
  step('E2E-14 B corrects the expense three times without reloading, with one Undo in between', async () => {
    await open(B, `/groups/${gid}`);
    const total = () => db(`select amount from expenses where group_id='${gid}'`);
    const edit = async (amount: string) => {
      await B.getByText('Dinner', { exact: false }).last().click(); await B.getByRole('button', { name: 'Edit this expense' }).click();
      await B.getByLabel('Total amount in rupees').fill(amount); await B.locator('button.btn.wide').last().click();
      await until(`the total ${amount}`, () => total() === `${amount}00`); await B.waitForTimeout(600);
    };
    await edit('1500'); await edit('1800');
    await B.getByRole('button', { name: 'Undo' }).click(); await until('the undone total', () => total() === '150000'); await B.waitForTimeout(600);
    await edit('1200'); assert.equal(await B.getByText('Someone else updated').count(), 0);
  });
  step('E2E-05 A, B and C see 400; D sees nothing, also with the direct address', async () => {
    for (const p of [A, B, C]) { await open(p, `/groups/${gid}`); await p.getByText('₹400').first().waitFor(); }
    await shot(A, 'group-light');
    await open(D, `/groups/${gid}`); const text = await D.locator('body').innerText();
    assert.ok(!/Weekend Trip|Dinner|₹400/.test(text));
  });
  step('E2E-06 a script typed as a description is shown as text and does not run', async () => {
    await open(C, `/groups/${gid}`); await C.getByText('onerror=alert(1)').first().waitFor();
    assert.equal(await C.locator('img[src="x"]').count(), 0); assert.deepEqual(problems, []);
  });
  step('E2E-07 A cannot mark 5,000 as paid, marks 400, is not offered it again, B confirms, the balance is zero for both', async () => {
    for (const amount of ['5000', '400']) {
      await open(A, `/groups/${gid}`); await A.getByRole('button', { name: 'Simulate Settlement', exact: true }).first().click(); await A.waitForTimeout(200);
      await A.getByText('This is a simulated settlement. No money will be transferred. Would you like to continue?').waitFor();
      if (amount === '400') await shot(A, 'simulate');
      assert.equal(db(`select count(*) from settlements where group_id='${gid}'`), '0', 'saved before the question was answered');
      await A.locator('.panel input').first().fill(amount); await A.locator('.panel button.btn').first().click();
      if (amount === '5000') await A.getByText('Only ₹400 is still owed').first().waitFor();
    }
    await until('the payment', () => db(`select count(*) from settlements where group_id='${gid}'`) === '1');
    await open(A, `/groups/${gid}`); assert.equal(await A.getByRole('button', { name: 'Simulate Settlement', exact: true }).count(), 0);
    assert.equal(db(`select count(*)||' '||min(status) from settlements where group_id='${gid}'`), '1 claimed');
    await open(B, `/groups/${gid}`); await B.getByText('₹400').first().waitFor(); await shot(B, 'confirm');
    await B.getByRole('button', { name: 'Confirm settlement' }).dblclick();
    await until('confirmed', () => db(`select status from settlements where group_id='${gid}'`) === 'confirmed');
    await open(A, `/groups/${gid}`); await A.reload(); await A.waitForLoadState('networkidle');
    assert.equal(await A.getByRole('button', { name: 'Simulate Settlement', exact: true }).count(), 0);
    assert.equal(await B.getByRole('button', { name: 'Confirm settlement' }).count(), 0);
  });
  step('E2E-16 the settlement is in the group history as simulated, and marked so in the database', async () => {
    for (const p of [A, B]) { await open(p, `/groups/${gid}`); await p.getByText('Simulated Settlement ·').first().waitFor(); }
    await shot(A, 'history');
    assert.equal(db(`select bool_and(simulated) from settlements where group_id='${gid}'`), 't');
    assert.equal(db(`select bool_and(simulated) from expenses where group_id='${gid}'`), 't');
  });
  step('E2E-17 every screen says Test Mode, also after a refresh, and none has a payment link or a UPI ID', async () => {
    db(`insert into member_contacts (group_id, member_id, upi, phone) select group_id, id, 'bala@okbank', '' from members where group_id='${gid}' and name='Bala' on conflict (group_id, member_id) do update set upi = excluded.upi`);
    const phone = A.viewportSize()!;
    for (const size of [phone, { width: 1280, height: 800 }]) {
      await A.setViewportSize(size);
      for (const path of ['/', '/groups', `/groups/${gid}`, `/groups/${gid}/members`, `/groups/${gid}/add`, '/settle', '/profile', '/profile/settings', '/profile/plus', '/assistant', '/alerts']) {
        await open(A, path); await A.reload(); await A.waitForLoadState('networkidle');
        const label = A.getByText('Test Mode — No real money involved');
        assert.ok(await label.isVisible(), `no label on ${path}`);
        await A.evaluate(() => scrollTo(0, 9999)); await A.waitForTimeout(60);
        assert.ok(await label.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight; }), `label scrolled away on ${path}`);
        const page = await A.content();
        assert.ok(!/upi:\/\/|bala@okbank|UPI ID|Pay via|GPay|PhonePe|Paytm/i.test(page), `payment detail on ${path}: ${page.match(/.{30}(upi:\/\/|bala@okbank|UPI ID|Pay via|GPay|PhonePe|Paytm).{30}/i)?.[0]}`);
        assert.ok(await A.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `sideways scroll on ${path}`);
      }
      await open(A, '/'); await shot(A, `home-${size.width}`);
    }
    await A.setViewportSize(phone);
  });
  step('E2E-14 a bill of ₹25 crore saves in one press, without a warning', async () => {
    await open(A, `/groups/${gid}/add`);
    await A.fill('#exp-desc', 'Land'); await A.getByLabel('Total amount in rupees').fill('250000000.50');
    await shot(A, 'amount-large');
    assert.ok(await A.getByLabel('Total amount in rupees').evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth), 'the whole amount is readable');
    await A.locator('button.btn.wide').last().click();
    await until('the large expense', () => db(`select amount from expenses where group_id='${gid}' and description='Land'`) === '25000000050');
    assert.equal(db(`select sum(s.amount) from expense_shares s join expenses e on e.id=s.expense_id where e.group_id='${gid}' and e.description='Land'`), '25000000050');
    await open(A, `/groups/${gid}`); await A.getByText('₹25,00,00,000.50').first().waitFor();
    db(`delete from expenses where group_id='${gid}' and description='Land'`);
  });
  step('E2E-08 B writes a reminder to C; a second one the same day is stopped, and nothing claims it was delivered', async () => {
    await open(B, `/groups/${gid}`); await B.getByRole('button', { name: 'Write a reminder' }).first().click();
    await B.getByRole('button', { name: 'Write the reminder' }).click();
    await B.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await B.getByRole('button', { name: 'Copy', exact: true }).click();
    await until('the reminder', () => db(`select count(*) from reminders where group_id='${gid}'`) === '1');
    await B.getByText(/already sent a reminder today/).first().waitFor();
    assert.ok(!/delivered/i.test(await B.locator('body').innerText()));
  });
  step('E2E-09 the creator is not offered to change a joined friend\'s UPI ID', async () => {
    await open(A, `/groups/${gid}/members`); await A.getByRole('button', { name: 'Edit', exact: true }).first().click();
    await A.getByText('only they can change').waitFor(); assert.ok(await A.getByRole('button', { name: 'Has left the group' }).isVisible());
  });
  step('E2E-10 dark mode works and stays after a refresh', async () => {
    await open(A, '/profile/settings'); await A.getByText('Dark', { exact: true }).first().click(); await open(A, `/groups/${gid}`);
    assert.equal(await A.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark'); await A.getByText('Weekend Trip').first().waitFor(); await shot(A, 'group-dark');
    await open(A, `/groups/${gid}/members`); await A.getByRole('button', { name: 'Edit', exact: true }).first().click(); await shot(A, 'members-dark');
  });
  step('E2E-11 after signing out, private pages, Back and storage give nothing away', async () => {
    await open(C, '/profile/settings'); await C.getByRole('button', { name: /Sign out/ }).last().click(); await C.waitForTimeout(800);
    assert.equal(await C.evaluate(() => Object.keys(localStorage).filter((k) => /auth-token/.test(k)).length), 0);
    await C.goBack().catch(() => {}); await C.waitForTimeout(400);
    for (const path of [`/groups/${gid}`, '/settle', '/profile/settings', '/profile/analytics']) { await open(C, path); assert.ok(!/Weekend Trip|Dinner|Chitra/.test(await C.locator('body').innerText()), path); }
  });
  step('E2E-12 signing out while the server is down still removes the session from the device', async () => {
    await open(D, '/profile/settings'); await D.route('**/auth/v1/logout**', (r) => r.fulfill({ status: 503, body: '{}' }));
    await D.getByRole('button', { name: /Sign out/ }).last().click(); await D.waitForTimeout(1500);
    assert.equal(await D.evaluate(() => Object.keys(localStorage).filter((k) => /auth-token/.test(k)).length), 0);
  });
  step('E2E-13 no page errors and no script dialogs in the whole journey', () => assert.deepEqual(problems, []));
});
