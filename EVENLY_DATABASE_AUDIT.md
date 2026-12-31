# Evenly: database audit

31 December 2026. It builds on [EVENLY_SECURITY_AUDIT.md](EVENLY_SECURITY_AUDIT.md) and does not repeat its 137 tests.

## 1. Executive summary

**Evenly’s sums are right, but the database lost, hid or refused records in some situations.** 21 problems were found: 6 high, 10 medium and 5 low. All 21 are fixed in this code. 15 risks remain (section 12).

- The balances agreed in four separate calculations, before and after the fixes.
- The worst problems: a group with more than 1,000 expenses showed a wrong balance, a repeated request could overwrite somebody’s correction, and a confirmed payment could disappear without a trace.
- 82 new database tests: 81 pass and 1 was not run on the older setup; 80 pass and 2 were not run on the new setup. None fail.

**Is it ready for production? Not yet.** Automatic backups, a tested restore on Supabase and alerts are missing. The database fixes were installed on the live project on 31 December 2026. The fixes in the page (D-01 and D-02) go live when this code is merged.

The audit itself changed nothing in the live database. All load and failure tests used a throwaway local copy with invented people.

## 2. Architecture

```mermaid
flowchart LR
  P[Page in the browser] -->|sign in| A[Supabase Auth]
  P -->|read tables, call functions| R[Supabase web API]
  P -->|AI, consent, account deletion| S[Express server on Render]
  S --> R
  R -->|row rules decide what is read| D[(Postgres)]
  R -->|functions make every shared change| D
  D --> L[Money log and health check]
```

- The page talks to the database directly, so **the database rules are the real border**.
- Shared changes go through functions such as `change_group`, `create_group`, `answer_request`, `leave_group` and `erase_me`. One call is one transaction.
- Money is stored in whole paise as `bigint`. Balances are never stored; they are calculated from expenses and confirmed payments.
- Evenly records payments between friends. It moves no money. The states are: marked as paid, then confirmed or rejected by the receiver.
- A database can have been set up in two ways: “new” (`schema.sql`) or “older” (first setup file, then `upgrade_existing.sql`). On an older one, members only see expenses they are part of. Everything was tested on both.

## 3. Tables and relationships

```mermaid
erDiagram
  AUTH_USERS ||--o{ GROUPS : owns
  AUTH_USERS |o--o{ MEMBERS : "is linked to"
  GROUPS ||--o{ MEMBERS : has
  GROUPS ||--o{ EXPENSES : has
  GROUPS ||--o{ SETTLEMENTS : has
  GROUPS ||--o{ JOIN_REQUESTS : receives
  GROUPS ||--o{ NOTICES : has
  GROUPS ||--o{ GROUP_LOG : has
  MEMBERS ||--o{ EXPENSES : "paid by, added by"
  MEMBERS ||--o{ EXPENSE_SHARES : owes
  MEMBERS ||--o{ SETTLEMENTS : "from, to"
  MEMBERS ||--o| MEMBER_CONTACTS : "UPI and phone"
  EXPENSES ||--|{ EXPENSE_SHARES : "is split into"
  EXPENSES ||--o{ SHARE_CHANGES : "history of"
  AUTH_USERS ||--o{ REMINDERS : sends
  AUTH_USERS ||--o{ USER_CONSENTS : agrees
  AUTH_USERS ||--o| PRIVATE_DOCS : "own settings"
```

| Table | What it guarantees |
| --- | --- |
| `groups` | Unique invite code; an owner who cannot be removed by accident |
| `members` | One account once per group; a person with expenses cannot be deleted, only marked as left |
| `expenses` | More than ₹1, whole paise; payer and author belong to the same group |
| `expense_shares` | One part per person per expense, above zero, only for people in the group; **now: parts equal the total** |
| `settlements` | Payer and receiver differ and are in the group; known status; **now: amount and people never change, status and time agree** |
| `app.money_log` (new) | Rows can only be added. Ids, amounts and statuses, no names, notes or contact details |
| `reminders`, `join_requests`, `notices`, `group_log`, `share_changes` | Belong to a group and disappear with it |
| `user_consents`, `notification_*`, `private_docs`, `plus_answers`, `error_reports`, `app_admins` | Belong to an account |

There are no numbered migrations. The files in `supabase/` are run by hand, in the order in the README (R-11).

## 4. Security findings

| Checked | Result |
| --- | --- |
| Row rules on every table, visitors without rights | Held (DBA-01, DBA-02) |
| Members of one group reading or changing another, former members, admins, tampered requests, separate accounts A to D | Held (137 tests in `tests/security`) |
| Functions with owner rights | All have a fixed search path, and none builds SQL from typed text (DBA-03 to DBA-05) |
| Service key | Not in the page, the repository or the public settings (SRV-12) |
| A removed person’s change that was already on its way | **Was accepted on the older setup, fixed** (D-04) |
| Leaving rules | **Could be skipped, fixed** (D-11) |
| Payment notes of others | **The creator could rewrite them, fixed** (D-17) |
| Private details in the server log | **A refused new group wrote name, UPI ID and phone into it on a new setup, fixed** (D-13) |

## 5. Financial findings

The balance was calculated in four ways and compared after 400 random changes by four people (DBF-06): a simple book kept by the test, plain SQL, the database function, and the app’s own code. All were equal and every group added up to zero.

To check it yourself, this query uses none of the app’s functions. The balances of each group must add up to 0:

