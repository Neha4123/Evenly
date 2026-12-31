import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ANIMATED_LIST_VARS } from '../../utils/constants';

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/* ---------------- FocusIn ---------------- */
export function FocusIn({ text, className = '' }: { text: string; className?: string }) {
  const words = text.split(' ');
  return (
    <span className={`focusin ${className}`}>
      {words.map((w, i) => (
        <React.Fragment key={`${w}-${i}`}>
          <span style={{ animationDelay: `${Math.min(i * 45, 240)}ms` }}>{w}</span>
          {/* A real space, so screen readers and copied text keep the words apart */}
          {i < words.length - 1 ? ' ' : null}
        </React.Fragment>
      ))}
    </span>
  );
}

/* ---------------- Counter ---------------- */
export function Counter({
  value,
  prefix = '₹',
  className = '',
}: {
  value: number;
  prefix?: string;
  className?: string;
}) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const startVal = fromRef.current;
    if (startVal === value || prefersReducedMotion()) {
      fromRef.current = value;
      setDisplay(value);
      return;
    }
    const start = performance.now();
    const dur = 520;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      const cur = Math.round(startVal + (value - startVal) * eased);
      setDisplay(cur);
      if (p < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        fromRef.current = value;
      }
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [value]);

  const abs = Math.abs(Math.round(display));
  const whole = Math.floor(abs / 100);
  const dec = abs % 100;
  const formatted =
    (display < 0 ? '−' : '') +
    prefix +
    whole.toLocaleString('en-IN') +
    (dec ? '.' + String(dec).padStart(2, '0') : '');

  return (
    <span className={`counter num ${className}`}>
      <span className="counter__sr">{formatted}</span>
      <span className="counter__row" aria-hidden="true">
        {formatted}
      </span>
    </span>
  );
}

/* ---------------- SpotlightCard ---------------- */
export function SpotlightCard({
  className = '',
  children,
  onClick,
  as = 'div',
  style,
}: {
  className?: string;
  children: React.ReactNode;
  onClick?: (e: React.MouseEvent<any>) => void;
  as?: 'div' | 'button';
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number; o: number }>({ x: 0, y: 0, o: 0 });

  const handleMove = (e: React.MouseEvent<HTMLElement>) => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    setPos({ x: e.clientX - rect.left, y: e.clientY - rect.top, o: 1 });
  };

  const mergedStyle: React.CSSProperties = {
    '--spotlight-x': `${pos.x}px`,
    '--spotlight-y': `${pos.y}px`,
    '--spotlight-o': pos.o,
    '--spotlight-radius': '220px',
    ...style,
  } as React.CSSProperties;

  const lightStyle: React.CSSProperties = {
    background:
      'radial-gradient(var(--spotlight-radius) circle at var(--spotlight-x) var(--spotlight-y), color-mix(in srgb, var(--accent) 13%, transparent), transparent 72%)',
    opacity: pos.o,
    transition: 'opacity .22s ease',
  };

  const edgeStyle: React.CSSProperties = {
    background:
      'radial-gradient(160px circle at var(--spotlight-x) var(--spotlight-y), color-mix(in srgb, var(--accent) 34%, transparent), transparent 70%)',
    opacity: pos.o,
    transition: 'opacity .22s ease',
  };

  if (as === 'button') {
    return (
      <button
        ref={ref as React.RefObject<HTMLButtonElement>}
        type="button"
        className={`spotlight-card ${className}`}
        style={mergedStyle}
        onMouseMove={handleMove}
        onMouseLeave={() => setPos((p) => ({ ...p, o: 0 }))}
        onClick={onClick}
      >
        <span className="spotlight-card__light" style={lightStyle} aria-hidden="true" />
        <span className="spotlight-card__edge" style={edgeStyle} aria-hidden="true" />
        {children}
      </button>
    );
  }

  return (
    <div
      ref={ref as React.RefObject<HTMLDivElement>}
      className={`spotlight-card ${className}`}
      style={mergedStyle}
      onMouseMove={handleMove}
      onMouseLeave={() => setPos((p) => ({ ...p, o: 0 }))}
      onClick={onClick}
    >
      <span className="spotlight-card__light" style={lightStyle} aria-hidden="true" />
      <span className="spotlight-card__edge" style={edgeStyle} aria-hidden="true" />
      {children}
    </div>
  );
}

