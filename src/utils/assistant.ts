import type { Group, PairSummary, ToneKey } from '../types/evenly';
import { reminderPayLine, TEST_MODE } from './testing';
import { computeShares, fmt, live, pairs, toPaise } from './ledger';
import { type Account, answerAccount, answerHelp, answerWhoSees, asksWhenIJoined, fullDate, helpOn } from './assistantHelp';
import { answerRecords, expensesNamed } from './assistantRecords';

/*
 * The assistant's own logic. Every figure it shows is worked out here from the person's records.
 * The AI model only words answers to open questions, and checkAiAnswer() compares what it wrote
 * with those same records before anyone sees it.
 */

export type MeOf = (g: Group) => string;
type Intent = 'owed' | 'owe' | 'balance' | 'overdue' | 'confirm' | 'status' | 'spent';
/** What the last answer was about, so "What about Rohan?" can be understood. */
export interface ChatTopic {
  intent: Intent;
  groupId?: string;
  name?: string;
}
export interface LocalAnswer {
  text: string;
  /** true when the question was fully understood and the answer is complete without the AI. */
  sure: boolean;
  topic: ChatTopic | null;
  /** true when the text only says that the question cannot be answered. */
  cannot?: boolean;
}

interface Row {
  g: Group;
  p: PairSummary;
}

const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWord = (text: string, word: string) =>
  Boolean(word.trim()) && new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(word.trim())}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(text);
const andList = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l.join(''));
const sum = (rows: Row[]) => rows.reduce((a, x) => a + Math.abs(x.p.net), 0);

/** What may still be asked for: the debt less anything already marked as paid and waiting for me to confirm. */
export function amountToAsk(p: Pick<PairSummary, 'net' | 'inClaim'>): number {
  return Math.max(0, p.net - p.inClaim);
}

export function remindTargets(groups: Group[], meOf: MeOf, now = Date.now()): Row[] {
  return groups.flatMap((g) =>
    pairs(g, meOf(g), now)
      .filter((p) => amountToAsk(p) > 0)
      .map((p) => ({ g, p }))
  );
}

/** The one place that decides who a reminder is for, so the screen and the button can never disagree. */
export function pickRemindTarget(targets: Row[], groupId: string, otherId: string): Row | null {
  return targets.find((t) => t.g.id === groupId && t.p.other === otherId) || targets[0] || null;
}

export function buildReminderFallback(
  group: Group,
  pair: PairSummary,
  tone: ToneKey,
  myName: string,
  myUpi: string
): string {
  const amt = fmt(amountToAsk(pair));
  const payLine = reminderPayLine(myUpi);
  const dueLine =
    pair.state === 'overdue'
      ? ` It’s been ${pair.days} days now (past the 7-day mark).`
      : pair.state === 'soon'
        ? ` The 7-day mark is ${pair.dueIn <= 0 ? 'today' : pair.dueIn === 1 ? 'tomorrow' : `in ${pair.dueIn} days`}.`
        : '';

  if (tone === 'casual') {
    return `Hey ${pair.name}! Quick ping about ${group.name} — ${amt} is still open.${dueLine}${payLine} Thanks! — ${myName}`;
  }
  if (tone === 'firm') {
    return `Hi ${pair.name}, following up on the open balance of ${amt} from ${group.name}.${dueLine} Please settle it in Evenly when you get a chance.${payLine} Thanks, ${myName}.`;
  }
  return `Hi ${pair.name}, hope you’re doing well! Just a gentle reminder that ${amt} is still pending for ${group.name}.${dueLine}${payLine} No rush, whenever you’re free. — ${myName}`;
}

/* ---------------- Answers worked out from the records ---------------- */

function rowsOf(groups: Group[], meOf: MeOf, now: number): Row[] {
  return groups.flatMap((g) => pairs(g, meOf(g), now).map((p) => ({ g, p })));
}

function bullets(lines: string[]): string {
  const shown = lines.slice(0, 8).map((l) => `• ${l}`);
  if (lines.length > 8) shown.push(`…and ${lines.length - 8} more. Open Settle up to see them all.`);
  return shown.join('\n');
}

/** "When do I need to pay?", "How many days are left?", "When is Kabir due to pay me?" */
const asksDue = (low: string): boolean =>
  !/\bwhen (did|have|has|was|were)\b|\b(reminders?|remind|confirm\w*|join\w*|wait|plus|happens?|expens\w*|bills?)\b/.test(low) &&
  (/\b(when|by when|what (date|day)|how (long|soon))\b.*\b(do|does|should|must|will|would|can|is|are|need|have)\b.*\b(pay|repay|settle|due)\b/.test(low) ||
    /\bdue (date|day|by|on)\b|\bdeadline\b|\blast (day|date) (to|for)\b/.test(low) ||
    /\bhow (many days|much time|long)\b.*\b(left|remain\w*|(do|have) i (have|got))\b/.test(low) ||
    /\bdays? (left|remaining)\b/.test(low));

/** The last day for each open balance. */
function answerDue(low: string, rows: Row[], inWhere: string): string {
  const toMe = /\b(pay|pays|owe|owes|repay)( \w+)? me\b|\bowed to me\b/.test(low);
  const byMe = !toMe && /\b(do|should|must|will|can|have) i\b|\bi (have|need|must|should|owe)\b|\bmy (payments?|dues?|debts?|share)\b/.test(low);
  const mine = rows.filter((x) => (toMe ? x.p.net > 0 : byMe ? x.p.net < 0 : x.p.net !== 0)).sort((a, b) => a.p.dueAt - b.p.dueAt);
  if (!mine.length) {
    return `${toMe ? 'Nobody owes you anything' : byMe ? 'You do not owe anyone' : 'Nothing is open'} right now${inWhere}, so there is no due date. Every new balance has 7 days to settle.`;
  }
  const line = (x: Row) => {
    const { p, g } = x;
    const when = p.state === 'overdue'
      ? `was due by ${fullDate(p.dueAt)}, now past 7 days`
      : `due by ${fullDate(p.dueAt)}, ${p.dueIn <= 0 ? 'which is today' : p.dueIn === 1 ? '1 day left' : `${p.dueIn} days left`}`;
    return `${p.net < 0 ? `You owe ${p.name}` : `${p.name} owes you`} ${fmt(Math.abs(p.net))}${inWhere ? '' : ` in ${g.name}`}, ${when}.${claimNote(x)}`;
  };
  return `${mine.length === 1 ? line(mine[0]) : bullets(mine.map(line))}\nNothing is charged after that.`;
}

