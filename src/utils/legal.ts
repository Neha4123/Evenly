export const TERMS_VERSION = 'v1.0';
export const PRIVACY_VERSION = 'v1.0';
export const LEGAL_LAST_UPDATED = '30 December 2026';
export const LEGAL_LAST_UPDATED_ISO = '2026-12-30';
export const LEGAL_SUBTITLE = 'Splitting expenses fairly starts with trust.';
export const SUPPORT_EMAIL = 'neha.r.connect@gmail.com';
export const MIN_ELIGIBLE_AGE = 18;

export const CONSENT_CHECKBOX_TEXT =
  'I confirm that I am at least 18 years old and agree to Evenly’s Terms of Use and Privacy Policy.';
export const CONSENT_REQUIRED_ERROR =
  'Please accept the Terms of Use and Privacy Policy to continue.';
export const ACCOUNT_DELETE_WARNING =
  'Deleting your account will remove your personal profile and account access. Certain shared expense records may remain available to other group members where necessary to maintain their records.';

export type ConsentSource = 'signup' | 'oauth' | 'policy_update' | 'legacy_sync';
export type ConsentStatus = 'accepted' | 'withdrawn';

export interface ConsentRecord {
  termsVersion: string;
  privacyVersion: string;
  acceptedAt: string | number;
  consentStatus: ConsentStatus;
  ageConfirmed: boolean;
  source?: ConsentSource;
}

export interface LegalAcceptanceState {
  termsVersion?: string | null;
  privacyVersion?: string | null;
  version?: string | null;
  at?: number | null;
}

export function isValidConsentSource(value: unknown): value is ConsentSource {
  return (
    value === 'signup' ||
    value === 'oauth' ||
    value === 'policy_update' ||
    value === 'legacy_sync'
  );
}

/**
 * Checks whether a user has an accepted, age-confirmed consent record matching
 * the currently required Terms of Use and Privacy Policy versions.
 */
export function hasCurrentConsent(
  record: ConsentRecord | null | undefined,
  requiredTerms = TERMS_VERSION,
  requiredPrivacy = PRIVACY_VERSION
): boolean {
  if (!record) return false;
  return (
    record.consentStatus === 'accepted' &&
    record.ageConfirmed === true &&
    record.termsVersion === requiredTerms &&
    record.privacyVersion === requiredPrivacy
  );
}

/**
 * Distinguishes between a first-time missing consent (e.g. OAuth or new user)
 * and a returning user whose previously accepted version has been superseded.
 */
export function getConsentGateReason(
  record: ConsentRecord | null | undefined,
  requiredTerms = TERMS_VERSION,
  requiredPrivacy = PRIVACY_VERSION
): 'none' | 'missing' | 'updated' {
  if (hasCurrentConsent(record, requiredTerms, requiredPrivacy)) return 'none';
  if (!record || record.consentStatus !== 'accepted') return 'missing';
  if (
    record.termsVersion !== requiredTerms ||
    record.privacyVersion !== requiredPrivacy
  ) {
    return 'updated';
  }
  return 'missing';
}

/**
 * Validates that mandatory signup consent has been explicitly checked.
 */
export function validateSignupConsent(accepted: boolean): { ok: boolean; error: string } {
  if (!accepted) {
    return { ok: false, error: CONSENT_REQUIRED_ERROR };
  }
  return { ok: true, error: '' };
}

/**
 * Derives a ConsentRecord from Supabase user metadata or legacy profile agreement.
 * Never fabricates consent if age confirmation or exact versions are missing.
 */
export function parseMetadataConsent(
  meta: Record<string, unknown> | null | undefined
): ConsentRecord | null {
  if (!meta) return null;
  const termsVersion = typeof meta.terms_version === 'string' ? meta.terms_version.trim() : '';
  const privacyVersion =
    typeof meta.privacy_version === 'string' ? meta.privacy_version.trim() : '';
  const ageConfirmed = meta.age_confirmed === true;
  if (!termsVersion || !privacyVersion || !ageConfirmed) return null;
  return {
    termsVersion,
    privacyVersion,
    acceptedAt:
      typeof meta.consent_accepted_at === 'string' || typeof meta.consent_accepted_at === 'number'
        ? meta.consent_accepted_at
        : Date.now(),
    consentStatus: 'accepted',
    ageConfirmed: true,
    source: isValidConsentSource(meta.consent_source) ? meta.consent_source : 'signup',
  };
}

