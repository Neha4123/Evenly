// Backup, restore, crash and migration drills on a second throwaway server (port 5546), filled from the test stack.
// Run after the other tests, so that there is data: npx tsx --test tests/database/recovery.test.ts
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { after, before, describe } from 'node:test';
import { expense, id, makeGroup, makeUser, sql } from '../security/helpers';
import { check as record, keep, kind, Session, type Case } from './kit';

const FILE = 'recovery';
keep(FILE);
const check = (c: Case, fn: Parameters<typeof record>[2]) => record(`${FILE}.test.ts`, c, fn);
const DIR = '/tmp/evenly-recovery', PORT = 5546;
const ROOT = new URL('../../', import.meta.url).pathname;
const BIN = execFileSync('bash', ['-c', 'ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1'], { encoding: 'utf8' }).trim();
const root = process.getuid?.() === 0;
/** Postgres refuses to run as root, so in the cloud container it runs as "postgres". */
const pg = (cmd: string) => execFileSync(root ? 'su' : 'bash', root ? ['postgres', '-s', '/bin/bash', '-c', cmd] : ['-c', cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const q = (s: string, db = 'app') => execFileSync('psql', ['-h', '127.0.0.1', '-p', String(PORT), '-U', 'boss', '-d', db, '-Atq', '-v', 'ON_ERROR_STOP=1', '-c', s], { encoding: 'utf8' }).trim();
const run = (file: string, db = 'app') => { try { execFileSync('psql', ['-h', '127.0.0.1', '-p', String(PORT), '-U', 'postgres', '-d', db, '-q', '-v', 'ON_ERROR_STOP=1', '-f', file], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, PGOPTIONS: '-c client_min_messages=warning' } }); return ''; } catch (e) { return String((e as any).stderr).slice(0, 200) || 'failed'; } };
const start = (d = `${DIR}/pg`) => pg(`${BIN}/pg_ctl -D ${d} -w -l ${DIR}/log -o '-p ${PORT} -k /tmp' start`);
const TABLES = sql(`select string_agg(relname, ',' order by relname) from pg_class where relnamespace='public'::regnamespace and relkind='r'`).split(',');
/** One fingerprint of every row in every table. */
const DATA = TABLES.map((t) => `select '${t}' || count(*) || coalesce(md5(string_agg(x::text, '' order by x::text)), '') as v from public.${t} x`).join(' union all ');
const dataOf = (run: (s: string) => string) => run(`select md5(string_agg(v, '' order by v)) from (${DATA}) q`);
/** One fingerprint of tables, columns, rules, functions, triggers and rights. */
const SHAPE = `select md5(string_agg(v, E'\\n' order by v)) from (
  select table_schema||table_name||column_name||data_type||is_nullable||coalesce(column_default,'') v from information_schema.columns where table_schema in ('public','app')
  union all select conrelid::regclass||conname||pg_get_constraintdef(oid) from pg_constraint where connamespace in (select oid from pg_namespace where nspname in ('public','app'))
  union all select indexdef from pg_indexes where schemaname in ('public','app') union all select tablename||policyname||coalesce(qual,'')||coalesce(with_check,'') from pg_policies
  union all select p.oid::regprocedure||md5(prosrc)||coalesce(proconfig::text,'')||(select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app')
  union all select pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select relname||(select string_agg(a::text, ',' order by a::text) from unnest(relacl) a) from pg_class where relnamespace='public'::regnamespace and relacl is not null) q`;
const health = () => q('select coalesce(sum(problems),0) from app.health_check()');
const fresh = (db: string) => { q(`drop database if exists ${db}`, 'postgres'); q(`create database ${db} owner boss`, 'postgres'); q(`grant create on database ${db} to postgres`, 'postgres'); };
const restore = (file: string, db: string, args = '') => execFileSync('bash', ['-c', `pg_restore -h 127.0.0.1 -p ${PORT} -U boss -d ${db} --exit-on-error ${args} ${file}`], { stdio: 'pipe' });
const dump = (port: number, db: string, file: string, args = '') => execFileSync('bash', ['-c', `pg_dump -h 127.0.0.1 -p ${port} -U boss -d ${db} -Fc ${args} -f ${file}`], { stdio: 'pipe' });

