// One icon family, drawn for this app: 16 by 16, one line weight, square ends, like marks on an instrument.
const PATHS = {
  sidebar: 'M2 3.5h12v9H2zM6 3.5v9',
  plus: 'M8 3v10M3 8h10',
  close: 'M4 4l8 8M12 4l-8 8',
  minimize: 'M3.5 8h9',
  maximize: 'M4 4h8v8H4z',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  search: 'M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zM10.5 10.5L14 14',
  pin: 'M6 2.5h4M6.8 2.5v4L4.5 9.5h7L9.2 6.5v-4M8 9.5V14',
  chevron: 'M6 4l4 4-4 4',
  page: 'M4 2h5.5L12 4.5V14H4zM9.5 2v2.5H12M6 7.5h4M6 10h4',
  plain: 'M4 2h8v12H4zM6 5h2M7.5 7.5h2.5M7.5 10h2.5',
  window: 'M2.5 5.5h8v8h-8zM5.5 5.5v-3h8v8h-3',
  trash: 'M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.7 9h5.6l.7-9',
  rename: 'M3 13l.7-3L10.5 3 13 5.5 6 12.3zM9 4.5L11.5 7',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  folder: 'M2 4h4.5L8 5.5h6V13H2z',
  gear: 'M8 5.6a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8zM8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6L5 5M11 11l1.4 1.4M12.4 3.6L11 5M5 11l-1.4 1.4',
  keys: 'M1.5 4.5h13v7h-13zM4 7h.01M6.7 7h.01M9.3 7h.01M12 7h.01M5 9.5h6',
  glass: 'M8 2l5.5 6L8 14 2.5 8zM8 5.5L10.3 8 8 10.5',
  dark: 'M8 2l5.5 6L8 14 2.5 8z',
  import: 'M8 2v7.5M5 6.8L8 9.8l3-3M3 12.5h10',
  notebook: 'M4 2h9v12H4zM4 2v12M2.5 5H4M2.5 8H4M2.5 11H4M7 5.5h3.5',
  check: 'M3 8.5l3.2 3.2L13 4.5',
  alert: 'M8 2.5L14.5 13.5h-13zM8 6.5v3.5M8 11.8v.01',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg class="icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The mark from the app's icon: a page inside a hexagon, crossed by a scan line. */
export function Emblem({ size = 20 }: { size?: number }) {
  return (
    <svg class="emblem" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path class="emblem-hex" d="M12 1.8l8.8 5.1v10.2L12 22.2l-8.8-5.1V6.9z" />
      <path class="emblem-page" d="M8.5 7.5h7v9h-7zM10.5 7.5v9M12 10h2M12 12.5h2" />
      <path class="emblem-scan" d="M5.5 14.2h13" />
    </svg>
  );
}
