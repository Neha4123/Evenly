// Sign-up codes, passwords and sessions against the local Supabase Auth from stack.sh.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { auth, id, mailCode, makeUser, PASSWORD, refused, signIn, sql, User, why } from './helpers';

const signUp = (email: string, password = PASSWORD, data: Record<string, unknown> = {}) => auth('/signup', { email, password, data });
const verify = (email: string, token: string) => auth('/verify', { type: 'signup', email, token });
const mail = () => `${id('new')}@example.com`;
const other = (code: string) => String((Number(code) + 1) % 1e6).padStart(6, '0');

describe('Sign-up and email codes', () => {
  it('AUT-01 the right code confirms the address and signs in', async (t) => {
    const e = mail();
    assert.ok(!refused(await signUp(e)));
    const r = await verify(e, await mailCode(e));
    t.diagnostic(`actual: ${r.status}, session: ${Boolean(r.body.access_token)}`);
    assert.ok(r.body.access_token);
  });
  it('AUT-02 no sign-in before the code is entered', async (t) => {
    const e = mail(); await signUp(e);
    const r = await auth('/token?grant_type=password', { email: e, password: PASSWORD });
    t.diagnostic(`actual: ${why(r)}`); assert.ok(refused(r));
  });
  it('AUT-03 wrong, short, empty and text codes are refused', async (t) => {
    const e = mail(); await signUp(e);
    const code = await mailCode(e);
    for (const c of [other(code), code.slice(0, 5), '', 'abcdef']) { const r = await verify(e, c); t.diagnostic(`actual: ${why(r)}`); assert.ok(refused(r)); }
  });
  it('AUT-04 a used code does not work again', async (t) => {
    const e = mail(); await signUp(e);
    const code = await mailCode(e); await verify(e, code);
    const r = await verify(e, code); t.diagnostic(`actual: ${why(r)}`); assert.ok(refused(r));
  });
  it('AUT-05 an expired code is refused', async (t) => {
    const e = mail(); await signUp(e);
    const code = await mailCode(e);
    sql(`update auth.users set confirmation_sent_at = now() - interval '2 hours' where email='${e}'; update auth.one_time_tokens set created_at = now() - interval '2 hours', updated_at = now() - interval '2 hours'`);
    const r = await verify(e, code); t.diagnostic(`actual: ${why(r)}`); assert.ok(refused(r));
  });
  it('AUT-06 a new code replaces the old one, and asking again at once is refused', async (t) => {
    const e = mail(); await signUp(e);
    const first = await mailCode(e);
    const soon = await auth('/resend', { type: 'signup', email: e });
    t.diagnostic(`actual: at once ${why(soon)}`); assert.equal(soon.status, 429);
    await new Promise((r) => setTimeout(r, 1200));
    assert.ok(!refused(await auth('/resend', { type: 'signup', email: e })));
    const second = await mailCode(e, first);
    assert.ok(refused(await verify(e, first)), 'the old code still works');
    assert.ok(!refused(await verify(e, second)));
  });
  it('AUT-07 a code for one address does not confirm another', async (t) => {
    const e = mail(), f = mail(); await signUp(e); await signUp(f);
    const r = await verify(f, await mailCode(e)); t.diagnostic(`actual: ${why(r)}`); assert.ok(refused(r));
  });
  it('AUT-08 signing up with an address in use gives no session and does not change the password', async (t) => {
    const u = await makeUser('taken');
    const r = await signUp(u.email, 'Another-pass-9912');
    t.diagnostic(`actual: ${r.status}, session: ${Boolean(r.body.access_token)}`);
    assert.ok(!r.body.access_token);
    assert.ok(refused(await auth('/token?grant_type=password', { email: u.email, password: 'Another-pass-9912' })));
    await signIn(u.email);
  });
  it('AUT-09 malformed addresses and short passwords are refused', async (t) => {
    for (const [e, p] of [['nonsense', PASSWORD], ['a@', PASSWORD], [mail(), 'short']]) { const r = await signUp(e, p); t.diagnostic(`actual: ${why(r)}`); assert.ok(refused(r)); }
  });
  it('AUT-10 consent and 18+ given at sign-up are stored, and missing consent stores nothing', async () => {
    const e = mail(), f = mail();
    await signUp(e, PASSWORD, { terms_version: 'v1.0', privacy_version: 'v1.0', age_confirmed: true }); await signUp(f);
    const n = (x: string) => sql(`select count(*) from user_consents c join auth.users u on u.id=c.user_id where u.email='${x}'`);
    assert.equal(n(e), '1'); assert.equal(n(f), '0');
  });
});

describe('Sessions', () => {
  it('AUT-11 wrong password and unknown address give the same answer', async (t) => {
    const u = await makeUser('same');
    const a = await auth('/token?grant_type=password', { email: u.email, password: 'wrong-pass-11' });
    const b = await auth('/token?grant_type=password', { email: mail(), password: 'wrong-pass-11' });
    t.diagnostic(`actual: ${why(a)} / ${why(b)}`); assert.equal(why(a), why(b)); assert.ok(refused(a));
  });
  it('AUT-12 after signing out the session cannot be renewed or used with Auth', async (t) => {
    const u = await makeUser('out');
    assert.ok(!refused(await auth('/logout', {}, u.token)));
    const renew = await auth('/token?grant_type=refresh_token', { refresh_token: u.refresh });
    const me = await auth('/user', undefined, u.token, 'GET');
    t.diagnostic(`actual: renew ${why(renew)}; user ${why(me)}`); assert.ok(refused(renew) && refused(me));
  });
  it('AUT-13 refreshing gives a working session', async () => {
    const u = await makeUser('fresh');
    const r = await auth('/token?grant_type=refresh_token', { refresh_token: u.refresh });
    assert.ok(Array.isArray((await new User(u.email, u.id, r.body.access_token).get('groups')).body));
  });
  it('AUT-14 the same answer for a password reset of a known and an unknown address', async (t) => {
    const u = await makeUser('reset');
    const a = await auth('/recover', { email: u.email }); const b = await auth('/recover', { email: mail() });
    t.diagnostic(`actual: ${a.status} / ${b.status}`); assert.equal(a.status, b.status);
  });
});
