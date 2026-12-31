import { apiUrl } from './api';
import { DEFAULT_INIT_TIMEOUT_MS } from '../utils/init';
import type { ChatMessage, PairSummary, ToneKey } from '../types/evenly';
import { supabase } from './supabase';

export interface ParsedExpenseDraft {
  merchant?: string;
  desc: string;
  amount: number | null;
  tax?: number;
  serviceCharge?: number;
  paidBy: string | null;
  participants: string[];
  items: Array<{ name: string; qty?: number; price: number }>;
  date: string | null;
  notes: string;
  /** Names in the note that are not in the group. */
  unknownPeople?: string[];
  /** The note asks for different amounts per person, which this form cannot fill in by itself. */
  uneven?: boolean;
}

export interface AiStatus {
  ok: boolean;
  available: boolean;
  authRequired: boolean;
  error?: unknown;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (token) headers.authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchAiStatus(timeoutMs = DEFAULT_INIT_TIMEOUT_MS): Promise<AiStatus> {
  try {
    const res = await fetch(apiUrl('/api/ai/status'), {
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return {
        ok: false,
        available: false,
        authRequired: false,
        error: { status: res.status, message: `AI status failed (${res.status})` },
      };
    }
    const body = (await res.json()) as Partial<AiStatus>;
    return {
      ok: true,
      available: Boolean(body.available),
      authRequired: Boolean(body.authRequired),
    };
  } catch (err) {
    return { ok: false, available: false, authRequired: false, error: err };
  }
}

async function postAi<T>(endpoint: string, payload: Record<string, unknown>, timeoutMs = 65000): Promise<T> {
  let res: Response;
  try {
    const headers = await getAuthHeaders();
    res = await fetch(apiUrl(endpoint), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const timedOut = (err as { name?: string })?.name === 'TimeoutError';
    throw timedOut
      ? { code: 'timeout', message: 'The assistant took too long to respond. Please try again.' }
      : { code: 'offline', message: 'Could not reach the assistant. Check your connection and try again.' };
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    const code = body?.code || (res.status === 429 ? 'rate_limited' : res.status === 401 ? 'not_signed_in' : 'down');
    const message =
      body?.message || 'Could not reach the assistant right now. Please try again.';
    throw { code, message };
  }
  return body as T;
}

// The server gives up on the model after 20 seconds.
const SHORT_WAIT_MS = 23000;

export async function askAi(
  question: string,
  summary: string,
  history: ChatMessage[] = []
): Promise<{ text: string }> {
  return postAi<{ text: string }>('/api/ai/ask', { question, summary, history }, SHORT_WAIT_MS);
}

export async function generateAiReminder(payload: {
  group: string;
  to: string;
  from: string;
  amount: string;
  days: number;
  state: PairSummary['state'];
  tone: ToneKey | 'polite' | 'professional';
}): Promise<{ text: string }> {
  return postAi<{ text: string }>('/api/ai/remind', payload, SHORT_WAIT_MS);
}

export async function parseExpenseWithAi(
  text: string,
  members: string[],
  me: string,
  today: string
): Promise<{ draft: ParsedExpenseDraft }> {
  return postAi<{ draft: ParsedExpenseDraft }>('/api/ai/parse-expense', { text, members, me, today });
}

export async function scanBillWithAi(
  imageBase64: string,
  mimeType: string,
  members: string[]
): Promise<{ draft: ParsedExpenseDraft }> {
  return postAi<{ draft: ParsedExpenseDraft }>(
    '/api/ai/scan-bill',
    { imageBase64, mimeType, members },
    65000
  );
}