/* ---------------- DotGrid ---------------- */
export function DotGrid({
  className = '',
  dotColor = 'rgba(220,235,225,0.42)',
  activeColor = 'rgba(255,255,255,0.9)',
  gap = 20,
  radius = 1.6,
}: {
  className?: string;
  dotColor?: string;
  activeColor?: string;
  gap?: number;
  radius?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let pointer = { x: -9999, y: -9999 };
    let raf: number | null = null;
    let w = 0;
    let h = 0;

    const draw = () => {
      raf = null;
      ctx.clearRect(0, 0, w, h);
      const cols = Math.ceil(w / gap) + 1;
      const rows = Math.ceil(h / gap) + 1;
      const ox = (w - (cols - 1) * gap) / 2;
      const oy = (h - (rows - 1) * gap) / 2;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = ox + c * gap;
          const y = oy + r * gap;
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          const dist = Math.hypot(dx, dy);
          const hot = dist < 96 ? 1 - dist / 96 : 0;
          ctx.beginPath();
          ctx.arc(x, y, radius + hot * 1.4, 0, Math.PI * 2);
          ctx.fillStyle = hot > 0.2 ? activeColor : dotColor;
          ctx.globalAlpha = 0.55 + hot * 0.45;
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };

    const schedule = () => {
      if (raf == null) raf = requestAnimationFrame(draw);
    };

    const onMove = (e: PointerEvent) => {
      if (prefersReducedMotion()) return;
      const rect = wrap.getBoundingClientRect();
      pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      schedule();
    };
    const onLeave = () => {
      pointer = { x: -9999, y: -9999 };
      schedule();
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(wrap);
    const parent = wrap.parentElement;
    parent?.addEventListener('pointermove', onMove);
    parent?.addEventListener('pointerleave', onLeave);

    return () => {
      if (raf != null) cancelAnimationFrame(raf);
      ro?.disconnect();
      parent?.removeEventListener('pointermove', onMove);
      parent?.removeEventListener('pointerleave', onLeave);
    };
  }, [dotColor, activeColor, gap, radius]);

  return (
    <div ref={wrapRef} className={`dot-grid ${className}`} aria-hidden="true">
      <canvas ref={canvasRef} className="dot-grid__canvas" />
    </div>
  );
}

/* ---------------- StarBorder ---------------- */
export function StarBorder({
  className = '',
  color = '#74d6b0',
  radius = 20,
}: {
  className?: string;
  color?: string;
  radius?: number;
}) {
  return (
    <span
      className={`star-border ${className}`}
      style={
        {
          '--star-border-radius': `${radius}px`,
          '--star-border-thickness': '1.5px',
          '--star-border-track': 'rgba(255,255,255,0.14)',
          position: 'absolute',
          inset: '-1px',
          padding: '1.5px',
          borderRadius: `${radius}px`,
          background: 'transparent',
          overflow: 'hidden',
          pointerEvents: 'none',
          WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
          WebkitMaskComposite: 'xor',
          mask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
          maskComposite: 'exclude',
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      <span
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          width: '220%',
          aspectRatio: '1',
          marginLeft: '-110%',
          marginTop: '-110%',
          background: `conic-gradient(from 0deg, transparent 0deg, transparent 275deg, ${color} 325deg, #d7f7ea 345deg, transparent 360deg)`,
          animation: prefersReducedMotion() ? undefined : 'starborder-spin 4.5s linear infinite',
          pointerEvents: 'none',
        }}
      />
    </span>
  );
}

/* ---------------- AnimatedList ---------------- */
export interface AnimatedListItem {
  id: string;
  node: React.ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
}

