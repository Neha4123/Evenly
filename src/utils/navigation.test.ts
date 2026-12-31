import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RouteState } from '../types/evenly.ts';
import {
  applyNavSnapshot,
  isNavSnapshot,
  navKey,
  navToPath,
  parentNav,
  pathToNav,
  snapshotNav,
} from './navigation.ts';

function baseRoute(overrides: Partial<RouteState> = {}): RouteState {
  return {
    tab: 'home',
    groupId: null,
    sheet: null,
    expenseId: null,
    more: null,
    sub: null,
    doc: null,
    authMode: null,
    joinCode: null,
    settleFilter: 'all',
    settleGroup: '',
    aiMode: 'ask',
    remindGroup: '',
    remindOther: '',
    remindTone: 'friendly',
    remindDraft: '',
    remindEdit: false,
    remindAi: false,
    remindError: '',
    remindBusy: false,
    chat: [],
    chatInput: '',
    chatBusy: false,
    flash: 'Saved!',
    undoLabel: '',
    showPlusPop: true,
    step: 0,
    groupLimit: 30,
    previewAdmin: false,
    ...overrides,
  };
}

describe('In-app browser Back/Forward navigation helpers', () => {
  it('snapshots and compares navigation keys ignoring transient UI state', () => {
    const a = baseRoute({ tab: 'groups', groupId: 'g1', flash: 'A' });
    const b = baseRoute({ tab: 'groups', groupId: 'g1', flash: 'B', showPlusPop: false });
    const c = baseRoute({ tab: 'groups', groupId: 'g1', sheet: 'detail', expenseId: 'e1' });

    assert.equal(navKey(snapshotNav(a)), navKey(snapshotNav(b)));
    assert.notEqual(navKey(snapshotNav(a)), navKey(snapshotNav(c)));
    assert.equal(isNavSnapshot(snapshotNav(a)), true);
    assert.equal(isNavSnapshot({ tab: 'invalid' }), false);
  });

  it('round-trips canonical URL paths for all key screens and sheets', () => {
    const cases: Array<[string, Partial<RouteState>]> = [
      ['/', { tab: 'home' }],
      ['/groups', { tab: 'groups' }],
      ['/groups/trip-1', { tab: 'groups', groupId: 'trip-1' }],
      ['/groups/trip-1/add', { tab: 'groups', groupId: 'trip-1', sheet: 'expense' }],
      [
        '/groups/trip-1/expense/exp_9',
        { tab: 'groups', groupId: 'trip-1', sheet: 'detail', expenseId: 'exp_9' },
      ],
      [
        '/groups/trip-1/expense/exp_9/edit',
        { tab: 'groups', groupId: 'trip-1', sheet: 'expense', expenseId: 'exp_9' },
      ],
      ['/groups/trip-1/members', { tab: 'groups', groupId: 'trip-1', sheet: 'members' }],
      ['/settle', { tab: 'settle' }],
      ['/profile', { tab: 'more' }],
      ['/profile/plus', { tab: 'more', more: 'plus' }],
      ['/profile/settings', { tab: 'more', more: 'settings' }],
      ['/profile/guide', { tab: 'more', more: 'guide' }],
      ['/profile/calc', { tab: 'more', more: 'calc' }],
      ['/profile/analytics', { tab: 'more', more: 'analytics' }],
      ['/assistant', { sub: 'assistant', aiMode: 'ask' }],
      ['/assistant/remind', { sub: 'assistant', aiMode: 'remind' }],
      ['/alerts', { sub: 'alerts' }],
      ['/privacy', { doc: 'privacy' }],
      ['/terms', { doc: 'terms' }],
      ['/login', { authMode: 'in' }],
      ['/signup', { authMode: 'signup' }],
      ['/verify-otp', { authMode: 'verify_otp' }],
      ['/forgot-password', { authMode: 'forgot' }],
      ['/reset-password', { authMode: 'new' }],
      ['/onboarding/profile', { step: 1 }],
      ['/onboarding/group', { step: 2 }],
    ];

    for (const [expectedPath, patch] of cases) {
      const snap = snapshotNav(baseRoute(patch));
      const path = navToPath(snap);
      assert.equal(path, expectedPath);
      const parsed = pathToNav(path);
      assert.ok(parsed, `Expected pathToNav to parse ${path}`);
      assert.equal(navToPath(parsed), expectedPath);
    }
  });

  it('supports friendly URL aliases and safely rejects malformed paths', () => {
    assert.equal(pathToNav('/plus')?.more, 'plus');
    assert.equal(pathToNav('/settings')?.more, 'settings');
    assert.equal(pathToNav('/dashboard')?.tab, 'home');
    assert.equal(pathToNav('/groups/abc/')?.groupId, 'abc');
    assert.equal(pathToNav('/groups/%E0%A4%A')?.groupId, null);
    assert.equal(pathToNav('/groups/bad<script>')?.groupId, null);
    assert.equal(pathToNav('/unknown-route'), null);
  });

  it('blocks restoring admin analytics from history for non-admin users', () => {
    const cur = baseRoute({ tab: 'more', more: null, previewAdmin: false });
    const tampered = pathToNav('/profile/analytics');
    assert.ok(tampered);

    const asUser = applyNavSnapshot(cur, tampered, false);
    assert.equal(asUser.more, null);
    assert.equal(asUser.previewAdmin, false);
    assert.equal(asUser.flash, 'Saved!');

    const asAdmin = applyNavSnapshot(cur, tampered, true);
    assert.equal(asAdmin.more, 'analytics');
  });

  it('walks back step by step through nested screens before returning home', () => {
    const docStep = parentNav(baseRoute({ authMode: 'signup', doc: 'privacy' }));
    assert.equal(docStep?.doc, null);
    assert.equal(docStep?.authMode, 'signup');

    const otpStep = parentNav(baseRoute({ authMode: 'verify_otp' }));
    assert.equal(otpStep?.authMode, 'signup');

    const signupStep = parentNav(baseRoute({ authMode: 'signup' }));
    assert.equal(signupStep?.authMode, null);

    const sheetStep = parentNav(
      baseRoute({ tab: 'groups', groupId: 'g1', sheet: 'detail', expenseId: 'e1' })
    );
    assert.equal(sheetStep?.sheet, null);
    assert.equal(sheetStep?.groupId, 'g1');

    const groupStep = parentNav(baseRoute({ tab: 'groups', groupId: 'g1' }));
    assert.equal(groupStep?.groupId, null);
    assert.equal(groupStep?.tab, 'groups');

    const moreStep = parentNav(baseRoute({ tab: 'more', more: 'settings' }));
    assert.equal(moreStep?.more, null);
    assert.equal(moreStep?.tab, 'more');

    const tabStep = parentNav(baseRoute({ tab: 'more' }));
    assert.equal(tabStep?.tab, 'home');

    const rootStep = parentNav(baseRoute({ tab: 'home', step: 0 }));
    assert.equal(rootStep, null);
  });
});
