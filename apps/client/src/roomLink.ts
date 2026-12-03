// Extract and normalize the `?room=<CODE>` query parameter from a URL search string.
export function parseRoomFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get('room') ?? '';
  return raw
    .replace(/[^a-zA-Z0-9-]/g, '')
    .trim()
    .slice(0, 20)
    .toUpperCase();
}

// Build a shareable invite link pointing directly to `roomId`.
export function buildRoomInviteUrl(origin: string, pathname: string, roomId: string): string {
  return `${origin}${pathname}?room=${encodeURIComponent(roomId)}`;
}

// Remove the `room` query parameter from a URL when leaving a room.
export function clearRoomFromUrl(origin: string, pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete('room');
  const query = params.toString();
  return `${origin}${pathname}${query ? `?${query}` : ''}`;
}
