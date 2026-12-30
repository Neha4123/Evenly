import type { Group, PairSummary, ToneKey } from '../types/evenly';
import { fmt, pairs } from '../utils/ledger';
import { AI_ENABLED, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, supabase } from './supabase';

export async function callEdgeAi(payload: Record<string, any>): Promise<any> {
  if (!supabase || !AI_ENABLED) {
    throw { code: 'not_on' };
  }
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw { code: 'not_signed_in' };

  const res = await fetch(`${SUPABASE_URL}/functions/v1/ai`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      apikey: SUPABASE_PUBLISHABLE_KEY,
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(35000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    throw { code: body?.code || 'down', message: body?.message };
  }
  return body;
}

export function buildReminderFallback(
  group: Group,
  pair: PairSummary,
  tone: ToneKey,
  myName: string,
  myUpi: string
): string {
  const amt = fmt(Math.abs(pair.net));
  const upiLine = myUpi ? ` You can send it to ${myUpi}.` : '';
  const dueLine =
    pair.state === 'overdue'
      ? ` It’s been ${pair.days} days now (past the 7-day mark).`
      : pair.state === 'soon'
        ? ` The 7-day mark is ${pair.dueIn <= 0 ? 'today' : pair.dueIn === 1 ? 'tomorrow' : `in ${pair.dueIn} days`}.`
        : '';

  if (tone === 'casual') {
    return `Hey ${pair.name}! Quick ping about ${group.name} — ${amt} is still open.${dueLine}${upiLine} Thanks! — ${myName}`;
  }
  if (tone === 'firm') {
    return `Hi ${pair.name}, following up on the open balance of ${amt} from ${group.name}.${dueLine} Please settle it when you get a chance and mark it paid in Evenly.${upiLine} Thanks, ${myName}.`;
  }
  return `Hi ${pair.name}, hope you’re doing well! Just a gentle reminder that ${amt} is still pending for ${group.name}.${dueLine}${upiLine} No rush, whenever you’re free. — ${myName}`;
}

export function answerQuestionFallback(
  question: string,
  groups: Group[],
  meOf: (g: Group) => string,
  now = Date.now()
): string {
  const q = question.toLowerCase();
  const owedToMe: Array<{ g: Group; p: PairSummary }> = [];
  const iOwe: Array<{ g: Group; p: PairSummary }> = [];
  const claims: Array<{ g: Group; p: PairSummary }> = [];

  groups.forEach((g) => {
    pairs(g, meOf(g), now).forEach((p) => {
      if (p.inClaim > 0) claims.push({ g, p });
      if (p.net > 0) owedToMe.push({ g, p });
      else if (p.net < 0) iOwe.push({ g, p });
    });
  });

  const sumOwed = owedToMe.reduce((a, x) => a + x.p.net, 0);
  const sumIOwe = iOwe.reduce((a, x) => a + Math.abs(x.p.net), 0);

  if (q.includes('confirm') || q.includes('claim') || q.includes('pending')) {
    if (!claims.length) return 'You have no payments waiting for confirmation right now.';
    return (
      'Waiting for your confirmation:\n' +
      claims.map((x) => `• ${x.p.name} marked ${fmt(x.p.inClaim)} as paid in ${x.g.name}.`).join('\n')
    );
  }
  if (q.includes('overdue') || q.includes('late') || q.includes('7 day') || q.includes('week')) {
    const late = [...owedToMe, ...iOwe].filter((x) => x.p.state === 'overdue');
    if (!late.length) return 'Nothing is past 7 days right now. Nice work keeping things moving!';
    return (
      'Past 7 days:\n' +
      late
        .map((x) =>
          x.p.net > 0
            ? `• ${x.p.name} owes you ${fmt(x.p.net)} in ${x.g.name} (day ${x.p.days}).`
            : `• You owe ${x.p.name} ${fmt(Math.abs(x.p.net))} in ${x.g.name} (day ${x.p.days}).`
        )
        .join('\n')
    );
  }
  if (q.includes('i owe') || q.includes('do i owe') || q.includes('should i pay')) {
    if (!iOwe.length) return 'You do not owe anyone right now. All clear!';
    return (
      `You owe ${fmt(sumIOwe)} in total:\n` +
      iOwe.map((x) => `• ${x.p.name}: ${fmt(Math.abs(x.p.net))} in ${x.g.name}${x.p.state === 'overdue' ? ' (past 7 days)' : ''}`).join('\n')
    );
  }
  if (q.includes('who owes') || q.includes('owes me') || q.includes('summary') || q.includes('balance')) {
    const lines: string[] = [];
    if (sumOwed) {
      lines.push(
        `Owed to you (${fmt(sumOwed)}): ` +
          owedToMe.map((x) => `${x.p.name} ${fmt(x.p.net)} (${x.g.name})`).join(', ') +
          '.'
      );
    }
    if (sumIOwe) {
      lines.push(
        `You owe (${fmt(sumIOwe)}): ` +
          iOwe.map((x) => `${x.p.name} ${fmt(Math.abs(x.p.net))} (${x.g.name})`).join(', ') +
          '.'
      );
    }
    if (claims.length) {
      lines.push(
        `${claims.length} payment${claims.length === 1 ? '' : 's'} waiting for confirmation.`
      );
    }
    if (!lines.length) return 'Everything is settled across all your groups.';
    return lines.join('\n\n');
  }

  return `Across ${groups.length} group${groups.length === 1 ? '' : 's'}: owed to you ${fmt(sumOwed)}, you owe ${fmt(sumIOwe)}. Ask “Who owes me?”, “What do I owe?”, “Anything past 7 days?”, or “Payments to confirm?”.`;
}
