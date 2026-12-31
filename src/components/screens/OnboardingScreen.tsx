import React, { useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, TURNSTILE_KEY } from '../../lib/supabase';
import {
  createGroup,
  getSignupDraft,
  openAuthMode,
  openDoc,
  openJoinInviteRoute,
  resendEmailOtp,
  sendPasswordReset,
  setRoute,
  signInWithEmail,
  signUpWithEmail,
  updateAccountPassword,
  updateProfile,
  updateSignupDraft,
  useStore,
  verifyEmailOtp,
} from '../../store/evenlyStore';
import { AVATARS } from '../../utils/avatarsData';
import { TERMS_DATE } from '../../utils/constants';
import { formatCode } from '../../utils/format';
import {
  CONSENT_REQUIRED_ERROR,
  hasCurrentConsent,
  PRIVACY_VERSION,
  TERMS_VERSION,
  validateSignupConsent,
} from '../../utils/legal';
import {
  extractOtpDigits,
  getResendRemainingSec,
  OTP_LENGTH,
  OTP_RESEND_COOLDOWN_SEC,
  requirePhone,
  sanitizeOtpDigit,
  WHATSAPP_CONSENT_LABEL,
} from '../../utils/onboarding';
import { TEST_MODE } from '../../utils/testing';
import { Avatar } from '../ui/Avatar';
import { LandingPreview } from '../ui/LandingPreview';
import { AuroraBg, Magnet } from '../ui/MotionBits';
import { Turnstile, type TurnstileStatus } from '../ui/Turnstile';
import {
  AgreeBoxes,
  Card,
  DocLinks,
  FieldError,
  FriendsInput,
  LogoMark,
  Title,
  UnifiedConsentCheckbox,
} from '../ui/Shared';

function AuthLogoHeader() {
  return (
    <div className="auth-brand-center">
      <LogoMark />
      <span className="auth-brand-name">evenly</span>
    </div>
  );
}

function InviteNotice({ code }: { code: string | null }) {
  if (!code) return null;
  return (
    <div className="banner" role="status">
      <strong>A friend invited you to their group.</strong> Create an account or sign in, then you can
      ask to join with code {formatCode(code)}.
    </div>
  );
}

const BOT_CHECK_WAIT = 'Please finish the security check above, then try again.';

