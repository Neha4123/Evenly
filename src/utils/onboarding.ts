import { sanitizeText } from './format';

export const OTP_LENGTH = 6;
export const OTP_RESEND_COOLDOWN_SEC = 60;
export const WHATSAPP_CONSENT_LABEL =
  'Send me important updates and settlement reminders on WhatsApp.';

export interface NotificationPrefsInput {
  emailEnabled: boolean;
  whatsappEnabled: boolean;
  groupInvites: boolean;
  expenseUpdates: boolean;
  settlementReminders: boolean;
  phone?: string;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefsInput = {
  emailEnabled: true,
  whatsappEnabled: false,
  groupInvites: true,
  expenseUpdates: true,
  settlementReminders: true,
};

export function extractFirstName(fullName?: string | null): string {
  const clean = sanitizeText(fullName || '', 80);
  if (!clean) return 'there';
  const first = clean.split(/\s+/)[0] || '';
  return first.replace(/[^\p{L}\p{N}'-]/gu, '').slice(0, 40) || 'there';
}

export function normalizeOptionalPhone(
  raw?: string | null
): { e164: string; error: string } {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { e164: '', error: '' };
  const stripped = trimmed.replace(/[\s().-]/g, '');
  if (!/^\+?\d+$/.test(stripped)) {
    return {
      e164: '',
      error: 'Enter a valid phone number using digits only (for example, +91 98765 43210).',
    };
  }
  let digits = stripped.startsWith('+') ? stripped.slice(1) : stripped;
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 10) {
    digits = `91${digits}`;
  }
  if (digits.length < 11 || digits.length > 15) {
    return {
      e164: '',
      error: 'Enter a valid 10-digit Indian mobile number or international number with country code.',
    };
  }
  return { e164: `+${digits}`, error: '' };
}

/** Everyone in Evenly has a number. Indian mobile numbers start with 6, 7, 8 or 9. */
export function requirePhone(raw: string | null | undefined, whose = 'your'): { e164: string; error: string } {
  const res = normalizeOptionalPhone(raw);
  if (res.error) return res;
  if (!res.e164) return { e164: '', error: `Enter ${whose} WhatsApp number to continue.` };
  if (res.e164.startsWith('+91') && !/^\+91[6-9]\d{9}$/.test(res.e164)) {
    return { e164: '', error: 'Enter a valid 10-digit Indian mobile number, or start with + and the country code.' };
  }
  return res;
}

export function sanitizeOtpDigit(raw: string): string {
  return String(raw || '').replace(/\D/g, '').slice(-1);
}

export function extractOtpDigits(raw: string): string {
  return String(raw || '').replace(/\D/g, '').slice(0, OTP_LENGTH);
}

export function validateOtpCode(raw: string): string {
  const code = String(raw || '').trim();
  if (!code) return 'Enter the 6-digit verification code sent to your email.';
  if (!/^\d{6}$/.test(code)) return 'The verification code must be exactly 6 digits.';
  return '';
}

export function getResendRemainingSec(
  lastSentAt: number | null,
  now = Date.now(),
  cooldownSec = OTP_RESEND_COOLDOWN_SEC
): number {
  if (!lastSentAt || !Number.isFinite(lastSentAt)) return 0;
  const elapsedSec = Math.floor(Math.max(0, now - lastSentAt) / 1000);
  return Math.max(0, cooldownSec - elapsedSec);
}

export function canResendOtp(
  lastSentAt: number | null,
  now = Date.now(),
  cooldownSec = OTP_RESEND_COOLDOWN_SEC
): boolean {
  return getResendRemainingSec(lastSentAt, now, cooldownSec) === 0;
}

export function isSafePublicHttpsUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const u = new URL(String(raw).trim());
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildWelcomeEmailText(params: {
  firstName: string;
  appUrl: string;
}): string {
  const safeName = extractFirstName(params.firstName);
  const safeUrl = isSafePublicHttpsUrl(params.appUrl) ? params.appUrl : '';
  return [
    'Welcome to Evenly! 💚',
    '',
    `Hey ${safeName},`,
    '',
    'Splitting expenses with friends just got easier and less awkward.',
    '',
    'With Evenly, you can:',
    '- Create groups with friends',
    '- Split expenses effortlessly',
    '- Track who owes whom',
    '- Get smart settlement reminders',
    '- Complete settlements within 7 days',
    '',
    'No more awkward follow-ups or confusing calculations.',
    '',
    'Create your first group and get started!',
    safeUrl ? `\nOpen Evenly: ${safeUrl}` : '',
    '',
    'Split smarter. Stay even.',
    '',
    'Team Evenly',
  ]
    .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
    .join('\n')
    .trim();
}

export function buildWelcomeEmailHtml(params: {
  firstName: string;
  appUrl: string;
  logoUrl?: string;
}): { subject: string; html: string; text: string; logoIncluded: boolean } {
  const safeName = escapeHtml(extractFirstName(params.firstName));
  const validAppUrl = isSafePublicHttpsUrl(params.appUrl)
    ? escapeHtml(params.appUrl)
    : '#';
  const hasLogo = isSafePublicHttpsUrl(params.logoUrl);
  const safeLogoUrl = hasLogo ? escapeHtml(String(params.logoUrl)) : '';

  const logoBlock = hasLogo
    ? `<img src="${safeLogoUrl}" alt="Evenly Logo" width="132" style="display:block;width:132px;max-width:100%;height:auto;margin:0 auto 20px;border:0;outline:none;text-decoration:none;" />`
    : `<div style="font-family:Manrope,Inter,system-ui,sans-serif;font-size:26px;font-weight:800;letter-spacing:-0.03em;color:#176B50;margin:0 auto 20px;">evenly</div>`;

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Welcome to Evenly!</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F7F7F2;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#252C29;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F7F7F2;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:540px;background-color:#FFFFFF;border:1px solid #E3E6DE;border-radius:20px;overflow:hidden;">
            <tr>
              <td style="padding:36px 28px 32px;text-align:left;">
                <div style="text-align:center;">
                  ${logoBlock}
                  <h1 style="margin:0 0 18px;font-family:Manrope,Inter,system-ui,sans-serif;font-size:26px;line-height:1.2;font-weight:800;letter-spacing:-0.03em;color:#176B50;">
                    Welcome to Evenly! &#128154;
                  </h1>
                </div>
                <p style="margin:0 0 14px;font-size:15.5px;line-height:1.6;color:#252C29;">
                  Hey ${safeName},
                </p>
                <p style="margin:0 0 16px;font-size:15.5px;line-height:1.6;color:#252C29;">
                  Splitting expenses with friends just got easier and less awkward.
                </p>
                <p style="margin:0 0 10px;font-size:15px;font-weight:700;color:#252C29;">
                  With Evenly, you can:
                </p>
                <ul style="margin:0 0 18px;padding-left:20px;font-size:15px;line-height:1.7;color:#252C29;">
                  <li>Create groups with friends</li>
                  <li>Split expenses effortlessly</li>
                  <li>Track who owes whom</li>
                  <li>Get smart settlement reminders</li>
                  <li>Complete settlements within 7 days</li>
                </ul>
                <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#535C58;">
                  No more awkward follow-ups or confusing calculations.
                </p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#252C29;">
                  Create your first group and get started!
                </p>
                <div style="text-align:center;margin:0 0 26px;">
                  <a href="${validAppUrl}" style="display:inline-block;background-color:#176B50;color:#FFFFFF;text-decoration:none;font-family:Inter,system-ui,sans-serif;font-size:15px;font-weight:700;padding:13px 28px;border-radius:14px;">
                    Open Evenly
                  </a>
                </div>
                <p style="margin:0;font-size:15px;line-height:1.6;color:#252C29;">
                  Split smarter. Stay even.<br />
                  <strong style="color:#176B50;">Team Evenly</strong>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;background-color:#DCEBE1;text-align:center;">
                <p style="margin:0;font-family:Manrope,Inter,system-ui,sans-serif;font-size:15px;font-weight:800;letter-spacing:-0.02em;color:#176B50;">
                  evenly
                </p>
                <p style="margin:4px 0 0;font-size:12.5px;color:#2E5A49;">
                  Split expenses, not friendships.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    subject: 'Welcome to Evenly! 💚',
    html,
    text: buildWelcomeEmailText({ firstName: params.firstName, appUrl: params.appUrl }),
    logoIncluded: hasLogo,
  };
}

export function buildWhatsAppWelcomeText(firstName?: string | null): string {
  const safeName = extractFirstName(firstName);
  return [
    '💚 Welcome to Evenly!',
    '',
    `Hey ${safeName},`,
    '',
    'Splitting expenses with friends just got easier and less awkward.',
    '',
    'Create groups, split bills, track balances, and settle together within 7 days.',
    '',
    'Split smarter. Stay even!',
    '',
    '— Team Evenly',
  ].join('\n');
}

export function validateWhatsAppConsentUpdate(params: {
  whatsappEnabled: boolean;
  phone?: string;
}): { ok: boolean; phoneE164: string; error: string } {
  const normalized = normalizeOptionalPhone(params.phone);
  if (normalized.error) {
    return { ok: false, phoneE164: '', error: normalized.error };
  }
  if (params.whatsappEnabled && !normalized.e164) {
    return {
      ok: false,
      phoneE164: '',
      error: 'Add a valid WhatsApp phone number before enabling WhatsApp notifications.',
    };
  }
  return { ok: true, phoneE164: normalized.e164, error: '' };
}
