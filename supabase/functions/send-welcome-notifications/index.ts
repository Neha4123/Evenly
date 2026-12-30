// Supabase Edge Function: send-welcome-notifications
// Deploy: supabase functions deploy send-welcome-notifications
//
// Required secrets (set via `supabase secrets set`):
//   RESEND_API_KEY              - Resend API key for transactional welcome emails
//   EMAIL_FROM                  - Verified sender address, e.g. "Evenly <welcome@yourdomain.com>"
//   PUBLIC_APP_URL              - Public HTTPS URL of the Evenly app (e.g. https://app.example.com)
//   PUBLIC_LOGO_URL             - Public HTTPS URL of the official Evenly logo (PNG recommended for email/WhatsApp)
//
// Optional WhatsApp Business Cloud API secrets:
//   WHATSAPP_ACCESS_TOKEN       - Meta WhatsApp Cloud API permanent access token
//   WHATSAPP_PHONE_NUMBER_ID    - WhatsApp Business phone number ID
//   WHATSAPP_API_VERSION        - Graph API version (default: v21.0)
//   WHATSAPP_WELCOME_TEMPLATE   - Approved template name (e.g. evenly_welcome)
//   WHATSAPP_TEMPLATE_LANG      - Template language code (default: en)
//   ALLOWED_ORIGIN              - Optional allowed browser origin for CORS
//
// Note: SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY are provided
// automatically inside the Supabase Edge Functions runtime.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const RESEND_API_KEY = (Deno.env.get('RESEND_API_KEY') || '').trim();
const EMAIL_FROM = (Deno.env.get('EMAIL_FROM') || '').trim();
const PUBLIC_APP_URL = (Deno.env.get('PUBLIC_APP_URL') || '').trim();
const PUBLIC_LOGO_URL = (Deno.env.get('PUBLIC_LOGO_URL') || '').trim();