export function OnboardingScreen() {
  const { data, route, pendingOtpEmail, otpSentAt, userId, consentRecord } = useStore();
  const initialDraft = getSignupDraft();
  const alreadyConsented =
    initialDraft.legalAccepted ||
    hasCurrentConsent(consentRecord) ||
    Boolean(data.profile.agreed);
  const [name, setName] = useState(initialDraft.name || data.profile.name || '');
  const [phone, setPhone] = useState(data.profile.phone || '');
  const [upi, setUpi] = useState(data.profile.upi || '');
  const [avatarK, setAvatarK] = useState(data.profile.avatar.k ?? 10);
  const [privacy, setPrivacy] = useState(alreadyConsented);
  const [terms, setTerms] = useState(alreadyConsented);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [friends, setFriends] = useState<Array<{ name: string; phone: string }>>([]);
  const [halfTyped, setHalfTyped] = useState('');

  // Auth form fields (restored from in-memory draft when returning from Terms/Privacy)
  const [email, setEmail] = useState(initialDraft.email);
  const [signupPhone, setSignupPhone] = useState(initialDraft.phone);
  const [whatsappConsent, setWhatsappConsent] = useState(initialDraft.whatsappConsent);
  const [password, setPassword] = useState(initialDraft.password);
  const [legalAccepted, setLegalAccepted] = useState(initialDraft.legalAccepted);
  const isSignUp = route.authMode === 'signup';

  const setNameTracked = (val: string) => {
    setName(val);
    if (isSignUp) updateSignupDraft({ name: val });
  };
  const setEmailTracked = (val: string) => {
    setEmail(val);
    if (isSignUp) updateSignupDraft({ email: val });
  };
  const setSignupPhoneTracked = (val: string) => {
    setSignupPhone(val);
    updateSignupDraft({ phone: val });
  };
  const setPasswordTracked = (val: string) => {
    setPassword(val);
    if (isSignUp) updateSignupDraft({ password: val });
  };
  const setWhatsappTracked = (val: boolean) => {
    setWhatsappConsent(val);
    updateSignupDraft({ whatsappConsent: val });
  };
  const setLegalTracked = (val: boolean) => {
    setLegalAccepted(val);
    setPrivacy(val);
    setTerms(val);
    updateSignupDraft({ legalAccepted: val });
    if (val && err === CONSENT_REQUIRED_ERROR) setErr('');
  };

  // Bot check. If it cannot load we still send the request, and Supabase decides whether to allow it.
  const [botCheck, setBotCheck] = useState<{ status: TurnstileStatus; token: string }>({
    status: 'pending',
    token: '',
  });
  const [botCheckUses, setBotCheckUses] = useState(0);
  const waitingForBotCheck = Boolean(TURNSTILE_KEY) && botCheck.status === 'pending';
  const captchaToken = botCheck.token || undefined;
  const botCheckWidget = TURNSTILE_KEY ? (
    <Turnstile
      key={route.authMode}
      siteKey={TURNSTILE_KEY}
      resetKey={botCheckUses}
      onChange={(status, token) => setBotCheck({ status, token })}
    />
  ) : null;

  // OTP verification state
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [resendSec, setResendSec] = useState(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  const otpEmail = pendingOtpEmail || email;

  useEffect(() => {
    if (route.authMode !== 'verify_otp') return;
    const tick = () => {
      setResendSec(getResendRemainingSec(otpSentAt, Date.now(), OTP_RESEND_COOLDOWN_SEC));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [route.authMode, otpSentAt]);

  useEffect(() => {
    if (hasCurrentConsent(consentRecord) || Boolean(data.profile.agreed)) {
      setPrivacy(true);
      setTerms(true);
    }
  }, [consentRecord, data.profile.agreed]);

  useEffect(() => {
    if (!name && data.profile.name) setName(data.profile.name);
    if (!phone && data.profile.phone) setPhone(data.profile.phone);
  }, [data.profile.name, data.profile.phone]);

  useEffect(() => {
    if (route.authMode === 'verify_otp') {
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      window.setTimeout(() => otpRefs.current[0]?.focus(), 80);
    }
  }, [route.authMode]);

  if (route.authMode === 'verify_otp') {
    const code = otpDigits.join('');

    const handleOtpChange = (index: number, raw: string) => {
      setErr('');
      const digits = extractOtpDigits(raw);
      if (digits.length > 1) {
        const next = Array(OTP_LENGTH).fill('');
        digits.split('').forEach((d, idx) => {
          next[idx] = d;
        });
        setOtpDigits(next);
        const focusIdx = Math.min(OTP_LENGTH - 1, digits.length - 1);
        otpRefs.current[focusIdx]?.focus();
        return;
      }
      const ch = sanitizeOtpDigit(raw);
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = ch;
        return next;
      });
      if (ch && index < OTP_LENGTH - 1) {
        otpRefs.current[index + 1]?.focus();
      }
    };

    const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
        e.preventDefault();
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index - 1] = '';
          return next;
        });
        otpRefs.current[index - 1]?.focus();
      } else if (e.key === 'ArrowLeft' && index > 0) {
        e.preventDefault();
        otpRefs.current[index - 1]?.focus();
      } else if (e.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
        e.preventDefault();
        otpRefs.current[index + 1]?.focus();
      }
    };

    const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
      const pasted = extractOtpDigits(e.clipboardData.getData('text'));
      if (!pasted) return;
      e.preventDefault();
      setErr('');
      const next = Array(OTP_LENGTH).fill('');
      pasted.split('').forEach((d, idx) => {
        next[idx] = d;
      });
      setOtpDigits(next);
      otpRefs.current[Math.min(OTP_LENGTH - 1, pasted.length - 1)]?.focus();
    };

    const handleVerifySubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setErr('');
      setInfo('');
      setBusy(true);
      try {
        const res = await verifyEmailOtp(otpEmail, code);
        if (res.error) setErr(res.error);
      } finally {
        setBusy(false);
      }
    };

    const handleResend = async () => {
      setErr('');
      setInfo('');
      if (waitingForBotCheck) {
        setErr(BOT_CHECK_WAIT);
        return;
      }
      setBusy(true);
      try {
        const res = await resendEmailOtp(otpEmail, captchaToken);
        if (res.error) setErr(res.error);
        else if (res.message) {
          setInfo(res.message);
          setResendSec(OTP_RESEND_COOLDOWN_SEC);
        }
      } finally {
        setBotCheckUses((n) => n + 1);
        setBusy(false);
      }
    };

    return (
      <div className="stack">
        <AuroraBg />
        <div className="top">
          <div className="mark">
            <LogoMark />
            <span>evenly</span>
          </div>
          <button
            type="button"
            className="link small"
            onClick={() => {
              setErr('');
              setInfo('');
              openAuthMode('signup');
            }}
          >
            Back
          </button>
        </div>

        <Card className="stack">
          <AuthLogoHeader />
          <Title text="Enter 6-digit code" focus={false} />
          <p className="small muted">
            Sent to <strong>{otpEmail || 'your email'}</strong>. Enter it below to verify.
          </p>

          <form className="stack" onSubmit={(e) => void handleVerifySubmit(e)}>
            <div className="otp-grid" role="group" aria-label="6-digit verification code">
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                  maxLength={OTP_LENGTH}
                  aria-label={`Digit ${idx + 1} of ${OTP_LENGTH}`}
                  className="otp-box"
                  data-filled={digit ? 'true' : 'false'}
                  value={digit}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                  onPaste={handleOtpPaste}
                  disabled={busy}
                />
              ))}
            </div>

            <FieldError message={err} />
            {info ? (
              <p className="small pos" role="status">
                {info}
              </p>
            ) : null}

            <Magnet>
              <button
                type="submit"
                className="btn wide"
                disabled={busy || code.length !== OTP_LENGTH}
              >
                {busy ? 'Verifying…' : 'Verify & continue'}
              </button>
            </Magnet>
          </form>

          {botCheckWidget}

          <div className="line small" style={{ justifyContent: 'space-between' }}>
            <button
              type="button"
              className="link"
              disabled={busy || resendSec > 0}
              onClick={() => void handleResend()}
            >
              {resendSec > 0 ? `Resend code in ${resendSec}s` : 'Resend code'}
            </button>
            <button
              type="button"
              className="link muted"
              onClick={() => {
                setErr('');
                setInfo('');
                openAuthMode('in');
              }}
            >
              Sign in instead
            </button>
          </div>
        </Card>
      </div>
    );
  }

  if (route.authMode) {
    const heading =
      route.authMode === 'signup'
        ? 'Create your account'
        : route.authMode === 'in'
          ? 'Sign in'
          : route.authMode === 'forgot'
            ? 'Reset password'
            : 'Choose a new password';

    const handleAuthSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (busy) return;
      setErr('');
      setInfo('');
      if (route.authMode === 'signup') {
        const consentCheck = validateSignupConsent(legalAccepted);
        if (!consentCheck.ok) {
          setErr(CONSENT_REQUIRED_ERROR);
          document.getElementById('auth-legal-consent')?.focus();
          return;
        }
      }
      if (route.authMode !== 'new' && waitingForBotCheck) {
        setErr(BOT_CHECK_WAIT);
        return;
      }
      setBusy(true);
      try {
        if (route.authMode === 'signup') {
          const res = await signUpWithEmail(
            email,
            password,
            name,
            signupPhone,
            whatsappConsent,
            legalAccepted,
            captchaToken
          );
          if (res.error) setErr(res.error);
          else if (res.message) setInfo(res.message);
        } else if (route.authMode === 'in') {
          const resErr = await signInWithEmail(email, password, captchaToken);
          if (resErr) setErr(resErr);
        } else if (route.authMode === 'forgot') {
          const res = await sendPasswordReset(email, captchaToken);
          if (res.error) setErr(res.error);
          else if (res.message) setInfo(res.message);
        } else if (route.authMode === 'new') {
          const resErr = await updateAccountPassword(password);
          if (resErr) setErr(resErr);
        }
      } finally {
        setBotCheckUses((n) => n + 1);
        setBusy(false);
      }
    };

    return (
      <div className="stack">
        <AuroraBg />
        <div className="top">
          <div className="mark">
            <LogoMark />
            <span>evenly</span>
          </div>
          <button
            type="button"
            className="link small"
            onClick={() => {
              setErr('');
              setInfo('');
              openAuthMode(null);
            }}
          >
            Back
          </button>
        </div>
        <Card className="stack">
          <AuthLogoHeader />
          <Title text={heading} focus={false} />
          {route.authMode === 'signup' || route.authMode === 'in' ? (
            <p className="small muted" style={{ margin: '-4px 0 2px' }}>
              {route.authMode === 'signup'
                ? 'Split expenses, not friendships.'
                : 'Welcome back.'}
            </p>
          ) : null}
          <InviteNotice code={route.joinCode} />
          {!isSupabaseConfigured ? (
            <p className="small muted">
              Live email sign-in isn&apos;t connected on this deployment yet. Add{' '}
              <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> in your
              environment settings and redeploy or restart.
            </p>
          ) : (
            <form className="stack" onSubmit={(e) => void handleAuthSubmit(e)}>
              {isSignUp ? (
                <div className="field">
                  <label htmlFor="auth-name">Full name</label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setNameTracked(e.target.value)}
                    placeholder="e.g. Asha Menon"
                    required
                  />
                </div>
              ) : null}

              {route.authMode !== 'new' ? (
                <div className="field">
                  <label htmlFor="auth-email">Email address</label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmailTracked(e.target.value)}
                    placeholder="you@example.com"
                    required
                  />
                </div>
              ) : null}

              {isSignUp ? (
                <div className="field">
                  <label htmlFor="auth-phone">WhatsApp number</label>
                  <input
                    id="auth-phone"
                    type="tel"
                    autoComplete="tel"
                    value={signupPhone}
                    onChange={(e) => setSignupPhoneTracked(e.target.value)}
                    placeholder="98765 43210"
                    required
                  />
                </div>
              ) : null}

              {route.authMode !== 'forgot' ? (
                <div className="field">
                  <label htmlFor="auth-pw">
                    {route.authMode === 'new' ? 'New password' : 'Password'}
                  </label>
                  <input
                    id="auth-pw"
                    type="password"
                    autoComplete={
                      isSignUp || route.authMode === 'new' ? 'new-password' : 'current-password'
                    }
                    value={password}
                    onChange={(e) => setPasswordTracked(e.target.value)}
                    placeholder={
                      isSignUp || route.authMode === 'new'
                        ? 'At least 8 characters'
                        : 'Your password'
                    }
                    minLength={isSignUp || route.authMode === 'new' ? 8 : 6}
                    required
                  />
                </div>
              ) : null}

              {isSignUp ? (
                <label className="consent-check" htmlFor="auth-wa-consent">
                  <input
                    id="auth-wa-consent"
                    type="checkbox"
                    checked={whatsappConsent}
                    onChange={(e) => setWhatsappTracked(e.target.checked)}
                  />
                  <span>{WHATSAPP_CONSENT_LABEL}</span>
                </label>
              ) : null}

              {isSignUp ? (
                <UnifiedConsentCheckbox
                  id="auth-legal-consent"
                  checked={legalAccepted}
                  onChange={setLegalTracked}
                  onOpenDoc={(d) => openDoc(d)}
                />
              ) : null}

              {route.authMode !== 'new' ? botCheckWidget : null}

              <FieldError message={err} />
              {info ? (
                <p className="small pos" role="status">
                  {info}
                </p>
              ) : null}

              <Magnet>
                <button
                  type="submit"
                  className="btn wide"
                  disabled={busy}
                >
                  {busy
                    ? 'Working…'
                    : route.authMode === 'forgot'
                      ? 'Send reset link'
                      : route.authMode === 'new'
                        ? 'Save new password'
                        : isSignUp
                          ? 'Create account & send code'
                          : 'Sign in'}
                </button>
              </Magnet>

              {route.authMode === 'in' || route.authMode === 'signup' ? (
                <div className="line small">
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setErr('');
                      setInfo('');
                      openAuthMode(isSignUp ? 'in' : 'signup');
                    }}
                  >
                    {isSignUp ? 'Already have an account?' : 'Create an account'}
                  </button>
                  {!isSignUp ? (
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setErr('');
                        setInfo('');
                        openAuthMode('forgot');
                      }}
                    >
                      Forgot password?
                    </button>
                  ) : null}
                </div>
              ) : (
                <button
                  type="button"
                  className="link small"
                  style={{ justifySelf: 'start' }}
                  onClick={() => {
                    setErr('');
                    setInfo('');
                    openAuthMode('in');
                  }}
                >
                  ← Back to sign in
                </button>
              )}
            </form>
          )}
        </Card>
        <div className="legal-footer">
          <DocLinks onOpen={(d) => openDoc(d)} />
        </div>
      </div>
    );
  }

  // Setting up a profile or group needs an account, whatever address was opened.
  const effectiveStep =
    isSupabaseConfigured && !userId ? 0 : userId && route.step === 0 ? 1 : route.step;

  return (
    <div className="stack">
      <AuroraBg />
      <div className="top">
        <div className="mark">
          <LogoMark />
          <span>evenly</span>
        </div>
      </div>

      {effectiveStep > 0 ? (
        <div className="steps" aria-label={`Step ${effectiveStep + 1} of 3`}>
          {[0, 1, 2].map((s) => (
            <i key={s} className={s <= effectiveStep ? 'on' : ''} />
          ))}
        </div>
      ) : null}

      {effectiveStep === 0 ? (
        <div className="landing">
          <section className="landing-intro">
            <Title text="Settle shared bills in 7&nbsp;days — without chasing friends." />
            <p className="muted landing-sub">
              Evenly keeps expenses, balances, and friendly reminders clear for friends, roommates,
              and travel groups.
            </p>
            <InviteNotice code={route.joinCode} />
            <div className="landing-cta">
              <Magnet>
                <button
                  type="button"
                  className="btn wide"
                  onClick={() => {
                    if (isSupabaseConfigured && !userId) {
                      openAuthMode('signup');
                    } else {
                      setRoute({ step: 1 });
                    }
                  }}
                >
                  Get started
                </button>
              </Magnet>
              <button
                type="button"
                className="btn ghost wide"
                onClick={() => {
                  openAuthMode('in');
                }}
              >
                I already have an account
              </button>
            </div>
          </section>
          <LandingPreview />
          <section className="stack">
            <ol className="how landing-steps" aria-label="How Evenly works">
              <li>Create a group and invite friends.</li>
              <li>Add bills and split them your way.</li>
              <li>Mark it paid. Your friend confirms.</li>
            </ol>
            <DocLinks onOpen={(d) => openDoc(d)} />
          </section>
        </div>
      ) : effectiveStep === 1 ? (
        <Card className="stack">
          <Title text="Set up your profile" focus={false} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <Avatar avatar={avatarK} name={name} size="xl" />
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => setAvatarK((k) => (k + 1) % AVATARS.count)}
            >
              Show me another
            </button>
          </div>
          <div className="field">
            <label htmlFor="ob-name">Your name</label>
            <input
              id="ob-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Asha"
            />
          </div>
          <div className="field">
            <label htmlFor="ob-phone">WhatsApp number</label>
            <input
              id="ob-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="98765 43210"
            />
          </div>
          {TEST_MODE ? null : (
            <div className="field">
              <label htmlFor="ob-upi">UPI ID (optional)</label>
              <input
                id="ob-upi"
                type="text"
                value={upi}
                onChange={(e) => setUpi(e.target.value)}
                placeholder="name@bank"
              />
            </div>
          )}
          <AgreeBoxes
            privacy={privacy}
            terms={terms}
            onPrivacy={setPrivacy}
            onTerms={setTerms}
            onOpenDoc={(d) => openDoc(d)}
          />
          <FieldError message={err} />
          <button
            type="button"
            className="btn wide"
            onClick={() => {
              if (!name.trim()) {
                setErr('Enter your name to continue.');
                return;
              }
              const phoneCheck = requirePhone(phone);
              if (phoneCheck.error) {
                setErr(phoneCheck.error);
                document.getElementById('ob-phone')?.focus();
                return;
              }
              if (!privacy || !terms) {
                setErr(CONSENT_REQUIRED_ERROR);
                document.getElementById('ob-legal-consent')?.focus();
                return;
              }
              const upiErr = updateProfile({
                name: name.trim(),
                phone: phoneCheck.e164,
                upi: upi.trim(),
                avatar: { k: avatarK },
                agreed: {
                  version: TERMS_DATE,
                  at: Date.now(),
                  termsVersion: TERMS_VERSION,
                  privacyVersion: PRIVACY_VERSION,
                },
              });
              if (upiErr) {
                setErr(upiErr);
                return;
              }
              setErr('');
              setRoute({ step: 2 });
            }}
          >
            Continue
          </button>
        </Card>
      ) : (
        <Card className="stack">
          <Title text="Create your first group" focus={false} />
          {route.joinCode ? (
            <div className="banner">
              <strong>Invite code {formatCode(route.joinCode)}</strong> is ready — skip creating your own
              group below to join your friend’s group directly.
            </div>
          ) : null}
          <div className="field">
            <label htmlFor="ob-grp">Group name</label>
            <input
              id="ob-grp"
              type="text"
              value={groupName}
              placeholder="e.g. Goa trip, Flat 4B"
              onChange={(e) => setGroupName(e.target.value)}
            />
          </div>
          <FriendsInput friends={friends} onChange={setFriends} onHalfTyped={setHalfTyped} />
          <FieldError message={err} />
          <button
            type="button"
            className="btn wide"
            onClick={() => {
              if (groupName.trim() && halfTyped) {
                setErr(halfTyped);
                return;
              }
              updateProfile({ onboarded: true });
              if (groupName.trim()) {
                createGroup(groupName, friends);
              } else if (route.joinCode) {
                openJoinInviteRoute();
              } else {
                setRoute({ tab: 'home', step: 0 }, { replace: true });
              }
            }}
          >
            {groupName.trim()
              ? 'Create group & start'
              : route.joinCode
                ? 'Skip & join invited group'
                : 'Skip for now'}
          </button>
        </Card>
      )}
    </div>
  );
}
