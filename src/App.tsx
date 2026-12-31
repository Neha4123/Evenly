import React, { useEffect } from 'react';
import { AlertsScreen } from './components/screens/AlertsScreen';
import { AnalyticsScreen } from './components/screens/AnalyticsScreen';
import { AssistantScreen } from './components/screens/AssistantScreen';
import { CalculatorScreen } from './components/screens/CalculatorScreen';
import { PhoneGateScreen } from './components/screens/PhoneGateScreen';
import { requirePhone } from './utils/onboarding';
import { ConsentGateScreen } from './components/screens/ConsentGateScreen';
import { ExpenseDetailScreen } from './components/screens/ExpenseDetailScreen';
import { ExpenseFormScreen } from './components/screens/ExpenseFormScreen';
import { GroupDetailScreen } from './components/screens/GroupDetailScreen';
import { GroupsScreen } from './components/screens/GroupsScreen';
import { GuideScreen } from './components/screens/GuideScreen';
import { HomeScreen } from './components/screens/HomeScreen';
import { LegalDocScreen } from './components/screens/LegalScreens';
import { MembersScreen } from './components/screens/MembersScreen';
import { OnboardingScreen } from './components/screens/OnboardingScreen';
import { PlusScreen } from './components/screens/PlusScreen';
import { ProfileScreen } from './components/screens/ProfileScreen';
import { SettingsScreen } from './components/screens/SettingsScreen';
import { SettlementsScreen } from './components/screens/SettlementsScreen';
import { InitErrorScreen, LoadingScreen } from './components/ui/LoadingScreen';
import { ClickSpark, CursorGlowBg } from './components/ui/MotionBits';
import { Icon, LogoMark } from './components/ui/Shared';
import { isSupabaseConfigured } from './lib/supabase';
import {
  bootStore,
  clearFlash,
  dismissToast,
  disposeStoreListeners,
  effectiveIsAdmin,
  getUnreadCount,
  isAuthorizedAdmin,
  navTo,
  openAlerts,
  openAssistant,
  openToast,
  performUndo,
  retryAppInitialization,
  togglePreviewAdmin,
  toggleSamplePreviewMode,
  useStore,
} from './store/evenlyStore';
import { BELL_PATH, NAV_ITEMS, SPARK_PATH } from './utils/constants';
import { countUsage } from './lib/usage';

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch() {
    countUsage('app_error');
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="wrap">
          <div className="card stack" style={{ marginTop: 48 }}>
            <h2>Something went wrong</h2>
            <p className="muted small">Reload the page to keep going. Your saved data is safe.</p>
            <button type="button" className="btn" onClick={() => window.location.reload()}>
              Reload Evenly
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

window.addEventListener('error', () => countUsage('app_error'));

function EvenlyShell() {
  const {
    data,
    route,
    syncState,
    undoAvailable,
    enterTick,
    authChecked,
    consentGateReason,
    consentCheckDone,
    userId,
    viewingAsRegularUser,
    samplePreviewActive,
    initStatus,
    initError,
    initRetrying,
    toast,
  } = useStore();

  useEffect(() => {
    void bootStore();
    return () => {
      disposeStoreListeners();
    };
  }, []);

  if (initStatus === 'loading') {
    return (
      <ClickSpark>
        <CursorGlowBg />
        <LoadingScreen />
      </ClickSpark>
    );
  }

  if (initStatus === 'error') {
    return (
      <ClickSpark>
        <CursorGlowBg />
        <InitErrorScreen
          message={initError}
          retrying={initRetrying}
          onRetry={() => void retryAppInitialization()}
        />
      </ClickSpark>
    );
  }

  // Replicating the reference active-tab index for the sliding .navpill
  const navAt =
    route.tab === 'home' ? 0 : route.tab === 'groups' ? 1 : route.tab === 'settle' ? 3 : 4;
  const unread = getUnreadCount();
  const inSheet = Boolean(route.sheet);
  const needsSignIn = isSupabaseConfigured && !userId;
  const needsConsentGate =
    isSupabaseConfigured && Boolean(userId) && consentCheckDone && consentGateReason !== 'none';

  const needsPhone =
    isSupabaseConfigured &&
    Boolean(userId) &&
    !needsConsentGate &&
    consentCheckDone &&
    data.profile.onboarded &&
    !route.authMode &&
    !samplePreviewActive &&
    syncState !== 'error' &&
    syncState !== 'offline' &&
    Boolean(requirePhone(data.profile.phone).error);

  let body: React.ReactNode;
  if (route.doc) {
    body = <LegalDocScreen doc={route.doc} />;
  } else if (needsSignIn || (!needsConsentGate && (!data.profile.onboarded || route.authMode))) {
    body = <OnboardingScreen />;
  } else if (needsConsentGate) {
    body = <ConsentGateScreen />;
  } else if (needsPhone) {
    body = <PhoneGateScreen />;
  } else if (route.sheet === 'expense') {
    body = <ExpenseFormScreen />;
  } else if (route.sheet === 'detail' && route.groupId && route.expenseId) {
    body = <ExpenseDetailScreen groupId={route.groupId} expenseId={route.expenseId} />;
  } else if (route.sheet === 'members' && route.groupId) {
    body = <MembersScreen groupId={route.groupId} />;
  } else if (route.sub === 'assistant') {
    body = <AssistantScreen />;
  } else if (route.sub === 'alerts') {
    body = <AlertsScreen />;
  } else if (route.tab === 'groups') {
    body = route.groupId ? <GroupDetailScreen groupId={route.groupId} /> : <GroupsScreen />;
  } else if (route.tab === 'settle') {
    body = <SettlementsScreen />;
  } else if (route.tab === 'more') {
    if (route.more === 'plus') body = <PlusScreen />;
    else if (route.more === 'settings') body = <SettingsScreen />;
    else if (route.more === 'guide') body = <GuideScreen />;
    else if (route.more === 'calc') body = <CalculatorScreen />;
    else if (route.more === 'analytics') {
      body = effectiveIsAdmin() ? <AnalyticsScreen /> : <ProfileScreen />;
    } else body = <ProfileScreen />;
  } else {
    body = <HomeScreen />;
  }

  const showChrome =
    !route.doc &&
    (!isSupabaseConfigured || authChecked) &&
    !needsSignIn &&
    !needsConsentGate &&
    !needsPhone &&
    data.profile.onboarded &&
    !route.authMode &&
    !inSheet;
  const adminAuthorized = isAuthorizedAdmin();

  return (
    <ClickSpark>
      <CursorGlowBg />
      <div className="wrap">
        {adminAuthorized && showChrome ? (
          <div className="previewbar">
            {samplePreviewActive
              ? 'Previewing with sample data — live data is paused. '
              : 'Admin controls — '}
            <button type="button" className="link" onClick={toggleSamplePreviewMode}>
              {samplePreviewActive ? 'Exit sample preview' : 'Preview with sample data'}
            </button>
            {' · '}
            <button type="button" className="link" onClick={togglePreviewAdmin}>
              {viewingAsRegularUser ? 'See it as an admin' : 'See it as a regular user'}
            </button>
          </div>
        ) : null}

        {showChrome ? (
          <header className="top">
            <button
              type="button"
              className="mark"
              style={{
                background: 'none',
                border: 0,
                padding: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                cursor: 'pointer',
                fontFamily: 'var(--display)',
                fontWeight: 800,
                fontSize: 23,
                letterSpacing: '-.03em',
                color: 'inherit',
                borderRadius: 10,
              }}
              onClick={() => navTo('home')}
            >
              <LogoMark />
              <span>evenly</span>
            </button>
            <div className="topr">
              <span className={`sync ${syncState === 'offline' || syncState === 'error' ? 'warn' : ''}`}>
                {syncState === 'offline'
                  ? 'Offline — changes kept here'
                  : syncState === 'error'
                    ? 'Sync error — retry'
                    : syncState === 'saving'
                      ? 'Saving…'
                      : syncState === 'preview'
                        ? 'Sample preview'
                        : 'Saved'}
              </span>
              {route.sub !== 'assistant' ? (
                <button
                  type="button"
                  className="askbtn"
                  aria-label="Ask the assistant"
                  onClick={() => openAssistant('ask')}
                >
                  <Icon d={SPARK_PATH} size={18} />
                  <span>Ask</span>
                </button>
              ) : null}
              <button
                type="button"
                className="bell"
                aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
                onClick={openAlerts}
              >
                <Icon d={BELL_PATH} size={22} />
                {unread > 0 ? <span className="badge">{unread > 99 ? '99+' : unread}</span> : null}
              </button>
            </div>
          </header>
        ) : null}

        {toast && showChrome ? (
          <div className="livetoast" role="status">
            <button type="button" className="rowbtn" onClick={openToast}>
              <strong>{toast.text}</strong>
              {toast.more > 0 ? <span className="small muted"> and {toast.more} more</span> : null}
            </button>
            <button type="button" className="link small muted" aria-label="Dismiss notification" onClick={dismissToast}>
              ×
            </button>
          </div>
        ) : null}

        {route.flash ? (
          <div className="ok" role="status" style={{ marginBottom: 14 }}>
            <span>{route.flash}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {undoAvailable ? (
                <button type="button" className="link small" onClick={performUndo}>
                  {route.undoLabel || 'Undo'}
                </button>
              ) : null}
              <button
                type="button"
                className="link small muted"
                aria-label="Dismiss message"
                onClick={clearFlash}
              >
                ×
              </button>
            </div>
          </div>
        ) : null}

        <main id="app" key={`${enterTick}-${route.sheet || ''}`} className="enter">
          {body}
        </main>

        {showChrome ? (
          <nav className="nav" aria-label="Main navigation">
            <div>
              <span
                className="navpill"
                aria-hidden="true"
                style={{ '--at': navAt } as React.CSSProperties}
              />
              {NAV_ITEMS.map(([tab, label, path]) => {
                const isAdd = tab === 'add';
                const current = !isAdd && !route.sub && route.tab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    className={isAdd ? 'addbtn' : undefined}
                    aria-current={current ? 'page' : undefined}
                    aria-label={isAdd ? 'Add an expense' : label}
                    onClick={() => navTo(tab)}
                  >
                    {isAdd ? (
                      <>
                        <span>
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d={path} />
                          </svg>
                        </span>
                        {label}
                      </>
                    ) : (
                      <>
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d={path} />
                        </svg>
                        {label}
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </nav>
        ) : null}
      </div>
    </ClickSpark>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <EvenlyShell />
    </ErrorBoundary>
  );
}