const WHATSAPP_ACCESS_TOKEN = (Deno.env.get('WHATSAPP_ACCESS_TOKEN') || '').trim();
const WHATSAPP_PHONE_NUMBER_ID = (Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') || '').trim();
const WHATSAPP_API_VERSION = (Deno.env.get('WHATSAPP_API_VERSION') || 'v21.0').trim();
const WHATSAPP_WELCOME_TEMPLATE = (Deno.env.get('WHATSAPP_WELCOME_TEMPLATE') || '').trim();
const WHATSAPP_TEMPLATE_LANG = (Deno.env.get('WHATSAPP_TEMPLATE_LANG') || 'en').trim();
const ALLOWED_ORIGIN = (Deno.env.get('ALLOWED_ORIGIN') || '*').trim();

function corsHeaders(originHeader: string | null) {
  const allowOrigin =
    ALLOWED_ORIGIN === '*'
      ? originHeader || '*'
      : originHeader === ALLOWED_ORIGIN
        ? originHeader
        : ALLOWED_ORIGIN;
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return !(
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '::1' ||
      h.endsWith('.local') ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    );
  } catch {
    return false;
  }
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeError(raw: unknown): string {
  return String(raw || 'Provider error')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/re_[A-Za-z0-9_]+/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
}

function extractFirstName(meta: Record<string, unknown> | undefined): string {
  const raw = String(meta?.full_name || meta?.name || '').trim();
  const first = raw.split(/\s+/)[0] || '';
  return first.replace(/[^\p{L}\p{N}'-]/gu, '').slice(0, 40) || 'there';
}

function buildWelcomeEmail(firstName: string) {
  const safeName = escapeHtml(firstName);
  const safeAppUrl = isSafeHttpsUrl(PUBLIC_APP_URL) ? escapeHtml(PUBLIC_APP_URL) : '#';
  const hasLogo = isSafeHttpsUrl(PUBLIC_LOGO_URL);
  const safeLogoUrl = hasLogo ? escapeHtml(PUBLIC_LOGO_URL) : '';

  const logoBlock = hasLogo
    ? `<img src="${safeLogoUrl}" alt="Evenly Logo" width="132" style="display:block;width:132px;max-width:100%;height:auto;margin:0 auto 20px;border:0;outline:none;" />`
    : `<div style="font-family:Manrope,Inter,system-ui,sans-serif;font-size:26px;font-weight:800;letter-spacing:-0.03em;color:#176B50;margin:0 auto 20px;">evenly</div>`;

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Welcome to Evenly!</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F7F7F2;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#252C29;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F7F7F2;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:540px;background-color:#FFFFFF;border:1px solid #E3E6DE;border-radius:20px;overflow:hidden;">
            <tr>
              <td style="padding:36px 28px 32px;text-align:left;">
                <div style="text-align:center;">
                  ${logoBlock}
                  <h1 style="margin:0 0 18px;font-family:Manrope,Inter,system-ui,sans-serif;font-size:26px;line-height:1.2;font-weight:800;letter-spacing:-0.03em;color:#176B50;">
                    Welcome to Evenly! &#128154;
                  </h1>
                </div>
                <p style="margin:0 0 14px;font-size:15.5px;line-height:1.6;color:#252C29;">Hey ${safeName},</p>
                <p style="margin:0 0 16px;font-size:15.5px;line-height:1.6;color:#252C29;">Splitting expenses with friends just got easier and less awkward.</p>
                <p style="margin:0 0 10px;font-size:15px;font-weight:700;color:#252C29;">With Evenly, you can:</p>
                <ul style="margin:0 0 18px;padding-left:20px;font-size:15px;line-height:1.7;color:#252C29;">
                  <li>Create groups with friends</li>
                  <li>Split expenses effortlessly</li>
                  <li>Track who owes whom</li>
                  <li>Get smart settlement reminders</li>
                  <li>Complete settlements within 7 days</li>
                </ul>
                <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#535C58;">No more awkward follow-ups or confusing calculations.</p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#252C29;">Create your first group and get started!</p>
                <div style="text-align:center;margin:0 0 26px;">
                  <a href="${safeAppUrl}" style="display:inline-block;background-color:#176B50;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:700;padding:13px 28px;border-radius:14px;">
                    Open Evenly
                  </a>
                </div>
                <p style="margin:0;font-size:15px;line-height:1.6;color:#252C29;">
                  Split smarter. Stay even.<br />
                  <strong style="color:#176B50;">Team Evenly</strong>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;background-color:#DCEBE1;text-align:center;">
                <p style="margin:0;font-family:Manrope,Inter,system-ui,sans-serif;font-size:15px;font-weight:800;letter-spacing:-0.02em;color:#176B50;">evenly</p>
                <p style="margin:4px 0 0;font-size:12.5px;color:#2E5A49;">Split expenses, not friendships.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    'Welcome to Evenly! 💚',
    '',
    `Hey ${firstName},`,
    '',
    'Splitting expenses with friends just got easier and less awkward.',
    '',
    'With Evenly, you can:',
    '- Create groups with friends',
    '- Split expenses effortlessly',
    '- Track who owes whom',
    '- Get smart settlement reminders',
    '- Complete settlements within 7 days',
    '',
    'No more awkward follow-ups or confusing calculations.',
    '',
    'Create your first group and get started!',
    isSafeHttpsUrl(PUBLIC_APP_URL) ? `Open Evenly: ${PUBLIC_APP_URL}` : '',
    '',
    'Split smarter. Stay even.',
    '',
    'Team Evenly',
  ]
    .filter(Boolean)
    .join('\n');

  return { subject: 'Welcome to Evenly! 💚', html, text, logoIncluded: hasLogo };
}

async function sendViaResend(toEmail: string, firstName: string) {
  if (!RESEND_API_KEY || !EMAIL_FROM) {
    return {
      status: 'skipped' as const,
      provider: 'resend',
      providerMessageId: '',
      error: 'Email provider credentials are not configured.',
    };
  }
  const emailContent = buildWelcomeEmail(firstName);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [toEmail],
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      status: 'failed' as const,
      provider: 'resend',
      providerMessageId: '',
      error: sanitizeError(body?.message || `Resend HTTP ${res.status}`),
    };
  }
  return {
    status: 'submitted' as const,
    provider: 'resend',
    providerMessageId: String(body?.id || ''),
    error: '',
  };
}

