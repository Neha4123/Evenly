import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export let SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
export let SUPABASE_PUBLISHABLE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() || '';
export let AI_ENABLED = String(import.meta.env.VITE_AI_ENABLED || 'false') === 'true';
export let PUSH_KEY = (import.meta.env.VITE_PUSH_KEY as string | undefined)?.trim() || '';
export let TURNSTILE_KEY = (import.meta.env.VITE_TURNSTILE_KEY as string | undefined)?.trim() || '';

function isPublicSupabaseKey(key: string): boolean {
  if (!key || key.startsWith('sb_secret_')) return false;
  if (key.startsWith('sb_publishable_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
    const payload = JSON.parse(json) as { role?: string };
    return payload?.role === 'anon';
  } catch {
    return false;
  }
}

function buildClient(url: string, key: string): SupabaseClient | null {
  if (!url.startsWith('https://') || !isPublicSupabaseKey(key)) return null;
  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

export let isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export let supabase: SupabaseClient | null = isSupabaseConfigured
  ? buildClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;

if (!supabase) {
  isSupabaseConfigured = false;
}

let runtimeConfigPromise: Promise<boolean> | null = null;

/**
 * Falls back to `/api/config` when build-time VITE_SUPABASE_* variables were not
 * embedded in the static bundle (e.g. runtime secrets on a deployed host).
 */
export async function loadRuntimeSupabaseConfig(): Promise<boolean> {
  if (supabase && isSupabaseConfigured) return true;
  if (typeof window === 'undefined') return false;
  if (runtimeConfigPromise) return runtimeConfigPromise;

  runtimeConfigPromise = (async () => {
    try {
      const res = await fetch('/api/config', {
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as {
        supabaseUrl?: string;
        supabasePublishableKey?: string;
        aiEnabled?: boolean;
        pushKey?: string;
        turnstileKey?: string;
      };
      const url = typeof body.supabaseUrl === 'string' ? body.supabaseUrl.trim() : '';
      const key =
        typeof body.supabasePublishableKey === 'string' ? body.supabasePublishableKey.trim() : '';
      const client = buildClient(url, key);
      if (!client) return false;

      SUPABASE_URL = url;
      SUPABASE_PUBLISHABLE_KEY = key;
      if (typeof body.aiEnabled === 'boolean') AI_ENABLED = body.aiEnabled;
      if (typeof body.pushKey === 'string') PUSH_KEY = body.pushKey.trim();
      if (typeof body.turnstileKey === 'string') TURNSTILE_KEY = body.turnstileKey.trim();
      supabase = client;
      isSupabaseConfigured = true;
      return true;
    } catch {
      return false;
    }
  })();

  return runtimeConfigPromise;
}
