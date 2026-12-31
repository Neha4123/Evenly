import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWelcomeEmailHtml,
  buildWelcomeEmailText,
  buildWhatsAppWelcomeText,
  canResendOtp,
  DEFAULT_NOTIFICATION_PREFS,
  extractFirstName,
  extractOtpDigits,
  getResendRemainingSec,
  isSafePublicHttpsUrl,
  normalizeOptionalPhone,
  requirePhone,
  sanitizeOtpDigit,
  validateOtpCode,
  validateWhatsAppConsentUpdate,
} from './onboarding';

describe('Evenly onboarding, OTP & notification helpers', () => {
  it('validates and normalizes optional phone numbers to E.164', () => {
    assert.deepEqual(normalizeOptionalPhone(''), { e164: '', error: '' });
    assert.deepEqual(normalizeOptionalPhone('98765 43210'), {
      e164: '+919876543210',
      error: '',
    });
    assert.deepEqual(normalizeOptionalPhone('09876543210'), {
      e164: '+919876543210',
      error: '',
    });
    assert.deepEqual(normalizeOptionalPhone('+44 7700 900123'), {
      e164: '+447700900123',
      error: '',
    });
    assert.ok(normalizeOptionalPhone('abc123').error.length > 0);
    assert.ok(normalizeOptionalPhone('12345').error.length > 0);
  });

  it('validates 6-digit OTP inputs and sanitizes pasted codes', () => {
    assert.equal(validateOtpCode('482910'), '');
    assert.ok(validateOtpCode('').length > 0);
    assert.ok(validateOtpCode('12345').length > 0);
    assert.ok(validateOtpCode('12ab56').length > 0);
    assert.equal(sanitizeOtpDigit('a9'), '9');
    assert.equal(extractOtpDigits('Code: 48-29-10 expires soon'), '482910');
    assert.equal(extractOtpDigits('1234567890'), '123456');
  });

  it('enforces OTP resend cooldown accurately', () => {
    const t0 = 1_000_000;
    assert.equal(canResendOtp(null, t0, 60), true);
    assert.equal(canResendOtp(t0, t0 + 15_000, 60), false);
    assert.equal(getResendRemainingSec(t0, t0 + 15_000, 60), 45);
    assert.equal(canResendOtp(t0, t0 + 60_000, 60), true);
    assert.equal(getResendRemainingSec(t0, t0 + 75_000, 60), 0);
  });

  it('rejects localhost, http, private, and data URLs for email/WhatsApp logos', () => {
    assert.equal(isSafePublicHttpsUrl('https://evenly.app/evenly-logo.png'), true);
    assert.equal(isSafePublicHttpsUrl('http://evenly.app/evenly-logo.png'), false);
    assert.equal(isSafePublicHttpsUrl('https://localhost:3000/evenly-logo.png'), false);
    assert.equal(isSafePublicHttpsUrl('https://127.0.0.1/logo.png'), false);
    assert.equal(isSafePublicHttpsUrl('data:image/png;base64,abc'), false);
    assert.equal(isSafePublicHttpsUrl('javascript:alert(1)'), false);
  });

  it('builds branded welcome email HTML with escaped name, green theme, CTA, and zero Airtribe mentions', () => {
    const built = buildWelcomeEmailHtml({
      firstName: 'Asha <script>alert(1)</script>',
      appUrl: 'https://evenly.app',
      logoUrl: 'https://evenly.app/evenly-logo.png',
    });
    assert.equal(built.subject, 'Welcome to Evenly! 💚');
    assert.equal(built.logoIncluded, true);
    assert.match(built.html, /alt="Evenly Logo"/);
    assert.match(built.html, /width="132"/);
    assert.match(built.html, /#176B50/);
    assert.match(built.html, /Open Evenly/);
    assert.match(built.html, /Complete settlements within 7 days/);
    assert.doesNotMatch(built.html, /<script>/i);
    assert.doesNotMatch(built.html, /airtribe/i);
    assert.doesNotMatch(built.text, /airtribe/i);
    assert.equal(extractFirstName('Neha Rao'), 'Neha');

    const noLogo = buildWelcomeEmailHtml({
      firstName: 'Riya',
      appUrl: 'https://evenly.app',
      logoUrl: 'http://localhost:3000/evenly-logo.png',
    });
    assert.equal(noLogo.logoIncluded, false);
    assert.doesNotMatch(noLogo.html, /localhost/);

    const txt = buildWelcomeEmailText({ firstName: 'Riya', appUrl: 'https://evenly.app' });
    assert.match(txt, /Hey Riya,/);
  });

  it('builds WhatsApp welcome copy and enforces opt-in phone validation', () => {
    assert.equal(DEFAULT_NOTIFICATION_PREFS.whatsappEnabled, false);
    const msg = buildWhatsAppWelcomeText('Kabir Sharma');
    assert.match(msg, /💚 Welcome to Evenly!/);
    assert.match(msg, /Hey Kabir,/);
    assert.match(msg, /settle together within 7 days/i);

    assert.equal(validateWhatsAppConsentUpdate({ whatsappEnabled: false, phone: '' }).ok, true);
    assert.equal(validateWhatsAppConsentUpdate({ whatsappEnabled: true, phone: '' }).ok, false);
    assert.equal(
      validateWhatsAppConsentUpdate({ whatsappEnabled: true, phone: '98765 43210' }).phoneE164,
      '+919876543210'
    );
  });
});

describe('A number for everyone', () => {
  it('asks for a number and refuses what is not a mobile number', () => {
    assert.match(requirePhone('').error, /Enter your WhatsApp number/);
    assert.match(requirePhone('  ', 'their').error, /Enter their WhatsApp number/);
    assert.ok(requirePhone('12345 67890').error);
    assert.ok(requirePhone('98765').error);
    assert.equal(requirePhone('098765 43210').e164, '+919876543210');
    assert.equal(requirePhone('+44 7700 900123').e164, '+447700900123');
  });
});