async function sendViaWhatsApp(phoneE164: string, firstName: string) {
  if (!WHATSAPP_ACCESS_TOKEN || !WHATSAPP_PHONE_NUMBER_ID || !WHATSAPP_WELCOME_TEMPLATE) {
    return {
      status: 'skipped' as const,
      provider: 'whatsapp_cloud',
      providerMessageId: '',
      error: 'WhatsApp Business API credentials are not configured.',
    };
  }
  const digits = phoneE164.replace(/\D/g, '');
  if (digits.length < 11 || digits.length > 15) {
    return {
      status: 'failed' as const,
      provider: 'whatsapp_cloud',
      providerMessageId: '',
      error: 'Invalid phone number for WhatsApp delivery.',
    };
  }
  const components: Array<Record<string, unknown>> = [];
  if (isSafeHttpsUrl(PUBLIC_LOGO_URL)) {
    components.push({
      type: 'header',
      parameters: [{ type: 'image', image: { link: PUBLIC_LOGO_URL } }],
    });
  }
  components.push({
    type: 'body',
    parameters: [{ type: 'text', text: firstName }],
  });

  const url = `https://graph.facebook.com/${encodeURIComponent(WHATSAPP_API_VERSION)}/${encodeURIComponent(WHATSAPP_PHONE_NUMBER_ID)}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: digits,
      type: 'template',
      template: {
        name: WHATSAPP_WELCOME_TEMPLATE,
        language: { code: WHATSAPP_TEMPLATE_LANG },
        components,
      },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      status: 'failed' as const,
      provider: 'whatsapp_cloud',
      providerMessageId: '',
      error: sanitizeError(body?.error?.message || `WhatsApp API HTTP ${res.status}`),
    };
  }
  return {
    status: 'submitted' as const,
    provider: 'whatsapp_cloud',
    providerMessageId: String(body?.messages?.[0]?.id || ''),
    error: '',
  };
}

Deno.serve(async (req: Request) => {
  const headers = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  const { data: userData, error: authErr } = await userClient.auth.getUser();
  if (authErr || !userData?.user) {
    return new Response(JSON.stringify({ error: 'Invalid or expired session' }), {
      status: 401,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  const payload = await req.json().catch(() => ({}));
  const mode = payload?.mode === 'retry' ? 'retry' : 'welcome';

  let targetUserId = userData.user.id;
  let forceRetryEmail = false;
  let forceRetryWhatsApp = false;
  let retryEventId = '';

  if (mode === 'retry') {
    const { data: isAdmin } = await userClient.rpc('is_admin');
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: 'Administrator access required' }), {
        status: 403,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }
    retryEventId = String(payload?.eventId || '').trim();
    if (!retryEventId) {
      return new Response(JSON.stringify({ error: 'eventId is required' }), {
        status: 400,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }
    const { data: evt, error: evtErr } = await adminClient
      .from('notification_events')
      .select('id, user_id, notification_type, status, retry_count')
      .eq('id', retryEventId)
      .maybeSingle();
    if (evtErr || !evt) {
      return new Response(JSON.stringify({ error: 'Notification event not found' }), {
        status: 404,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }
    if (evt.status === 'submitted' || evt.status === 'delivered') {
      return new Response(JSON.stringify({ status: 'already_submitted' }), {
        status: 200,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }
    targetUserId = evt.user_id;
    forceRetryEmail = evt.notification_type === 'welcome_email';
    forceRetryWhatsApp = evt.notification_type === 'welcome_whatsapp';
  }

  const { data: targetUserRes, error: targetErr } = await adminClient.auth.admin.getUserById(targetUserId);
  const targetUser = targetUserRes?.user;
  if (targetErr || !targetUser) {
    return new Response(JSON.stringify({ error: 'User not found' }), {
      status: 404,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  if (!targetUser.email_confirmed_at || !targetUser.email) {
    return new Response(
      JSON.stringify({ error: 'Email verification is required before sending welcome notifications.' }),
      { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } }
    );
  }

  const firstName = extractFirstName(targetUser.user_metadata);
  const { data: prefs } = await adminClient
    .from('notification_preferences')
    .select('email_enabled, whatsapp_enabled, phone_e164')
    .eq('user_id', targetUser.id)
    .maybeSingle();

  const result: Record<string, string> = {};

  // --- Welcome Email (idempotent per user) ---
  if (mode === 'welcome' || forceRetryEmail) {
    const emailKey = `welcome_email:${targetUser.id}`;
    const { data: existingEmail } = await adminClient
      .from('notification_events')
      .select('id, status, retry_count')
      .eq('idempotency_key', emailKey)
      .maybeSingle();

    if (existingEmail && (existingEmail.status === 'submitted' || existingEmail.status === 'delivered')) {
      result.email = 'already_submitted';
    } else if (prefs && prefs.email_enabled === false && mode === 'welcome') {
      result.email = 'opted_out';
    } else {
      const outcome = await sendViaResend(targetUser.email, firstName);
      const nowIso = new Date().toISOString();
      await adminClient.from('notification_events').upsert(
        {
          user_id: targetUser.id,
          channel: 'email',
          notification_type: 'welcome_email',
          idempotency_key: emailKey,
          status: outcome.status,
          provider: outcome.provider,
          provider_message_id: outcome.providerMessageId,
          error_message: outcome.error,
          retry_count: existingEmail ? Number(existingEmail.retry_count || 0) + 1 : 0,
          submitted_at: outcome.status === 'submitted' ? nowIso : null,
          updated_at: nowIso,
        },
        { onConflict: 'idempotency_key' }
      );
      result.email = outcome.status;
    }
  }

  // --- Optional WhatsApp Welcome (only when opted in + valid phone + credentials present) ---
  if (mode === 'welcome' || forceRetryWhatsApp) {
    const waKey = `welcome_whatsapp:${targetUser.id}`;
    const waEnabled = Boolean(prefs?.whatsapp_enabled && prefs?.phone_e164);
    const { data: existingWa } = await adminClient
      .from('notification_events')
      .select('id, status, retry_count')
      .eq('idempotency_key', waKey)
      .maybeSingle();

    if (existingWa && (existingWa.status === 'submitted' || existingWa.status === 'delivered')) {
      result.whatsapp = 'already_submitted';
    } else if (!waEnabled) {
      result.whatsapp = 'not_opted_in';
    } else {
      const outcome = await sendViaWhatsApp(String(prefs?.phone_e164 || ''), firstName);
      const nowIso = new Date().toISOString();
      await adminClient.from('notification_events').upsert(
        {
          user_id: targetUser.id,
          channel: 'whatsapp',
          notification_type: 'welcome_whatsapp',
          idempotency_key: waKey,
          status: outcome.status,
          provider: outcome.provider,
          provider_message_id: outcome.providerMessageId,
          error_message: outcome.error,
          retry_count: existingWa ? Number(existingWa.retry_count || 0) + 1 : 0,
          submitted_at: outcome.status === 'submitted' ? nowIso : null,
          updated_at: nowIso,
        },
        { onConflict: 'idempotency_key' }
      );
      result.whatsapp = outcome.status;
    }
  }

  return new Response(JSON.stringify({ ok: true, result }), {
    status: 200,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
});
