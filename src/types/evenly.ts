export type ToneKey = 'friendly' | 'casual' | 'firm';
export type SplitMode = 'equal' | 'exact' | 'percent' | 'shares' | 'items';
export type SettlementStatus = 'claimed' | 'confirmed' | 'rejected';
export type PairState = 'open' | 'soon' | 'overdue' | 'even';
export type PairStatus = 'pending' | 'awaiting' | 'partial' | 'settled';
export type NavTab = 'home' | 'groups' | 'add' | 'settle' | 'more';
export type ThemePref = 'system' | 'light' | 'dark';

export interface AvatarRef {
  k: number;
}

export interface Member {
  id: string;
  name: string;
  upi: string;
  phone: string;
  avatar?: AvatarRef | null;
  uid?: string | null;
  joinedAt?: number | null;
  inactive?: boolean;
  erased?: boolean;
  upiBy?: string | null;
}

export interface ShareChange {
  m: string;
  at: number;
  by?: string;
  was: number;
  became: number;
}

export interface ExpenseHistoryEntry {
  at: number;
  by: string;
  what: string;
  note?: string;
}

export interface Expense {
  id: string;
  desc: string;
  amount: number; // paise
  paidBy: string;
  by: string;
  mode: SplitMode;
  category?: string;
  shares: Record<string, number>;
  weights?: Record<string, number> | null;
  pcts?: Record<string, number> | null;
  disputed?: Record<string, number>;
  at: number;
  date: string;
  editedAt?: number;
  editedBy?: string;
  cancelled?: boolean;
  cancelledAt?: number;
  cancelledBy?: string;
  history?: ExpenseHistoryEntry[];
  changes?: ShareChange[];
}

export interface Settlement {
  id: string;
  from: string;
  to: string;
  amount: number; // paise
  status: SettlementStatus;
  at: number;
  confirmedAt?: number;
  rejectedAt?: number;
  note?: string;
  ageDays?: number;
  within7?: boolean;
  undoneAt?: number;
}

export interface Reminder {
  id: string;
  to: string;
  tone: ToneKey | '';
  via: string;
  at: number;
  /** The account that sent it. Only the sender and the person reminded can see a reminder. */
  sender?: string;
}

export interface GroupNotice {
  pos?: number;
  at: number;
  by: string;
  what: string;
  desc: string;
  was: number;
}

export interface GroupLogEntry {
  pos?: number;
  at: number;
  by: string;
  what: 'name' | 'upi' | 'owner' | string;
  m: string;
  was: string;
  became: string;
}

export interface Group {
  id: string;
  name: string;
  me: string;
  code?: string | null;
  invite?: boolean;
  inviteUntil?: number | null;
  owner?: string | null;
  /** The group's picture, chosen by its creator. */
  pic?: number;
  closed?: boolean;
  createdAt: number;
  updatedAt: number;
  members: Member[];
  expenses: Expense[];
  settlements: Settlement[];
  reminders: Reminder[];
  notices?: GroupNotice[];
  log?: GroupLogEntry[];
}

export interface JoinRequest {
  id: string;
  groupId: string;
  groupName: string;
  userId?: string;
  name: string;
  note?: string;
  at: number;
}

/** What happened to a request of mine to join someone's group. */
export interface MyJoinRequest {
  id: string;
  groupName: string;
  status: 'pending' | 'accepted' | 'declined';
  at: number;
}

export interface Profile {
  name: string;
  upi: string;
  phone: string;
  tone: ToneKey;
  onboarded: boolean;
  createdAt: number;
  prefs: Record<string, boolean>;
  read: Record<string, number>;
  avatar: AvatarRef;
  demo?: boolean;
  /** Set once the person has answered the question about device notifications. */
  askedNotify?: boolean;
  /** Account events such as a changed password, newest last. */
  events?: Array<{ key: string; at: number; text: string }>;
  plusPop?: number;
  plusAnswer?: string;
  plusAt?: number;
  agreed?: {
    version: string;
    at: number;
    termsVersion?: string;
    privacyVersion?: string;
  };
}

export interface DataState {
  profile: Profile;
  groups: Group[];
}

export interface LotPart {
  amount: number;
  t: number;
  how: 'paid' | 'offset';
}

export interface Lot {
  from: string;
  to: string;
  amount: number;
  left: number;
  at: number;
  date: string;
  eid: string;
  parts: LotPart[];
}

export interface OpenLot {
  from: string;
  to: string;
  amount: number;
  since: number;
  date: string;
  lot: Lot;
}

export interface ClosedLot {
  from: string;
  to: string;
  amount: number;
  createdAt: number;
  settledAt: number;
  how: 'paid' | 'offset';
}

