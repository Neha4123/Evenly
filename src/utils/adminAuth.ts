export const AUTHORIZED_ADMIN_NAME = 'Neha R';
export const AUTHORIZED_ADMIN_EMAIL = 'neha.r.connect@gmail.com';

export interface AdminIdentityCheck {
  serverVerifiedAdmin: boolean;
  email: string | null | undefined;
  emailConfirmed?: boolean;
}

export function normalizeEmail(raw?: string | null): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function isDesignatedAdminEmail(email?: string | null): boolean {
  return normalizeEmail(email) === AUTHORIZED_ADMIN_EMAIL;
}

/**
 * Defense-in-depth client gate. Real authorization is enforced server-side via
 * Supabase RLS and SECURITY DEFINER RPCs (`public.is_admin()`). On the client,
 * admin features unlock ONLY when BOTH the backend confirms admin status AND
 * the authenticated, verified email matches the single authorized admin.
 */
export function isAuthorizedAdminIdentity(check: AdminIdentityCheck): boolean {
  if (!check.serverVerifiedAdmin) return false;
  if (check.emailConfirmed === false) return false;
  return isDesignatedAdminEmail(check.email);
}

export function canViewAdminFeatures(
  check: AdminIdentityCheck & { viewingAsRegularUser?: boolean }
): boolean {
  if (!isAuthorizedAdminIdentity(check)) return false;
  return !check.viewingAsRegularUser;
}

export function canUseSamplePreview(check: AdminIdentityCheck): boolean {
  return isAuthorizedAdminIdentity(check);
}

export function sanitizeAdminOnlyProfileFlags<T extends { demo?: boolean }>(
  profile: T,
  isAdmin: boolean
): T {
  if (isAdmin) return profile;
  if (!profile.demo) return profile;
  return { ...profile, demo: false };
}
