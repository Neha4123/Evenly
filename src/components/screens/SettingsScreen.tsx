import React, { useState } from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  effectiveIsAdmin,
  eraseAllData,
  isAuthorizedAdmin,
  navTo,
  openDoc,
  resetSampleData,
  saveNotificationPreferences,
  setDemoMode,
  setRoute,
  setTheme,
  signOutAccount,
  togglePref,
  togglePreviewAdmin,
  toggleSamplePreviewMode,
  updateProfile,
  useStore,
} from '../../store/evenlyStore';
import type { NotificationPreferences, ToneKey } from '../../types/evenly';
import { PREF_LABELS, TONES } from '../../utils/constants';
import { fmtDate, prefFixed, prefOn } from '../../utils/format';
import { Avatar, AvatarPicker } from '../ui/Avatar';
import { RubberSegment, SpringCheck, SquishSwitch } from '../ui/MotionBits';
import { Card, FieldError, Icon, ProfileBack, SectionTitle, Title } from '../ui/Shared';

const PREF_DESC: Record<string, string> = {
  expense: 'When someone adds, edits, or cancels a bill',
  confirm: 'When a payment is marked, confirmed, or disputed',
  reminder: 'Gentle pings on open balances after 3 days',
  deadline: 'Approaching and past 7-day reminders',
  invite: 'When friends join your group or ask to join',
  people: 'Always on for your safety before paying',
};

const PREF_ORDER = ['expense', 'confirm', 'reminder', 'deadline', 'invite', 'people'];

const PREF_ICON: Record<string, string> = {
  expense: 'M14 2H6a2 2 0 0 0-2 2v16l3-2 3 2 2-2 2 2 3-2 3 2V8l-6-6z',
  confirm: 'M9 16.2l-3.5-3.5L4 14.2 9 19l12-12-1.4-1.4z',
  reminder: 'M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6v-5a6 6 0 0 0-5-5.9V4a1 1 0 0 0-2 0v1.1A6 6 0 0 0 6 11v5l-2 2v1h16v-1z',
  deadline: 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 11h-5V7h2v4h3z',
  invite: 'M16 11c1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3 1.34 3 3 3zM8 11c1.66 0 3-1.34 3-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
  people: 'M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z',
};

