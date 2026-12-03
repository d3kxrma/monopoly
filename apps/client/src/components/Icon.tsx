// The app's own small icon set: 24x24 line drawings that take the text colour.
const lines: Record<string, string> = {
  start: 'M20 12H5M11 6l-6 6 6 6',
  chest: 'M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v9H4zM4 12h16M12 11v4',
  chance: 'M8.5 9a3.5 3.5 0 1 1 5.6 2.8c-1.4 1-2.1 1.7-2.1 3.2M12 19h.01',
  tax: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  railroad: 'M7 4h10a2 2 0 0 1 2 2v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a2 2 0 0 1 2-2zM5 11h14M9 14h.01M15 14h.01M8 17l-2 4M16 17l2 4',
  electric: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  water: 'M12 3c-4 5.5-6 8.5-6 11a6 6 0 0 0 12 0c0-2.5-2-5.5-6-11z',
  jail: 'M4 4h16v16H4zM8 4v16M12 4v16M16 4v16',
  gojail: 'M3 12h9M8 8l4 4-4 4M14 4h7v16h-7M17.5 4v16',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01M12 7h4M12 17h4',
  network: 'M4 7h15M15 3l4 4-4 4M20 17H5M9 13l-4 4 4 4',
  crown: 'M3 18h18M4 15l2-9 6 5 6-5 2 9z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeOff: 'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.4 10.4 0 0 1 12 5c6 0 10 7 10 7a18.2 18.2 0 0 1-3.3 4.3M6.6 6.6A18.3 18.3 0 0 0 2 12s4 7 10 7a10.4 10.4 0 0 0 5.4-1.6',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  card: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM7 9h10M7 13h6',
  parking: 'M5 13l2-6h10l2 6v5H5zM5 13h14M8 18v2M16 18v2M8.5 15.5h.01M15.5 15.5h.01',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  key: 'M12 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM11 12l8-8M16 7l3 3',
  offline: 'M3 3l18 18M8.5 15.5a5 5 0 0 1 7 0M5 12a10 10 0 0 1 4-2.4M14 9.4A10 10 0 0 1 19 12M12 19h.01',
  house: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6',
  hotel: 'M5 21V3h14v18M3 21h18M9 7h.01M15 7h.01M9 11h.01M15 11h.01M10 21v-5h4v5',
  trophy: 'M8 4h8v6a4 4 0 0 1-8 0zM8 6H4c0 3 1.5 4.5 4 5M16 6h4c0 3-1.5 4.5-4 5M12 14v4M8 21h8M9.5 18h5',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  robot: 'M12 2v4M5 8h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM9 13h.01M15 13h.01M9 17h6M2 13h1M21 13h1',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  gavel: 'M13 4l7 7M10 7l7 7M11.5 5.5l-3 3M18.5 12.5l-3 3M12 10l-8 8 2 2 8-8M13 21h8',
  send: 'M4 12l16-7-5 15-4-6zM11 14l9-9',
  leave: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  // Optional extra icons for custom packs.
  storage: 'M4 6a8 2 0 1 0 16 0 8 2 0 1 0-16 0M4 6l1.8 12.6c.2 1.4 2.9 2.4 6.2 2.4s6-1 6.2-2.4L20 6M9 13l2 2 4-4',
  chart: 'M4 4v16h16M8 16v-4M12 16V8M16 16v-6',
  backup: 'M3 5.5a6 2.5 0 1 0 12 0 6 2.5 0 1 0-12 0M3 5.5v12c0 1.4 2.7 2.5 6 2.5M3 11.5c0 1.4 2.7 2.5 6 2.5M15 5.5V10M17 12.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 1 0 0-9zM17 15v2l1.5 1',
  vault: 'M4 4h16v15H4zM6 19v2M18 19v2M13 11.5a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0M17 9.5v4',
};

// Solid shapes marking the property groups, so a group is never just a colour.
const shapes: Record<string, string> = {
  brown: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  lightblue: 'M4 4h16v16H4z',
  pink: 'M12 3l10 18H2z',
  orange: 'M12 2l10 10-10 10L2 12z',
  red: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  yellow: 'M12 2l3 7 7 .6-5.4 4.7L18.3 22 12 17.8 5.7 22l1.7-7.7L2 9.6 9 9z',
  green: 'M7 3h10l5 9-5 9H7l-5-9z',
  blue: 'M2 3h20L12 21z',
};

export default function Icon({ name }: { name: string }) {
  if (shapes[name]) {
    return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={shapes[name]} fill="currentColor" /></svg>;
  }
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={lines[name]} />
    </svg>
  );
}