export function parseProfileAgreement(
  agreed: LegalAcceptanceState | null | undefined
): ConsentRecord | null {
  if (!agreed) return null;
  if (agreed.termsVersion && agreed.privacyVersion) {
    return {
      termsVersion: agreed.termsVersion,
      privacyVersion: agreed.privacyVersion,
      acceptedAt: agreed.at || Date.now(),
      consentStatus: 'accepted',
      ageConfirmed: true,
      source: 'legacy_sync',
    };
  }
  if (agreed.version) {
    return {
      termsVersion: agreed.version,
      privacyVersion: agreed.version,
      acceptedAt: agreed.at || Date.now(),
      consentStatus: 'accepted',
      ageConfirmed: true,
      source: 'legacy_sync',
    };
  }
  return null;
}

/**
 * Builds the consent payload only after account creation succeeds and checkbox is verified.
 */
export function buildConsentPayload(input: {
  accepted: boolean;
  source: ConsentSource;
  accountCreated: boolean;
  now?: number;
}): { ok: true; payload: ConsentRecord } | { ok: false; error: string } {
  if (!input.accepted) {
    return { ok: false, error: CONSENT_REQUIRED_ERROR };
  }
  if (!input.accountCreated) {
    return { ok: false, error: 'Consent is recorded only after account creation succeeds.' };
  }
  return {
    ok: true,
    payload: {
      termsVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
      acceptedAt: new Date(input.now ?? Date.now()).toISOString(),
      consentStatus: 'accepted',
      ageConfirmed: true,
      source: input.source,
    },
  };
}

/**
 * Checks whether a duplicate consent submission should be skipped based on
 * the already-saved version and current request status.
 */
export function shouldSkipDuplicateConsentWrite(params: {
  inFlight: boolean;
  existing: ConsentRecord | null | undefined;
  requiredTerms?: string;
  requiredPrivacy?: string;
}): boolean {
  if (params.inFlight) return true;
  return hasCurrentConsent(
    params.existing,
    params.requiredTerms ?? TERMS_VERSION,
    params.requiredPrivacy ?? PRIVACY_VERSION
  );
}

/**
 * Validates whether a backend consent API payload is structurally valid.
 */
export function validateConsentRpcArgs(raw: unknown): {
  ok: boolean;
  termsVersion: string;
  privacyVersion: string;
  ageConfirmed: boolean;
  source: ConsentSource;
  error: string;
} {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const termsVersion = typeof obj.termsVersion === 'string' ? obj.termsVersion.trim() : '';
  const privacyVersion = typeof obj.privacyVersion === 'string' ? obj.privacyVersion.trim() : '';
  const ageConfirmed = obj.ageConfirmed === true;
  const source: ConsentSource = isValidConsentSource(obj.source) ? obj.source : 'signup';

  if (!termsVersion || !privacyVersion) {
    return {
      ok: false,
      termsVersion: '',
      privacyVersion: '',
      ageConfirmed: false,
      source,
      error: 'Policy versions are required.',
    };
  }
  if (!ageConfirmed) {
    return {
      ok: false,
      termsVersion,
      privacyVersion,
      ageConfirmed: false,
      source,
      error: CONSENT_REQUIRED_ERROR,
    };
  }
  if (termsVersion !== TERMS_VERSION || privacyVersion !== PRIVACY_VERSION) {
    return {
      ok: false,
      termsVersion,
      privacyVersion,
      ageConfirmed,
      source,
      error: 'Please review and accept the latest Terms of Use and Privacy Policy.',
    };
  }
  return { ok: true, termsVersion, privacyVersion, ageConfirmed, source, error: '' };
}

export function buildAccountDeletionMailto(userEmail?: string | null): string {
  const subject = encodeURIComponent('Evenly account deletion request');
  const body = encodeURIComponent(
    `Hello Evenly Support,\n\nPlease permanently delete my Evenly account${userEmail ? ` (${userEmail})` : ''} and remove my personal profile data.\n\nThank you.`
  );
  return `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
}