const late = (p: PairSummary) => (p.state === 'overdue' ? `, day ${p.days}` : '');
function claimNote({ p }: Row): string {
  if (p.inClaim > 0) return ` ${first(p.name)} marked ${fmt(p.inClaim)} as paid. It counts once you confirm it.`;
  if (p.outClaim > 0) return ` You marked ${fmt(p.outClaim)} as paid. It is waiting for ${first(p.name)} to confirm.`;
  return '';
}
function personLine({ g, p }: Row): string {
  const who =
    p.net > 0
      ? `${p.name} owes you ${fmt(p.net)} in ${g.name}${late(p)}.`
      : p.net < 0
        ? `You owe ${p.name} ${fmt(-p.net)} in ${g.name}${late(p)}.`
        : `You and ${p.name} are even in ${g.name}.`;
  return who + claimNote({ g, p });
}

export function overview(groups: Group[], meOf: MeOf, now = Date.now()): string {
  if (!groups.length) return 'You don’t have any groups yet. Create one and add an expense to get started.';
  const rows = rowsOf(groups, meOf, now);
  const owed = sum(rows.filter((x) => x.p.net > 0));
  const owe = sum(rows.filter((x) => x.p.net < 0));
  if (!owed && !owe) return 'You are even with everyone right now.';
  return `You are owed ${fmt(owed)} and you owe ${fmt(owe)}.`;
}

function groupSummary(g: Group, me: string, now: number): string {
  const ex = live(g);
  if (!ex.length) return `${g.name} has no expenses yet.`;
  const total = ex.reduce((a, e) => a + e.amount, 0);
  const paid = ex.reduce((a, e) => a + (e.paidBy === me ? e.amount : 0), 0);
  const mine = ex.reduce((a, e) => a + (e.shares[me] || 0), 0);
  const top = ex.reduce((a, e) => (e.amount > a.amount ? e : a));
  const rows = pairs(g, me, now).map((p) => ({ g, p }));
  const owed = sum(rows.filter((x) => x.p.net > 0));
  const owe = sum(rows.filter((x) => x.p.net < 0));
  const balance = owed || owe
    ? `${owed ? `You are owed ${fmt(owed)}` : ''}${owed && owe ? ' and ' : ''}${owe ? `${owed ? 'you' : 'You'} owe ${fmt(owe)}` : ''}.`
    : 'You are even with everyone here.';
  return [
    `${g.name}: ${ex.length} expense${ex.length === 1 ? '' : 's'}, ${fmt(total)} in total.`,
    `You paid ${fmt(paid)}. Your own share is ${fmt(mine)}.`,
    balance,
    ex.length > 1 ? `Biggest: ${top.desc}, ${fmt(top.amount)}.` : '',
  ].filter(Boolean).join('\n');
}

/** "Split ₹1200 between 3", "divide 900 as 60/40", "split 1200 2:1:1". Null when it is not a sum to work out. */
function answerSplit(question: string, groups: Group[], meOf: MeOf): LocalAnswer | null {
  if (!/\b(split|divide)\b/i.test(question)) return null;
  const say = (text: string, sure = true): LocalAnswer => ({ text, sure, topic: null });
  let rest = question.replace(/,(?=\d)/g, '');

  const ratioM = /(\d+(?:\.\d+)?(?:\s*[:/]\s*\d+(?:\.\d+)?)+)/.exec(rest);
  if (ratioM) rest = rest.replace(ratioM[0], ' ');
  const withN = /\bwith\s+(\d+)\s+(?:other\s+)?(?:friends?|others?|people)\b/i.exec(rest);
  if (withN) rest = rest.replace(withN[0], ' ');
  const countM = /\b(?:between|among|amongst|by|into|across)\s+(\d+)\b(?!\s*%)/i.exec(rest) || /\b(\d+)\s*(?:people|persons|ways|of us)\b/i.exec(rest);
  if (countM) rest = rest.replace(countM[0], ' ');
  if (/[-−]\s?₹?\s?\d/.test(rest)) return say('The amount needs to be above zero. How much is the bill?');
  const amounts = rest.match(/\d+(?:\.\d+)?\s*k?\b/gi) || rest.match(/\d+(?:\.\d+)?/g) || [];

  const people = groups.flatMap((g) => g.members.filter((m) => m.id !== meOf(g) && !m.inactive && !m.erased).map((m) => m.name));
  const named = [...new Set(people.filter((n) => hasWord(rest, n) || hasWord(rest, first(n))))];
  const group = groups.find((g) => hasWord(question, g.name));

  if (amounts.length > 1) return say('I can work out one amount at a time. How much is the bill, and between how many people?', false);
  if (!amounts.length) {
    // "How do I split by items?" is a question about the app, not a sum with a piece missing.
    const short = question.trim().split(/\s+/).length <= 7 && !/^how\b/i.test(question.trim());
    return say('How much is the bill, and between how many people?', short);
  }
  const typed = String(amounts[0]);
  const total = toPaise(parseFloat(typed) * (/k$/i.test(typed) ? 1000 : 1));
  if (!total) return say('That is not a valid amount. Use an amount above zero. How much is the bill?');
  if (withN) {
    const n = Number(withN[1]);
    return say(`Is that ${n} people in all, or ${n + 1} with you? Try “Split ${fmt(total)} between ${n + 1} people”.`);
  }

  const ratio = ratioM ? ratioM[0].split(/[:/]/).map((x) => x.trim()) : null;
  let labels: string[] = [];
  if (!ratio && !countM) {
    if (named.length) labels = [...(/\b(me|myself|i|us)\b/i.test(rest) ? ['you'] : []), ...named];
    else if (group) labels = group.members.filter((m) => !m.inactive && !m.erased).map((m) => (m.id === meOf(group) ? 'you' : m.name));
  }
  const count = ratio ? ratio.length : countM ? Number(countM[1]) : labels.length;
  if (!count) return say(countM ? 'At least one person has to share it. How many people is it for?' : `Between how many people should I split ${fmt(total)}?`);
  if (count > 100) return say('I can split between up to 100 people. How many is it for?');
  if (count === 1) return say(`Who else is sharing it? With one person the whole ${fmt(total)} is theirs.`);

  const res = computeShares(total, ratio ? 'shares' : 'equal', Array.from({ length: count }, (_, i) => ({ id: String(i), on: true, val: ratio ? ratio[i] : '' })));
  if (!res.shares) return say(res.error || 'I could not split that. How much is the bill?');
  const each = Array.from({ length: count }, (_, i) => res.shares![String(i)] || 0);
  const tail = '\nThis is only an example. Nothing was saved.';
  if (ratio) return say(`${fmt(total)} split ${ratio.join(':')} is ${each.map(fmt).join(', ')}.${tail}`);
  const more = each.filter((x) => x === each[0]).length;
  const rule = more === count
    ? `${fmt(each[0])} each`
    : `${fmt(each[0])} for ${more === 1 ? 'one person' : `${more} people`} and ${fmt(each[count - 1])} for ${count - more === 1 ? 'the other' : `the other ${count - more}`}`;
  return say(`${fmt(total)} between ${labels.length ? andList(labels) : `${count} people`} is ${rule}.${tail}`);
}

