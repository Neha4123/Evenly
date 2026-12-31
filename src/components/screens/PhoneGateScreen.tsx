import React, { useState } from 'react';
import { openDoc, signOutAccount, updateProfile, useStore } from '../../store/evenlyStore';
import { requirePhone } from '../../utils/onboarding';
import { AuroraBg } from '../ui/MotionBits';
import { Card, FieldError, LogoMark, Title } from '../ui/Shared';

/** Asked once, of people who joined before a number was required. */
export function PhoneGateScreen() {
  const { data } = useStore();
  const [phone, setPhone] = useState(data.profile.phone || '');
  const [err, setErr] = useState('');

  return (
    <div className="stack legal-page">
      <AuroraBg />
      <div className="top">
        <div className="mark">
          <LogoMark />
          <span>evenly</span>
        </div>
        <button type="button" className="link small" onClick={() => void signOutAccount()}>
          Sign out
        </button>
      </div>
      <Card className="stack">
        <Title text="Add your WhatsApp number" focus={false} />
        <p className="muted">
          Everyone in Evenly now has a number, so friends can send invites and reminders to the right chat.
          People in your groups can see it.
        </p>
        <form
          className="stack"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const check = requirePhone(phone);
            setErr(check.error || updateProfile({ phone: check.e164 }));
          }}
        >
          <div className="field">
            <label htmlFor="gate-phone">WhatsApp number</label>
            <input
              id="gate-phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              placeholder="98765 43210"
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <FieldError message={err} />
          <button type="submit" className="btn wide">
            Save and continue
          </button>
        </form>
        <button type="button" className="link small" style={{ justifySelf: 'start' }} onClick={() => openDoc('privacy')}>
          Privacy Policy
        </button>
      </Card>
    </div>
  );
}
