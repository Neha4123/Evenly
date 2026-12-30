import React from 'react';
import { LOADING_BRAND_TEXT } from '../../utils/init';
import { LogoMark } from './Shared';

export function LoadingScreen() {
  return (
    <div className="init-screen" role="status" aria-live="polite" aria-label={LOADING_BRAND_TEXT}>
      <div className="init-brand">
        <div className="init-logo-wrap">
          <LogoMark />
        </div>
        <span className="init-spinner" aria-hidden="true" />
        <p className="init-text">{LOADING_BRAND_TEXT}</p>
      </div>
    </div>
  );
}

export function InitErrorScreen({
  message,
  retrying = false,
  onRetry,
}: {
  message: string;
  retrying?: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="init-screen" role="alert">
      <div className="card init-error-card stack">
        <div className="init-logo-wrap" style={{ justifySelf: 'center' }}>
          <LogoMark />
        </div>
        <h1 className="title" style={{ fontSize: 24, textAlign: 'center' }}>
          Could not load Evenly
        </h1>
        <p className="small muted" style={{ textAlign: 'center' }}>
          {message}
        </p>
        <button
          type="button"
          className="btn wide"
          disabled={retrying}
          onClick={onRetry}
        >
          {retrying ? 'Retrying…' : 'Retry'}
        </button>
      </div>
    </div>
  );
}
