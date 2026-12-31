import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACCOUNT_DELETE_WARNING,
  buildAccountDeletionMailto,
  buildConsentPayload,
  CONSENT_CHECKBOX_TEXT,
  CONSENT_REQUIRED_ERROR,
  getConsentGateReason,
  hasCurrentConsent,
  LEGAL_LAST_UPDATED,
  MIN_ELIGIBLE_AGE,
  parseMetadataConsent,
  parseProfileAgreement,
  PRIVACY_VERSION,
  shouldSkipDuplicateConsentWrite,
  SUPPORT_EMAIL,
  TERMS_VERSION,
  validateConsentRpcArgs,
  validateSignupConsent,
} from './legal.ts';

describe('Legal consent, versioning & account deletion helpers', () => {
  it('uses exact approved copy, versions, age eligibility, and support contact', () => {
    assert.equal(TERMS_VERSION, 'v1.1');
    assert.equal(PRIVACY_VERSION, 'v1.1');
    assert.equal(LEGAL_LAST_UPDATED, '31 December 2026');
    assert.equal(MIN_ELIGIBLE_AGE, 18);
    assert.equal(SUPPORT_EMAIL, 'neha.r.connect@gmail.com');
    assert.equal(
      CONSENT_CHECKBOX_TEXT,
      'I confirm that I am at least 18 years old and agree to Evenly’s Terms of Use and Privacy Policy.'
    );
    assert.equal(
      CONSENT_REQUIRED_ERROR,
      'Please accept the Terms of Use and Privacy Policy to continue.'
    );
    assert.match(ACCOUNT_DELETE_WARNING, /Deleting your account will remove your personal profile/);
  });

  it('rejects unchecked signup consent and accepts explicit confirmation', () => {
    const unchecked = validateSignupConsent(false);
    assert.equal(unchecked.ok, false);
    assert.equal(unchecked.error, CONSENT_REQUIRED_ERROR);

    const checked = validateSignupConsent(true);
    assert.equal(checked.ok, true);
    assert.equal(checked.error, '');
  });

  it('never builds a consent record when account creation failed', () => {
    const failed = buildConsentPayload({
      accepted: true,
      source: 'signup',
      accountCreated: false,
    });
    assert.equal(failed.ok, false);

    const unchecked = buildConsentPayload({
      accepted: false,
      source: 'signup',
      accountCreated: true,
    });
    assert.equal(unchecked.ok, false);

    const success = buildConsentPayload({
      accepted: true,
      source: 'signup',
      accountCreated: true,
      now: Date.UTC(2026, 11, 30, 12, 0, 0),
    });
    assert.equal(success.ok, true);
    if (success.ok) {
      assert.equal(success.payload.termsVersion, 'v1.1');
      assert.equal(success.payload.privacyVersion, 'v1.1');
      assert.equal(success.payload.ageConfirmed, true);
      assert.equal(success.payload.consentStatus, 'accepted');
      assert.equal(success.payload.source, 'signup');
    }
  });

  it('distinguishes missing consent, outdated policy versions, and current consent', () => {
    assert.equal(getConsentGateReason(null), 'missing');
    assert.equal(
      getConsentGateReason({
        termsVersion: '2026-12-24',
        privacyVersion: '2026-12-24',
        acceptedAt: Date.now(),
        consentStatus: 'accepted',
        ageConfirmed: true,
      }),
      'updated'
    );
    const current = {
      termsVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
      acceptedAt: Date.now(),
      consentStatus: 'accepted' as const,
      ageConfirmed: true,
    };
    assert.equal(hasCurrentConsent(current), true);
    assert.equal(getConsentGateReason(current), 'none');
    assert.equal(hasCurrentConsent({ ...current, ageConfirmed: false }), false);
    assert.equal(hasCurrentConsent({ ...current, consentStatus: 'withdrawn' }), false);
  });

  it('parses metadata/profile agreements strictly without fabricating missing fields', () => {
    assert.equal(parseMetadataConsent({ terms_version: 'v1.1', privacy_version: 'v1.1' }), null);
    const parsedMeta = parseMetadataConsent({
      terms_version: 'v1.1',
      privacy_version: 'v1.1',
      age_confirmed: true,
      consent_source: 'signup',
    });
    assert.ok(parsedMeta);
    assert.equal(hasCurrentConsent(parsedMeta), true);

    const previous = parseProfileAgreement({ termsVersion: 'v1.0', privacyVersion: 'v1.0', at: 100 });
    assert.equal(getConsentGateReason(previous), 'updated');

    const legacy = parseProfileAgreement({ version: '2026-12-24', at: 100 });
    assert.ok(legacy);
    assert.equal(getConsentGateReason(legacy), 'updated');

    const currentProfile = parseProfileAgreement({
      version: '2026-12-31',
      termsVersion: 'v1.1',
      privacyVersion: 'v1.1',
      at: 200,
    });
    assert.equal(getConsentGateReason(currentProfile), 'none');
  });

  it('prevents duplicate consent submissions and validates backend RPC arguments', () => {
    const existing = {
      termsVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
      acceptedAt: Date.now(),
      consentStatus: 'accepted' as const,
      ageConfirmed: true,
    };
    assert.equal(shouldSkipDuplicateConsentWrite({ inFlight: true, existing: null }), true);
    assert.equal(shouldSkipDuplicateConsentWrite({ inFlight: false, existing }), true);
    assert.equal(shouldSkipDuplicateConsentWrite({ inFlight: false, existing: null }), false);

    assert.equal(
      validateConsentRpcArgs({ termsVersion: 'v1.1', privacyVersion: 'v1.1', ageConfirmed: false }).ok,
      false
    );
    assert.equal(
      validateConsentRpcArgs({ termsVersion: 'v0.9', privacyVersion: 'v1.1', ageConfirmed: true }).ok,
      false
    );
    assert.equal(
      validateConsentRpcArgs({
        termsVersion: 'v1.1',
        privacyVersion: 'v1.1',
        ageConfirmed: true,
        source: 'oauth',
      }).ok,
      true
    );
  });

  it('builds a clean mailto fallback link for account deletion requests', () => {
    const href = buildAccountDeletionMailto('friend@example.com');
    assert.match(href, /^mailto:neha\.r\.connect@gmail\.com\?/);
    assert.match(href, /subject=Evenly%20account%20deletion%20request/);
    assert.match(href, /friend%40example\.com/);
  });
});
