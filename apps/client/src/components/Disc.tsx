import { useState, type CSSProperties } from 'react';

const socketUrl = typeof __SOCKET_URL__ !== 'undefined' ? __SOCKET_URL__.replace(/\/$/, '') : '';

interface DiscProps {
  name: string;
  color: string;
  avatar?: string;
}

// A player's marker everywhere in the UI: their photo (if uploaded) or colour plus initial.
export default function Disc({ name, color, avatar }: DiscProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = avatar ? `${socketUrl}${avatar}` : '';
  const showImage = Boolean(src) && failedSrc !== src;

  return (
    <span
      className={`disc${showImage ? ' disc--avatar' : ''}`}
      data-color={color}
      style={{ '--disc': `var(--player-${color})` } as CSSProperties}
    >
      {showImage
        ? (
          <img
            className="disc__img"
            src={src}
            alt={name}
            onError={() => setFailedSrc(src)}
          />
        )
        : name.slice(0, 1).toUpperCase()}
    </span>
  );
}
