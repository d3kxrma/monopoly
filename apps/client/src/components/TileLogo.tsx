import { useState } from 'react';
import { resolveLocalizedText, tileName } from '../i18n';
import { useActivePack } from '../packStore';
import Icon from './Icon';

const apiBase = typeof __SOCKET_URL__ !== 'undefined' ? __SOCKET_URL__.replace(/\/$/, '') : '';

// A site's logo on a small light plate: many logos are dark, and so is the theme.
// `big` is for the property card and the trade / auction dialogs, which also
// show the icon of a railroad tile (the board draws those itself).
export default function TileLogo({ id, big = false }: { id: number; big?: boolean }) {
  const { tiles } = useActivePack();
  const tile = tiles[id];
  const [failedLogo, setFailedLogo] = useState<string | null>(null);

  if (big && tile?.tileType === 'railroad' && tile.icon) {
    return <span className="tile-icon--big"><Icon name={tile.icon} /></span>;
  }
  if (!tile?.logo || failedLogo === tile.logo) return null;
  const src = tile.logo.startsWith('/') ? `${apiBase}${tile.logo}` : tile.logo;
  return (
    <span className={`tile-logo${big ? ' tile-logo--big' : ''}`}>
      <img src={src} alt="" onError={() => setFailedLogo(tile.logo ?? null)} />
    </span>
  );
}

// The tile's name, for places that show it on its own (not inside a sentence).
export function TileName({ id }: { id: number }) {
  const { tiles } = useActivePack();
  const tile = tiles[id];
  if (!tile?.badge) return <>{tileName(id)}</>;
  const label = tile.shortName ? resolveLocalizedText(tile.shortName) : tileName(id);
  return (
    <>
      {label}
      <span className="live-mark">{tile.badge}</span>
    </>
  );
}
