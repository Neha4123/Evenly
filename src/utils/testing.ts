/**
 * Real User Testing Mode. While this is true, no part of Evenly can start a real payment:
 * there are no payment app links, no UPI IDs are asked for or shown, and the database marks every record as simulated.
 * The app itself does not mention testing: the owner asked for that wording to be removed.
 * It is fixed in the code on purpose, so nobody can switch it off from the app or its address.
 */
export const TEST_MODE: boolean = true;

/** Shown before something is marked as paid. It stays true whether or not friends really pay each other. */
export const PAID_ASK = 'This only keeps the record. Evenly does not move any money. Would you like to continue?';

/** A friend's UPI ID, or nothing while testing. Every screen that shows one goes through here. */
export function payableUpi(upi: string | undefined, testing = TEST_MODE): string {
  return testing ? '' : String(upi || '').trim();
}

/** The last part of a reminder: where to send money, or nothing while testing. */
export function reminderPayLine(upi: string | undefined, testing = TEST_MODE): string {
  const id = payableUpi(upi, testing);
  return id ? ` You can send it to ${id}.` : '';
}
