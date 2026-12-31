import { TEST_MODE } from './testing';
import { MONTHLY_PRICE_RS, YEARLY_PRICE_RS } from './plus';
import { SUPPORT_EMAIL } from './legal';

/*
 * Answers about the person's own account and about how Evenly works. No AI is needed for these,
 * and they work before there is a single group. Button names here must match the screens.
 */

export interface Account {
  name?: string;
  email?: string | null;
  /** When the account was made, from the sign-in service. Null when it is not known. */
  joinedAt: number | null;
}

export const fullDate = (ts: number) =>
  new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

function since(ts: number, now: number): string {
  const day = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  const n = Math.round((day(now) - day(ts)) / 864e5);
  return n <= 0 ? 'That is today' : n === 1 ? 'That was yesterday' : `That was ${n} days ago`;
}

export const asksWhenIJoined = (low: string): boolean =>
  /\b(i|i've|me|my)\b/.test(low) &&
  /\b(when|what (date|day|time|month|year)|how long|how many days|since|date|did|have|am)\b/.test(low) &&
  /\b(join(ed|ing)?|sign(ed)?[ -]?up|regist\w+|start(ed)? (using|with|on)|been (on|using|with|a member|here)|member since|(create|created|creating|made|make|open|opened) (my|an|this|the) (evenly )?account|account (was |is )?(created|made|opened)|using evenly)\b/.test(low);

/** "Can Kabir see my email?" asks who sees it, not what it is. */
export function answerWhoSees(low: string): string | null {
  if (!/\b(see|sees|view|visible|shown|show|shared|share|know|knows|hidden|private|public)\b/.test(low) || /\bhow (do|can|to)\b/.test(low)) return null;
  if (!/\b(can|could|does|do|will|is|are|who|which)\b/.test(low) || /\b(show|tell) me\b|\bcan i (see|view)\b/.test(low)) return null;
  if (/\bmy\b.*\bpasswords?\b/.test(low)) return 'Nobody in your groups can see your password.';
  if (/\bmy\b.*\b(email|e-mail|mail)\b/.test(low)) return `${/\bwho\b/.test(low) ? '' : 'No. '}Evenly does not show your email address to the people in your groups. They see your name and picture, and your phone number if one is saved in the group.`;
  if (/\bmy\b.*\b(phone|whatsapp|mobile|contact)( ?number)?\b|\bmy number\b/.test(low)) return 'People in your group can see your phone number if one is saved there. Nobody outside your groups can.';
  return null;
}

/** Questions about the person's own account. Null when it is about something else. */
export function answerAccount(low: string, account: Account, now: number): string | null {
  if (/\bhow (do|can|to|should)\b|\b(change|edit|update|delete|remove|forgot|reset)\b/.test(low)) return null;
  if (asksWhenIJoined(low) || /\bhow old is my account\b/.test(low)) {
    return account.joinedAt
      ? `You joined Evenly on ${fullDate(account.joinedAt)}. ${since(account.joinedAt, now)}.`
      : 'I can’t see your sign-up date right now. Please try again in a moment.';
  }
  if (/\b(my|which|what) (email|e-mail|mail|login)\b|\bemail (am i|do i|did i)\b/.test(low) && !/notif/.test(low)) {
    return account.email ? `You are signed in as ${account.email}.` : 'You are not signed in with an email address here.';
  }
  if (/\bwho am i\b|\b(what is|what's|whats|tell me|show me|show) my (user ?name|name)\b/.test(low)) {
    return account.name ? `Your name in Evenly is ${account.name}. You can change it in Profile, under Settings.` : 'You have not added a name yet. You can add it in Profile, under Settings.';
  }
  if (/\b(my (account|profile))( details| info| information)?[?.! ]*$/.test(low) && /\b(show|tell|what|about|see|view)\b/.test(low)) {
    return [
      account.name ? `Name: ${account.name}` : '',
      account.email ? `Email: ${account.email}` : '',
      account.joinedAt ? `Joined: ${fullDate(account.joinedAt)}` : '',
      'You can change your details in Profile, under Settings.',
    ].filter(Boolean).join('\n');
  }
  return null;
}

const PAY = TEST_MODE
  ? 'Evenly only keeps the record and does not move money.'
  : 'Pay your friend in your UPI app or in cash first. Evenly does not move money.';

/** [what the question mentions, the answer]. The first match wins, so narrow topics come first. */
const TOPICS: Array<[RegExp, string]> = [
  [/\b(delete|close|deactivate|remove|erase)\b.*\b(account|profile|my data)\b/, 'Open Profile, then Settings, and tap “Delete my account”. Your profile is removed, and shared expenses stay as “Former member” so your friends’ balances remain right.'],
  [/\b(forgot|forgotten|reset|change|update|lost)\b.*\bpassword\b/, 'Sign out from Settings, then tap “Forgot password?” on the sign-in page. You get an email with a link to choose a new one.'],
  [/\b(sign|log)(ging|ing)? ?out\b/, 'Open Profile, then Settings, and tap “Sign out” at the bottom.'],
  [/\b(change|edit|update|set|add)\b.*\bmy\b.*\b(name|photo|picture|avatar|phone|number|profile|details)\b|\b(change|pick|choose)\b.*\bavatar\b/, 'Open Profile, then Settings. Change your name, avatar or WhatsApp number there and save.'],
  [/\b(change|edit|update)\b.*\bmy\b.*\b(email|e-mail)\b/, `You can’t change your email address in the app. Write to ${SUPPORT_EMAIL} for help.`],
  [/\b(dark|light) ?(mode|theme)\b|\b(theme|appearance)\b/, 'Open Profile, then Settings, and pick Light, Dark or System under Appearance.'],
  [/\b(notifications?|sounds?|alerts?)\b/, 'Tap the bell to see your notifications. To choose which ones you get, or to turn sound on or off, open Profile, then Settings.'],

  [/\b(remove|delete|kick)\b.*\b(someone|person|people|friends?|members?)\b/, 'Open the group, tap “People”, and choose the person. Someone who is part of an expense or payment is marked as “Has left the group” instead, so balances stay right.'],
  [/\b(delete|remove)\b.*\bgroup\b(?!.*\bfrom\b)/, 'Only the person who created a group can delete it. Open the group, tap “People”, and choose “Delete this group” at the bottom. This removes all of its expenses.'],
  [/\b(leave|exit|quit)\b.*\bgroup\b/, 'Open the group, tap “People”, and choose “Leave this group” at the bottom. Payments waiting for confirmation have to be sorted out first. The person who created the group can’t leave it.'],
  [/\b(rename|change|edit)\b.*\bgroup('s)?\b/, 'Open the group, tap “People”, and change the name under “Rename group”.'],
  [/\b(invit(e|es|ing|ation)|share)\b.*\b(someone|person|people|friends?|members?|link|code|group|them|whatsapp)\b|\binvite\b|\b(group|invite) (code|link)\b/, 'Open the group and tap “+ Add”. Type your friend’s name and WhatsApp number, and WhatsApp opens with a welcome message and the group link. Press Send there. To copy the link or code instead, tap “People”.'],
  [/\badd\b.*\b(someone|person|people|friends?|members?|flatmates?|roommates?)\b/, 'Open the group and tap “+ Add”. Type their name and WhatsApp number. WhatsApp then opens with a welcome message and the group link, ready for you to send.'],
  [/\b(join|enter|accept)\b.*\b(group|code|invite|invitation|friends?)\b/, 'Open Groups, type the 8-character code under “Join a group” and tap Find. You can also open the invite link your friend sent. The person who created the group then accepts you.'],
  [/\b(create|make|start|new|add|set up|open)\b.*\bgroup\b/, 'Open Groups, type a name under “Create a group”, add your friends and tap “Create group”.'],

  [/\b(scan|scanning|photo|picture|receipts?|camera)\b/, 'Open “Add an expense” and tap “Scan bill photo”. The AI fills in the bill, and you check it before saving. Scanning is part of the Evenly Plus demo, which you can turn on in Profile at no charge. Typing the items yourself is free.'],
  [/\b(edit|change|correct|fix|update|wrong)\b.*\b(expenses?|bills?|amount)\b/, 'Open the group, tap the expense and choose “Edit this expense”. Only the person who added it, the one who paid, or the group’s creator can do this.'],
  [/\b(delete|remove|cancel|undo)\b.*\b(expenses?|bills?)\b/, 'Open the group, tap the expense and choose “Cancel this expense”. It leaves everyone’s balance but stays in the history. Only the person who added it, the one who paid, or the group’s creator can do this.'],
  [/\b(dispute|disagree)\b|\bshare is wrong\b|\bwrong share\b/, 'Tell the person who added the expense. They can open it, tap “Edit this expense” and correct your part. Everyone’s balances then update.'],
  [/\b(ways?|types?|modes?|methods?|options?|kinds?)\b.*\bsplit|\bsplit\w*\b.*\b(unequal\w*|uneven\w*|different\w*|items?|percent\w*|shares?|exact|equal\w*|ways?|options?|modes?|bills?|expenses?|costs?|rent|work)\b/, 'You can split a bill equally, by amount, by percentage, by shares or by item. Pick one under “Add an expense”, and Evenly works out each person’s part to the paisa.'],
  [/\b(add|create|record|enter|log|make|save)\b.*\b(expenses?|bills?|costs?)\b/, 'Tap the + button, choose the group, and enter the amount, who paid and who was part of it. Then tap “Save expense”.'],

  [/\b(friend|they|he|she|someone|person)\b.*\b(not|never|doesn't|didn't|won't|hasn't)\b.*\b(pay|paid|paying|settle|confirm)\w*\b/, 'Open the assistant’s “Write a reminder” tab and pick the person. You read the message before it is sent. You can remind someone once a day and up to 3 times a week.'],
  [/\b(withdraw|take back|undo|reverse|by mistake)\b.*\b(pay|paid|payment|confirm\w*|settle\w*)\b/, 'Open the group. Use “Withdraw” on a payment you marked, or “Take back confirmation” on one you confirmed.'],
  [/\b(part|partly|partial|partially|half|some of)\b.*\b(pay|paid|payment|settle)\b|\b(pay|settle)\b.*\b(part|partly|partial|partially|half|instal?ments?)\b/, `Yes, you can settle a part. Open the group, tap “Mark as paid” and change the amount. ${PAY} The rest stays open.`],
  [/\bconfirm(ing|ation|ed)?\b/, 'When a friend marks a payment, open the group and tap “Confirm received”, or “Not yet” if it has not arrived. The balance changes only after you confirm.'],
  [/\b(upi|gpay|google pay|phonepe|paytm|bank|card|real money|transfer|move money|send money|through evenly|in evenly pay)\b/, 'Evenly does not move money and never needs a card, bank detail or PIN. You pay each other outside Evenly, then mark it as paid here.'],
  [/\b(settle|settling|settlement|pay|paying|mark|clear)\b.*\b(up|friends?|someone|back|paid|debts?|dues?|balances?|expenses?|money|work|settled|settlement)\b|\bsettle\b|\b(do|can) i pay\b/, `Open the group and tap “Mark as paid” next to your friend. ${PAY} It counts as settled once they confirm it.`],
  [/\b(7|seven)[- ]?days?\b|\boverdue\b/, 'Every balance has a 7-day window to settle. After that it shows as past 7 days. Nothing is charged, and it is only there so nobody forgets.'],
  [/\b(remind|reminder|reminders|nudge|nudges)\b/, 'Tap “Write a reminder” at the top, pick the person and a tone. You read the message before it is sent. You can remind someone once a day and up to 3 times a week.'],

  [/\bplus\b|\bpremium\b|\bsubscri\w+\b|\b(price|pricing|upgrade)\b/, `Evenly Plus adds AI bill scanning, AI item-wise splitting, reminders written by AI, and settlement insights. Everything else is free. The proposed price is ₹${MONTHLY_PRICE_RS} a month or ₹${YEARLY_PRICE_RS} a year. It is a demo for now, so nothing is charged. You find it in Profile.`],
  [/\b(is|does)\b.*\b(free|cost|charge)\b|\bevenly\b.*\bfees?\b/, 'Evenly is free for groups, splitting bills, ready-made reminders and settling up. Evenly Plus adds AI bill scanning, AI item-wise splitting, reminders written by AI, and settlement insights. Plus is a demo, so nothing is charged.'],
  [/\b(privacy|private|safe|secure|security)\b|\bwho can see\b|\b(my|our) data\b/, 'People in your group see your name and picture, and each expense is shown only to the people in it. Nobody outside your groups sees your records. AI features may send Google what you type and the records needed to answer. The Privacy Policy in Settings has the details.'],
  [/\b(export|download|pdf|excel|csv)\b/, 'Evenly can’t export your expenses yet. You can see all of them inside each group.'],
  [/\bcalculator\b/, 'You find the calculator in Profile. There is also one inside “Add an expense”.'],
  [/\b(contact|support|customer care|complain\w*|feedback|report a (bug|problem)|help ?line)\b/, `Write to ${SUPPORT_EMAIL} and describe what happened.`],
  [/\b(how many|max\w*|limit)\b.*\b(people|members|friends)\b.*\b(can|allowed|limit|max\w*|group)\b/, 'A group can have up to 100 people.'],
  [/\bwhat('s| is| are|s)? (evenly|this app)\b|\bhow (does|do|to)\b.*\b(evenly|this app|this work|it work|use this|get started|start)\b|\b(use evenly|about evenly|get started|user guide)\b|\bwhat does (evenly|this app) do\b/, 'Evenly keeps track of shared costs.\n• Create or join a group.\n• Add each bill and choose how to split it.\n• Evenly works out who owes whom, with 7 days to settle.\n• One friend marks it paid, and the other confirms.'],
  [/\bwhat (can|do|could) you\b|\bhow can you help\b|\bwhat can i ask\b|^help[?.! ]*$|\bwho are you\b|\bare you (an? )?(ai|bot|robot|human|real)\b/, 'I am Evenly’s assistant. I can tell you:\n• who owes you and what you owe\n• what was spent, by whom and when\n• who is in your groups and which payments are waiting\n• how to do something in Evenly\nI only read your records and can’t change them.'],
];

const ASKS = /\b(how (do|can|to|does|should|could|would|is|are|did|many|long)|what|what's|whats|where|can (i|we|you|evenly|my|someone|people|friends)|could (i|you)|does|do (i|you|we) (need|have)|is (evenly|it|my|there|this)|are (you|there|my)|why|who can|who are|explain|tell me|help|steps?|(want|need|like|trying) to|unable|can't|cannot|won't|not able|forgot|lost|possible|allowed|about)\b/;

/** How to do something in Evenly, and what Evenly is. Null when the question is about something else. */
export function answerHelp(low: string): string | null {
  if (!ASKS.test(low) || /\bhow much\b|\d{3,}/.test(low)) return null;
  // "What payments are waiting" and "who paid" are about the records, not about the app.
  if (/\bmy (balance|share|total)\b/.test(low) || /\b(did|have|has|had) (i|we|you|he|she|they|my|any|every|some)?\w*\b/.test(low) && !/\b(friend|forgot|someone)\b/.test(low)) return null;
  if (/\b(what|which)\b.*\b(settlements?|payments?|reminders?|expenses?|bills?|notifications?)\b/.test(low) && !/\bhappens?|\bif\b|\bmean|\b(ways?|types?|methods?|modes?|options?)\b/.test(low)) return null;
  if (/\bis (my|it|everything|there)\b.*\b(settled|confirmed|overdue|paid)\b/.test(low)) return null;
  return helpOn(low);
}

/** The same answers for a request such as "create a group", which the assistant cannot carry out itself. */
export function helpOn(low: string): string | null {
  return TOPICS.find(([rx]) => rx.test(low))?.[1] || null;
}