export function AnimatedList({
  items,
  gap = 8,
  radius = 16,
  className = '',
}: {
  items: AnimatedListItem[];
  gap?: number;
  radius?: number;
  className?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [ringStyle, setRingStyle] = useState<{ y: number; h: number; o: number }>({ y: 0, h: 0, o: 0 });

  useLayoutEffect(() => {
    if (hoverIdx == null || !itemRefs.current[hoverIdx]) {
      setRingStyle((r) => ({ ...r, o: 0 }));
      return;
    }
    const el = itemRefs.current[hoverIdx]!;
    setRingStyle({ y: el.offsetTop, h: el.offsetHeight, o: 1 });
  }, [hoverIdx, items.length]);

  const vars = useMemo(
    () =>
      ({
        ...ANIMATED_LIST_VARS,
        '--al-width': '100%',
        '--al-gap': `${gap}px`,
        '--al-radius': `${radius}px`,
      }) as React.CSSProperties,
    [gap, radius]
  );

  return (
    <div className={`animated-list rows ${className}`} style={vars} data-animated="true">
      <div className="animated-list__viewport animated-list__viewport--bare">
        <div
          className="animated-list__track"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <div
            className="animated-list__indicator"
            style={{
              opacity: ringStyle.o,
              transform: `translateY(${ringStyle.y}px)`,
              height: `${ringStyle.h}px`,
              transition: 'transform .22s cubic-bezier(.23,1,.32,1), height .22s cubic-bezier(.23,1,.32,1), opacity .18s',
            }}
          >
            <div className="animated-list__ring" />
          </div>
          {items.map((item, i) => (
            <div
              key={item.id}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              data-state="in"
              className="animated-list__item"
              role={item.onClick ? 'button' : undefined}
              tabIndex={item.onClick ? 0 : undefined}
              aria-label={item.ariaLabel}
              onMouseEnter={() => setHoverIdx(i)}
              onClick={item.onClick}
              onKeyDown={(e) => {
                if (item.onClick && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  item.onClick();
                }
              }}
              style={{
                animation: prefersReducedMotion() ? undefined : `rise .26s both`,
                animationDelay: `${Math.min(i * 35, 220)}ms`,
              }}
            >
              <span className="animated-list__rim" aria-hidden="true" />
              <div className="row">{item.node}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------- RubberSegment ---------------- */
export function RubberSegment<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  ariaLabel?: string;
  className?: string;
}) {
  const activeIdx = Math.max(0, options.findIndex((o) => o.value === value));
  const pct = 100 / Math.max(1, options.length);
  const rightInset = 100 - (activeIdx + 1) * pct;
  const leftInset = activeIdx * pct;

  return (
    <div
      className={`rubber-segment seg ${className}`}
      role="radiogroup"
      aria-label={ariaLabel}
      data-equal="true"
      style={
        {
          '--rs-track': 'var(--seg, var(--bg))',
          '--rs-thumb': 'var(--surface)',
          '--rs-ink': 'var(--muted)',
          '--rs-ink-active': 'var(--accent)',
          '--rs-radius': '14px',
          '--rs-thumb-radius': '10px',
          '--rs-inset': '4px',
          '--rs-h': '48px',
        } as React.CSSProperties
      }
    >
      {options.map((opt) => {
        const checked = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={checked}
            className="rubber-segment__item"
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
      <div
        className="rubber-segment__thumb"
        aria-hidden="true"
        style={{
          borderRadius: '10px',
          boxShadow: '0 1px 2px rgba(0,0,0,.08), 0 0 0 1px var(--line)',
          clipPath: `inset(0% ${rightInset}% 0% ${leftInset}% round 10px)`,
          transition: prefersReducedMotion() ? 'none' : 'clip-path .32s cubic-bezier(.3,1.15,.45,1)',
        }}
      >
        {options.map((opt) => (
          <span key={opt.value} className="rubber-segment__item rubber-segment__copy">
            {opt.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------------- SpringCheck ---------------- */
export function SpringCheck({
  checked,
  onChange,
  label,
  bare = false,
  id,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  bare?: boolean;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <button
      id={id}
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`spring-check tick ${bare ? 'bare' : ''}`}
      onClick={() => onChange(!checked)}
      style={
        {
          '--sc-ink': 'var(--ink)',
          '--sc-fill': 'var(--accent)',
          '--sc-check': 'var(--accent-ink)',
          '--sc-box': '24px',
          '--sc-radius': '8px',
          '--sc-font': '15px',
          '--sc-ring': '1.8px',
          '--sc-gap': '10px',
          '--sc-row': '44px',
        } as React.CSSProperties
      }
    >
      <span className="spring-check__press">
        <span className="spring-check__box">
          <span className="spring-check__ring" />
          <span
            className="spring-check__fill"
            style={{
              transform: checked ? 'scale(1)' : 'scale(0.35)',
              opacity: checked ? 1 : 0,
              transition: 'transform .24s cubic-bezier(.3,1.35,.5,1), opacity .16s ease',
            }}
          />
          <svg className="spring-check__tick" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M5 13l4.5 4.5L19 7"
              strokeDasharray="24"
              strokeDashoffset={checked ? 0 : 24}
              style={{ transition: 'stroke-dashoffset .22s ease .04s' }}
            />
          </svg>
        </span>
      </span>
      {label ? <span className="spring-check__label">{label}</span> : null}
    </button>
  );
}

/* ---------------- SquishSwitch ---------------- */
export function SquishSwitch({
  checked,
  onChange,
  id,
  ariaLabel,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  id?: string;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <span className="toggle">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        aria-disabled={disabled}
        data-on={checked ? 'true' : undefined}
        className="squish-switch"
        onClick={() => {
          if (!disabled) onChange(!checked);
        }}
        style={
          {
            '--ss-w': '52px',
            '--ss-h': '30px',
            '--ss-inset': '3px',
            '--ss-thumb': '24px',
            '--ss-r': '15px',
            '--ss-thumb-r': '12px',
            '--ss-track': 'var(--line)',
            '--ss-track-on': 'var(--accent)',
            '--ss-thumb-color': 'var(--surface)',
            '--ss-thumb-on': 'var(--accent-ink)',
          } as React.CSSProperties
        }
      >
        <span className="squish-switch__track">
          <span
            className="squish-switch__thumb"
            style={{
              transform: `translateX(${checked ? 25 : 3}px)`,
              transition: 'transform .26s cubic-bezier(.3,1.25,.5,1), background-color .22s ease',
            }}
          />
        </span>
      </button>
    </span>
  );
}

/* ---------------- ClickSpark ---------------- */
export function ClickSpark({ children }: { children: React.ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sparksRef = useRef<Array<{ x: number; y: number; a: number; t: number }>>([]);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const draw = (now: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const color =
        getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#176b50';
      sparksRef.current = sparksRef.current.filter((s) => now - s.t < 420);
      sparksRef.current.forEach((s) => {
        const p = (now - s.t) / 420;
        const eased = 1 - Math.pow(1 - p, 2);
        const dist = eased * 18;
        const len = 8 * (1 - p);
        const x1 = s.x + Math.cos(s.a) * dist;
        const y1 = s.y + Math.sin(s.a) * dist;
        const x2 = s.x + Math.cos(s.a) * (dist + len);
        const y2 = s.y + Math.sin(s.a) * (dist + len);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.globalAlpha = 1 - p;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
      if (sparksRef.current.length) rafRef.current = requestAnimationFrame(draw);
      else rafRef.current = null;
    };

    const onClick = (e: MouseEvent) => {
      if (prefersReducedMotion()) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest('button, a, [role="button"]')) return;
      const now = performance.now();
      for (let i = 0; i < 6; i++) {
        sparksRef.current.push({ x: e.clientX, y: e.clientY, a: (i * Math.PI * 2) / 6, t: now });
      }
      if (rafRef.current == null) rafRef.current = requestAnimationFrame(draw);
    };

    window.addEventListener('resize', resize);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('click', onClick, true);
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <>
      {children}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 999,
        }}
      />
    </>
  );
}

/* ---------------- AuroraBg ---------------- */
export function AuroraBg() {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="aurora-bg" aria-hidden="true">
      <span className="aurora-orb aurora-orb--sage" />
      <span className="aurora-orb aurora-orb--lavender" />
    </div>,
    document.body
  );
}

/* ---------------- CursorGlowBg ---------------- */
export function CursorGlowBg() {
  const orbRef = useRef<HTMLSpanElement>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const fineHoverQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const syncEnabled = () => {
      setEnabled(fineHoverQuery.matches && !reducedQuery.matches);
    };
    syncEnabled();

    fineHoverQuery.addEventListener?.('change', syncEnabled);
    reducedQuery.addEventListener?.('change', syncEnabled);
    return () => {
      fineHoverQuery.removeEventListener?.('change', syncEnabled);
      reducedQuery.removeEventListener?.('change', syncEnabled);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const orb = orbRef.current;
    if (!orb) return;

    let rafId: number | null = null;
    let hasPos = false;
    const target = { x: 0, y: 0 };
    const current = { x: 0, y: 0 };

    const paint = () => {
      orb.style.transform = `translate3d(${current.x.toFixed(1)}px, ${current.y.toFixed(1)}px, 0)`;
    };

    const tick = () => {
      const dx = target.x - current.x;
      const dy = target.y - current.y;
      if (Math.hypot(dx, dy) < 0.4) {
        current.x = target.x;
        current.y = target.y;
        paint();
        rafId = null;
        return;
      }
      current.x += dx * 0.14;
      current.y += dy * 0.14;
      paint();
      rafId = requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      target.x = e.clientX;
      target.y = e.clientY;
      if (!hasPos) {
        hasPos = true;
        current.x = e.clientX;
        current.y = e.clientY;
        paint();
      }
      orb.style.opacity = '1';
      if (rafId === null) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const hideGlow = () => {
      orb.style.opacity = '0';
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', hideGlow);
    window.addEventListener('blur', hideGlow);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', hideGlow);
      window.removeEventListener('blur', hideGlow);
    };
  }, [enabled]);

  if (typeof document === 'undefined' || !enabled) return null;
  return createPortal(
    <div className="cursor-glow-bg" aria-hidden="true">
      <span ref={orbRef} className="cursor-glow-orb" />
    </div>,
    document.body
  );
}

/* ---------------- TextType ---------------- */
export function TextType({
  text,
  speed = 14,
  className = '',
}: {
  text: string;
  speed?: number;
  className?: string;
}) {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? text.length : 0));

  useEffect(() => {
    if (prefersReducedMotion() || text.length <= 2) {
      setShown(text.length);
      return;
    }
    setShown(0);
    let idx = 0;
    const stepSize = text.length > 180 ? 3 : 2;
    const id = window.setInterval(() => {
      idx = Math.min(text.length, idx + stepSize);
      setShown(idx);
      if (idx >= text.length) window.clearInterval(id);
    }, speed);
    return () => window.clearInterval(id);
  }, [text, speed]);

  return (
    <span className={className}>
      {shown < text.length ? (
        <>
          <span className="sr-only">{text}</span>
          <span aria-hidden="true">{text.slice(0, shown)}</span>
        </>
      ) : (
        text
      )}
    </span>
  );
}

/* ---------------- Magnet ---------------- */
export function Magnet({
  children,
  strength = 0.14,
  className = '',
}: {
  children: React.ReactNode;
  strength?: number;
  className?: string;
}) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const ref = useRef<HTMLDivElement>(null);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefersReducedMotion() || !ref.current) return;
    if (typeof window !== 'undefined' && !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    const rect = ref.current.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    setOffset({
      x: Math.max(-6, Math.min(6, dx * strength)),
      y: Math.max(-5, Math.min(5, dy * strength)),
    });
  };

  return (
    <div
      ref={ref}
      className={className}
      style={{
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
        transition: offset.x === 0 && offset.y === 0 ? 'transform .28s cubic-bezier(.22,1,.36,1)' : 'transform .08s linear',
        width: '100%',
      }}
      onMouseMove={handleMove}
      onMouseLeave={() => setOffset({ x: 0, y: 0 })}
    >
      {children}
    </div>
  );
}

/* ---------------- ShimmerBlock ---------------- */
export function ShimmerBlock({
  height = 18,
  width = '100%',
  radius = 12,
  className = '',
}: {
  height?: number;
  width?: string | number;
  radius?: number;
  className?: string;
}) {
  return (
    <span
      className={`shimmer-block ${className}`}
      aria-hidden="true"
      style={{
        display: 'block',
        height,
        width,
        borderRadius: radius,
      }}
    />
  );
}
