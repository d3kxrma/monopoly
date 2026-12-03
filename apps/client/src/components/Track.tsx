import { tileSide, type Rect, type TrackLayout } from './boardLayout';

interface TrackProps {
  layout: TrackLayout;
  // The segment of whoever's turn it is, or -1.
  currentTile: number;
}

const roundedRect = ({
  x, y, w, h,
}: Rect, r: number): string => `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}`
  + `V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}`
  + `V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;

const inset = ({
  x, y, w, h,
}: Rect, dx: number, dy = dx): Rect => ({
  x: x + dx, y: y + dy, w: w - 2 * dx, h: h - 2 * dy,
});

const rectProps = ({
  x, y, w, h,
}: Rect) => ({
  x, y, width: w, height: h,
});

// The ring the tokens stand on, drawn under them: one segment per tile, with
// the segment of the current player softly lit.
export default function Track({ layout, currentTile }: TrackProps) {
  const {
    outer, trackX, trackY, segments,
  } = layout;
  const outerEdge = inset(outer, 1);
  const innerEdge = inset(outer, trackX, trackY);
  const radius = Math.min(10, trackX / 2, trackY / 2);
  const innerRadius = radius * 0.6;
  const ring = `${roundedRect(outerEdge, radius)}${roundedRect(innerEdge, innerRadius)}`;

  // A wall across the ring at both ends of every segment between the corners.
  const walls = segments.flatMap((rect, id) => {
    const side = tileSide(id);
    if (side === 'corner') return [];
    if (side === 'bottom' || side === 'top') {
      return [rect.x, rect.x + rect.w].map(x => `M${x} ${rect.y}V${rect.y + rect.h}`);
    }
    return [rect.y, rect.y + rect.h].map(y => `M${rect.x} ${y}H${rect.x + rect.w}`);
  }).join('');

  return (
    <svg className="track" aria-hidden="true">
      <defs>
        <clipPath id="track-ring">
          <path d={ring} clipRule="evenodd" />
        </clipPath>
      </defs>
      <path className="track__ring" d={ring} fillRule="evenodd" />
      {currentTile >= 0
        ? <rect className="track__current" clipPath="url(#track-ring)" {...rectProps(segments[currentTile])} />
        : null}
      <path className="track__shine" d={`${roundedRect(inset(outerEdge, 2), radius - 1)}${roundedRect(inset(innerEdge, -2), innerRadius + 1)}`} />
      <path className="track__edge" d={`${ring}${walls}`} />
    </svg>
  );
}
