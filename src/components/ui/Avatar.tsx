import React, { useMemo } from 'react';
import type { AvatarRef, Member } from '../../types/evenly';
import { AVATARS } from '../../utils/avatarsData';

export function Avatar({
  avatar,
  name = '',
  size = '',
  className = '',
}: {
  avatar?: AvatarRef | number | null;
  name?: string;
  size?: '' | 'sm' | 'lg' | 'xl' | 'fill';
  className?: string;
}) {
  const k = typeof avatar === 'number' ? avatar : avatar?.k ?? hashName(name);
  const svg = useMemo(() => AVATARS.svg(k), [k]);
  return (
    <span
      className={`av ${size} ${className}`.trim()}
      role="img"
      aria-label={name ? `${name}'s avatar` : 'Avatar'}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return Math.abs(h) % AVATARS.count;
}

export function AvatarPicker({
  value,
  onPick,
}: {
  value: number;
  onPick: (k: number) => void;
}) {
  const list = useMemo(() => Array.from({ length: AVATARS.count }, (_, i) => i), []);
  return (
    <div className="gal" role="group" aria-label="Choose an avatar">
      {list.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          aria-label={`Avatar ${k + 1}`}
          onClick={() => onPick(k)}
        >
          <Avatar avatar={k} size="fill" />
        </button>
      ))}
    </div>
  );
}