export interface PairSummary {
  other: string;
  name: string;
  upi: string;
  net: number; // positive = they owe me; negative = I owe them
  inClaim: number;
  outClaim: number;
  since: number;
  date: string;
  dueAt: number;
  days: number;
  daysLeft: number;
  dueIn: number;
  state: PairState;
  status: PairStatus;
  age: 'within' | 'past';
  paid: number;
  original: number;
}

export interface AlertItem {
  key: string;
  type: 'expense' | 'confirm' | 'reminder' | 'deadline' | 'overdue' | 'invite' | 'people' | 'request' | 'security';
  who?: string;
  at: number;
  g: string;
  text: string;
}

export interface Metrics {
  groups: number;
  expenses: number;
  spent: number;
  people: number;
  activeGroups: number;
  repeatGroups: number;
  owed: number;
  within7: number;
  late: number;
  openFresh: number;
  openOverdue: number;
  paid: number;
  weighted: number;
  confirmed: number;
  claims: number;
  rejected: number;
  obligations: number;
  obWithin7: number;
  obLate: number;
  obOpen: number;
  obOverdue: number;
  reminders: number;
  remindersWorked: number;
  firstExpenseAt: number;
  users: number;
  multiGroups: number;
  sharedGroups: number;
  rate7: number | null;
  obRate7: number | null;
  overdueRate: number | null;
  avgDays: number | null;
  perGroup: number | null;
  reminderRate: number | null;
}

export interface ChatMessage {
  role: 'me' | 'bot';
  text: string;
}

/** Totals for the pilot, for administrators. Amounts are in paise and simulated. */
export interface PilotNumbers {
  users: number; new_users: number; active_users: number; activated_users: number;
  groups: number; invites_shared: number; join_requests: number; join_accepted: number;
  expenses: number; expense_value: number;
  settlements_pending: number; settlements_done: number; settlement_days: number | null; settled_within7: number;
  reminders: number; reminders_week: number;
  usage: Record<string, number>;
  categories: Record<string, number>;
}

export interface ExpenseDraft {
  id: string | null;
  groupId: string;
  desc: string;
  amount: string;
  paidBy: string;
  date: string;
  category: string;
  mode: SplitMode;
  parts: Record<string, { on: boolean; val: string }>;
  items: Array<{ id: string; name: string; price: string; who: string[] }>;
  aiText: string;
  aiNote: string;
  aiError: string;
  aiBusy: boolean;
  calcOpen: boolean;
  calcExpr: string;
  error: string;
  bad: string;
  tries: number;
  dupOk: boolean;
  impactOk: boolean;
}

export interface NotificationPreferences {
  emailEnabled: boolean;
  whatsappEnabled: boolean;
  whatsappConsentAt: string | null;
  whatsappWithdrawnAt: string | null;
  phoneE164: string;
  groupInvites: boolean;
  expenseUpdates: boolean;
  settlementReminders: boolean;
}

export interface NotificationActivityItem {
  id: string;
  user_ref: string;
  channel: 'email' | 'whatsapp';
  notification_type: string;
  status: 'pending' | 'submitted' | 'delivered' | 'failed' | 'skipped';
  provider: string;
  retry_count: number;
  error_message: string;
  submitted_at: string | null;
  delivered_at: string | null;
  updated_at: string;
}

export interface AdminNotificationOverview {
  total_users: number;
  verified_users: number;
  pending_verifications: number;
  welcome_emails_submitted: number;
  welcome_emails_delivered: number;
  welcome_emails_failed: number;
  whatsapp_opt_in_users: number;
  whatsapp_submitted: number;
  whatsapp_delivered: number;
  whatsapp_failed: number;
  recent_activity: NotificationActivityItem[];
}

export interface RouteState {
  tab: Exclude<NavTab, 'add'>;
  groupId: string | null;
  sheet: null | 'expense' | 'detail' | 'members';
  expenseId: string | null;
  more: null | 'plus' | 'settings' | 'guide' | 'calc' | 'analytics';
  sub: null | 'assistant' | 'alerts';
  doc: null | 'privacy' | 'terms';
  authMode: null | 'in' | 'signup' | 'verify_otp' | 'forgot' | 'new';
  joinCode: string | null;
  settleFilter: 'all' | 'pending' | 'overdue' | 'completed';
  settleGroup: string;
  aiMode: 'ask' | 'remind';
  remindGroup: string;
  remindOther: string;
  remindTone: ToneKey;
  remindDraft: string;
  remindEdit: boolean;
  remindAi: boolean;
  remindError: string;
  remindBusy: boolean;
  chat: ChatMessage[];
  chatInput: string;
  chatBusy: boolean;
  flash: string;
  undoLabel: string;
  showPlusPop: boolean;
  step: number; // onboarding step 0, 1, 2
  groupLimit: number;
  previewAdmin: boolean;
}
