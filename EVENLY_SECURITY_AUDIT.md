# Evenly: security audit

31 December 2026. This replaces the report of 30 December.

## 1. Summary

31 problems were found. 21 are fixed in this code and 10 remain (section 6). **The database fixes only take effect on the live site after the two SQL files in section 4 are run in Supabase.** Nothing was changed in the live database, and nobody signed in to the live site.

144 new security tests pass on both versions of the database, next to the 51 unit tests. This does not prove that Evenly is completely secure. It covers what is listed here.

| Severity | Found | Fixed | Remaining |
| --- | :-: | :-: | :-: |
| Critical | 2 | 2 | 0 |
| High | 2 | 2 | 0 |
| Medium | 12 | 10 | 2 |
| Low | 12 | 6 | 6 |
| Informational | 3 | 1 | 2 |
| **All** | **31** | **21** | **10** |

## 2. What was tested, and where

**The app:** a React page, an Express server (`server.ts`) for AI, consent and account deletion, and Supabase for sign-in and data. The page talks to Supabase directly, so the database rules are the real border. All shared changes go through database functions; tables can only be read directly.

**Scope:** sign-up and codes, sessions, profiles, groups and invitations, expenses, settlement, reminders, AI routes, consent, account deletion, database rules, the server, the public side of the live site, dependencies, and secrets in the git history.

**Where:** a throwaway local copy with the real Supabase Auth (gotrue 2.200.0), PostgREST 12.2.8 and Postgres, with invented people. A created the group, B and C were invited, D was an outsider; there was also an admin and a visitor. All checks used normal signed-in sessions, never the service key. Your database can have been set up in two ways, so everything ran on both: “new” (`schema.sql`) and “older” (first setup file and `upgrade_existing.sql`).

**The live site** got only harmless requests without signing in: HTTPS, headers, public settings, private file addresses, and calls without a session (401), with a false one (401) and from another website (403).

## 3. Problems found and fixed

| # | Severity | Problem | Database or part | Shown by |
| :-: | --- | --- | --- | --- |
| 1 | Critical | Anyone signed in with an invite code could enter a group without the creator’s yes, even with an expired or paused code, through a function left over from the first version | older | GRP-15 |
| 2 | Critical | Someone marked as having left could still read their expenses and shares | older | GRP-18 |
| 3 | High | The group creator could replace a joined friend’s UPI ID, and any member could replace the UPI ID of a friend without an account, so payments could go to the wrong person | both | PRO-05, PRO-06 |
| 4 | High | Creating groups, asking to join, letting people in and making a new invite stopped with an error where the pgcrypto extension is in Supabase’s usual place (`extensions`) | both | every GRP test; blocked the first run |
| 5 | Medium | One debt could be marked paid several times, for more than was owed, or both marked paid and recorded as received | both | SET-08 to SET-10 |
| 6 | Medium | Agreement to the terms could not be saved by the consent page (database error), was not required by the database, and could be backdated or given made-up versions | both | CON-01, CON-03, CON-04 |
| 7 | Medium | Deleting an account always failed on new projects. On both, old names or UPI IDs stayed in the change log, a deleted creator still owned the group, and leaving kept UPI ID and phone visible | both | ERA-01 to ERA-04 |
| 8 | Medium | Reminders could be logged to people who owe nothing, after settling, and many times a day | both | REM-03, REM-05 to REM-07 |
| 9 | Medium | `enforce_single_admin.sql` failed on older projects, so its stricter admin rule could not be installed there | older | install run |
| 10 | Medium | UPI IDs, phone numbers and emails typed in an AI question, a reminder or a name were sent to the AI provider | server | AI-01 |
| 11 | Medium | Requests up to 6 MB were read on every address before sign-in was checked, with no per-address limit and no daily AI limit | server | SRV-09 |
| 12 | Medium | Any page hosted on Google’s run.app could show the live site inside a frame and trick people into clicks | server | SRV-11 |
| 13 | Medium | If the server answered with an error during sign-out, the app said “Signed out” but could keep the session on the device (found by reading; the fix is tested) | app | E2E-12 |
| 14 | Medium | A change refused by the database stayed on screen as if it had been saved (found by reading) | app | code |
| 15 | Low | On new projects, reminders were visible to the whole group instead of the sender | new | code |
| 16 | Low | No limit on people per new group, private documents or error reports | both | GRP-04, PRO-12, PRO-13 |
| 17 | Low | Impossible dates were accepted, and people who left could be put on new expenses | both | EXP-12, EXP-20 |
| 18 | Low | On new projects the creator could not delete a group that had expenses | new | GRP-20 |
| 19 | Low | The first database setup file and an old preview were publicly served from the live site (no secrets inside) | server | SRV-12 |
| 20 | Low | The next person on a shared device could see the last person’s phone number in notification settings (found by reading) | app | code |
| 21 | Informational | Visitors and signed-in users held database rights that nothing uses (row rules still blocked them) | both | DB-05, DB-06 |

