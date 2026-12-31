import { supabase } from './supabase';

export type UsageKind = 'app_open' | 'invite_shared' | 'ai_answer' | 'ai_failed' | 'note_shown' | 'note_opened' | 'save_failed' | 'app_error';

const sent: Partial<Record<UsageKind, number>> = {};
let ready = false;

/** Counting starts once someone is signed in with their own records, never for sample data. */
export function setUsageReady(on: boolean) {
  ready = on;
}

/** Counts that something happened, never what it was about. A failure is ignored: it must not disturb the person. */
export function countUsage(kind: UsageKind) {
  sent[kind] = (sent[kind] || 0) + 1;
  if (!supabase || !ready || sent[kind]! > 100) return;
  void supabase.rpc('count_usage', { p_kind: kind }).then(
    () => {},
    () => {}
  );
}
