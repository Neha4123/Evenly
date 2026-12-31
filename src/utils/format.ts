import { PREF_FIXED, PREF_GROUPS, PREF_LABELS } from './constants';
import { TEST_MODE } from './testing';

export function secureRandomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0) return 0;
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Secure random generator is unavailable in this environment.');
  }
  const limit = Math.floor(0xffffffff / max) * max;
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    cryptoObj.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % max;
}

export function uid(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(12);
    cryptoObj.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return hex + Date.now().toString(36);
  }
  throw new Error('Secure random generator is unavailable in this environment.');
}

export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

export function sanitizeText(raw: unknown, maxLen = 200): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function isValidEmail(raw: string): boolean {
  const v = String(raw || '').trim();
  if (!v || v.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}

export function isValidIsoDate(raw?: string): boolean {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function fmtDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

export function fmtDateLong(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '';
  }
}

export function fmtTimeAgo(ts: number, now = Date.now()): string {
  const diff = Math.max(0, now - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return fmtDate(ts);
}

export function todayIso(): string {
  const d = new Date();
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

export function fmtExpenseDate(e: { date?: string; at: number }): string {
  if (e.date) {
    const parts = String(e.date).split('-');
    if (parts.length === 3) {
      return fmtDate(new Date(+parts[0], +parts[1] - 1, +parts[2]).getTime());
    }
  }
  return fmtDate(e.at);
}

export function fmtIso(iso?: string): string {
  if (!iso) return '';
  const parts = String(iso).split('-');
  if (parts.length === 3) {
    return fmtDate(new Date(+parts[0], +parts[1] - 1, +parts[2]).getTime());
  }
  return '';
}

export function pct(v: number | null | undefined): string {
  return v == null ? 'No data yet' : `${Math.round(v * 100)}%`;
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function peopleCount(n: number): string {
  return n === 1 ? '1 person' : `${n} people`;
}

export function waPhone(raw?: string): string {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits[0] === '0') digits = digits.slice(1);
  if (digits.length === 10) digits = '91' + digits;
  return digits.length >= 11 && digits.length <= 15 ? digits : '';
}

export function waUrl(phone: string, text: string): string {
  const cleaned = waPhone(phone);
  if (!cleaned) return '';
  const safeText = String(text || '').slice(0, 1500);
  return `https://wa.me/${cleaned}?text=${encodeURIComponent(safeText)}`;
}

/** The welcome message for one friend. It works for people who have never used Evenly. */
export function inviteText(p: { friend?: string; sender?: string; group: string; code: string; origin: string }): string {
  const hi = p.friend ? `Hi ${p.friend}!` : 'Hi!';
  const from = p.sender ? ` This is ${p.sender}.` : '';
  return [
    `${hi}${from} Welcome to our group “${p.group}” on Evenly, where we keep shared bills clear.`,
    `Join here: ${p.origin}/#join=${p.code}`,
    `Invite code: ${formatCode(p.code)}`,
    'New to Evenly? The same link lets you create an account first.',
  ].join('\n\n');
}

export function inviteOpen(g: { code?: string | null; invite?: boolean; inviteUntil?: number | null }, now = Date.now()): boolean {
  return Boolean(g.code) && g.invite !== false && (!g.inviteUntil || g.inviteUntil > now);
}

export function waShareUrl(text: string): string {
  const safeText = String(text || '').slice(0, 1500);
  return `https://wa.me/?text=${encodeURIComponent(safeText)}`;
}

/** Never gives a payment link while testing, whoever asks. */
export function upiUrl(upi: string, name: string, amountPaise: number, note: string, testing = TEST_MODE): string {
  if (testing) return '';
  const cleanUpi = String(upi || '').trim();
  if (!cleanUpi || checkUpi(cleanUpi)) return '';
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) return '';
  const dec = amountPaise % 100;
  const amt = String((amountPaise - dec) / 100) + (dec ? `.${String(dec).padStart(2, '0')}` : '');
  const safeName = sanitizeText(name, 80) || 'Friend';
  const safeNote = sanitizeText(note, 80) || 'Evenly settlement';
  return `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(safeName)}&am=${amt}&cu=INR&tn=${encodeURIComponent(safeNote)}`;
}

export function checkUpi(raw?: string): string {
  const v = String(raw || '').trim();
  if (!v) return '';
  return /^[a-z0-9._-]{2,49}@[a-z][a-z0-9]{1,30}$/i.test(v)
    ? ''
    : 'That does not look like a UPI ID. It looks like name@bank, with no spaces.';
}

export function formatCode(code?: string | null): string {
  const c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

export function normalizeCode(code?: string | null): string {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function prefKey(type: string): string {
  return type === 'overdue' ? 'deadline' : type;
}

export function prefFixed(type: string): boolean {
  return PREF_FIXED.includes(type);
}

export function prefLabel(type: string): string {
  return PREF_LABELS[prefKey(type)] || type;
}

export function prefOn(prefs: Record<string, boolean> | undefined, type: string): boolean {
  const k = prefKey(type);
  if (prefFixed(k)) return true;
  return (PREF_GROUPS[k] || [k]).every((t) => (prefs || {})[t] !== false);
}

export function setPref(
  prefs: Record<string, boolean> | undefined,
  type: string,
  val: boolean
): Record<string, boolean> {
  const next = { ...(prefs || {}) };
  (PREF_GROUPS[type] || [type]).forEach((k) => {
    next[k] = val;
  });
  return next;
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function genCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) out += chars[secureRandomInt(chars.length)];
  return out;
}
