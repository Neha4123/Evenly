import React, { useState } from 'react';
import {
  createGroup,
  openAuthMode,
  openDoc,
  resetSampleData,
  setRoute,
  updateProfile,
  useStore,
} from '../../store/evenlyStore';
import { AVATARS } from '../../utils/avatarsData';
import { TERMS_DATE } from '../../utils/constants';
import { Avatar } from '../ui/Avatar';
import { AgreeBoxes, Card, DocLinks, FieldError, FriendsInput, LogoMark, Title } from '../ui/Shared';

export function OnboardingScreen() {
  const { data, route } = useStore();
  const [name, setName] = useState(data.profile.name || '');
  const [phone, setPhone] = useState(data.profile.phone || '');
  const [upi, setUpi] = useState(data.profile.upi || '');
  const [avatarK, setAvatarK] = useState(data.profile.avatar.k ?? 10);
  const [privacy, setPrivacy] = useState(false);
  const [terms, setTerms] = useState(false);
  const [err, setErr] = useState('');
  const [groupName, setGroupName] = useState('');
  const [friends, setFriends] = useState<Array<{ name: string; phone: string }>>([]);

  if (route.authMode) {
    return (
      <div className="stack">
        <div className="top">
          <div className="mark">
            <LogoMark />
            <span>evenly</span>
          </div>
          <button type="button" className="link small" onClick={() => openAuthMode(null)}>
            Back
          </button>
        </div>
        <Card className="stack">
          <Title
            text={
              route.authMode === 'in'
                ? 'Sign in'
                : route.authMode === 'forgot'
                  ? 'Reset password'
                  : 'Choose a new password'
            }
            focus={false}
          />
          <p className="small muted">
            Connect Supabase via environment variables (`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`) for live accounts, or explore the preview right now.
          </p>
          <button type="button" className="btn wide" onClick={resetSampleData}>
            Continue with sample data
          </button>
        </Card>
      </div>
    );
  }

  return (
    <div className="stack">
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
          <button type="button" className="btn wide" onClick={() => setRoute({ step: 1 })}>
            Get started
          </button>
          <button type="button" className="btn ghost wide" onClick={() => openAuthMode('in')}>
            I already have an account
          </button>
          <button type="button" className="link small" onClick={resetSampleData}>
            Explore sample preview instead
          </button>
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
            <input id="ob-name" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Asha" />
          </div>
          <div className="field">
            <label htmlFor="ob-phone">WhatsApp number (optional)</label>
            <input id="ob-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" />
          </div>
          <div className="field">
            <label htmlFor="ob-upi">UPI ID (optional)</label>
            <input id="ob-upi" type="text" value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@bank" />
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
