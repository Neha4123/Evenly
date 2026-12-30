import React, { useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  createGroup,
  openAuthMode,
  openDoc,
  resendEmailOtp,
  resetSampleData,
  sendPasswordReset,
  setRoute,
  signInWithEmail,
  signUpWithEmail,
  updateAccountPassword,
  updateProfile,
  useStore,
  verifyEmailOtp,
} from '../../store/evenlyStore';
import { AVATARS } from '../../utils/avatarsData';
import { TERMS_DATE } from '../../utils/constants';
import {
  extractOtpDigits,
  getResendRemainingSec,
  OTP_LENGTH,
  OTP_RESEND_COOLDOWN_SEC,
  sanitizeOtpDigit,
  WHATSAPP_CONSENT_LABEL,
} from '../../utils/onboarding';
import { Avatar } from '../ui/Avatar';
import { AuroraBg, Magnet } from '../ui/MotionBits';
import { AgreeBoxes, Card, DocLinks, FieldError, FriendsInput, LogoMark, Title } from '../ui/Shared';

function AuthLogoHeader({ subtitle }: { subtitle?: string }) {
  return (
    <div className="auth-brand-center">
      <LogoMark />
      <span className="auth-brand-name">evenly</span>
      {subtitle ? <span className="small muted">{subtitle}</span> : null}
    </div>
  );
}

export function OnboardingScreen() {
  const { data, route, pendingOtpEmail, otpSentAt } = useStore();
  const [name, setName] = useState(data.profile.name || '');
  const [phone, setPhone] = useState(data.profile.phone || '');
  const [upi, setUpi] = useState(data.profile.upi || '');
  const [avatarK, setAvatarK] = useState(data.profile.avatar.k ?? 10);
  const [privacy, setPrivacy] = useState(false);
  const [terms, setTerms] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [friends, setFriends] = useState<Array<{ name: string; phone: string }>>([]);

  // Auth form fields
  const [email, setEmail] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [password, setPassword] = useState('');
  const isSignUp = route.authMode === 'signup';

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
      setBusy(true);
      try {
        const res = await resendEmailOtp(otpEmail);
        if (res.error) setErr(res.error);
        else if (res.message) {
          setInfo(res.message);
          setResendSec(OTP_RESEND_COOLDOWN_SEC);
        }
      } finally {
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
          <AuthLogoHeader subtitle="Verify your email address" />
          <Title text="Enter 6-digit code" focus={false} />
          <p className="small muted">
            We sent a 6-digit verification code to <strong>{otpEmail || 'your email'}</strong>.
            Enter or paste it below to activate your account.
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
      setErr('');
      setInfo('');
      setBusy(true);
      try {
        if (route.authMode === 'signup') {
          const res = await signUpWithEmail(
            email,
            password,
            name,
            signupPhone,
            whatsappConsent
          );
          if (res.error) setErr(res.error);
          else if (res.message) setInfo(res.message);
        } else if (route.authMode === 'in') {
          const resErr = await signInWithEmail(email, password);
          if (resErr) setErr(resErr);
        } else if (route.authMode === 'forgot') {
          const res = await sendPasswordReset(email);
          if (res.error) setErr(res.error);
          else if (res.message) setInfo(res.message);
        } else if (route.authMode === 'new') {
          const resErr = await updateAccountPassword(password);
          if (resErr) setErr(resErr);
        }
      } finally {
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
          <AuthLogoHeader
            subtitle={
              route.authMode === 'signup'
                ? 'Split expenses, not friendships.'
                : route.authMode === 'in'
                  ? 'Welcome back'
                  : undefined
            }
          />
          <Title text={heading} focus={false} />
          {!isSupabaseConfigured ? (
            <>
              <p className="small muted">
                Live email accounts require Supabase environment variables (`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`). You can explore the interactive preview with sample data right now.
              </p>
              <button type="button" className="btn wide" onClick={resetSampleData}>
                Continue with sample data
              </button>
            </>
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
                    onChange={(e) => setName(e.target.value)}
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
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                  />
                </div>
              ) : null}

              {isSignUp ? (
                <div className="field">
                  <label htmlFor="auth-phone">Phone number (optional)</label>
                  <input
                    id="auth-phone"
                    type="tel"
                    autoComplete="tel"
                    value={signupPhone}
                    onChange={(e) => setSignupPhone(e.target.value)}
                    placeholder="+91 98765 43210"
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
                    onChange={(e) => setPassword(e.target.value)}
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
                    onChange={(e) => setWhatsappConsent(e.target.checked)}
                  />
                  <span>{WHATSAPP_CONSENT_LABEL}</span>
                </label>
              ) : null}

              <FieldError message={err} />
              {info ? (
                <p className="small pos" role="status">
                  {info}
                </p>
              ) : null}

              <Magnet>
                <button type="submit" className="btn wide" disabled={busy}>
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
      </div>
    );
  }

  return (
    <div className="stack">
      <AuroraBg />
      <div className="top">
        <div className="mark">
          <LogoMark />
          <span>evenly</span>
        </div>
      </div>

      <div className="steps" aria-label={`Step ${route.step + 1} of 3`}>
        {[0, 1, 2].map((s) => (
          <i key={s} className={s <= route.step ? 'on' : ''} />
        ))}
      </div>

      {route.step === 0 ? (
        <div className="stack">
          <Title text="Split the bill and settle it within a week." />
          <p className="muted">
            Track shared trips, flats, and dinners with calm 7-day reminders and zero awkward chasing.
          </p>
          <Card className="how">
            <div>
              <span>
                <strong>Add a bill</strong> — Equal, by amount, %, shares, or item.
              </span>
            </div>
            <div>
              <span>
                <strong>Track the 7-day bar</strong> — See what’s fresh, due soon, or overdue.
              </span>
            </div>
            <div>
              <span>
                <strong>Remind politely</strong> — Ready-to-send WhatsApp messages.
              </span>
            </div>
            <div>
              <span>
                <strong>Confirm once received</strong> — Balances stay honest and clear.
              </span>
            </div>
          </Card>
          <Magnet>
            <button
              type="button"
              className="btn wide"
              onClick={() => {
                if (isSupabaseConfigured) {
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
          {!isSupabaseConfigured ? (
            <button type="button" className="link small" onClick={resetSampleData}>
              Explore sample preview instead
            </button>
          ) : null}
          <DocLinks onOpen={(d) => openDoc(d)} />
        </div>
      ) : route.step === 1 ? (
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
            <label htmlFor="ob-phone">WhatsApp number (optional)</label>
            <input
              id="ob-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="98765 43210"
            />
          </div>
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
              if (!privacy || !terms) {
                setErr('Please tick both agreement boxes to continue.');
                return;
              }
              const upiErr = updateProfile({
                name: name.trim(),
                phone: phone.trim(),
                upi: upi.trim(),
                avatar: { k: avatarK },
                agreed: { version: TERMS_DATE, at: Date.now() },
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
          <FriendsInput friends={friends} onChange={setFriends} />
          <button
            type="button"
            className="btn wide"
            onClick={() => {
              updateProfile({ onboarded: true });
              if (groupName.trim()) {
                createGroup(groupName, friends);
              } else {
                setRoute({ tab: 'home', step: 0 });
              }
            }}
          >
            {groupName.trim() ? 'Create group & start' : 'Skip for now'}
          </button>
        </Card>
      )}
    </div>
  );
}