Whether the live database has numbers 1, 2, 4, 6 and 7 depends on how it was set up. That could not be checked from here.

## 4. Database changes

Run these in the Supabase SQL Editor, in this order:

1. `supabase/enforce_single_admin.sql`
2. `supabase/security_hardening.sql` (always last; it can be repeated)

If the second one says that another file must come first, run that file and try again. Each new check is a trigger named `evenly_guard_*`. The files were also run over a copy filled under the old rules: groups, people, expenses, payments and accounts were the same before and after. Take a backup first anyway.

**What people will notice:** nobody can change a joined friend’s name or UPI ID any more, payments cannot be more than what is owed, and there is at most one reminder a day and three a week per person. When a creator deletes their account, the group passes to the person who has been in it longest; a group that nobody else can open is deleted.

**Row rules:** they are on for every table. Groups, people, expenses and payments can be read only by active members. On older projects an expense is visible only to the people on it, and a payment only to its two people; on new projects both are visible to the group. Private documents, preferences and consent are visible only to their owner. Visitors can read no table and call no function. No row rule was loosened.

## 5. Results by area

| Area | Result |
| --- | --- |
| Sign-in | Wrong, expired, used and replaced codes are refused; wrong password and unknown address look the same; a signed-out session cannot be renewed |
| Groups | The outsider sees nothing; only the creator lets people in, renames, invites and deletes |
| Expenses | Totals, shares, dates and people are checked in the database; a repeated request counts once; a script in a description stays text |
| Settlement | Only the receiver confirms; seven confirmations count once; a confirmed payment cannot be deleted |
| Reminders | Limited as above. The app says that it opened WhatsApp or copied the text, never that a message was delivered |
| AI | Needs a session, saves nothing by itself, drops invented people and amounts, and contact details are removed first. Names, amounts and group names do go to the provider |
| Privacy | Leaving or deleting an account now removes UPI ID and phone. This is not a statement of legal compliance |
| Evenly Plus | Still a prototype, with no billing |
| Deployment | HTTPS, safety headers and refusals work on the live site; no secret was found in the site or the git history |
| Dependencies | `bun audit`: no known problems in 271 packages |

After the changes, the type check, build, 51 unit tests and all 144 security tests pass on both databases.

## 6. What remains

| Severity | Problem |
| --- | --- |
| Medium | On older projects, the group notice “expense edited” shows the description and amount to members who are not on that expense. The table does not record which expense it was, so this needs a design choice. |
| Medium | `send-welcome-notifications` checks and then sends, so two calls at once could send twice; retries are not limited; and without `ALLOWED_ORIGIN` any site may call it. Read only, it could not be run here. |
| Low | “This is wrong” on an expense only changes the screen of the person who pressed it. It never reaches the server or the others. |
| Low | Someone who left a group first and deletes their account later keeps their name in that group, because the link to the account is already gone. |
| Low | A debt to someone who deleted their account can no longer be marked as settled. |
| Low | Phone ownership is not checked for WhatsApp, and 18+ is what the person says. |
| Low | The live server has no service key, so after “Delete my account” the login itself must be removed by hand. The app says so. |
| Low | The Privacy Policy does not name Cloudflare, whose bot check was added to sign-in today. Your call on the wording. |
| Informational | Request limits are kept in the server’s memory: they restart with each deployment and are per server. |
| Informational | AI routes are open if the Supabase settings are missing. On the live site they are set. |

## 7. Not tested

| Test | Status | Why, and what to do |
| --- | --- | --- |
| Signed-in use of the live site and its database | Blocked | Needs a test account; run the SQL first |
| Supabase limits on guessing codes and passwords, and the bot check on the live site | Not tested | Check Authentication → Rate Limits and Bot protection in the dashboard |
| Real email and WhatsApp delivery, and the welcome message function | Not tested | Needs the live providers |
| Answers from the real AI model, including tricking it with instructions | Not tested | A stand-in was used; only the server’s own checks are proven |
| AI requests from the browser | Not tested | The routes were tested directly |
| iPhone, Safari and Firefox | Not tested | Only Chromium at phone size was used |
| Heavy traffic, backups and restore | Not tested | |

**Before relying on Evenly for real groups:** run the two SQL files, check the Supabase limits, and repeat the journey below with two real phones on the live site.

## 8. Every test