before(async () => {
  const [a, b] = await Promise.all([makeUser(id('ra')), makeUser(id('rb'))]);
  const g = await makeGroup(a, [b]); await a.ops(g.gid, [expense('me', 200, { me: 100, [g.m[1]]: 100 })]);
  try { pg(`${BIN}/pg_ctl -D ${DIR}/pg -m immediate stop`); } catch { /* not running */ }
  pg(`rm -rf ${DIR}; mkdir -p ${DIR}/wal && ${BIN}/initdb -D ${DIR}/pg -U boss -A trust >/dev/null`);
  pg(`printf "archive_mode=on\\narchive_command='cp %%p ${DIR}/wal/%%f'\\nwal_level=replica\\nlisten_addresses='127.0.0.1'\\n" >> ${DIR}/pg/postgresql.conf`);
  start();
  execFileSync('bash', ['-c', `pg_dumpall -h 127.0.0.1 -p 5544 -U boss --roles-only | grep -v 'ROLE boss' | psql -h 127.0.0.1 -p ${PORT} -U boss -d postgres -q -v ON_ERROR_STOP=1`], { stdio: 'pipe' });
  fresh('app');
});
after(() => { try { pg(`${BIN}/pg_ctl -D ${DIR}/pg -m immediate stop`); } catch { /* already stopped */ } pg(`rm -rf ${DIR}`); });

describe('Backup and recovery', () => {
  const area = 'Recovery';
  check({ id: 'DBR-01', area, severity: 'High', scenario: 'a full backup restored on an empty server is identical', pre: 'Test data from all earlier tests', op: 'pg_dump, pg_restore', expected: 'Same rows, same rules, health check 0' }, async (say) => {
    dump(5544, 'app', '/tmp/evenly-full.dump'); const t = Date.now(); restore('/tmp/evenly-full.dump', 'app'); const s = Math.round((Date.now() - t) / 1000);
    const same = [dataOf(q) === dataOf(sql), q(SHAPE) === sql(SHAPE)]; say(`rows equal: ${same[0]}; rules equal: ${same[1]}; ${q('select count(*) from expenses')} expenses; health problems: ${health()}; ${s} s`);
    assert.deepEqual(same, [true, true]); assert.equal(health(), '0');
  });
  check({ id: 'DBR-02', area, severity: 'Medium', scenario: 'a backup of the data alone fits the current structure', pre: 'Empty copy with only the structure', op: 'pg_restore --data-only --disable-triggers', expected: 'Same rows, health check 0' }, async (say) => {
    fresh('dataonly'); restore('/tmp/evenly-full.dump', 'dataonly', '--schema-only'); restore('/tmp/evenly-full.dump', 'dataonly', '--data-only --disable-triggers');
    const same = dataOf((s) => q(s, 'dataonly')) === dataOf(sql); const h = q('select coalesce(sum(problems),0) from app.health_check()', 'dataonly'); say(`rows equal: ${same}; health problems: ${h}`); assert.ok(same); assert.equal(h, '0');
  });
  check({ id: 'DBR-03', area, severity: 'High', scenario: 'a group deleted by accident comes back from an earlier moment', pre: 'Base backup and archived log on the second server', op: 'Delete a group, add an expense elsewhere, then recover to just before', expected: 'The group is back; later changes are gone' }, async (say) => {
    const g = q('select group_id from expenses limit 1'); const was = dataOf(q); pg(`${BIN}/pg_basebackup -h 127.0.0.1 -p ${PORT} -U boss -D ${DIR}/base -X none -c fast`);
    q(`insert into plus_answers(user_id, choice) select id, 'no' from auth.users where id not in (select user_id from plus_answers) limit 1`); q(`delete from plus_answers`); await new Promise((r) => setTimeout(r, 300)); const at = q('select clock_timestamp()'); const mark = dataOf(q); await new Promise((r) => setTimeout(r, 300));
    q(`begin; delete from expenses where group_id='${g}'; delete from settlements where group_id='${g}'; delete from groups where id='${g}'; commit`); const gone = q(`select count(*) from groups where id='${g}'`); q('select pg_switch_wal()');
    pg(`${BIN}/pg_ctl -D ${DIR}/pg -w -m fast stop`); pg(`mv ${DIR}/pg ${DIR}/old; mv ${DIR}/base ${DIR}/pg; touch ${DIR}/pg/recovery.signal; printf "restore_command='cp ${DIR}/wal/%%f %%p'\\nrecovery_target_time='${at}'\\nrecovery_target_action='promote'\\narchive_mode=off\\n" >> ${DIR}/pg/postgresql.conf`); start();
    for (let i = 0; i < 100 && q('select pg_is_in_recovery()') === 't'; i++) await new Promise((r) => setTimeout(r, 100));
    say(`after the accident ${gone}, after recovery ${q(`select count(*) from groups where id='${g}'`)} group; rows as at the chosen moment: ${dataOf(q) === mark}; health problems: ${health()}`); assert.equal(gone, '0'); assert.equal(dataOf(q), mark); assert.ok(was);
  });
  check({ id: 'DBR-04', area, severity: 'Critical', scenario: 'the server is killed while people are saving', pre: 'Second server with durable writes', op: 'kill -9 on every database process during a stream of changes', expected: 'Everything that was answered as saved is there, nothing half saved' }, async (say) => {
    q('create table if not exists app.drill(n int)'); const p = spawn('psql', ['-h', '127.0.0.1', '-p', String(PORT), '-U', 'boss', '-d', 'app', '-Atq'], { stdio: 'pipe' }); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stdin.on('error', () => {});
    const g = q('select group_id from expenses limit 1'), m = q(`select id from members where group_id='${g}' limit 1`);
    for (let i = 1; i <= 20000; i++) p.stdin.write(`begin; insert into expenses(group_id,id,description,amount,paid_by,added_by,mode,expense_date,at) values ('${g}','drill${i}','x',200,'${m}','${m}','equal','2026-01-01',1); insert into expense_shares(group_id,expense_id,member_id,amount) values ('${g}','drill${i}','${m}',200); commit; select ${i};\n`);
    for (let i = 0; i < 200 && out.split('\n').length < 300; i++) await new Promise((r) => setTimeout(r, 25));
    const pid = fs.existsSync(`${DIR}/pg/postmaster.pid`) ? pg(`head -1 ${DIR}/pg/postmaster.pid`).trim() : ''; execFileSync('bash', ['-c', `kill -9 $(pgrep -P ${pid}) ${pid} || true`], { stdio: 'pipe' }); p.kill(); await new Promise((r) => setTimeout(r, 500));
    const saved = Math.max(...out.trim().split('\n').map(Number)); pg(`rm -f ${DIR}/pg/postmaster.pid /tmp/.s.PGSQL.${PORT}*`); start(); const n = Number(q(`select count(*) from expenses where id like 'drill%'`)); q('drop table app.drill');
    say(`${saved} answered as saved, ${n} found after restart; health problems: ${health()}`); assert.ok(saved > 100 && saved < 20000); assert.ok(n === saved || n === saved + 1); assert.equal(health(), '0');
  });
});

