import React, { useEffect, useRef } from 'react';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const LOAD_TIMEOUT_MS = 12_000;

interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

export type TurnstileStatus = 'pending' | 'ready' | 'failed';

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  const getApi = () => (window as unknown as { turnstile?: TurnstileApi }).turnstile;
  const existing = getApi();
  if (existing) return Promise.resolve(existing);
  if (scriptPromise) return scriptPromise;

  const attempt = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      script.remove();
      reject(new Error('turnstile_unavailable'));
    };
    const timer = window.setTimeout(fail, LOAD_TIMEOUT_MS);
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timer);
      const api = getApi();
      if (api) resolve(api);
      else fail();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      fail();
    };
    document.head.appendChild(script);
  });
  scriptPromise = attempt;
  // Let the next form try again rather than remembering a failed download.
  attempt.catch(() => {
    scriptPromise = null;
  });
  return attempt;
}

/**
 * Cloudflare bot check. Tokens work once, so bump `resetKey` after every use to get a fresh one.
 */
export function Turnstile({
  siteKey,
  resetKey,
  onChange,
}: {
  siteKey: string;
  resetKey: number;
  onChange: (status: TurnstileStatus, token: string) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<TurnstileApi | null>(null);
  const widgetRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    let gone = false;
    onChangeRef.current('pending', '');
    loadTurnstile()
      .then((api) => {
        if (gone || !boxRef.current) return;
        apiRef.current = api;
        widgetRef.current =
          api.render(boxRef.current, {
            sitekey: siteKey,
            size: 'flexible',
            callback: (token: string) => onChangeRef.current('ready', token),
            'expired-callback': () => onChangeRef.current('pending', ''),
            'error-callback': () => onChangeRef.current('failed', ''),
          }) ?? null;
      })
      .catch(() => {
        if (!gone) onChangeRef.current('failed', '');
      });
    return () => {
      gone = true;
      if (widgetRef.current) apiRef.current?.remove(widgetRef.current);
      widgetRef.current = null;
    };
  }, [siteKey]);

  useEffect(() => {
    if (resetKey === 0 || !widgetRef.current) return;
    onChangeRef.current('pending', '');
    apiRef.current?.reset(widgetRef.current);
  }, [resetKey]);

  return <div ref={boxRef} />;
}
