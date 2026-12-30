import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTHORIZED_ADMIN_EMAIL,
  AUTHORIZED_ADMIN_NAME,
  canUseSamplePreview,
  canViewAdminFeatures,
  isAuthorizedAdminIdentity,
  isDesignatedAdminEmail,
  sanitizeAdminOnlyProfileFlags,
} from './adminAuth';

describe('Single-administrator authorization (Neha R)', () => {
  it('designates Neha R (neha.r.connect@gmail.com) as the sole admin identity', () => {
    assert.equal(AUTHORIZED_ADMIN_NAME, 'Neha R');
    assert.equal(AUTHORIZED_ADMIN_EMAIL, 'neha.r.connect@gmail.com');
    assert.equal(isDesignatedAdminEmail('neha.r.connect@gmail.com'), true);
    assert.equal(isDesignatedAdminEmail('  NEHA.R.CONNECT@GMAIL.COM '), true);
    assert.equal(isDesignatedAdminEmail('other@example.com'), false);
    assert.equal(isDesignatedAdminEmail('neha.r.connect+fake@gmail.com'), false);
    assert.equal(isDesignatedAdminEmail(null), false);
    assert.equal(isDesignatedAdminEmail(''), false);
  });

  it('requires BOTH server verification AND confirmed authorized email', () => {
    // Authorized Neha account with confirmed email and backend approval
    assert.equal(
      isAuthorizedAdminIdentity({
        serverVerifiedAdmin: true,
        email: 'neha.r.connect@gmail.com',
        emailConfirmed: true,
      }),
      true
    );

    // Email match alone without server verification must fail
    assert.equal(
      isAuthorizedAdminIdentity({
        serverVerifiedAdmin: false,
        email: 'neha.r.connect@gmail.com',
        emailConfirmed: true,
      }),
      false
    );

    // Unverified Neha email must fail
    assert.equal(
      isAuthorizedAdminIdentity({
        serverVerifiedAdmin: true,
        email: 'neha.r.connect@gmail.com',
        emailConfirmed: false,
      }),
      false
    );

    // Ordinary registered user even if backend flag were mistakenly true
    assert.equal(
      isAuthorizedAdminIdentity({
        serverVerifiedAdmin: true,
        email: 'friend@example.com',
        emailConfirmed: true,
      }),
      false
    );

    // Unauthenticated visitor
    assert.equal(
      isAuthorizedAdminIdentity({
        serverVerifiedAdmin: false,
        email: null,
        emailConfirmed: false,
      }),
      false
    );
  });

  it('allows Neha to toggle between admin view and regular user view while denying everyone else', () => {
    assert.equal(
      canViewAdminFeatures({
        serverVerifiedAdmin: true,
        email: 'neha.r.connect@gmail.com',
        emailConfirmed: true,
        viewingAsRegularUser: false,
      }),
      true
    );
    assert.equal(
      canViewAdminFeatures({
        serverVerifiedAdmin: true,
        email: 'neha.r.connect@gmail.com',
        emailConfirmed: true,
        viewingAsRegularUser: true,
      }),
      false
    );
    assert.equal(
      canViewAdminFeatures({
        serverVerifiedAdmin: false,
        email: 'user@example.com',
        emailConfirmed: true,
        viewingAsRegularUser: false,
      }),
      false
    );
  });

  it('restricts sample-data preview strictly to Neha R', () => {
    assert.equal(
      canUseSamplePreview({
        serverVerifiedAdmin: true,
        email: 'neha.r.connect@gmail.com',
        emailConfirmed: true,
      }),
      true
    );
    assert.equal(
      canUseSamplePreview({
        serverVerifiedAdmin: false,
        email: 'neha.r.connect@gmail.com',
        emailConfirmed: true,
      }),
      false
    );
    assert.equal(
      canUseSamplePreview({
        serverVerifiedAdmin: false,
        email: 'guest@example.com',
        emailConfirmed: true,
      }),
      false
    );
  });

  it('strips tampered demo flag from localStorage profile for non-admin users', () => {
    const tampered = { name: 'Guest', demo: true };
    assert.equal(sanitizeAdminOnlyProfileFlags(tampered, false).demo, false);
    assert.equal(sanitizeAdminOnlyProfileFlags(tampered, true).demo, true);
  });
});