```sql
with moves as (
  select e.group_id, s.member_id as owes, e.paid_by as gets, s.amount::numeric as paise
    from expenses e join expense_shares s on s.group_id = e.group_id and s.expense_id = e.id
   where not e.cancelled and s.member_id <> e.paid_by
  union all
  select group_id, to_member, from_member, amount from settlements where status = 'confirmed'
), sides as (
  select group_id, owes as member_id, -paise as paise from moves
  union all select group_id, gets, paise from moves
)
select group_id, member_id, sum(paise) as balance_in_paise from sides group by 1, 2 order by 1, 2;
```

`select * from app.health_check();` runs ten checks at once. Every row should say 0.

**Rounding:** leftover paise go one by one to the first people. ₹100 between three is 33.34 + 33.33 + 33.33. 10,000 random splits added up exactly.

**Repeated requests:** the page creates the id of each expense, payment and group. A second request with the same id is recognised, so a lost answer or a double press cannot count twice.

## 6. Simultaneous use, and why each method was chosen

| Method | Used for | Why this one |
| --- | --- | --- |
| Lock on the group row | Every change in a group | The balance depends on all expenses and payments, so locking one expense is not enough. Other groups are not slowed down |
| Checking membership again after the wait | A person removed meanwhile | The answer may have changed while waiting for the lock |
| Version number per expense | Two people editing the same expense | The second person must see the newer version. A lock cannot protect somebody who has a form open for minutes |
| Id made by the page | Repeated requests | It works even when the first answer was lost |
| Unique rules | One account per group, one id per record | The last safety net, whatever the code does |
| Check at the end of the transaction | Total equals parts | They are written one after the other, so an earlier check would always fail |
| Fixed lock order | Account deletion over several groups | Two deletions cannot wait for each other |
| One transaction per request | Up to 200 changes together | All or nothing (DBX-12, DBX-13) |

The strictest Postgres mode (serializable) was not chosen: it needs automatic retries in the page, and the group lock already gives the same result here.

## 7. Performance findings

Test data: 2,001 groups and 220,000 expenses; the largest group has 20,000. Times are from the local test computer, so compare them with each other and not with the live site.

| Test | Older before | Older after | New before | New after | Postgres 17 after |
| --- | --: | --: | --: | --: | --: |
| DBP-01 reading all expenses of a group with 20,000 | 400 ms | 33 ms | 152 ms | 7 ms | 35 ms |
| DBP-02 reading all 100,000 shares of that group | 1752 ms | 29 ms | 742 ms | 16 ms | 33 ms |
| DBP-03 reading the newest 50 expenses | 3 ms | 33 ms | 1 ms | 1 ms | 34 ms |
| DBP-04 reading the list of my groups among 2,001 | 16 ms, reads all of groups | 1 ms | 18 ms, reads all of groups | 1 ms | 1 ms |
| DBP-05 reading the people in all my groups | 75 ms, reads all of members | 1 ms | 78 ms, reads all of members | 1 ms | 1 ms |
| DBP-06 reading open join requests | 0 ms, reads all of join_requests | 0 ms, reads all of join_requests | 0 ms, reads all of join_requests | 0 ms, reads all of join_requests | 0 ms, reads all of join_requests |
| DBP-07 opening the app with the 20,000-expense group | 864 ms, 0.5 MB | 91 ms, 0.5 MB | 733 ms, 0.7 MB | 85 ms, 0.7 MB | 83 ms, 0.5 MB |
| DBP-08 adding an expense to the 20,000-expense group | 9 ms | 10 ms | 8 ms | 12 ms | 10 ms |
| DBP-09 marking a payment in the 20,000-expense group | 43 ms | 42 ms | 42 ms | 42 ms | 50 ms |
| DBP-10 200 people saving in different groups at once | 316 ms, 0 errors | 330 ms, 0 errors | 304 ms, 0 errors | 325 ms, 0 errors | 399 ms, 0 errors |
| DBP-11 the owner’s health check over everything | none | 0 problems, 4664 ms | none | 0 problems, 4540 ms | 0 problems, 5159 ms |

- The reads were slow because the row rules were worked out again for each row. They now run once per request, with the same outcome.
- **One read became slower:** the newest 50 expenses went from about 3 to 32 ms. It stays within the limit of the test.
- The page loads each kind of record for all groups in one request, so requests do not grow with the number of groups. A very large group needs extra requests of 1,000 records.
- Requests go through the web API, which shares a small number of database connections. 200 people saving at once gave no errors.

## 8. Backup and recovery findings

| | State |
| --- | --- |
| **Tested here, on the local copy** | Full backup and restore gave identical rows and rules (DBR-01); data-only backup (DBR-02); a deleted group brought back from an earlier moment (DBR-03); server killed while people were saving, nothing answered as saved was lost (DBR-04); every SQL file failing at its last line leaves nothing behind (DBM-01) |
| **Never tested** | A restore on Supabase itself. How long it takes, and what is lost, is unknown |
| **Not available, as far as known** | Automatic backups. They are not part of Supabase’s free plan |

Manual backup until then (the address is in Supabase under Connect; keep the file private, it holds personal data):

```bash
pg_dump "$DATABASE_URL" --format=custom --schema=public --schema=app --schema=auth --file=evenly-$(date +%F).dump
```

The local tests used the same program, but this command was not tried on Supabase. Restore into a **new, empty** project first, run `select * from app.health_check();`, and only then decide. Never restore over the live project.