describe('Migrations', () => {
  const area = 'Migrations';
  const files = [kind === 'older' ? 'upgrade_existing' : 'schema', 'onboarding_notifications', 'legal_consent_migration', 'enforce_single_admin', 'security_hardening', 'bill_amount_rules', 'database_integrity', 'testing_mode', 'live_updates'].filter((f) => fs.existsSync(`${ROOT}supabase/${f}.sql`));
  check({ id: 'DBM-01', area, severity: 'High', scenario: 'a database file that fails at its last line leaves nothing behind', pre: 'Copy of the database', op: 'Each file with an error put in before its last line', expected: 'Structure and rows unchanged' }, async (say) => {
    const s0 = q(SHAPE), d0 = dataOf(q); const bad: string[] = [];
    for (const f of files) { const t = fs.readFileSync(`${ROOT}supabase/${f}.sql`, 'utf8'); const i = t.lastIndexOf('\ncommit;'); fs.writeFileSync('/tmp/evenly-broken.sql', `${i < 0 ? t : t.slice(0, i)}\nselect 1/0;\n${i < 0 ? '' : t.slice(i)}`); const err = run('/tmp/evenly-broken.sql'); if (!err || q(SHAPE) !== s0 || dataOf(q) !== d0) bad.push(f); }
    say(`left something behind: ${bad.join(', ') || 'none'} of ${files.length} files`); assert.deepEqual(bad, []);
  });
  check({ id: 'DBM-02', area, severity: 'High', scenario: 'running the later files again changes nothing', pre: 'Copy of the database', op: 'Each file from security_hardening.sql on, then all but the first once more, so also in the other order', expected: 'Same structure and rows' }, async (say) => {
    const s0 = q(SHAPE), d0 = dataOf(q); const e = [...files.slice(files.indexOf('security_hardening')), ...files.slice(files.indexOf('security_hardening') + 1)].map((f) => run(`${ROOT}supabase/${f}.sql`)).join(''); say(`errors: ${e || 'none'}; structure equal: ${q(SHAPE) === s0}; rows equal: ${dataOf(q) === d0}`); assert.equal(e, ''); assert.equal(q(SHAPE), s0); assert.equal(dataOf(q), d0);
  });
  check({ id: 'DBM-03', area, severity: 'Medium', scenario: 'the new file can be taken away and put back; an older backup can be upgraded', pre: 'Copy of the database with data', op: 'database_integrity_undo.sql, backup, restore, database_integrity.sql', expected: 'Rows unchanged at every step, health check 0' }, async (say) => {
    const d0 = dataOf(q), s0 = q(SHAPE); const e1 = run(`${ROOT}supabase/database_integrity_undo.sql`); const gone = q(`select count(*) from pg_trigger where tgname in ('evenly_total','evenly_pass_on','evenly_log_money')`);
    dump(PORT, 'app', '/tmp/evenly-old.dump'); fresh('older'); restore('/tmp/evenly-old.dump', 'older'); const e2 = run(`${ROOT}supabase/database_integrity.sql`, 'older') + run(`${ROOT}supabase/database_integrity.sql`);
    say(`errors: ${e1 + e2 || 'none'}; rows equal: ${dataOf((s) => q(s, 'older')) === d0}; structure as before: ${q(SHAPE) === s0}; health problems: ${q('select coalesce(sum(problems),0) from app.health_check()', 'older')}`);
    assert.equal(e1 + e2, ''); assert.equal(gone, '0'); assert.equal(dataOf((s) => q(s, 'older')), d0); assert.equal(q(SHAPE), s0);
  });
});

