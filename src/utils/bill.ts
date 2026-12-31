/**
 * The one rule for a bill's total, shared by the form, the store and the server.
 * supabase/bill_amount_rules.sql enforces the same rule in the database: change both together.
 */
export const MIN_BILL_PAISE = 100; // a bill must be more than this
/** Not a business limit: above this, JavaScript can no longer hold every paisa exactly. */
export const MAX_EXACT_PAISE = Number.MAX_SAFE_INTEGER;

export const BILL_EMPTY = 'Enter a bill amount.';
export const BILL_TOO_SMALL = 'Enter a bill amount greater than ₹1.';
export const BILL_INVALID = 'Enter a valid bill amount.';

/** Checks a total that is already in paise. Returns the message to show, or '' when it is fine. */
export function billPaiseError(paise: number): string {
  if (Number.isFinite(paise) && paise <= MIN_BILL_PAISE) return BILL_TOO_SMALL;
  return Number.isSafeInteger(paise) ? '' : BILL_INVALID;
}

// Digits, or digits grouped with commas (1,20,000 or 120,000), then at most two decimals.
const AMOUNT = /^(-?)₹?\s*(\d+|\d{1,3}(?:,\d{2,3})*,\d{3}|(?=\.\d))(?:\.(\d{1,2}))?$/;

/** Reads a typed (or AI-extracted) bill amount in rupees. `paise` is 0 whenever there is an error. */
export function parseBillAmount(value: unknown): { paise: number; error: string } {
  const raw = String(value ?? '').trim();
  if (!raw) return { paise: 0, error: BILL_EMPTY };
  const m = AMOUNT.exec(raw);
  if (!m) return { paise: 0, error: BILL_INVALID };
  const paise = Number(`${m[1]}${m[2].replace(/,/g, '')}${(m[3] || '').padEnd(2, '0')}`);
  const error = billPaiseError(paise);
  return error ? { paise: 0, error } : { paise, error: '' };
}
