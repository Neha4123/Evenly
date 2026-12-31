import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  acceptLatestLegalConsent,
  openDoc,
  signOutAccount,
  useStore,
} from '../../store/evenlyStore';
import {
  CONSENT_REQUIRED_ERROR,
  LEGAL_LAST_UPDATED,
  PRIVACY_VERSION,
  TERMS_VERSION,
  validateSignupConsent,
} from '../../utils/legal';
import { AuroraBg, Magnet } from '../ui/MotionBits';
import { Card, FieldError, LogoMark, Title, UnifiedConsentCheckbox } from '../ui/Shared';

export function ConsentGateScreen() {
  const { consentGateReason, userEmail } = useStore();
  const [accepted, setAccepted] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const isUpdate = consentGateReason === 'updated';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateSignupConsent(accepted);
    if (!check.ok) {
      setErr(CONSENT_REQUIRED_ERROR);
      document.getElementById('gate-legal-consent')?.focus();
      return;
    }
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      const res = await acceptLatestLegalConsent(isUpdate ? 'policy_update' : 'oauth');
      if (!res.ok) {
        setErr(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack legal-page">
      <AuroraBg />
      <div className="top">
        <div className="mark">
          <LogoMark />
          <span>evenly</span>
        </div>
        <button
          type="button"
          className="link small"
          onClick={() => void signOutAccount()}
        >
          Sign out
        </button>
      </div>

      <Card className="stack">
        <div className="legal-hero__badge" aria-hidden="true">
          <ShieldCheck size={24} strokeWidth={2.1} />
        </div>
        <Title
          text={isUpdate ? 'Updated Terms & Privacy Policy' : 'Accept Terms & Privacy Policy'}
          focus={false}
        />
        <p className="small muted">
          {isUpdate
            ? `Our Terms of Use (${TERMS_VERSION}) and Privacy Policy (${PRIVACY_VERSION}) were updated on ${LEGAL_LAST_UPDATED}. Please review and confirm to continue using Evenly.`
            : `To finish setting up your Evenly account, please confirm you meet the minimum age requirement and accept our Terms of Use (${TERMS_VERSION}) and Privacy Policy (${PRIVACY_VERSION}).`}
        </p>
        {userEmail ? (
          <p className="small muted">{userEmail}</p>
        ) : null}

        <form className="stack" onSubmit={(e) => void handleSubmit(e)}>
          <UnifiedConsentCheckbox
            id="gate-legal-consent"
            checked={accepted}
            onChange={(next) => {
              setAccepted(next);
              if (next) setErr('');
            }}
            onOpenDoc={(d) => openDoc(d)}
          />

          <FieldError message={err} />

          <Magnet>
            <button
              type="submit"
              className="btn wide"
              disabled={busy}
            >
              {busy ? 'Saving consent…' : 'Continue to Evenly'}
            </button>
          </Magnet>
        </form>
      </Card>
    </div>
  );
}