“Before” is the result before the fixes, for older / new projects. To get that far, the errors in problems 4 and 6 first had to be repaired in the local copy. “Status” is after the fixes on both databases. “Severity” is of the problem that the test found.

| ID | Feature | Scenario | Expected | Actual | Before | Status | Severity | Evidence in `tests/security/` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GRP-01 | Groups | creator makes Weekend Trip and B and C join through requests | Works as the scenario says | Weekend Trip, 3 members | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-02 | Groups | empty group name is refused | The unwanted action has no effect, as the scenario says | 400 Invalid group name | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-03 | Groups | over-long group name is refused | The unwanted action has no effect, as the scenario says | 400 Invalid group name | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-04 | Groups | a group with 500 people is refused | The unwanted action has no effect, as the scenario says | 400 Maximum group size reached | Fail / Fail | Pass | Low | `database.test.ts` |
| GRP-05 | Groups | a very long group id is refused | The unwanted action has no effect, as the scenario says | 400 Invalid group id | Pass / Fail | Pass | None | `database.test.ts` |
| GRP-06 | Groups | outsider sees nothing of the group in any table | The unwanted action has no effect, as the scenario says | tables with rows visible to D: none | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-07 | Groups | outsider cannot change the group | The unwanted action has no effect, as the scenario says | 400 Not an active member of this group | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-08 | Groups | outsider cannot add people | The unwanted action has no effect, as the scenario says | 400 Not an active member of this group | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-09 | Groups | member who is not the creator cannot rename the group | The unwanted action has no effect, as the scenario says | 400 Only the group owner can rename or close this group | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-10 | Groups | member cannot delete the group | The unwanted action has no effect, as the scenario says | 400 Only the group owner can delete this group | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-11 | Groups | member cannot remove another joined member | The unwanted action has no effect, as the scenario says | 400 Only the group owner can remove joined members | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-12 | Groups | member cannot take over ownership by writing to the table | The unwanted action has no effect, as the scenario says | 403 permission denied for table groups | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-13 | Groups | member cannot manage the invite link | The unwanted action has no effect, as the scenario says | 400 Only the group owner can manage invite links | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-14 | Groups | asking to join does not give access before the creator says yes | The unwanted action has no effect, as the scenario says | 200 | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-15 | Groups | nobody can join with only the code, skipping the creator | The unwanted action has no effect, as the scenario says | 404 Could not find the function public.join_group(p_avatar, p_code, p_member, p_name, p_phone, p_upi) in the schema cache; D can read the group: false | Fail / Pass | Pass | Critical | `database.test.ts` |
| GRP-16 | Groups | a blocked person cannot ask again | The unwanted action has no effect, as the scenario says | 400 Unable to join this group | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-17 | Groups | expired, paused, replaced and made-up invite codes do not work | The unwanted action has no effect, as the scenario says | 400 Invite link is invalid or expired | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-18 | Groups | someone marked as having left can no longer read anything | The unwanted action has no effect, as the scenario says | tables still readable: none | Fail / Pass | Pass | Critical | `database.test.ts` |
| GRP-19 | Groups | leaving is refused while a payment waits, then works and ends access | The unwanted action has no effect, as the scenario says | 400 Resolve pending payment confirmations before leaving this group | Pass / Pass | Pass | None | `database.test.ts` |
| GRP-20 | Groups | the creator can delete a group that has expenses and payments | Works as the scenario says | 204 | Pass / Fail | Pass | Low | `database.test.ts` |
| PRO-01 | Profiles | private profile documents are only readable and writable by their owner | The unwanted action has no effect, as the scenario says | 200, 0 rows; 200, 0 rows | Pass / Pass | Pass | None | `database.test.ts` |
| PRO-02 | Profiles | another user's consent, preferences and answers are hidden | The unwanted action has no effect, as the scenario says | 200, 0 rows; 200, 0 rows | Pass / Pass | Pass | None | `database.test.ts` |
| PRO-03 | Profiles | a member cannot change another joined member's name | The unwanted action has no effect, as the scenario says | 400 You cannot edit another member's account details | Pass / Pass | Pass | None | `database.test.ts` |
| PRO-04 | Profiles | a member cannot change another joined member's UPI ID | The unwanted action has no effect, as the scenario says | 400 You cannot edit another member's account details | Pass / Pass | Pass | None | `database.test.ts` |
| PRO-05 | Profiles | the group creator cannot swap a joined member's UPI ID | The unwanted action has no effect, as the scenario says | 400 Only Friend 1 can change their own UPI ID and phone number; stored UPI is now realb@bank | Fail / Fail | Pass | High | `database.test.ts` |
| PRO-06 | Profiles | a member cannot swap a UPI ID somebody else typed for a friend without an account | The unwanted action has no effect, as the scenario says | 400 Only the group creator or the person who added these details can change them; stored UPI is now ravi@bank | Fail / Fail | Pass | High | `database.test.ts` |
| PRO-07 | Profiles | people can still set their own UPI ID, and the creator can still mark someone as left | Works as the scenario says | 204; 204 | Pass / Pass | Pass | None | `database.test.ts` |
| PRO-14 | Profiles | the creator can add a missing phone number of a joined member, but not replace it | The unwanted action has no effect, as the scenario says | 204; 400 Only Friend 1 can change their own UPI ID and phone number | New test | Pass | None | `database.test.ts` |
| PRO-08 | Profiles | a normal user cannot become admin | The unwanted action has no effect, as the scenario says | 403 permission denied for table app_admins; 403 permission denied for table admin_allowlist | Pass / Pass | Pass | None | `database.test.ts` |
| PRO-09 | Profiles | admin figures are for the admin only | The unwanted action has no effect, as the scenario says | 400 Administrator access required; 403 Administrator access required | Pass / Pass | Pass | None | `database.test.ts` |
| PRO-10 | Profiles | even the admin cannot read other people's groups | The unwanted action has no effect, as the scenario says | 200, 0 rows | Pass / Pass | Pass | None | `database.test.ts` |
| PRO-11 | Profiles | a UPI ID that is really a script is refused | The unwanted action has no effect, as the scenario says | 400 Invalid UPI ID format | Pass / Pass | Pass | None | `database.test.ts` |
| PRO-12 | Profiles | a user cannot fill the database through their own documents | The unwanted action has no effect, as the scenario says | 400 This document is too large | Pass / Fail | Pass | Low | `database.test.ts` |
| PRO-13 | Profiles | a user cannot flood error reports | The unwanted action has no effect, as the scenario says | 50 rows stored from 200 tries, last answer 400 Too many error reports today | Not valid | Pass | None | `database.test.ts` |
| EXP-01 | Expenses | Dinner of 1,200 paid by B is 400 each | Works as the scenario says | 204 | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-02 | Expenses | refused: zero amount | The unwanted action has no effect, as the scenario says | 400 Invalid expense amount | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-03 | Expenses | refused: negative amount | The unwanted action has no effect, as the scenario says | 400 Invalid expense amount | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-04 | Expenses | refused: text amount | The unwanted action has no effect, as the scenario says | 400 invalid input syntax for type bigint: "lots" | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-05 | Expenses | refused: fraction of a paisa | The unwanted action has no effect, as the scenario says | 400 invalid input syntax for type bigint: "100.5" | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-06 | Expenses | refused: amount above the limit | The unwanted action has no effect, as the scenario says | 400 Invalid expense amount | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-07 | Expenses | refused: shares that do not add up | The unwanted action has no effect, as the scenario says | 400 Shares must add up exactly to the expense total | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-08 | Expenses | refused: one negative share that balances the sum | The unwanted action has no effect, as the scenario says | 400 Each share must be a positive whole paise amount | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-09 | Expenses | refused: empty description | The unwanted action has no effect, as the scenario says | 400 Invalid expense description | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-10 | Expenses | refused: share for someone outside the group | The unwanted action has no effect, as the scenario says | 400 Share participant is not in this group | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-11 | Expenses | refused: payer outside the group | The unwanted action has no effect, as the scenario says | 400 Payer is not in this group | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-12 | Expenses | refused: a date that does not exist | The unwanted action has no effect, as the scenario says | 400 Invalid expense date | Fail / Fail | Pass | Low | `database.test.ts` |
| EXP-13 | Expenses | refused: unknown split type | The unwanted action has no effect, as the scenario says | 400 Invalid split mode | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-14 | Expenses | outsider cannot add, read, edit or delete an expense | The unwanted action has no effect, as the scenario says | 400 Not an active member of this group; 400 Not an active member of this group | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-15 | Expenses | a member who neither added nor paid cannot edit or delete it | The unwanted action has no effect, as the scenario says | 400 Only the person who added or paid this expense can change it; 400 Only the person who added or paid this expense can delete it | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-16 | Expenses | rows cannot be written past the checks | The unwanted action has no effect, as the scenario says | 403, 403 permission denied for table expenses; 403, 403 permission denied for table expense_shares | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-17 | Expenses | sending the same expense twice counts once | Works as the scenario says | balance grew by 300 | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-18 | Expenses | editing an outdated copy is refused | The unwanted action has no effect, as the scenario says | 400 Conflict: expense was updated by someone else | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-19 | Expenses | one bad change in a list undoes the whole list | Works as the scenario says | 400 Invalid expense amount | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-20 | Expenses | someone who left cannot be put on a new expense | The unwanted action has no effect, as the scenario says | 400 Someone on this expense has left the group; 400 The person who paid has left this group | Fail / Fail | Pass | Low | `database.test.ts` |
| EXP-21 | Expenses | an old expense with someone who left can still be corrected | Works as the scenario says | 204 | Pass / Pass | Pass | None | `database.test.ts` |
| EXP-22 | Expenses | a script in the description is stored as plain text | Works as the scenario says | 204 | Pass / Pass | Pass | None | `database.test.ts` |
| SET-01 | Settlement | B owes A 300, marks it paid, A confirms once, balance is zero for both | Works as the scenario says | 204; 204 | Pass / Pass | Pass | None | `database.test.ts` |
| SET-02 | Settlement | part payment leaves the rest open | Works as the scenario says | 204 | Pass / Pass | Pass | None | `database.test.ts` |
| SET-03 | Settlement | payer, other member and outsider cannot confirm | The unwanted action has no effect, as the scenario says | 400 Only the recipient can confirm or reject this payment; 400 Only the recipient can confirm or reject this payment | Pass / Pass | Pass | None | `database.test.ts` |
| SET-04 | Settlement | payer cannot create an already confirmed payment | The unwanted action has no effect, as the scenario says | 400 Only the recipient can record money received; 400 Only the recipient can record money received | Pass / Pass | Pass | None | `database.test.ts` |
| SET-05 | Settlement | nobody can mark a payment as somebody else | The unwanted action has no effect, as the scenario says | 400 Only the payer can mark a payment as paid | Pass / Pass | Pass | None | `database.test.ts` |
| SET-06 | Settlement | confirming twice, also at the same moment, counts once | Works as the scenario says | open balance after 7 confirmations: 0 | Pass / Pass | Pass | None | `database.test.ts` |
| SET-07 | Settlement | zero, negative and text amounts are refused | The unwanted action has no effect, as the scenario says | 400 Invalid settlement amount; 400 Invalid settlement amount | Pass / Pass | Pass | None | `database.test.ts` |
| SET-08 | Settlement | paying more than is owed is refused | The unwanted action has no effect, as the scenario says | 400 This is more than the amount still owed; 400 This is more than the amount still owed | Fail / Fail | Pass | Medium | `database.test.ts` |
| SET-09 | Settlement | six payments of the full amount sent together are kept once | Works as the scenario says | 1 payments of 300 recorded for one debt of 300 | Fail / Fail | Pass | Medium | `database.test.ts` |
| SET-10 | Settlement | a debt cannot be marked paid and also recorded as received | The unwanted action has no effect, as the scenario says | open balance 0 | Fail / Fail | Pass | Medium | `database.test.ts` |
| SET-11 | Settlement | the amount, payer and receiver of a payment cannot be changed while confirming | The unwanted action has no effect, as the scenario says | stored amount t\|10000 | Pass / Pass | Pass | None | `database.test.ts` |
| SET-12 | Settlement | a payment id from one group cannot be confirmed through another group | The unwanted action has no effect, as the scenario says | still waiting in its own group | Pass / Pass | Pass | None | `database.test.ts` |
| SET-13 | Settlement | confirmed payments cannot be deleted, and claims only by the payer or creator | The unwanted action has no effect, as the scenario says | 400 Only the payer can withdraw this claim; 400 Only pending payment claims can be withdrawn | Pass / Pass | Pass | None | `database.test.ts` |
| SET-14 | Settlement | receiver can say not received, payer can then mark it again | The unwanted action has no effect, as the scenario says | 204; 204 | Pass / Pass | Pass | None | `database.test.ts` |
| SET-15 | Settlement | a confirmation can be taken back within the hour, not after | The unwanted action has no effect, as the scenario says | 204; 400 Confirmation can only be undone within 1 hour | Pass / Pass | Pass | None | `database.test.ts` |
| SET-16 | Settlement | a claim is confirmable after the expense was reduced | Works as the scenario says | 204 | Pass / Pass | Pass | None | `database.test.ts` |
| REM-01 | Reminders | the person who is owed can log a reminder | Works as the scenario says | 204 | Pass / Pass | Pass | None | `database.test.ts` |
| REM-02 | Reminders | outsider cannot | The unwanted action has no effect, as the scenario says | 400 Not an active member of this group | Pass / Pass | Pass | None | `database.test.ts` |
| REM-03 | Reminders | a member who is owed nothing by that person cannot | The unwanted action has no effect, as the scenario says | 400 You can only remind someone who owes you money | Fail / Fail | Pass | Medium | `database.test.ts` |
| REM-04 | Reminders | cannot remind someone outside the group | The unwanted action has no effect, as the scenario says | 400 Reminder recipient is not in this group | Pass / Pass | Pass | None | `database.test.ts` |
| REM-05 | Reminders | cannot remind after the debt is settled | The unwanted action has no effect, as the scenario says | 400 You can only remind someone who owes you money | Fail / Fail | Pass | Medium | `database.test.ts` |
| REM-06 | Reminders | ten reminders in a row are kept as one | Works as the scenario says | 1 stored | Fail / Fail | Pass | Medium | `database.test.ts` |
| REM-07 | Reminders | a second reminder the same day and a fourth in a week are refused | The unwanted action has no effect, as the scenario says | 400 You already sent a reminder today; 204 | Fail / Fail | Pass | Medium | `database.test.ts` |
| REM-08 | Reminders | a failed reminder leaves the money untouched | Works as the scenario says | still 300 | Pass / Pass | Pass | None | `database.test.ts` |
| CON-01 | Consent | without agreeing to the terms and 18+, groups cannot be made or joined | The unwanted action has no effect, as the scenario says | create 400 Please accept the Terms of Use and Privacy Policy and confirm you are 18 or older first; join 400 Please accept the Terms of Use and Privacy Policy and confirm | Fail / Fail | Pass | Medium | `database.test.ts` |
| CON-02 | Consent | saying no to the age question is not stored as consent | The unwanted action has no effect, as the scenario says | 400 Age confirmation (18+) and policy acceptance are required | Pass / Pass | Pass | None | `database.test.ts` |
| CON-03 | Consent | a consent record cannot be backdated, changed or removed by the user | The unwanted action has no effect, as the scenario says | 403 permission denied for table user_consents; 403, 403 permission denied for table user_consents | Fail / Fail | Pass | Medium | `database.test.ts` |
| CON-04 | Consent | made-up policy versions are refused | The unwanted action has no effect, as the scenario says | 400 Valid Terms of Use and Privacy Policy versions are required | Fail / Fail | Pass | Medium | `database.test.ts` |
| ERA-01 | Account deletion | erasing an account works and removes name, UPI and phone everywhere, also from the change log | Works as the scenario says | 204; traces left for the group: none | Fail / Fail | Pass | Medium | `database.test.ts` |
| ERA-02 | Account deletion | when the creator erases their account, the group passes to someone who is still in it | Works as the scenario says | 204; new owner is the remaining member | Fail / Fail | Pass | Medium | `database.test.ts` |
| ERA-04 | Account deletion | a group nobody else can open goes with its creator, and the login itself can be deleted | The unwanted action has no effect, as the scenario says | 204 | New test | Pass | None | `database.test.ts` |
| ERA-03 | Account deletion | leaving a group takes your UPI ID and phone number with you | Works as the scenario says | 204; still visible: false | Fail / Fail | Pass | Medium | `database.test.ts` |
| DB-01 | Database | a visitor without an account reads no table | The unwanted action has no effect, as the scenario says | tables with rows for a visitor: none | Pass / Pass | Pass | None | `database.test.ts` |
| DB-02 | Database | a visitor cannot call any function | The unwanted action has no effect, as the scenario says | 401 permission denied for function find_group; 401 permission denied for function create_group | Pass / Pass | Pass | None | `database.test.ts` |
| DB-03 | Database | expired, wrongly signed and unsigned tokens are refused | The unwanted action has no effect, as the scenario says | 401 JWT expired; 401 JWSError JWSInvalidSignature | Pass / Pass | Pass | None | `database.test.ts` |
| DB-04 | Database | row level security is on for every table | Works as the scenario says | tables without it: none | Pass / Pass | Pass | None | `database.test.ts` |
| DB-05 | Database | visitors hold no table rights at all, and signed-in users cannot write to shared tables | The unwanted action has no effect, as the scenario says | none | Fail / Fail | Pass | Informational | `database.test.ts` |
| DB-06 | Database | every privileged function has a fixed search path and is closed to visitors | The unwanted action has no effect, as the scenario says | none open | Fail / Fail | Pass | Informational | `database.test.ts` |
| DB-07 | Database | mass assignment: extra fields in a request are ignored | Works as the scenario says | 204 | Pass / Pass | Pass | None | `database.test.ts` |
| DB-08 | Database | SQL inside values is only text | The unwanted action has no effect, as the scenario says | 200, [] | Pass / Pass | Pass | None | `database.test.ts` |
| AUT-01 | Sign-in | the right code confirms the address and signs in | Works as the scenario says | 200, session: true | Not run | Pass | None | `auth.test.ts` |
| AUT-02 | Sign-in | no sign-in before the code is entered | The unwanted action has no effect, as the scenario says | 400 Email not confirmed | Not run | Pass | None | `auth.test.ts` |
| AUT-03 | Sign-in | wrong, short, empty and text codes are refused | The unwanted action has no effect, as the scenario says | 403 Token has expired or is invalid; 403 Token has expired or is invalid | Not run | Pass | None | `auth.test.ts` |
| AUT-04 | Sign-in | a used code does not work again | The unwanted action has no effect, as the scenario says | 403 Token has expired or is invalid | Not run | Pass | None | `auth.test.ts` |
| AUT-05 | Sign-in | an expired code is refused | The unwanted action has no effect, as the scenario says | 403 Token has expired or is invalid | Not run | Pass | None | `auth.test.ts` |
| AUT-06 | Sign-in | a new code replaces the old one, and asking again at once is refused | The unwanted action has no effect, as the scenario says | at once 429 For security purposes, you can only request this after 0 seconds. | Not run | Pass | None | `auth.test.ts` |
| AUT-07 | Sign-in | a code for one address does not confirm another | The unwanted action has no effect, as the scenario says | 403 Token has expired or is invalid | Not run | Pass | None | `auth.test.ts` |
| AUT-08 | Sign-in | signing up with an address in use gives no session and does not change the password | The unwanted action has no effect, as the scenario says | 200, session: false | Not run | Pass | None | `auth.test.ts` |
| AUT-09 | Sign-in | malformed addresses and short passwords are refused | The unwanted action has no effect, as the scenario says | 400 Unable to validate email address: invalid format; 400 Unable to validate email address: invalid format | Not run | Pass | None | `auth.test.ts` |
| AUT-10 | Sign-in | consent and 18+ given at sign-up are stored, and missing consent stores nothing | The unwanted action has no effect, as the scenario says | All checks held | Not run | Pass | None | `auth.test.ts` |
| AUT-11 | Sign-in | wrong password and unknown address give the same answer | Works as the scenario says | 400 Invalid login credentials / 400 Invalid login credentials | Not run | Pass | None | `auth.test.ts` |
| AUT-12 | Sign-in | after signing out the session cannot be renewed or used with Auth | The unwanted action has no effect, as the scenario says | renew 400 Invalid Refresh Token: Refresh Token Not Found; user 403 Session from session_id claim in JWT does not exist | Not run | Pass | None | `auth.test.ts` |
| AUT-13 | Sign-in | refreshing gives a working session | Works as the scenario says | All checks held | Not run | Pass | None | `auth.test.ts` |
| AUT-14 | Sign-in | the same answer for a password reset of a known and an unknown address | Works as the scenario says | 200 / 200 | Not run | Pass | None | `auth.test.ts` |
| SRV-01 | Server | /api/ai/ask refuses a visitor and a made-up token | The unwanted action has no effect, as the scenario says | 401 not_signed_in; 401 invalid_session | Pass | Pass | None | `server.test.ts` |
| SRV-02 | Server | /api/ai/remind refuses a visitor and a made-up token | The unwanted action has no effect, as the scenario says | 401 not_signed_in; 401 invalid_session | Pass | Pass | None | `server.test.ts` |
| SRV-03 | Server | /api/ai/parse-expense refuses a visitor and a made-up token | The unwanted action has no effect, as the scenario says | 401 not_signed_in; 401 invalid_session | Pass | Pass | None | `server.test.ts` |
| SRV-04 | Server | /api/ai/scan-bill refuses a visitor and a made-up token | The unwanted action has no effect, as the scenario says | 401 not_signed_in; 401 invalid_session | Pass | Pass | None | `server.test.ts` |
| SRV-05 | Server | /api/consent refuses a visitor and a made-up token | The unwanted action has no effect, as the scenario says | 401 not_signed_in; 401 invalid_session | Pass | Pass | None | `server.test.ts` |
| SRV-06 | Server | /api/account/delete refuses a visitor and a made-up token | The unwanted action has no effect, as the scenario says | 401 not_signed_in; 401 invalid_session | Pass | Pass | None | `server.test.ts` |
| SRV-07 | Server | requests from another website are refused | The unwanted action has no effect, as the scenario says | 403 forbidden_origin | Pass | Pass | None | `server.test.ts` |
| SRV-08 | Server | broken JSON and unsafe keys give 400 without inner details | Works as the scenario says | 400 {"code":"bad_json","message":"Malformed request body."}; 400 {"code":"invalid_input","message":"Invalid request payload."} | Pass | Pass | None | `server.test.ts` |
| SRV-09 | Server | oversized text gets 413 | Works as the scenario says | 413 payload_too_large | Fail | Pass | Medium | `server.test.ts` |
| SRV-10 | Server | unknown API addresses give 404, not the page | The unwanted action has no effect, as the scenario says | 404 not_found | Pass | Pass | None | `server.test.ts` |
| SRV-11 | Server | safety headers are set and other sites cannot frame the app | The unwanted action has no effect, as the scenario says | frame-ancestors 'self' | Fail | Pass | Medium | `server.test.ts` |
| SRV-12 | Server | public settings hold no secret, and private files are not served | The unwanted action has no effect, as the scenario says | All checks held | Not comparable | Pass | None | `server.test.ts` |
| SRV-13 | Server | consent: old version or no age confirmation is refused, the right one is saved | The unwanted action has no effect, as the scenario says | 400 consent_required; 400 version_mismatch | Pass | Pass | None | `server.test.ts` |
| SRV-14 | Server | deleting an account needs confirmation, only touches the caller, and says honestly that the login remains | The unwanted action has no effect, as the scenario says | 400 confirmation_required; 200 | Pass | Pass | None | `server.test.ts` |
| AI-01 | AI assistant | email, UPI ID and phone number never reach the AI provider, from any field | The unwanted action has no effect, as the scenario says | 3 requests reached the stand-in | Fail | Pass | Medium | `server.test.ts` |
| AI-02 | AI assistant | empty question, missing reminder details and wrong files are refused before the AI is asked | The unwanted action has no effect, as the scenario says | 400 invalid_input; 400 invalid_input | Pass | Pass | None | `server.test.ts` |
| AI-03 | AI assistant | made-up people, negative and huge amounts from the AI are dropped | Works as the scenario says | {"merchant":"Dinner","desc":"Dinner","amount":null,"tax":0,"serviceCharge":0,"paidBy":null,"participants":["B"],"items":[],"date":null,"notes":""} | Pass | Pass | None | `server.test.ts` |
| AI-04 | AI assistant | unreadable answers and provider errors give a plain message without details | Works as the scenario says | 502 invalid_ai_output; 502 ai_failed | Pass | Pass | None | `server.test.ts` |
| AI-05 | AI assistant | asking for a draft saves nothing | The unwanted action has no effect, as the scenario says | All checks held | Pass | Pass | None | `server.test.ts` |
| AI-06 | AI assistant | without an AI key the server says so instead of inventing an answer | Works as the scenario says | 503 ai_unavailable | Pass | Pass | None | `server.test.ts` |
| AI-07 | AI assistant | too many requests get 429 with a waiting time | Works as the scenario says | 10 of 30 refused | Pass | Pass | None | `server.test.ts` |
| E2E-01 | Browser journey | A, B, C and D register with a code (a wrong one is refused) and their agreement is saved | The unwanted action has no effect, as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-02 | Browser journey | A creates Weekend Trip | Works as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-03 | Browser journey | B and C ask to join and A lets them in | Works as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-04 | Browser journey | A adds Dinner of 1,200 paid by B; a zero amount is refused first | The unwanted action has no effect, as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-05 | Browser journey | A, B and C see 400; D sees nothing, also with the direct address | The unwanted action has no effect, as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-06 | Browser journey | a script typed as a description is shown as text and does not run | The unwanted action has no effect, as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-07 | Browser journey | A cannot mark 5,000 as paid, marks 400, is not offered it again, B confirms, the balance is zero for both | The unwanted action has no effect, as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-08 | Browser journey | B writes a reminder to C; a second one the same day is stopped, and nothing claims it was delivered | The unwanted action has no effect, as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-09 | Browser journey | the creator is not offered to change a joined friend's UPI ID | The unwanted action has no effect, as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-10 | Browser journey | dark mode works and stays after a refresh | Works as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-11 | Browser journey | after signing out, private pages, Back and storage give nothing away | The unwanted action has no effect, as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-12 | Browser journey | signing out while the server is down still removes the session from the device | Works as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |
| E2E-13 | Browser journey | no page errors and no script dialogs in the whole journey | The unwanted action has no effect, as the scenario says | All checks held | Not run | Pass | None | `../e2e/journey.test.ts` |

## 9. Files changed

- Database: new `security_hardening.sql`; repairs in `schema.sql`, `upgrade_existing.sql`, `legal_consent_migration.sql`, `enforce_single_admin.sql`
- Server: `server.ts`
- App: `evenlyStore.ts`, `MembersScreen.tsx`, `AssistantScreen.tsx`
- Moved out of the public folder: `docs/archive/`
- Tests: `tests/security/`, `tests/e2e/`, `package.json`, `bun.lock` (Playwright added for tests only)
- Documents: this report and `README.md`

How to run the tests is in the README.