## 9. Logging and monitoring

| Event | Recorded? | Where |
| --- | --- | --- |
| Refused actions, failed transactions, database errors | Yes, tested without private details (DBL-01) | Supabase, Logs, Postgres |
| Repeated requests | Partly: conflicts are logged as errors, a harmless repeat is not | The same |
| Deadlocks | Yes (DBL-02) | The same |
| Slow queries | Counters only | Supabase, Query Performance |
| Money changes, also by hand in SQL | Yes, new (DBL-03) | `app.money_log` |
| Differences in the sums | Yes, new, when somebody runs it | `app.health_check()` |
| Admin rights | The current admin and when it was granted; not every admin visit | `app_admins` |
| Schema changes | Yes | Supabase, Logs, Postgres |
| Failed backups | No, there are no automatic backups | |
| **A message to you when something goes wrong** | **No** | R-02 |

## 10. Live project

_The settings of the live project are left out here, because this repository is public. They are in the copy the owner received._


## 11. Problems found and fixed

“Older” and “new” name the setup where it happened; without a name it was both.

| ID | Severity | Problem and effect | Cause | Fix | Tests |
| --- | --- | --- | --- | --- | --- |
| D-01 | High | A group with more than 1,000 expenses showed a wrong balance, without a warning (₹1,000 instead of ₹1,300 in the test) | The web API sends 1,000 records at most and the page did not ask for the rest | The page asks until it has everything | DBC-02 |
| D-02 | High | Changing the same expense twice, or Undo, was refused as “updated by someone else” until the page was reloaded | The page never learned the new version number | The function returns it and the page keeps it | DBC-01, E2E-14 |
| D-03 | High | A request repeated late put back the old amount over somebody’s correction | A request without a version was always accepted | It is refused when the expense was changed since | DBX-04 |
| D-04 | High | A person removed while their change was waiting could still change the group (older) | Membership was only checked before the lock | Checked again after it | DBX-08 |
| D-05 | High | Removing an expense that was already paid for erased it, so the payment could not be explained | Expenses were really deleted | It becomes “cancelled” when a payment exists | DBF-07, DBF-09 |
| D-06 | High | A confirmed payment that was undone and withdrawn left no trace | No history of payments | Money log that only grows | DBF-10, DBF-11, DBA-06 |
| D-07 | Medium | A person deleting their account could still end up on a new expense | Two actions at the same time | Groups are locked first | DBX-09 |
| D-08 | Medium | When the creator’s login was deleted in Supabase, the group froze and kept their name | The group had no owner left | It passes to the longest member; the name becomes “Former member” | DBS-17 |
| D-09 | Medium | SQL typed by hand could make total and parts differ | Only the function checked it | The tables check it | DBS-11, DBS-12 |
| D-10 | Medium | SQL typed by hand could change a recorded payment, or confirm it without a time | No table rule | Table rules | DBS-13, DBS-14 |
| D-11 | Medium | Members could skip the leaving rules, and a creator could lock themselves out | A direct table change was allowed | A rule on the table | DBA-07 |
| D-12 | Medium | Creating a group again after a lost answer gave an error although the group existed | No handling of repeats | The same code is returned | DBX-14 |
| D-13 | Medium | A new group with a wrong UPI ID wrote name, UPI ID and phone into the server log (new) | Postgres logs the refused row | Checked before saving | DBL-01 |
| D-14 | Medium | Large groups were slow, up to 1.8 s for one read | Row rules worked out per row | Once per request | DBP-01 to DBP-07 |
| D-15 | Medium | No way to see whether the records are consistent | Missing | Health check | DBF-14, DBP-11 |
| D-16 | Medium | A setup file that failed halfway left half of its changes behind | Four files had no transaction | All or nothing | DBM-01 |
| D-17 | Low | The creator could rewrite the note on a payment between two others | Missing check | Only payer and receiver | DBA-08 |
| D-18 | Low | An expense sent twice was marked as edited | Repeats not recognised | Recognised | DBX-05 |
| D-19 | Low | A group could be stored without people | Missing check | Refused | DBS-16 |
| D-20 | Low | An expense could name an unknown author (new) | Missing link | Link added | DBS-15 |
| D-21 | Low | Missing indexes, and one double (older) | | Added and removed | DBS-18, DBS-19 |

**The migration** is `supabase/database_integrity.sql`. It runs last, in one transaction, can be repeated, gives up after 10 seconds instead of making people wait, and does not change existing groups, expenses, payments or accounts. `supabase/database_integrity_undo.sql` takes it away again and keeps the money log. An older page keeps working with the new database, and the new page with the old database.

## 12. Remaining risks