describe('Logging', () => {
  const area = 'Logging'; const LOG = `${process.env.STACK_DIR || '/tmp/evenly-stack'}/pg.log`;
  check({ id: 'DBL-01', area, severity: 'High', scenario: 'refused actions are in the database log, without private details', pre: 'All earlier tests ran', op: 'Outsider tries to change a group with a UPI ID, phone and email in the request; read the log', expected: 'The refusal is there; no UPI ID, phone, email, token or password' }, async (say) => {
    const [a, d] = await Promise.all([makeUser(id('la')), makeUser(id('ld'))]); const g = await makeGroup(a); const from = fs.statSync(LOG).size;
    await d.ops(g.gid, [{ op: 'member', id: 'me', name: 'Private Name', upi: 'private@bank', phone: '9876599999' }]); await a.ops(g.gid, [{ op: 'member', id: 'me', name: 'Private Name', upi: 'private@@bank', phone: '9876599999' }]);
    await a.rpc('create_group', { p_id: id('grp'), p_name: 'T', p_members: [{ id: 'me', name: 'Private Name', upi: 'private@@bank', phone: '9876599999' }] });
    await a.rpc('create_group', { p_id: id('grp'), p_name: 'T', p_members: [{ id: 'me', name: 'Private Name' }, { id: 'f', name: ' ', upi: 'private@bank', phone: '9876599999' }] });
    await a.write('POST', 'private_docs', { user_id: d.id, doc_id: 'x', data: { mail: 'private@example.com' } }); await new Promise((r) => setTimeout(r, 200));
    const log = execFileSync(root ? 'su' : 'bash', root ? ['postgres', '-s', '/bin/bash', '-c', `tail -c +${from + 1} ${LOG}`] : ['-c', `tail -c +${from + 1} ${LOG}`], { encoding: 'utf8' }); const leak = log.match(/private@+\w+|9876599999|Private Name|eyJ[\w-]{10}|Dummy-pass/g);
    say(`refusals logged: ${(log.match(/ERROR:/g) || []).length}; private details: ${[...new Set(leak || [])].join(', ') || 'none'}`); assert.match(log, /Not an active member/); assert.equal(leak, null);
  });
  check({ id: 'DBL-02', area, severity: 'Medium', scenario: 'a deadlock is noticed, one side is undone and it is logged', pre: 'Two open transactions', op: 'Lock two groups in opposite order', expected: 'One finishes, one gets an error, the log says so' }, async (say) => {
    const [g, h] = sql('select id from groups order by id limit 2').split('\n'); const x = new Session(), y = new Session(); await x.begin(); await y.begin(); const lock = (i: string) => `select 1 from groups where id='${i}' for update`; await x.run(lock(g)); await y.run(lock(h));
    const r = await Promise.all([x.run(lock(h)), y.run(lock(g))]); await x.run('rollback'); await y.run('rollback'); x.end(); y.end(); const n = r.filter((s) => /deadlock detected/.test(s)).length;
    say(`${n} of 2 stopped; counted by the server: ${Number(sql(`select deadlocks > 0 from pg_stat_database where datname='app'`) === 't')}`); assert.equal(n, 1); assert.match(pg(`grep -c 'deadlock detected' ${LOG}`), /[1-9]/);
  });
  check({ id: 'DBL-03', area, severity: 'Medium', scenario: 'a change made by hand in SQL is in the money log', pre: 'An expense', op: 'Cancel it directly in SQL', expected: 'One row, with no member as author' }, async (say) => {
    const a = await makeUser(id('lh')); const g = await makeGroup(a); const e = expense('me', 200, { me: 200 }); await a.ops(g.gid, [e]); sql(`update expenses set cancelled=true where id='${e.id}'`);
    const r = sql(`select action, new_status, coalesce(by_member, 'outside the app') from app.money_log where record_id='${e.id}' order by id`).split('\n'); say(r.join('; ')); assert.deepEqual(r, ['insert|active|me', 'update|cancelled|outside the app']);
  });
});
