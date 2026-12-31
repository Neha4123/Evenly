import type { Expense, Group, Member, Settlement } from '../types/evenly';
import { fullDate } from './assistantHelp';
import { fmt } from './ledger';

/* Answers about groups, people, single expenses, payments and reminders, read straight from the records. */

export interface Found {
  text: string;
  /** Words of the question that this answer took into account, on top of names. */
  used: string;
}
interface Ask {
  low: string;
  /** The question without group names, so "Friday dinners" is not mistaken for a dinner. */
  rest: string;
  groups: Group[];
  group?: Group;
  name?: string;
  meOf: (g: Group) => string;
  now: number;
  /** Ordinary words of a question, which never point at an expense. */
  common: (w: string) => boolean;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordIn = (text: string, w: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(w)}([^\\p{L}\\p{N}]|$)`, 'iu').test(text);
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOf = (e: Expense) => (/^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : isoOf(new Date(e.at)));
const showDay = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return fullDate(new Date(y, m - 1, d).getTime()); };
const list = (lines: string[], more = 'Open the group to see them all.') =>
  lines.slice(0, 8).map((l) => `• ${l}`).join('\n') + (lines.length > 8 ? `\n…and ${lines.length - 8} more. ${more}` : '');
const people = (g: Group) => g.members.filter((m) => !m.inactive && !m.erased);
const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

type Hit = { g: Group; e: Expense };
const COMMON = new Set('the and for with from our out all day one two new bill bills expense expenses cost costs trip group money share food paid pay total last first list more most this that week month year today yesterday how who what when where which much many did was were has have you me my split friend friends people person payment settle settled owe owes evenly join joined name account average reminder reminders remind'.split(' '));

/** Expenses the question names, such as "the seafood dinner". A full name counts before single words. */
export function expensesNamed(rest: string, groups: Group[], common: (w: string) => boolean): Hit[] {
  const usual = (w: string) => COMMON.has(w) || common(w);
  const all = groups.flatMap((g) => g.expenses.filter((e) => !e.cancelled).map((e) => ({ g, e })));
  const whole = all.filter(({ e }) => e.desc.trim().length > 2 && !e.desc.trim().toLowerCase().split(/\s+/).every(usual) && wordIn(rest, e.desc.trim()));
  if (whole.length) return whole;
  const names = new Set(groups.flatMap((g) => g.members.flatMap((m) => m.name.toLowerCase().split(/\s+/))));
  const score = ({ e }: Hit) => (e.desc.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !usual(w) && !names.has(w) && wordIn(rest, w)).length;
  const best = Math.max(0, ...all.map(score));
  return best ? all.filter((h) => score(h) === best) : [];
}

const MONTHS = 'january february march april may june july august september october november december'.split(' ');
/** "this week", "last month", "in December", "yesterday" as first and last day. */
export function periodIn(low: string, now: number): { from: string; to: string; label: string; words: string } | null {
  const t = new Date(now);
  const day = (n: number) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + n);
  const span = (a: Date, b: Date, label: string, words = label) => ({ from: isoOf(a), to: isoOf(b), label, words });
  if (/\btoday\b/.test(low)) return span(day(0), day(0), 'today');
  if (/\byesterday\b/.test(low)) return span(day(-1), day(-1), 'yesterday');
  const monday = -((t.getDay() + 6) % 7);
  if (/\b(this|current) week\b/.test(low)) return span(day(monday), day(0), 'this week', 'this current week');
  if (/\b(last|past|previous) week\b/.test(low)) return span(day(monday - 7), day(monday - 1), 'last week', 'last past previous week');
  if (/\b(this|current) month\b/.test(low)) return span(new Date(t.getFullYear(), t.getMonth(), 1), day(0), 'this month', 'this current month');
  if (/\b(last|past|previous) month\b/.test(low)) return span(new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0), 'last month', 'last past previous month');
  if (/\b(this|current) year\b/.test(low)) return span(new Date(t.getFullYear(), 0, 1), day(0), 'this year', 'this current year');
  if (/\b(last|previous) year\b/.test(low)) return span(new Date(t.getFullYear() - 1, 0, 1), new Date(t.getFullYear() - 1, 11, 31), 'last year', 'last previous year');
  const m = MONTHS.findIndex((x) => new RegExp(`\\b(in|during|for|since) ${x}\\b`).test(low));
  if (m < 0 || /\bsince\b/.test(low)) return null;
  const y = m > t.getMonth() ? t.getFullYear() - 1 : t.getFullYear();
  return span(new Date(y, m, 1), new Date(y, m + 1, 0), `in ${MONTHS[m][0].toUpperCase()}${MONTHS[m].slice(1)} ${y}`, `in during for ${MONTHS[m]}`);
}

export function answerRecords({ low, rest, groups, group, name, meOf, now, common }: Ask): Found | null {
  const scope = group ? [group] : groups;
  const where = group ? ` in ${group.name}` : '';
  const ok = (text: string, used = ''): Found => ({ text, used: `when was were it its there any ${used}` });
  const nameOf = (g: Group, id: string) => (id === meOf(g) ? 'you' : g.members.find((m) => m.id === id)?.name || 'someone');
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const isMember = (m: Member) => Boolean(name && same(m.name, name));

  // Groups
  if (/\bgroups?\b/.test(low) && /\b(how many|which|what|list|show|all|my|name)\b/.test(low) && !group &&
      !/\b(expens\w*|spen\w*|cost\w*|ow\w+|members?|people|invite|code|settle\w*|balances?|creat\w*|made|owner|remind\w*|join\w*|paid|pay|summar\w*|total)\b/.test(low)) {
    const mine = name ? groups.filter((g) => g.members.some((m) => m.id !== meOf(g) && isMember(m))) : groups;
    return ok(`You are in ${mine.length} group${mine.length === 1 ? '' : 's'}${name ? ` with ${name}` : ''}: ${and(mine.map((g) => g.name))}.`, 'groups group names name member part belong');
  }
  if (group && name && /^(is|are)\b.*\b(in|part of|a member)\b/.test(low) && !/\b(settled?|even|late|overdue|paid)\b/.test(low)) {
    const m = group.members.find(isMember);
    return ok(m ? (m.inactive || m.erased ? `${name} has left ${group.name}.` : `Yes, ${name} is in ${group.name}.`) : `No, ${name} is not in ${group.name}.`, 'part member');
  }
  if (!name && /\bmembers?\b|\bwho('s| is| are| all| else)+\b.*\b(in|part of)\b|\bhow many (people|persons|friends)\b|\bpeople (are )?in\b/.test(low) &&
      !/\b(owe\w*|paid|pay|add|remove|settle\w*|expens\w*|debt|joined?)\b/.test(low)) {
    const one = (g: Group) => `${g.name} has ${people(g).length} ${people(g).length === 1 ? 'person' : 'people'}: ${and(people(g).map((m) => (m.id === meOf(g) ? 'you' : m.name)))}.`;
    return ok(group ? one(group) : list(groups.map(one)), 'members member part else group names');
  }
  if (/\b(created?|made|make|started?|owns?|owner|admin)\b/.test(low) && (group || /\bgroups?\b/.test(low)) && /\b(who|when|did)\b/.test(low) && !/\bexpens/.test(low)) {
    return ok(list(scope.map((g) => {
      const o = g.members.find((m) => m.uid && m.uid === g.owner);
      const by = !g.owner && g.members.length ? '' : o ? ` by ${nameOf(g, o.id)}` : '';
      return `${g.name} was created${by} on ${fullDate(g.createdAt)}.`;
    })).replace(/^• (?=[^\n]*$)/, ''), 'created create made make started start owns own owner admin group');
  }
  if (/\bjoin(ed)?\b/.test(low) && (name || group)) {
    const rows = scope.flatMap((g) => g.members.filter((m) => (name ? isMember(m) && m.id !== meOf(g) : m.id === meOf(g))).map((m) => ({ g, m })));
    if (rows.length) {
      return ok(rows.map(({ g, m }) => {
        const who = m.id === meOf(g) ? 'You' : m.name;
        return m.joinedAt ? `${who} joined ${g.name} on ${fullDate(m.joinedAt)}.`
          : m.id === meOf(g) ? `${g.name} was created on ${fullDate(g.createdAt)}.`
          : `${who} was added to ${g.name} but has not joined with an Evenly account yet.`;
      }).join('\n'), 'join joined');
    }
  }

  // Reminders already sent
  if (/\bremind(ed|er|ers)?\b/.test(low) && /\b(when|how many|have i|did i|last|who|which|list|show|sent)\b/.test(low)) {
    const sent = scope.flatMap((g) => (g.reminders || []).map((r) => ({ g, r }))).sort((a, b) => b.r.at - a.r.at);
    const mine = sent.filter(({ g, r }) => r.to !== meOf(g) && (!name || same(nameOf(g, r.to), name)));
    const got = sent.filter(({ g, r }) => r.to === meOf(g));
    if (/\b(reminded me|remind me|reminders? (did i|have i) (get|got|receive\w*))\b/.test(low)) return ok(got.length ? `You were reminded ${got.length === 1 ? 'once' : `${got.length} times`}${where}, last on ${fullDate(got[0].r.at)}.` : `Nobody has sent you a reminder in Evenly${where}.`, 'remind reminded reminder reminders receive received');
    if (!mine.length) return ok(`You have not sent ${name || 'anyone'} a reminder${where} yet.`, 'remind reminded reminder reminders sent send last latest');
    return ok(`You sent ${mine.length} reminder${mine.length === 1 ? '' : 's'}${name ? ` to ${name}` : ''}${where}:\n${list(mine.map(({ g, r }) => `${name ? '' : `${nameOf(g, r.to)}, `}${fullDate(r.at)}${group ? '' : ` in ${g.name}`}`))}`, 'remind reminded reminder reminders sent send last latest');
  }

  // One expense by its name
  const period = periodIn(low, now);
  const hits = expensesNamed(rest, scope, common).filter(({ e }) => !period || (dayOf(e) >= period.from && dayOf(e) <= period.to));
  const line = ({ g, e }: Hit) =>
    `${e.desc}: ${fmt(e.amount)} on ${showDay(dayOf(e))}${group ? '' : ` in ${g.name}`}, paid by ${nameOf(g, e.paidBy)}. ${e.shares[meOf(g)] ? `Your share is ${fmt(e.shares[meOf(g)])}.` : 'You were not part of it.'}`;
  if (hits.length) {
    const used = `${hits.map(({ e }) => e.desc.toLowerCase()).join(' ')} added added date cost costs split shared price ${period?.words || ''}`;
    const added = /\badded\b/.test(low) ? hits.slice(0, 8).map(({ g, e }) => `${cap(nameOf(g, e.by))} added ${e.desc}.`).join('\n') : '';
    const sorted = hits.slice().sort((a, b) => b.e.at - a.e.at);
    return ok([sorted.length === 1 ? line(sorted[0]) : list(sorted.map(line)), added].filter(Boolean).join('\n'), used);
  }

  // Payments between me and others
  if (/\b(when|last|latest|recent|history|list|show|all|who|how many|which|what)\b/.test(low) &&
      /\b(payments?|settlements?|transactions?)\b|\b(paid|pay|repaid) (me|back)\b|\bwhen\b.*\b(pay|paid|settled?)\b|\b(did|have) i (last )?(pay|paid)\b/.test(low) &&
      !/\b(confirm\w*|pending|waiting|overdue|late|not|hasn't|haven't|open|for)\b/.test(low) && !/\bhow much\b/.test(low) && !period) {
    const toMe = /\b(paid|pay|repaid) (me|back)\b|\bpaid me\b/.test(low);
    const mine = (g: Group, s: Settlement) => (s.to === meOf(g) || (!toMe && s.from === meOf(g))) && s.status !== 'rejected' && (!name || same(nameOf(g, s.from === meOf(g) ? s.to : s.from), name));
    const rows = scope.flatMap((g) => g.settlements.filter((s) => mine(g, s)).map((s) => ({ g, s }))).sort((a, b) => b.s.at - a.s.at);
    const used = 'payment payments settlement settlements transaction transactions history last latest recent made make received repaid between';
    if (!rows.length) return ok(`No payments ${toMe ? 'to you' : 'between you and ' + (name || 'your friends')} are recorded${where} yet.`, used);
    const text = rows.map(({ g, s }) => s.status === 'confirmed'
      ? `${cap(nameOf(g, s.from))} paid ${nameOf(g, s.to)} ${fmt(s.amount)} on ${fullDate(s.at)}${group ? '' : ` in ${g.name}`}`
      : `${cap(nameOf(g, s.from))} marked ${fmt(s.amount)} to ${nameOf(g, s.to)} as paid on ${fullDate(s.at)}${group ? '' : ` in ${g.name}`}, not confirmed yet`);
    if (/\b(last|latest)\b/.test(low) || rows.length === 1) return ok(`${text[0]}.`, used);
    return ok(`${rows.length} payments${where}:\n${list(text)}`, used);
  }

  // Why one person owes the other: the expenses behind the balance
  if (name && /\b(why|how come|explain|breakdown|break down|reason)\b/.test(low)) {
    const rows = scope.flatMap((g) => {
      const other = g.members.find((m) => m.id !== meOf(g) && isMember(m))?.id;
      if (!other) return [];
      const me = meOf(g);
      const at = group ? '' : ` in ${g.name}`;
      const spent = g.expenses.filter((e) => !e.cancelled).flatMap((e) =>
        e.paidBy === other && e.shares[me] ? [`${e.desc}${at}: ${name} paid, your share is ${fmt(e.shares[me])}`]
        : e.paidBy === me && e.shares[other] ? [`${e.desc}${at}: you paid, ${name}’s share is ${fmt(e.shares[other])}`] : []);
      const paid = g.settlements.filter((s) => s.status === 'confirmed' && [s.from, s.to].includes(me) && [s.from, s.to].includes(other))
        .map((s) => `${s.from === me ? `You paid ${name}` : `${name} paid you`} ${fmt(s.amount)}${at}, confirmed`);
      return [...spent, ...paid];
    });
    if (rows.length) return ok(`This is what is behind it:\n${list(rows)}`, 'why come explain breakdown break down reason');
  }

  // Lists and totals of expenses
  const about = /\b(expens\w*|bills?|spen[dt]\w*|costs?|paid|pay|purchases?)\b/.test(low);
  if (!about || /\b(owe\w*|settle\w*|confirm\w*|overdue|pending|waiting|not)\b/.test(low)) return null;
  const most = /\bwho\b.*\b(spent|paid|spend|pays)\b.*\b(most|more|highest|maximum)\b/.test(low);
  const sort = /\b(biggest|largest|highest|maximum|costliest|most expensive)\b/.test(low) ? 'big' : /\b(smallest|lowest|cheapest|least)\b/.test(low) ? 'small'
    : !period && /\b(last|latest|recent|newest)\b/.test(low) ? 'new' : /\b(first|oldest|earliest)\b/.test(low) ? 'old' : '';
  const count = /\bhow many\b/.test(low);
  const average = /\baverage\b/.test(low);
  const cancelled = /\bcancell?ed\b/.test(low);
  const wantsList = /\b(list|show|all|what|which|see|view)\b/.test(low) && /\b(expenses?|bills?|purchases?|paid for|pay for)\b/.test(low);
  const theirs = Boolean(name) && /\b(spen[dt]|paid|pay|added)\b/.test(low) && !/\bme\b/.test(low);
  if (!(period || sort || count || average || cancelled || wantsList || theirs || most)) return null;
  // "How much have I paid" keeps its own answer with paid and share.
  const byMe = /\bi\b.*\b(paid|pay)( for)?\b/.test(low);
  const pool: Hit[] = scope.flatMap((g) => g.expenses.filter((e) => Boolean(e.cancelled) === cancelled).map((e) => ({ g, e })))
    .filter(({ e }) => !period || (dayOf(e) >= period.from && dayOf(e) <= period.to))
    .filter(({ g, e }) => (theirs ? same(nameOf(g, e.paidBy), name!) : byMe && !most ? e.paidBy === meOf(g) : true));
  const used = `expense expenses bill bills purchase purchases biggest largest highest maximum costliest smallest lowest cheapest least last latest recent newest first oldest earliest average cancelled canceled ${period?.words || ''}`;
  const when = period ? ` ${period.label}` : '';
  const who = theirs ? ` paid by ${name}` : byMe && !most ? ' paid by you' : '';
  if (!pool.length) return ok(`There are no ${cancelled ? 'cancelled ' : ''}expenses${who}${where}${when}.`, used);
  const total = pool.reduce((a, { e }) => a + e.amount, 0);
  if (most) {
    const by = new Map<string, number>();
    pool.forEach(({ g, e }) => by.set(nameOf(g, e.paidBy), (by.get(nameOf(g, e.paidBy)) || 0) + e.amount));
    const rows = [...by].sort((a, b) => b[1] - a[1]);
    return ok(`${cap(rows[0][0])} paid the most${where}${when}: ${fmt(rows[0][1])}.${rows.length > 1 ? `\n${list(rows.map(([n, v]) => `${cap(n)}: ${fmt(v)}`))}` : ''}`, `${used} most`);
  }
  const sorted = pool.slice().sort((a, b) => sort === 'big' ? b.e.amount - a.e.amount : sort === 'small' ? a.e.amount - b.e.amount : sort === 'old' ? a.e.at - b.e.at : b.e.at - a.e.at);
  if (sort && !/\bexpenses\b|\bbills\b/.test(low)) return ok(line(sorted[0]), used);
  const share = pool.reduce((a, { g, e }) => a + (e.shares[meOf(g)] || 0), 0);
  const head = `${pool.length} ${cancelled ? 'cancelled ' : ''}expense${pool.length === 1 ? '' : 's'}${who}${where}${when}, ${fmt(total)} in total.`;
  if (average) return ok(`${head} The average is ${fmt(Math.round(total / pool.length))} per expense.`, used);
  return ok(`${head}${cancelled ? '' : ` Your share is ${fmt(share)}.`}${count && !wantsList ? '' : `\n${list(sorted.map(({ g, e }) => `${e.desc}: ${fmt(e.amount)}, ${showDay(dayOf(e))}, paid by ${nameOf(g, e.paidBy)}${group ? '' : ` (${g.name})`}`))}`}`, used);
}
