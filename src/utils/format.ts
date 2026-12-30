import { PREF_FIXED, PREF_GROUPS, PREF_LABELS } from './constants';

export function uid(): string {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
}

export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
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
  return `https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(text)}`;
}

export function upiUrl(upi: string, name: string, amountPaise: number, note: string): string {
  const amt = (Math.max(0, amountPaise) / 100).toFixed(2).replace(/\.00$/, '');
  return `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(name)}&am=${amt}&cu=INR&tn=${encodeURIComponent(note)}`;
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
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
