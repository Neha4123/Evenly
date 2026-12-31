/**
 * Real User Testing Mode. While this is true, no part of Evenly can start a real payment:
 * there are no payment app links, no UPI IDs are asked for or shown, and every settlement is simulated.
 * It is fixed in the code on purpose, so nobody can switch it off from the app or its address.
 */
export const TEST_MODE: boolean = true;

export const TEST_LABEL = 'Test Mode — No real money involved';
export const TEST_INTRO =
  'Test Evenly with your friends. All payments are simulated, and no real money will be transferred.';
export const SIMULATE_ASK =
  'This is a simulated settlement. No money will be transferred. Would you like to continue?';
export const SIMULATED = 'Simulated Settlement';

/** A friend's UPI ID, or nothing while testing. Every screen that shows one goes through here. */
export function payableUpi(upi: string | undefined, testing = TEST_MODE): string {
  return testing ? '' : String(upi || '').trim();
}

/** The last part of a reminder: where to send money, or while testing, that none should be sent. */
export function reminderPayLine(upi: string | undefined, testing = TEST_MODE): string {
  if (testing) return ' (Evenly is in test mode, so please don’t send real money. Just tap Simulate Settlement.)';
  const id = payableUpi(upi, testing);
  return id ? ` You can send it to ${id}.` : '';
}