| ID | Severity | Risk | What to do |
| --- | --- | --- | --- |
| R-01 | High | No automatic backups, and a restore on Supabase was never tried | Choose a plan with daily backups and practise one restore into a new project |
| R-02 | Medium | Nobody is told when errors or differences appear | Run the health check weekly, or have it scheduled with an email |
| R-03 | Medium | Supabase allows sign-in without an account only if that setting is on; the app does not need it | Keep “Allow anonymous sign-ins” off |
| R-04 | Medium | Deleting a group removes the records of everybody in it. The money log keeps ids and amounts only | Decide whether open balances should block this |
| R-05 | Medium | The page loads the complete history at every start. Notices and history grow without limit | Load older records on request |
| R-06 | Low | “This is wrong” on an expense only changes the screen of the person who pressed it | Save it in the database |
| R-07 | Low | Slow queries are counted but not logged | Look at Query Performance monthly |
| R-08 | Low | Supabase’s check for leaked passwords | Turn it on if the plan offers it |
| R-09 | Low | A payment marked before an expense was made smaller can still be confirmed, and the balance turns the other way. The amounts stay right | Decide whether to warn the receiver |
| R-10 | Low | A payment waiting for somebody who was removed cannot be confirmed; it can be withdrawn | Accept |
| R-11 | Low | SQL files are run by hand, so a file can be forgotten or run in the wrong order | Move to numbered Supabase migrations |
| R-12 | Low | Times are stored in two ways and the expense date is text | Accept; changing it touches everything |
| R-13 | Low | Answering a request while the group is being deleted can, in theory, block. Postgres stops one side and nothing is half saved | Accept |
| R-14 | Low | The privacy policy does not mention the money log or how long it is kept | Your wording |
| R-15 | See there | The 10 open points in section 6 of the security audit | |

## 13. Production readiness

| Needed | State |
| --- | --- |
| Sums exact and checked independently | ✅ Tested |
| No double payments or lost changes with simultaneous use | ✅ Tested locally |
| Access rules on both setups | ✅ Tested locally |
| Fast enough for large groups | ✅ Tested locally |
| `database_integrity.sql` on the live project, health check at 0 | ✅ Installed with the owner’s approval; structure equals the tested copy |
| Automatic backups | ❌ |
| Restore practised on Supabase | ❌ |
| Alerts | ❌ |
| Signed-in test on the live site with test accounts | ❌ Not done |
| Load test on Supabase itself | ❌ Not done, needs a separate test project |

## 14. Test results

| Suite | Older setup | New setup |
| --- | --- | --- |
| Database, **before** the fixes (72 comparable tests) | 46 pass, 25 fail, 1 not run | 48 pass, 22 fail, 2 not run |
| Database, after (82 tests) | 81 pass, 0 fail, 1 not run | 80 pass, 0 fail, 2 not run |
| Security | 137 pass | 137 pass |
| Database without recovery, on Postgres 17.12 | 71 pass, 1 not run | Not run |
| Security, on Postgres 17.12 | 137 pass | Not run |
| Browser journey | 15 pass | Not run |
| Unit tests, type check, build | 58 pass, clean, built | same code |

After the simulated payments and live notifications were merged in, everything was run again: 138 security tests on both setups, the same database results as above, all browser tests (14 of them with live updates) and 119 unit tests, none failing in the end. That run also caught a new place that loaded only the first 1,000 expenses; it is fixed and has its own test. Postgres 17 was not run again.

**Not run or blocked**

| What | Why |
| --- | --- |
| DBC-05 scheduled reminders | Evenly has none. It records that a reminder was opened or copied, which REM-01 to REM-08 and DBX-11 test |
| DBC-04 on the new setup | Contact details are stored only once there |
| Restore, load and signed-in tests on Supabase | Would touch the live project; needs approval or a separate test project |
| Recovery on Postgres 17 | The test computer only has the backup program of version 16 |

“Before” and “Status” show older / new when they differ. “Before” is the code with the bill amount rule but without this change. The severity says how bad a failure would be. Evidence is the test file in `tests/database`, which prints the actual result.