export function SettingsScreen() {
  const {
    data,
    theme,
    syncState,
    userEmail,
    userId,
    notificationPrefs,
    viewingAsRegularUser,
    samplePreviewActive,
  } = useStore();
  const [name, setName] = useState(data.profile.name);
  const [upi, setUpi] = useState(data.profile.upi);
  const [phone, setPhone] = useState(data.profile.phone);
  const [avatarK, setAvatarK] = useState(data.profile.avatar.k);
  const [showPicker, setShowPicker] = useState(false);
  const [err, setErr] = useState('');
  const [confirmErase, setConfirmErase] = useState(false);
  const [notifPhone, setNotifPhone] = useState(notificationPrefs.phoneE164 || data.profile.phone || '');
  const [notifErr, setNotifErr] = useState('');
  const [notifBusy, setNotifBusy] = useState(false);

  const isAdmin = effectiveIsAdmin();
  const adminAuthorized = isAuthorizedAdmin();

  const saveNotif = async (patch: Partial<NotificationPreferences>) => {
    setNotifErr('');
    setNotifBusy(true);
    try {
      const res = await saveNotificationPreferences({ ...patch, phoneRaw: notifPhone });
      if (!res.ok) setNotifErr(res.error);
    } finally {
      setNotifBusy(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const resErr = updateProfile({
      name: name.trim() || 'Friend',
      upi: upi.trim(),
      phone: phone.trim(),
      avatar: { k: avatarK },
    });
    setErr(resErr);
  };

  return (
    <div className="stack">
      <ProfileBack onBack={() => navTo('more')} />
      <Title text="Settings" focus={false} />

      <Card className="stack">
        <SectionTitle>Your profile</SectionTitle>
        <form className="stack" onSubmit={handleSave}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <Avatar avatar={avatarK} name={name} size="xl" />
            <div className="stack" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => setShowPicker((v) => !v)}
              >
                {showPicker ? 'Hide avatars' : 'Change avatar'}
              </button>
              <span className="small muted">Pick from 40 characters</span>
            </div>
          </div>

          {showPicker ? <AvatarPicker value={avatarK} onPick={setAvatarK} /> : null}

          <div className="field">
            <label htmlFor="prof-name">Your name</label>
            <input id="prof-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="prof-upi">UPI ID</label>
            <input
              id="prof-upi"
              type="text"
              value={upi}
              placeholder="name@bank"
              onChange={(e) => setUpi(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="prof-phone">WhatsApp number (optional)</label>
            <input
              id="prof-phone"
              type="tel"
              value={phone}
              placeholder="98765 43210"
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <FieldError message={err} />
          <button type="submit" className="btn wide">
            Save profile
          </button>
        </form>
      </Card>

      <Card className="stack">
        <SectionTitle>Appearance</SectionTitle>
        <RubberSegment
          ariaLabel="Theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
      </Card>

      <Card className="stack">
        <SectionTitle>Preferred reminder tone</SectionTitle>
        <select
          aria-label="Preferred reminder tone"
          value={data.profile.tone || 'friendly'}
          onChange={(e) => updateProfile({ tone: e.target.value as ToneKey })}
        >
          {Object.entries(TONES).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </Card>

      <Card className="stack">
        <SectionTitle>Notification preferences</SectionTitle>
        <p className="small muted">
          Choose which updates you want to receive. Notifications are optional—Evenly works even if you turn them all off.
        </p>
        <div className="field">
          <label htmlFor="notif-phone">WhatsApp phone number (optional)</label>
          <input
            id="notif-phone"
            type="tel"
            value={notifPhone}
            placeholder="+91 98765 43210"
            onChange={(e) => {
              setNotifPhone(e.target.value);
              setNotifErr('');
            }}
          />
        </div>
        <div className="prefs" style={{ marginTop: 6 }}>
          <div className="pref" data-on={notificationPrefs.emailEnabled ? 'true' : undefined}>
            <div className="pref-icon">
              <Icon d={PREF_ICON.expense} size={20} />
            </div>
            <label className="pref-words" htmlFor="np-email">
              <b>Email notifications</b>
              <span className="small muted">Welcome email and important account updates</span>
            </label>
            <SquishSwitch
              id="np-email"
              checked={notificationPrefs.emailEnabled}
              ariaLabel="Email notifications"
              onChange={(next) => void saveNotif({ emailEnabled: next })}
            />
          </div>

          <div className="pref" data-on={notificationPrefs.whatsappEnabled ? 'true' : undefined}>
            <div className="pref-icon">
              <Icon d={PREF_ICON.reminder} size={20} />
            </div>
            <label className="pref-words" htmlFor="np-wa">
              <b>WhatsApp notifications</b>
              <span className="small muted">
                {notificationPrefs.whatsappEnabled
                  ? 'Opted in — turn off anytime to withdraw consent'
                  : 'Off by default — requires a valid phone number'}
              </span>
            </label>
            <SquishSwitch
              id="np-wa"
              checked={notificationPrefs.whatsappEnabled}
              ariaLabel="WhatsApp notifications"
              onChange={(next) => void saveNotif({ whatsappEnabled: next })}
            />
          </div>

          <div className="pref" data-on={notificationPrefs.groupInvites ? 'true' : undefined}>
            <div className="pref-icon">
              <Icon d={PREF_ICON.invite} size={20} />
            </div>
            <label className="pref-words" htmlFor="np-invite">
              <b>Group invitations</b>
              <span className="small muted">Updates when friends invite you or join</span>
            </label>
            <SquishSwitch
              id="np-invite"
              checked={notificationPrefs.groupInvites}
              ariaLabel="Group invitations"
              onChange={(next) => void saveNotif({ groupInvites: next })}
            />
          </div>

          <div className="pref" data-on={notificationPrefs.expenseUpdates ? 'true' : undefined}>
            <div className="pref-icon">
              <Icon d={PREF_ICON.confirm} size={20} />
            </div>
            <label className="pref-words" htmlFor="np-expense">
              <b>Expense updates</b>
              <span className="small muted">Changes to shared bills and splits</span>
            </label>
            <SquishSwitch
              id="np-expense"
              checked={notificationPrefs.expenseUpdates}
              ariaLabel="Expense updates"
              onChange={(next) => void saveNotif({ expenseUpdates: next })}
            />
          </div>

          <div className="pref" data-on={notificationPrefs.settlementReminders ? 'true' : undefined}>
            <div className="pref-icon">
              <Icon d={PREF_ICON.deadline} size={20} />
            </div>
            <label className="pref-words" htmlFor="np-settle">
              <b>Settlement reminders</b>
              <span className="small muted">Gentle 7-day settlement follow-ups</span>
            </label>
            <SquishSwitch
              id="np-settle"
              checked={notificationPrefs.settlementReminders}
              ariaLabel="Settlement reminders"
              onChange={(next) => void saveNotif({ settlementReminders: next })}
            />
          </div>
        </div>
        <FieldError message={notifErr} />
        <div className="acts">
          <button
            type="button"
            className="btn ghost sm"
            disabled={notifBusy}
            onClick={() => void saveNotif({})}
          >
            {notifBusy ? 'Saving…' : 'Save phone & preferences'}
          </button>
          {notificationPrefs.whatsappEnabled ? (
            <button
              type="button"
              className="link small owe"
              disabled={notifBusy}
              onClick={() => void saveNotif({ whatsappEnabled: false })}
            >
              Withdraw WhatsApp consent
            </button>
          ) : null}
        </div>
      </Card>

      <Card className="stack">
        <SectionTitle>In-app alerts</SectionTitle>
        <p className="small muted">
          These toggles control your in-app alerts. Manual WhatsApp reminders still open in WhatsApp for you to send yourself.
        </p>
        <div className="prefs">
          {PREF_ORDER.map((type) => {
            const fixed = prefFixed(type);
            const on = prefOn(data.profile.prefs, type);
            return (
              <div
                key={type}
                className="pref"
                data-on={on ? 'true' : undefined}
                data-fixed={fixed ? 'true' : undefined}
              >
                <div className="pref-icon">
                  <Icon d={PREF_ICON[type]} size={20} />
                </div>
                <label className="pref-words" htmlFor={`pref-${type}`}>
                  <b>{PREF_LABELS[type]}</b>
                  <span className="small muted">{PREF_DESC[type]}</span>
                </label>
                {fixed ? (
                  <span className="pref-fixed small">Always on</span>
                ) : (
                  <SquishSwitch
                    id={`pref-${type}`}
                    checked={on}
                    ariaLabel={PREF_LABELS[type]}
                    onChange={(next) => togglePref(type, next)}
                  />
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {adminAuthorized ? (
        <Card className="stack">
          <SectionTitle>Admin controls</SectionTitle>
          <p className="small muted">
            Exclusive to Neha R (<code>neha.r.connect@gmail.com</code>).
          </p>
          <div className="acts">
            <button
              type="button"
              className="btn ghost sm"
              onClick={toggleSamplePreviewMode}
            >
              {samplePreviewActive ? 'Exit sample preview' : 'Preview with sample data'}
            </button>
            <button
              type="button"
              className="btn ghost sm"
              onClick={togglePreviewAdmin}
            >
              {viewingAsRegularUser ? 'See it as an admin' : 'See it as a regular user'}
            </button>
          </div>
          {isAdmin && samplePreviewActive ? (
            <SpringCheck
              checked={Boolean(data.profile.demo)}
              label="Demo mode (preview as any person in unshared groups)"
              onChange={(next) => setDemoMode(next)}
            />
          ) : null}
        </Card>
      ) : null}

      <Card className="stack">
        <SectionTitle>About &amp; legal</SectionTitle>
        <button
          type="button"
          className="link small"
          style={{ justifySelf: 'start' }}
          onClick={() => {
            navTo('home');
            setRoute({ showPlusPop: true });
          }}
        >
          Show the Evenly Plus pop-up again
        </button>
        <div className="acts">
          <button type="button" className="link small" onClick={() => openDoc('privacy')}>
            Privacy policy
          </button>
          <button type="button" className="link small" onClick={() => openDoc('terms')}>
            Terms &amp; conditions
          </button>
        </div>
        {data.profile.agreed ? (
          <p className="small muted">
            Agreed to version {data.profile.agreed.version} on {fmtDate(data.profile.agreed.at)}.
          </p>
        ) : null}
      </Card>

      <Card className="stack">
        <SectionTitle>Account &amp; data</SectionTitle>
        <table className="table small">
          <tbody>
            <tr>
              <td className="muted">Sync</td>
              <td>{syncState === 'preview' ? 'Preview (this browser)' : syncState}</td>
            </tr>
            {userEmail ? (
              <tr>
                <td className="muted">Email</td>
                <td>{userEmail}</td>
              </tr>
            ) : null}
            <tr>
              <td className="muted">Created</td>
              <td>{fmtDate(data.profile.createdAt)}</td>
            </tr>
          </tbody>
        </table>
        <div className="acts">
          {userId ? (
            <button type="button" className="btn ghost sm" onClick={() => void signOutAccount()}>
              Sign out
            </button>
          ) : null}
          {adminAuthorized ? (
            <button type="button" className="btn ghost sm" onClick={resetSampleData}>
              Reset sample data
            </button>
          ) : null}
        </div>
        {!confirmErase ? (
          <button type="button" className="link small owe" style={{ justifySelf: 'start' }} onClick={() => setConfirmErase(true)}>
            Erase my Evenly data
          </button>
        ) : (
          <div className="panel">
            <p className="small owe">This wipes all groups and profile details and returns to onboarding.</p>
            <div className="acts">
              <button
                type="button"
                className="btn sm"
                style={{ background: 'var(--owe)', borderColor: 'var(--owe)', color: '#fff' }}
                onClick={eraseAllData}
              >
                Erase everything
              </button>
              <button type="button" className="btn ghost sm" onClick={() => setConfirmErase(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