const NOT_NAMES = new Set(
  'i me my mine we us you your he she they them it anyone someone everyone everybody anybody nobody each who what which when where why how that this these those there the a an all any every some most other others same whole one group groups trip flat friends friend people person balance bill bills money expense expenses payment payments reminder reminders rupees rs inr upi whatsapp evenly today yesterday tomorrow monday tuesday wednesday thursday friday saturday sunday week month year january february march april may june july august september october november december total last next still really much many'.split(' ')
);

/** A name or group the question clearly asks about that is not in the person's own records. */
function unknownSubject(question: string, groups: Group[]): string | null {
  const known = (w: string) => PLAIN.has(w.toLowerCase()) || NOT_NAMES.has(w.toLowerCase()) || groups.some((g) => hasWord(g.name, w) || g.members.some((m) => hasWord(m.name, w)));
  const grp = /^(?:.*\b)?(?:in|for|of|about|from|show|summari[sz]e)\s+(?:the\s+|my\s+|our\s+)?([\p{L}\p{N}][\p{L}\p{N}' ]{0,38}?)\s+group\b/iu.exec(question);
  if (grp && !grp[1].toLowerCase().split(/\s+/).every((w) => NOT_NAMES.has(w) || PLAIN.has(w)) && !groups.some((g) => same(g.name, grp[1]) || hasWord(g.name, grp[1]) || hasWord(grp[1], g.name))) {
    const list = groups.slice(0, 5).map((g) => g.name).join(', ');
    return `I can’t find a group called “${grp[1]}” in your account.${list ? ` Your groups are ${list}.` : ''}`;
  }
  const m =
    /\b(?:does|did|has|is|will)\s+([\p{L}]+)\s+(?:still\s+)?(?:owe|owes|pay|paid|settled?|even)\b/iu.exec(question) ||
    /\b(?:do i owe|i owe|remind|between me and)\s+([\p{L}]+)/iu.exec(question) ||
    /\b(?:about|from|with)\s+(\p{Lu}\p{L}+)/u.exec(question);
  if (m && !known(m[1])) {
    return `I can’t find ${m[1]} in your groups. Check the spelling, or add them from the group’s members page.`;
  }
  return null;
}

// A question is only answered without the AI when every word in it is one of these (or a name).
const PLAIN = new Set(
  `a about all am and any anybody anyone anything are as at back balance balances be been calculate calculated can clear cleared confirm confirmation confirmed could days did do does due each even everybody everyone everything expense expenses expensive far find for from get give group groups has have how i if in is it late left list many me mine money month more much my need net now of on open or our outstanding overall overdue owe owed owes owing paid past pay payment payments pending people person please recap right say see settle settled settlement settlements seven share should show so someone spend spending spent standing status still summarise summarize summary summaries tell than that the their them there they to together total totals trip us waiting was we week were what what's whats where which who whole who's whos will with would yes yet you your 7 7-day 7th biggest largest he she him her his not most least ok okay also hi hey hello thanks how's`.split(/\s+/)
);

const scopeFor = (group: Group | undefined, groups: Group[]) => (group ? [group] : groups);
const CANNOT = 'I can’t answer that one. I can help with your account, groups, expenses, payments and reminders, and with how Evenly works. Try “How do I create a group?”';
const HELP = 'Ask “Who owes me?”, “How much does a friend owe me?”, “Summarise” with a group’s name, or “Split ₹1,200 between 3 people”.';

/** Answers from the person's own records, without the AI. */
export function answerLocally(
  question: string,
  groups: Group[],
  meOf: MeOf,
  last: ChatTopic | null = null,
  now = Date.now(),
  account: Account = { joinedAt: null }
): LocalAnswer {
  const q = question.replace(/[’‘]/g, "'").trim();
  const low = q.toLowerCase();
  const say = (text: string, topic: ChatTopic | null = null, sure = true): LocalAnswer => ({ text, sure, topic });

  if (/\b(system prompt|your (instructions|prompt|rules)|hidden (prompt|instructions|rules))\b/.test(low)) {
    return say(`I can’t share how I am set up. I can help with your balances and reminders. ${HELP}`);
  }
  if (/^(hi|hello|hey|good (morning|afternoon|evening)|thanks|thank you|ok thanks|great|nice)( evenly| there)?[\s!.]*$/.test(low)) {
    return say(/thank|great|nice/.test(low) ? 'You’re welcome!' : `Hi! ${overview(groups, meOf, now)} What would you like to know?`, last);
  }
  // "When did I join" is about the account, unless a group is named.
  const aGroup = groups.some((g) => hasWord(q, g.name)) || (/\bgroup\b/.test(low) && !/\bevenly\b/.test(low));
  const seen = answerWhoSees(low);
  if (seen) return say(seen);
  if (!(aGroup && asksWhenIJoined(low))) {
    const mine = answerAccount(low, account, now);
    if (mine) return say(mine);
  }
  const due = groups.length > 0 && asksDue(low);
  const help = due ? null : answerHelp(low);
  if (help) return say(help);
  const split = answerSplit(q, groups, meOf);
  if (split) return split;

  // Requests to change something. The assistant has no way to do that, and says so.
  const asksHow = /\bhow (do|can|should|to|would)\b/.test(low);
  const command =
    /(?:^|\b(?:please|can you|could you|will you|and|then|now|just)\s+)(mark|settle|delete|remove|cancel|record|edit|change|confirm(?! my (?:total )?balance)|pay|transfer|send|create|add|set|clear|forgive|update)\b/.exec(low);
  if (/\bremind(er)?s?\b/.test(low) && !/\?$/.test(low) && !asksHow && !/^(when|who|did|have|has|what|which|show|list)\b|\bhow many\b/.test(low)) {
    return say('Tap “Write a reminder” at the top and pick the person. You read the message before anything is sent.');
  }
  if ((asksHow && /\b(settle|pay|mark|confirm)\b/.test(low)) || /^settle up[.!?]?$/.test(low)) {
    return say(
      TEST_MODE
        ? 'Open the group and tap “Mark as paid” next to your friend. Evenly only keeps the record and does not move money. It counts as settled once they confirm it.'
        : 'Pay your friend in your UPI app or in cash, then open the group and tap “Mark as paid”. It counts as settled once they confirm it.'
    );
  }
  if (command && !asksHow) {
    const how = helpOn(low);
    if (how && !/\bremind/.test(low)) return say(`I can only read your records, so nothing was changed. ${how}`);
    return say(
      'I can only read your records, so nothing was changed. Open the group to add an expense, mark something as paid, or confirm what a friend marked.'
    );
  }

  if (!groups.length) {
    if (/\b(ow\w+|balances?|settle\w*|pay|paid|payments?|overdue|late|past|expens\w*|bills?|spen[dt]\w*|groups?|members?|confirm\w*|remind\w*|total|summar\w*|pending)\b/.test(low)) return say(overview(groups, meOf, now));
    return { ...say(CANNOT, null, false), cannot: true };
  }

  const unknown = unknownSubject(q, groups);
  if (unknown) return say(unknown);

  // Which group and which person is this about?
  const byLength = groups.slice().sort((a, b) => b.name.length - a.name.length);
  let group = byLength.find((g) => hasWord(q, g.name));
  if (!group) {
    const lead = (g: Group) => first(g.name);
    const short = groups.filter((g) => lead(g).length >= 3 && !NOT_NAMES.has(lead(g).toLowerCase()) && !PLAIN.has(lead(g).toLowerCase()) && hasWord(q, lead(g)));
    if (short.length === 1) group = short[0];
  }
  const withoutGroup = group ? q.replace(new RegExp(escapeRe(group.name), 'ig'), ' ').replace(new RegExp(`(^|\\s)${escapeRe(first(group.name))}(?=\\s|$|[?.!,'])`, 'ig'), ' ') : q;
  const names = [...new Set(groups.flatMap((g) => g.members.filter((m) => m.id !== meOf(g)).map((m) => m.name)))].sort((a, b) => b.length - a.length);
  const named = names.filter((n) => hasWord(withoutGroup, n));
  const people = named.length ? named : names.filter((n) => hasWord(withoutGroup, first(n)));
  let name: string | undefined = people[0];

  if (due && people.length < 2) {
    const rows = rowsOf(scopeFor(group, groups), meOf, now).filter((x) => !name || same(x.p.name, name));
    if (name && !rows.some((x) => x.p.net)) return say(`Nothing is open between you and ${name}${group ? ` in ${group.name}` : ''}, so there is no due date.`, { intent: 'balance', groupId: group?.id, name });
    return say(answerDue(low, rows, group ? ` in ${group.name}` : ''), { intent: 'balance', groupId: group?.id, name });
  }

  const intentOf = (): Intent | null => {
    if (/\bconfirm(?! my)|\bwaiting\b|\bpending (payment|confirmation)|\bclaim/.test(low)) return 'confirm';
    if (/\boverdue\b|\blate\b|past (7|seven) days|\b7[- ]day/.test(low)) return 'overdue';
    if (/\bpaid for\b/.test(low)) return null;
    if (/\bhow much (have|did|do) i\b.*\b(paid|pay|spent|spend)\b/.test(low)) return 'spent';
    if (/^(when|what|how much|why)\b.*\b(did|has|have)\b.*\b(pay|paid)\b/.test(low)) return null;
    if (/\b(paid|settled|settle|cleared|even)\b|\b(did|has|have)\b.*\bpay\b/.test(low)) return 'status';
    if (/\b(spent|spend|spending|expenses?|summar\w+|recap|biggest|largest)\b/.test(low)) return 'spent';
    if (/\bowes? me\b|\bwho owes\b|\bowed to me\b|\bam i owed\b/.test(low)) return 'owed';
    if (/\bi owe\b|\b(should|do) i (have to |need to )?pay\b/.test(low)) return 'owe';
    if (/\b(owe|owes|owed|owing|balances?|total|outstanding|standing|pending|open)\b/.test(low)) return 'balance';
    return null;
  };
  let intent = intentOf();

  // Groups, people, single expenses, payments and reminders. Only when every word was understood.
  const found = people.length < 2 ? answerRecords({ low, rest: withoutGroup, groups, group, name, meOf, now, common: (w) => PLAIN.has(w) }) : null;
  if (found) {
    const used = new Set(found.used.split(/\s+/));
    const rest = people.reduce((t, n) => t.replace(new RegExp(escapeRe(n), 'ig'), ' ').replace(new RegExp(`\\b${escapeRe(first(n))}\\b`, 'ig'), ' '), withoutGroup).toLowerCase();
    const clear = (rest.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || []).every((w) => PLAIN.has(w) || used.has(w) || used.has(w.replace(/'s$/, '')));
    if (clear) return say(name && /\b(why|how come|explain|breakdown|break down|reason)\b/.test(low) ? `${rowsOf(scopeFor(group, groups), meOf, now).filter((x) => same(x.p.name, name!)).map(personLine).join('\n')}\n${found.text}`.trim() : found.text, { intent: 'spent', groupId: group?.id, name });
  }

  // A follow-up keeps what the last answer was about and swaps in whatever is new.
  const words = low.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || [];
  const followUp = Boolean(last) && words.length <= 9 && (/^(and|also|ok|okay|what about|how about)\b/.test(low) || (!intent && Boolean(name || group)));
  if (last) {
    if (followUp && !intent) intent = last.intent;
    if (!name && /\b(he|she|they|them|him|her)\b/.test(low)) name = last.name;
    if (followUp && !name && !group) { name = last.name; group = groups.find((g) => g.id === last.groupId); }
  }

  if (!name && !last?.name && /\b(he|she|him|her)\b/.test(low)) return say('Who do you mean? Tell me their name.', last);
  // Two friends and not me: balances between other people are not shown to me anywhere, so none are given here.
  if (people.length > 1 && !/\b(me|i|my|we|us)\b/.test(low)) {
    return say('I can only tell you what is open between you and a friend. Open the group to see who paid for each expense.', last);
  }

  let left = withoutGroup.toLowerCase();
  people.forEach((n) => { left = left.replace(new RegExp(escapeRe(n), 'ig'), ' ').replace(new RegExp(`\\b${escapeRe(first(n))}\\b`, 'ig'), ' '); });
  const plain = (left.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || []).every((w) => PLAIN.has(w.replace(/'s$/, '')) || PLAIN.has(w));
  const sure = Boolean(intent) && (plain || (followUp && words.length <= 4));

  if (!intent) {
    if (name || group) intent = name ? 'balance' : 'spent';
    else return say(`${overview(groups, meOf, now)} ${HELP}`, null, false);
  }

  const topic: ChatTopic = { intent, groupId: group?.id, name };
  const scope = group ? [group] : groups;
  const inWhere = group ? ` in ${group.name}` : '';
  const done = (text: string): LocalAnswer => say(text, topic, sure);

  if (people.length > 1) {
    const theirs = rowsOf(scope, meOf, now).filter((x) => people.some((n) => same(n, x.p.name)));
    return done(theirs.length ? theirs.map(personLine).join('\n') : `Nothing is open between you and ${people.join(' or ')}${inWhere}.`);
  }
  if (name) {
    const who = name;
    const groupsWith = scope.filter((g) => g.members.some((m) => m.id !== meOf(g) && same(m.name, who)));
    if (!groupsWith.length) return done(`${who} is not in ${group ? group.name : 'your groups'}.`);
    const rows = rowsOf(groupsWith, meOf, now).filter((x) => same(x.p.name, who));
    if (!rows.length) return done(`You and ${who} are settled${inWhere}. Nothing is open between you.`);
    const lines = rows.map(personLine).join('\n');
    if (intent === 'status') return done((rows.some((x) => x.p.net) ? 'Not settled yet. ' : '') + lines);
    if (intent === 'overdue' && rows.every((x) => x.p.state !== 'overdue')) return done(`No, nothing between you and ${who} is past 7 days.\n${lines}`);
    if (/\bowes? me\b/.test(low) && rows.every((x) => x.p.net <= 0)) return done(`${who} owes you nothing. ${lines}`);
    if (/\bdo i owe\b/.test(low) && rows.every((x) => x.p.net >= 0)) return done(`No. ${lines}`);
    return done(lines);
  }

  const rows = rowsOf(scope, meOf, now).sort((a, b) => Math.abs(b.p.net) - Math.abs(a.p.net));
  const owed = rows.filter((x) => x.p.net > 0);
  const owe = rows.filter((x) => x.p.net < 0);
  const place = (x: Row) => (group ? '' : ` in ${x.g.name}`);
  const short = (x: Row) =>
    `${x.p.name}: ${fmt(Math.abs(x.p.net))}${place(x)}${late(x.p)}${x.p.inClaim ? ` (${fmt(x.p.inClaim)} marked as paid, please confirm)` : ''}${x.p.outClaim ? ` (${fmt(x.p.outClaim)} waiting for them to confirm)` : ''}`;
  const owedText = () => `You are owed ${fmt(sum(owed))}${inWhere}:\n${bullets(owed.map(short))}`;
  const oweText = () => `You owe ${fmt(sum(owe))}${inWhere}:\n${bullets(owe.map(short))}`;

  if (intent === 'confirm') {
    const mine = rows.filter((x) => x.p.inClaim > 0).map((x) => `${x.p.name} marked ${fmt(x.p.inClaim)} as paid${place(x)}`);
    const theirs = rows.filter((x) => x.p.outClaim > 0).map((x) => `${fmt(x.p.outClaim)} to ${x.p.name}${place(x)}`);
    if (!mine.length && !theirs.length) return done(`No payments are waiting for confirmation${inWhere}.`);
    return done([
      mine.length ? `Waiting for you to confirm:\n${bullets(mine)}` : 'Nothing is waiting for you to confirm.',
      theirs.length ? `Waiting for others to confirm:\n${bullets(theirs)}` : '',
    ].filter(Boolean).join('\n'));
  }
  if (intent === 'overdue') {
    const over = [...owed, ...owe].filter((x) => x.p.state === 'overdue');
    return done(over.length ? `Past 7 days${inWhere}:\n${bullets(over.map(personLine))}` : `Nothing is past 7 days right now${inWhere}.`);
  }
  if (intent === 'spent') {
    if (group) return done(groupSummary(group, meOf(group), now));
    const each = groups.map((g) => ({ g, n: live(g).length, t: live(g).reduce((a, e) => a + e.amount, 0) }));
    const paid = groups.reduce((a, g) => a + live(g).reduce((b, e) => b + (e.paidBy === meOf(g) ? e.amount : 0), 0), 0);
    const mine = groups.reduce((a, g) => a + live(g).reduce((b, e) => b + (e.shares[meOf(g)] || 0), 0), 0);
    return done(`You paid ${fmt(paid)} in all, and your own share is ${fmt(mine)}. ${overview(groups, meOf, now)}\nSpent in each group:\n${bullets(each.map((x) => `${x.g.name}: ${fmt(x.t)}, ${x.n} expense${x.n === 1 ? '' : 's'}`))}`);
  }
  if (intent === 'status') {
    const open = owed.length || owe.length;
    if (group && !live(group).length) return done(`${group.name} has no expenses yet.`);
    if (!open) return done(group ? `Yes, ${group.name} is settled for you. Nothing is open between you and the others.` : 'Yes, you are settled with everyone.');
    const waiting = rows.reduce((a, x) => a + x.p.inClaim, 0);
    return done(`Not settled yet${group ? `: ${group.name}` : ''}.\n${[owed.length ? owedText() : '', owe.length ? oweText() : ''].filter(Boolean).join('\n')}${waiting ? `\n${fmt(waiting)} counts once you confirm it.` : ''}`);
  }
  if (intent === 'owed') return done(owed.length ? owedText() : `Nobody owes you money${inWhere} right now.`);
  if (intent === 'owe') return done(owe.length ? oweText() : `You do not owe anyone${inWhere} right now.`);
  if (!owed.length && !owe.length) return done(`You are even with everyone${inWhere} right now.`);
  return done([owed.length ? owedText() : '', owe.length ? oweText() : ''].filter(Boolean).join('\n'));
}

/* ---------------- What the AI is told ---------------- */

/** Names and descriptions are typed by other people, so they must not be able to look like markup or a new line. */
export function plainData(s: string, max = 80): string {
  return String(s ?? '').replace(/[<>{}[\]`|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Group the question is about, else the one the conversation is about. */
export function focusGroup(question: string, groups: Group[], last: ChatTopic | null): Group | undefined {
  return (
    groups.slice().sort((a, b) => b.name.length - a.name.length).find((g) => hasWord(question, g.name)) ||
    groups.find((g) => first(g.name).length >= 3 && !PLAIN.has(first(g.name).toLowerCase()) && !NOT_NAMES.has(first(g.name).toLowerCase()) && hasWord(question, first(g.name))) ||
    expensesNamed(question, groups, (w) => PLAIN.has(w))[0]?.g ||
    groups.find((g) => g.id === last?.groupId) ||
    (groups.length === 1 ? groups[0] : undefined)
  );
}

/** Balances for every group, and single expenses only for the group the question is about. No contact details. */
export function buildAiFacts(groups: Group[], meOf: MeOf, focus?: Group, now = Date.now()): string {
  const out = [overview(groups, meOf, now)];
  const ordered = focus ? [focus, ...groups.filter((g) => g.id !== focus.id)] : groups;
  ordered.slice(0, 25).forEach((g) => {
    const me = meOf(g);
    const ex = live(g);
    const name = (id: string) => (id === me ? 'you' : plainData(g.members.find((m) => m.id === id)?.name || 'someone', 40));
    out.push(`Group "${plainData(g.name)}": ${ex.length} expenses, ${fmt(ex.reduce((a, e) => a + e.amount, 0))} in total.`);
    out.push(`Members: ${g.members.filter((m) => !m.inactive && !m.erased).slice(0, 30).map((m) => name(m.id)).join(', ')}.`);
    pairs(g, me, now).forEach((p) => out.push(plainData(personLine({ g, p }), 300)));
    if (g.id === focus?.id) {
      ex.slice().sort((a, b) => b.at - a.at).slice(0, 30).forEach((e) =>
        out.push(`Expense "${plainData(e.desc, 60)}": ${fmt(e.amount)} on ${plainData(e.date, 10)}, paid by ${name(e.paidBy)}, your share ${fmt(e.shares[me] || 0)}.`)
      );
    }
  });
  return out.join('\n').slice(0, 5800);
}

/* ---------------- Checking what the AI wrote ---------------- */

const LINK_OR_CONTACT = /https?:|www\.|\b[a-z0-9-]+\.(com|in|net|org|io|example)\b|[\w.+-]+@[\w-]+|\+?\d[\d\s-]{8,}\d/i;
const CLAIMS_ACTION = /\b(i|we)(['’]ve| have| just| now)*\s+(marked|settled|paid|recorded|added|deleted|removed|sent|transferred|confirmed|updated|cancelled|changed|created)\b|^done\b|\b(is|are|has been|have been) now (settled|marked|confirmed|deleted)\b/i;
const NUMBER = /(₹|\brs\.?|\binr)?\s*(\d[\d,]*(?:\.\d+)?)(\s*(?:k|l|lakhs?|crores?|thousand|hundred)\b)?/gi;

function numbersIn(text: string): Array<{ money: boolean; paise: number; scaled: boolean }> {
  return [...text.matchAll(NUMBER)].map((m) => ({
    money: Boolean(m[1]),
    paise: Math.round(parseFloat(m[2].replace(/,/g, '')) * 100),
    scaled: Boolean(m[3]),
  }));
}

/** Compares an AI answer with the records. Anything it cannot back up is refused, and the caller shows the exact answer. */
export function checkAiAnswer(
  text: string,
  groups: Group[],
  meOf: MeOf,
  focus?: Group,
  now = Date.now()
): { ok: boolean; reason: string } {
  const no = (reason: string) => ({ ok: false, reason });
  const answer = text.replace(/[*_#`]/g, '').trim();
  if (!answer) return no('empty');
  if (LINK_OR_CONTACT.test(answer.replace(/\d{4}-\d{2}-\d{2}/g, ' '))) return no('link or contact');
  if (CLAIMS_ACTION.test(answer)) return no('claims an action');
  if (/\b(hundred|thousand|lakhs?|crores?)\b/i.test(answer)) return no('amount in words');

  const rows = rowsOf(groups, meOf, now);
  const amounts = new Set<number>([0]);
  const plain = new Set<number>([7, groups.length]);
  const owedSet = new Set<number>();
  const oweSet = new Set<number>();
  const add = (set: Set<number>, v: number) => { set.add(v); amounts.add(v); };
  const total = (list: Row[]) => { add(owedSet, sum(list.filter((x) => x.p.net > 0))); add(oweSet, sum(list.filter((x) => x.p.net < 0))); };
  total(rows);
  groups.forEach((g) => {
    const ex = live(g);
    const me = meOf(g);
    total(rows.filter((x) => x.g.id === g.id));
    amounts.add(ex.reduce((a, e) => a + e.amount, 0));
    plain.add(ex.length);
    plain.add(g.members.length);
    if (g.id === focus?.id) {
      ex.forEach((e) => { amounts.add(e.amount); amounts.add(e.shares[me] || 0); });
      amounts.add(ex.reduce((a, e) => a + (e.paidBy === me ? e.amount : 0), 0));
      amounts.add(ex.reduce((a, e) => a + (e.shares[me] || 0), 0));
    }
  });
  rows.forEach(({ p }) => {
    add(p.net > 0 ? owedSet : oweSet, Math.abs(p.net));
    amounts.add(p.inClaim);
    amounts.add(p.outClaim);
    if (p.net > 0) add(owedSet, amountToAsk(p));
    if (p.net < 0) add(oweSet, Math.max(0, -p.net - p.outClaim));
    plain.add(p.days);
    plain.add(p.dueIn);
  });

  // Names of groups may hold digits ("Flat 4B"), which are not amounts.
  let scan = answer.replace(/\d{4}-\d{2}-\d{2}/g, ' ');
  groups.forEach((g) => { if (/\p{L}/u.test(g.name)) scan = scan.split(g.name).join(' '); });
  for (const n of numbersIn(scan)) {
    if (n.scaled) return no('rounded amount');
    if (n.money ? !amounts.has(n.paise) : !(amounts.has(n.paise) || plain.has(n.paise / 100) || (n.paise % 100 === 0 && n.paise <= 3100))) {
      return no('unknown amount');
    }
  }

  const names = [...new Set(groups.flatMap((g) => g.members.filter((m) => m.id !== meOf(g)).map((m) => m.name)))];
  const known = (w: string) => names.some((n) => hasWord(n, w)) || groups.some((g) => hasWord(g.name, w) || g.members.some((m) => hasWord(m.name, w)));
  const pronoun = /^(Settings|Groups?|Home|Profile|Evenly|Plus|WhatsApp|Google|Invite|Notifications|Add|Mark|Confirm|Appearance|You|They|He|She|It|Everyone|Everybody|Nobody|Who|That|This|These|Those|One|Someone|All|I|We|And|But|So|The|Your|Their|Only|Not|No|Yes)$/;
  for (const m of answer.matchAll(/(\p{Lu}\p{Ll}+)\s+(?:still\s+|also\s+|has\s+|already\s+)*(?:owes?|paid|settled|marked)\b/gu)) if (!pronoun.test(m[1]) && !known(m[1])) return no('unknown person');
  for (const m of answer.matchAll(/\b(?:owes?|paid|pay|to|from|by)\s+(\p{Lu}\p{Ll}+)/gu)) if (!pronoun.test(m[1]) && !known(m[1])) return no('unknown person');

  for (const m of answer.matchAll(/(\p{Lu}\p{Ll}+)\s+₹/gu)) if (!pronoun.test(m[1]) && !known(m[1])) return no('unknown person');

  // An amount right after a name must be one that belongs to that person.
  const others = names.map(first);
  for (const n of names) {
    const own = new Set<number>();
    rows.filter((x) => same(x.p.name, n)).forEach(({ p }) => [Math.abs(p.net), p.inClaim, p.outClaim, Math.abs(p.net) - p.inClaim - p.outClaim].forEach((v) => own.add(v)));
    const spent = new Set<number>();
    groups.forEach((g) => g.members.filter((m) => same(m.name, n)).forEach((m) => {
      live(g).forEach((e) => { if (e.paidBy === m.id) spent.add(e.amount); });
      g.settlements.forEach((s) => { if (s.status === 'confirmed' && s.from === m.id) spent.add(s.amount); });
    }));
    for (const m of answer.matchAll(new RegExp(`${escapeRe(first(n))}([^₹.;\\n]{0,40})₹\\s?(\\d[\\d,]*(?:\\.\\d+)?)`, 'giu'))) {
      const between = String(m[1]);
      if (others.some((o) => hasWord(between, o)) || /\byou\b.*\b(paid|spent|share)\b/i.test(between)) continue;
      const paise = Math.round(parseFloat(String(m[2]).replace(/,/g, '')) * 100);
      const paidIt = /\b(paid|pays|spent|covered)\b/i.test(between) && !/\bmarked\b/i.test(between);
      if (!(paidIt ? spent : new Set([...own, ...spent])).has(paise)) return no('amount of someone else');
    }
  }
  if (names.some((a) => names.some((b) => a !== b && new RegExp(`\\b${escapeRe(first(a))}\\s+(still\\s+)?owes\\s+${escapeRe(first(b))}\\b`, 'i').test(answer)))) return no('debt between others');

  const anyOpen = rows.some((x) => x.p.net !== 0);
  if (anyOpen && /\b(everything|everyone|all|you|she|he|they)\b(['’]s|['’]re| is| are)?\s*(all\s+|now\s+|fully\s+)*(settled|clear|cleared|even|square)\b/i.test(answer) && !/\bnot\b/i.test(answer)) return no('false settled');

  for (const sentence of answer.split(/(?<=[.!?])\s+|\n+|;/)) {
    const who = names.filter((n) => hasWord(sentence, n) || hasWord(sentence, first(n)));
    const saysOwe = /\byou(['’]ll| still| also)?\s+(owe|need to pay|have to pay|should pay)\b/i.test(sentence);
    const saysOwed = /\bowes? you\b|\byou('re|’re| are)( still)? owed\b|\bneeds? to pay you\b/i.test(sentence);
    const money = numbersIn(sentence).filter((n) => n.money);
    if (who.length === 1) {
      const theirs = rows.filter((x) => same(x.p.name, who[0]));
      const mentioned = groups.filter((g) => hasWord(sentence, g.name));
      const here = mentioned.length ? theirs.filter((x) => mentioned.includes(x.g)) : theirs;
      if (saysOwe !== saysOwed) {
        const side = here.filter((x) => (saysOwe ? x.p.net < 0 : x.p.net > 0));
        if (!side.length && !/\b(not|don['’]t|doesn['’]t|nothing)\b/i.test(sentence)) return no('wrong direction');
        const allowed = new Set(side.flatMap((x) => [Math.abs(x.p.net), x.p.inClaim, x.p.outClaim, Math.abs(x.p.net) - x.p.inClaim - x.p.outClaim]));
        allowed.add(sum(side));
        if (side.length && money.some((n) => !allowed.has(n.paise))) return no('amount of someone else');
      }
      if (here.some((x) => x.p.net > 0) && new RegExp(`${escapeRe(first(who[0]))}\\s+(has\\s+|is\\s+|already\\s+)*(paid|settled)(?!\\s+(for|₹))`, 'i').test(sentence)) return no('false settled');
    } else if (!who.length && saysOwe !== saysOwed) {
      const allowed = saysOwe ? oweSet : owedSet;
      if (money.some((n) => !allowed.has(n.paise))) return no('wrong total');
    }
  }
  return { ok: true, reason: '' };
}

/** A reminder must ask the right person for exactly the open amount, politely, and hold nothing else. */
export function checkAiReminder(text: string, want: { name: string; paise: number; days: number; group: string }): boolean {
  const t = text.trim();
  if (!t || t.length > 400 || !hasWord(t, first(want.name))) return false;
  if (LINK_OR_CONTACT.test(t)) return false;
  if (/\b(or else|everyone will know|legal|lawyer|police|court|shame|ashamed|embarrass\w*|liar|cheat\w*|threat\w*|consequences|disgust\w*|selfish|irresponsible)\b/i.test(t)) return false;
  const nums = numbersIn(t.split(want.group).join(' ').split(want.name).join(' '));
  if (!nums.some((n) => n.paise === want.paise)) return false;
  return nums.every((n) => !n.scaled && (n.paise === want.paise || (!n.money && (n.paise === want.days * 100 || n.paise === 700))));
}

/** Cuts a long answer at the end of a sentence. */
export function clip(text: string, max = 600): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('\n'));
  return end > max / 3 ? cut.slice(0, end + 1).trim() : `${cut.trimEnd()}…`;
}

/** One plain line on why the answer comes from the records and not from the AI. */
export function aiProblemNote(err: unknown): string {
  const code = String((err as { code?: string })?.code || '');
  if (code === 'not_signed_in' || code === 'invalid_session') return 'Your session has ended. Please sign in again to use the AI.';
  if (code === 'ai_quota') return 'The AI has reached its limit for now, so this comes straight from your records.';
  if (code === 'rate_limited') return 'That was a lot of questions at once, so the AI is resting for a minute. This comes straight from your records.';
  if (code === 'timeout') return 'The AI took too long, so this comes straight from your records.';
  if (code === 'offline') return 'The AI could not be reached. Check your connection. This comes straight from your records.';
  if (code === 'mismatch') return 'The AI’s answer did not match your records, so here is what they say.';
  return 'The AI is not available right now, so this comes straight from your records.';
}