| Test ID | Area | Scenario | Preconditions | Database operation | Expected | Actual | Before | Status | Severity | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DBS-01 | Schema | every table has a primary key | Schema installed | Read pg_constraint | No table without one | without a primary key: none | Pass | Pass | High | `integrity.test.ts` |
| DBS-02 | Schema | money columns are whole numbers, never floating point | Schema installed | Read information_schema | integer or bigint only | bigint | Pass | Pass | High | `integrity.test.ts` |
| DBS-03 | Schema | the database itself refuses an expense of zero | Group with one expense and one confirmed payment | update expenses set amount = 0 where group_id='…' | Refused, also for direct SQL | Enter a bill amount greater than ₹1. | Pass | Pass | High | `integrity.test.ts` |
| DBS-04 | Schema | the database itself refuses a negative share | Group with one expense and one confirmed payment | update expense_shares set amount = -1 where group_id='…' | Refused, also for direct SQL | new row for relation "expense_shares" violates check constraint "expense_shares_amount_check" | Pass | Pass | High | `integrity.test.ts` |
| DBS-05 | Schema | the database itself refuses an unknown payment status | Group with one expense and one confirmed payment | update settlements set status = 'done' where group_id='…' | Refused, also for direct SQL | new row for relation "settlements" violates check constraint "settlements_status_check" | Pass | Pass | High | `integrity.test.ts` |
| DBS-06 | Schema | the database itself refuses a share for somebody outside the group | Group with one expense and one confirmed payment | insert into expense_shares(group_id, expense_id, member_id, amount) select '…', id, 'ghost | Refused, also for direct SQL | insert or update on table "expense_shares" violates foreign key constraint "expense_shares_group_id_member_id_fkey" | Pass | Pass | High | `integrity.test.ts` |
| DBS-07 | Schema | the database itself refuses a payment to yourself | Group with one expense and one confirmed payment | update settlements set to_member = from_member where group_id='…' | Refused, also for direct SQL | A recorded payment cannot be changed. Undo it and record a new one | Pass | Pass | High | `integrity.test.ts` |
| DBS-08 | Schema | the database itself refuses removing a person who is part of an expense | Group with one expense and one confirmed payment | delete from members where group_id='…' and id='me' | Refused, also for direct SQL | update or delete on table "members" violates foreign key constraint "expenses_group_id_paid_by_fkey" on table "expenses" | Pass | Pass | High | `integrity.test.ts` |
| DBS-09 | Schema | the database itself refuses the same account twice in one group | Group with one expense and one confirmed payment | insert into members(group_id, id, name, uid) select '…', 'twin', 'Twin', uid from members | Refused, also for direct SQL | duplicate key value violates unique constraint "members_group_id_uid_key" | Pass | Pass | High | `integrity.test.ts` |
| DBS-10 | Schema | the database itself refuses an expense without a description | Group with one expense and one confirmed payment | update expenses set description = '  ' where group_id='…' | Refused, also for direct SQL | new row for relation "expenses" violates check constraint "expenses_desc_len_chk" | Pass | Pass | High | `integrity.test.ts` |
| DBS-11 | Schema | the database itself refuses shares that no longer add up, written directly in SQL | Group with one expense and one confirmed payment | update expense_shares set amount = amount + 1 where group_id='…' and member_id='me' | Refused, also for direct SQL | Shares must add up exactly to the expense total | Fail | Pass | Medium | `integrity.test.ts` |
| DBS-12 | Schema | the database itself refuses an expense total changed without its shares | Group with one expense and one confirmed payment | update expenses set amount = amount + 1 where group_id='…' | Refused, also for direct SQL | Shares must add up exactly to the expense total | Fail | Pass | Medium | `integrity.test.ts` |
| DBS-13 | Schema | the database itself refuses a confirmed payment without a confirmation time | Group with one expense and one confirmed payment | update settlements set confirmed_at = null where group_id='…' and status='confirmed' | Refused, also for direct SQL | new row for relation "settlements" violates check constraint "settlements_status_time_chk" | Fail | Pass | Medium | `integrity.test.ts` |
| DBS-14 | Schema | the database itself refuses changing the amount of a recorded payment | Group with one expense and one confirmed payment | update settlements set amount = amount - 1 where group_id='…' | Refused, also for direct SQL | A recorded payment cannot be changed. Undo it and record a new one | Fail | Pass | Medium | `integrity.test.ts` |
| DBS-15 | Schema | the database itself refuses an expense recorded by somebody who is not in the group | Group with one expense and one confirmed payment | update expenses set added_by = 'ghost' where group_id='…' | Refused, also for direct SQL | insert or update on table "expenses" violates foreign key constraint "expenses_group_id_added_by_fkey" | Pass/Fail | Pass | Medium | `integrity.test.ts` |
| DBS-16 | Schema | a group cannot be created without anybody in it | Signed-in user | create_group with no people | Refused, nothing stored | 400 A group needs at least one person; 0 groups stored | Fail | Pass | Medium | `integrity.test.ts` |
| DBS-17 | Schema | deleting a creator’s login does not freeze the group for the others | A created the group, B is in it, A’s login is deleted in the dashboard | delete from auth.users, then B adds an expense | B takes over and can go on | 200 {"versions":{}}; owner is B: t; old name kept: Former member | Fail | Pass | Medium | `integrity.test.ts` |
| DBS-18 | Schema | no two indexes do the same job | Schema installed | Compare indexes on the same columns | None | none | Fail/Pass | Pass | Low | `integrity.test.ts` |
| DBS-19 | Schema | every link between tables has an index to follow it | Schema installed | Compare foreign keys with index prefixes | None missing | none missing | Fail | Pass | Low | `integrity.test.ts` |
| DBA-01 | Security | row rules are on for every table | Schema installed | Read pg_class | No table without them | off for: none | Pass | Pass | Critical | `integrity.test.ts` |
| DBA-02 | Security | visitors have no right on any table or function | Schema installed | has_table_privilege, has_function_privilege for anon | None | none | Pass | Pass | Critical | `integrity.test.ts` |
| DBA-03 | Security | every function that runs with owner rights has a fixed search path | Schema installed | Read pg_proc | No function without one | none missing | Pass | Pass | High | `integrity.test.ts` |
| DBA-04 | Security | no function builds SQL from what people type | Schema installed | Search function bodies for EXECUTE | None | none | Pass | Pass | High | `integrity.test.ts` |
| DBA-05 | Security | SQL typed into names, notes and ids stays text | Group with an expense | change_group with '; drop table … | Stored as text or refused, all tables still there | 200; 200; 200 with 0 rows | Pass | Pass | High | `integrity.test.ts` |
| DBA-06 | Security | the inner functions and the money log cannot be reached by the app | Signed-in member | Privileges of authenticated on the inner objects | No right to use them | functions: none; table right: f; over the web: 404 | Fail | Pass | High | `integrity.test.ts` |
| DBA-07 | Security | the creator cannot lock themselves out, and nobody can skip the leaving rules | B has a payment waiting | change_group member inactive=true on yourself | Refused for both | B: 400 Use leave_group to leave this group; A: 400 The group owner must delete the group instead of leaving | Fail | Pass | Medium | `integrity.test.ts` |
| DBA-08 | Security | the creator cannot rewrite the note on a payment between two other people | B paid C in A’s group | change_group settlement with a new note, as A | Refused | 400 Only the payer or recipient can update this payment note; note is cash | Fail | Pass | Low | `integrity.test.ts` |
| DBF-01 | Financial | 10,000 random splits add up exactly | The app’s own split code | computeShares and itemShares, 1 to 50 people | Sum equals the total; equal parts differ by 1 paisa at most; same input, same result | 10000 splits, 0 wrong, largest difference in an equal split 1 paisa | Pass | Pass | Critical | `integrity.test.ts` |
| DBF-02 | Financial | ₹100 between three people is stored to the paisa | Group of three | change_group expense | 3334 + 3333 + 3333 = 10000 | 3334 + 3333 + 3333 = 10000 | Pass | Pass | High | `integrity.test.ts` |
| DBF-03 | Financial | ₹1.01 between three people is stored to the paisa | Group of three | change_group expense | 34 + 34 + 33 = 101 | 34 + 34 + 33 = 101 | Pass | Pass | High | `integrity.test.ts` |
| DBF-04 | Financial | the largest amount, ₹1 crore is stored to the paisa | Group of three | change_group expense | 333333334 + 333333333 + 333333333 = 1000000000 | 333333334 + 333333333 + 333333333 = 1000000000 | Pass | Pass | High | `integrity.test.ts` |
| DBF-05 | Financial | an uneven split is stored to the paisa | Group of three | change_group expense | 5000 + 3000 + 2000 = 10000 | 5000 + 3000 + 2000 = 10000 | Pass | Pass | High | `integrity.test.ts` |
| DBF-06 | Financial | 400 random changes by four people: four ways of adding up agree | Two groups, four accounts | Random expenses, edits, cancellations, deletions, payments, confirmations, refusals and undos | A hand-kept book, plain SQL, the database’s own sum and the app’s ledger give the same balance; every group nets to zero | 327 changes kept, 7 refused by the rules, 24 balances compared, all equal, both groups net to 0 | Pass | Pass | Critical | `integrity.test.ts` |
| DBF-07 | Financial | removing an expense that was already paid for keeps the record | B paid A for the cab and A confirmed | expense_del as A | The expense stays as cancelled, the payment stays confirmed | cancelled, payment confirmed | Fail | Pass | High | `integrity.test.ts` |
| DBF-08 | Financial | an expense nobody paid for can still be removed, and Undo brings it back | Cab expense, no payment | expense_del, then the same expense again | Removed, then restored once | 0 left, then 1 | Pass | Pass | Low | `integrity.test.ts` |
| DBF-09 | Financial | Undo after removing a paid expense brings it back | Expense with a confirmed payment, just removed | the same expense again, as the app’s Undo sends it | Active again, balance 0 | 200; balance 0; f\|t | Pass | Pass | Medium | `integrity.test.ts` |
| DBF-10 | Financial | a payment that was confirmed always leaves a trace | A confirmed B’s payment, then took it back; B withdrew it | settlement confirmed, claimed, then settlement_del | Every step can still be read by the owner of the app | insert claimed, update confirmed, update claimed, delete claimed | Fail | Pass | High | `integrity.test.ts` |
| DBF-11 | Financial | the money log cannot be rewritten | Money log with rows | update and delete as the database owner role | Refused | The money log cannot be changed; The money log cannot be changed | Fail | Pass | Medium | `integrity.test.ts` |
| DBF-12 | Financial | partial and full settlement over several expenses between the same people | A paid 600 and B paid 200, both split in two | B pays 50, then the rest | Open 200, then 150, then 0; nothing more accepted | 20000, 15000, 0; one paisa more: 400 This is more than the amount still owed | Pass | Pass | Medium | `integrity.test.ts` |
| DBF-13 | Financial | the same two people in two groups keep separate balances | Two groups with one debt each | Settle one group | The other group is unchanged | 0 and 30000 | Pass | Pass | Medium | `integrity.test.ts` |
| DBF-14 | Financial | the owner’s health check is clean on good data and finds planted errors | Data from the tests above | app.health_check(), then break rows with the checks switched off | 0 problems, then each planted error is counted | before: clean; planted: balance_of_unknown_person=1, expense_total_differs_from_shares=1, payment_without_person_orphan=1 | Fail | Pass | High | `integrity.test.ts` |
| DBC-01 | Consistency | the same person can change an expense twice without reloading | The app’s own change list and saved copy | Edit, save, edit again, save | Both edits are kept | 200 {"versions":{"expmyb9425j83":1798702650947}}; 200 {"versions":{"expmyb9425j83":1798702650951}} | Fail | Pass | High | `integrity.test.ts` |
| DBC-02 | Consistency | a group with more than 1,000 expenses shows the right balance | 1,300 expenses of ₹2, split in two | Load the group the way the app does | ₹1,300 owed, the same as in the database | shown 1300, real 1300 | Fail | Pass | Critical | `integrity.test.ts` |
| DBC-03 | Consistency | an invitation: asked, accepted, and expired | Group with an invite | request_join_group, answer_request, twice; then an expired link | One membership; the second answer and the expired link are refused | 1 of 3 answers kept, 1 membership; expired: 400 Invite link is invalid or expired | Pass | Pass | Medium | `integrity.test.ts` |
| DBC-04 | Consistency | UPI ID and phone are the same in both places they are stored | Older projects keep them on the person and on the contact row | Change them, then compare | No difference | 0 differences. New setup: not run, New projects store contact details only once | Pass/Not Run | Pass / Not Run | Low | `integrity.test.ts` |
| DBC-05 | Consistency | scheduled reminders and their completion | A debt | none | A reminder is sent at its time | Not run: Evenly has no scheduled reminders: it only records that a reminder was opened or copied. That record is tested in REM-01 to REM-08 and DBX-11 | Not Run | Not Run | Medium | `integrity.test.ts` |
| DBX-01 | Concurrency | payer marks paid while the receiver records the same money | B owes A 300 | 10 rounds: both requests sent together | One payment for one debt every time | payments kept per round: 1 1 1 1 1 1 1 1 1 1 | Pass | Pass | Critical | `concurrency.test.ts` |
| DBX-02 | Concurrency | the pay button pressed twice, with the same and with a new payment id | B owes A 300 | 20 parallel requests | One payment | 1 kept, 10 refused | Pass | Pass | High | `concurrency.test.ts` |
| DBX-03 | Concurrency | a payment repeated after a lost answer | The first request was saved but the phone never heard back | The same payment again, also after it was confirmed | Still one payment, still confirmed | 200, then 400 Only the recipient can undo a confirmation; stored 1\|confirmed | Pass | Pass | High | `concurrency.test.ts` |
| DBX-04 | Concurrency | a new expense repeated after somebody corrected it | A added it, the answer was lost, B (who paid) corrected the amount | A’s phone sends the first version again | B’s correction survives | 400 Conflict: expense was updated by someone else; stored amount 2000 | Fail | Pass | High | `concurrency.test.ts` |
| DBX-05 | Concurrency | an expense sent twice is not marked as edited | Nothing | The same new expense twice, then the same edit twice | No edit recorded for the first repeat, one edit for the second | 0 edits, then 1; repeat: 200 {"versions":{"expmyb93yg91p":1798702640033}} | Fail | Pass | Low | `concurrency.test.ts` |
| DBX-06 | Concurrency | two people change the same expense at once | Both opened the same version | 10 rounds: both save together | One wins, the other is told; the shares fit the winner | rounds with two winners 0, with none 0 | Pass | Pass | Critical | `concurrency.test.ts` |
| DBX-07 | Concurrency | a payment while the expense is being made smaller | B owes A 300; A is halfway through lowering it to 100 | B pays 300 while A’s change is still open, then A saves | The payment is checked against 100 and refused | 400 This is more than the amount still owed | Pass | Pass | Critical | `concurrency.test.ts` |
| DBX-08 | Concurrency | somebody is removed while their change is on its way | A is halfway through marking B as having left | B adds an expense while A’s change is still open, then A saves | B’s change is refused | 400 Not an active member of this group; stored: 0 | Fail/Pass | Pass | High | `concurrency.test.ts` |
| DBX-09 | Concurrency | an account is deleted while others put that person on an expense | X is halfway through deleting their account | A adds an expense with X, then X’s deletion is saved | The expense waits and is refused | waited: true; 400 Someone on this expense has left the group | Fail | Pass | Medium | `concurrency.test.ts` |
| DBX-10 | Concurrency | twelve people join and pay in one group at once | 12 members, one expense | 12 parallel payments and confirmations with 12 new expenses | No error, every balance right | 0 errors; balances 0 | Pass | Pass | High | `concurrency.test.ts` |
| DBX-11 | Concurrency | reminders created at the same moment | B owes A 300 | 15 parallel reminders with different ids | One is kept | 1 kept | Pass | Pass | Medium | `concurrency.test.ts` |
| DBX-12 | Concurrency | the connection dies halfway through a change | B owes A 300 | New expense and payment written, connection killed before saving | Nothing of it is left and the group is not blocked | unchanged: true; next change: 200 | Pass | Pass | Critical | `concurrency.test.ts` |
| DBX-13 | Concurrency | the last of many changes is wrong | B owes A 300 | New person, expense, group name and a payment that is too large, in one request | None of them is kept | 400 This is more than the amount still owed; left: 0\|1\|Weekend Trip\|0 | Pass | Pass | Critical | `concurrency.test.ts` |
| DBX-14 | Concurrency | creating a group is repeated after a lost answer | Nothing | create_group with the same id, 5 at once and once later; then by somebody else | One group, the same code each time; the other person is refused | answers 200 200 200 200 200 200; codes 1; other person: 400 This group could not be created | Fail | Pass | Medium | `concurrency.test.ts` |
| DBX-15 | Concurrency | many changes to two groups in opposite order do not block each other for good | Two groups shared by A and B | 60 parallel changes | All finish, no deadlock | 0 errors, 0 deadlocks | Pass | Pass | Medium | `concurrency.test.ts` |
| DBP-01 | Performance | reading all expenses of a group with 20,000 | 220,000 expenses in 2,001 groups | select * from public.expenses where group_id='perf-big-group' | Under 300 ms in the database | 33 ms | Fail/Pass | Pass | High | `performance.test.ts` |
| DBP-02 | Performance | reading all 100,000 shares of that group | 220,000 expenses in 2,001 groups | select * from public.expense_shares where group_id='perf-big-group' | Under 800 ms in the database | 29 ms | Fail/Pass | Pass | High | `performance.test.ts` |
| DBP-03 | Performance | reading the newest 50 expenses | 220,000 expenses in 2,001 groups | select * from public.expenses where group_id='perf-big-group' order by at desc limit 50 | Under 50 ms in the database | 33 ms | Pass | Pass | High | `performance.test.ts` |
| DBP-04 | Performance | reading the list of my groups among 2,001 | 220,000 expenses in 2,001 groups | select * from public.groups | Under 50 ms in the database | 1 ms | Pass | Pass | Medium | `performance.test.ts` |
| DBP-05 | Performance | reading the people in all my groups | 220,000 expenses in 2,001 groups | select * from public.members | Under 100 ms in the database | 1 ms | Pass | Pass | Medium | `performance.test.ts` |
| DBP-06 | Performance | reading open join requests | 220,000 expenses in 2,001 groups | select * from public.join_requests where status='pending' | Under 50 ms in the database | 0 ms, reads all of join_requests | Pass | Pass | Medium | `performance.test.ts` |
| DBP-07 | Performance | opening the app with the 20,000-expense group | As above | The app’s own first request, over the web API | Under 3 s, below Supabase’s 8 s limit | 91 ms, 0.5 MB | Pass | Pass | High | `performance.test.ts` |
| DBP-08 | Performance | adding an expense to the 20,000-expense group | As above | change_group expense | Under 150 ms | 10 ms | Pass | Pass | High | `performance.test.ts` |
| DBP-09 | Performance | marking a payment in the 20,000-expense group | As above | change_group settlement | Under 300 ms | 42 ms | Pass | Pass | High | `performance.test.ts` |
| DBP-10 | Performance | 200 people saving in different groups at once | As above, 10 database connections | 200 parallel change_group calls | No error, all within 5 s | 330 ms, 0 errors | Pass | Pass | Medium | `performance.test.ts` |
| DBP-11 | Performance | the owner’s health check over everything | As above | app.health_check() | 0 problems, under 20 s | 0 problems, 4664 ms | Fail | Pass | Medium | `performance.test.ts` |
| DBR-01 | Recovery | a full backup restored on an empty server is identical | Test data from all earlier tests | pg_dump, pg_restore | Same rows, same rules, health check 0 | rows equal: true; rules equal: true; 221809 expenses; health problems: 0; 4 s | not comparable | Pass | High | `recovery.test.ts` |
| DBR-02 | Recovery | a backup of the data alone fits the current structure | Empty copy with only the structure | pg_restore --data-only --disable-triggers | Same rows, health check 0 | rows equal: true; health problems: 0 | not comparable | Pass | Medium | `recovery.test.ts` |
| DBR-03 | Recovery | a group deleted by accident comes back from an earlier moment | Base backup and archived log on the second server | Delete a group, add an expense elsewhere, then recover to just before | The group is back; later changes are gone | after the accident 0, after recovery 1 group; rows as at the chosen moment: true; health problems: 0 | not comparable | Pass | High | `recovery.test.ts` |
| DBR-04 | Recovery | the server is killed while people are saving | Second server with durable writes | kill -9 on every database process during a stream of changes | Everything that was answered as saved is there, nothing half saved | 317 answered as saved, 317 found after restart; health problems: 0 | not comparable | Pass | Critical | `recovery.test.ts` |
| DBM-01 | Migrations | a database file that fails at its last line leaves nothing behind | Copy of the database | Each file with an error put in before its last line | Structure and rows unchanged | left something behind: none of 7 files | not comparable | Pass | High | `recovery.test.ts` |
| DBM-02 | Migrations | running the last two files again changes nothing | Copy of the database | Each file from security_hardening.sql on, then the last two once more, so also in the other order | Same structure and rows | errors: none; structure equal: true; rows equal: true | not comparable | Pass | High | `recovery.test.ts` |
| DBM-03 | Migrations | the new file can be taken away and put back; an older backup can be upgraded | Copy of the database with data | database_integrity_undo.sql, backup, restore, database_integrity.sql | Rows unchanged at every step, health check 0 | errors: none; rows equal: true; structure as before: true; health problems: 0 | not comparable | Pass | Medium | `recovery.test.ts` |
| DBL-01 | Logging | refused actions are in the database log, without private details | All earlier tests ran | Outsider tries to change a group with a UPI ID, phone and email in the request; read the log | The refusal is there; no UPI ID, phone, email, token or password | refusals logged: 4; private details: none | not comparable | Pass | High | `recovery.test.ts` |
| DBL-02 | Logging | a deadlock is noticed, one side is undone and it is logged | Two open transactions | Lock two groups in opposite order | One finishes, one gets an error, the log says so | 1 of 2 stopped; counted by the server: 1 | not comparable | Pass | Medium | `recovery.test.ts` |
| DBL-03 | Logging | a change made by hand in SQL is in the money log | An expense | Cancel it directly in SQL | One row, with no member as author | insert\|active\|me; update\|cancelled\|outside the app | not comparable | Pass | Medium | `recovery.test.ts` |

## 15. Running the tests again

Needs Docker, Node 22, openssl and the Postgres 16 programs. Everything is local, and each start wipes the test data. Never point it at a real project.

```bash
npm install --legacy-peer-deps              # or: bun install
npm test                                    # unit tests
npm run lint                                # type check
npm run build

bash tests/security/stack.sh up existing    # older setup; use "fresh" for the new one
npm run test:security
npm run test:database                       # about two minutes

bash tests/security/stack.sh up existing    # start clean
npm run test:e2e
bash tests/security/stack.sh down
```

- Before the fixes: `SKIP_INTEGRITY=1 bash tests/security/stack.sh up existing`, then the same tests.
- On the version Supabase uses: `PG_IMAGE=postgres:17 bash tests/security/stack.sh up existing`. Leave out `recovery.test.ts` there.
- Results are also written to `/tmp/evenly-stack/results-*.json`.
