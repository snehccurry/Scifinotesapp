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
  back: 'M10 4L6 8l4 4',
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
  heading: 'M4 3v10M11.5 3v10M4 8h7.5',
  bullets: 'M2.5 4h.01M2.5 8h.01M2.5 12h.01M6 4h7.5M6 8h7.5M6 12h7.5',
  numbers: 'M2 3l1-.5V6M2 9.5h1.5v1.2L2 12.5h1.7M6.5 4h7M6.5 8h7M6.5 12h7',
  tasks: 'M2 2.5h4.5V7H2zM2 9.5h4.5V14H2zM3 4.7l.9.9 1.5-1.8M9 4.7h5M9 11.7h5',
  quote: 'M3 3v10M6 5h7.5M6 8h7.5M6 11h4.5',
  code: 'M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5',
  table: 'M2 3h12v10H2zM2 6.3h12M2 9.6h12M6 3v10M10 3v10',
  line: 'M2 8h12M2 4.5h.01M2 11.5h.01',
  link: 'M6.8 9.2l2.4-2.4M7.3 4.7l1.6-1.6a2.8 2.8 0 0 1 4 4l-1.6 1.6M8.7 11.3l-1.6 1.6a2.8 2.8 0 0 1-4-4l1.6-1.6',
  clock: 'M8 2.2a5.8 5.8 0 1 1 0 11.6A5.8 5.8 0 0 1 8 2.2zM8 5v3.2l2.2 1.6',
  history: 'M2.5 3v3h3M2.7 6A5.8 5.8 0 1 1 2.2 8.6M8 5.2v3l2 1.5',
  tag: 'M6 2.5L4.5 13.5M11.5 2.5L10 13.5M3 5.8h10.5M2.5 10.2H13',
  export: 'M8 10V2.5M5 5.2L8 2.2l3 3M3 12.5h10',
  move: 'M2 4h4.5L8 5.5h6V13H2zM6 9.3h4.2M8.6 7.6l1.7 1.7-1.7 1.7',
  outline: 'M2.5 4h11M5 8h8.5M7.5 12h6',
  up: 'M8 12.5v-9M4.5 7L8 3.5 11.5 7',
  down: 'M8 3.5v9M4.5 9L8 12.5 11.5 9',
  bold: 'M4.5 3h4a2.4 2.4 0 0 1 0 4.9h-4zM4.5 7.9h4.8a2.6 2.6 0 0 1 0 5.1H4.5z',
  italic: 'M7 3h5M4 13h5M9.5 3l-3 10',
  strike: 'M2.5 8h11M11.5 5.2C11 3.8 9.7 3 8 3 6.2 3 4.8 3.9 4.8 5.4M4.5 10.7C5 12.2 6.3 13 8 13c1.9 0 3.3-1 3.3-2.7',
  left: 'M2.5 4h11M2.5 8h7M2.5 12h9',
  center: 'M2.5 4h11M4.5 8h7M3.5 12h9',
  right: 'M2.5 4h11M6.5 8h7M4.5 12h9',
  template: 'M2.5 2.5h11v3h-11zM2.5 8h4.5v5.5H2.5zM9.5 8h4v5.5h-4z',
  replace: 'M2.5 5.5h9M9 3l2.5 2.5L9 8M13.5 10.5h-9M7 8l-2.5 2.5L7 13',
  copyText: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3M7.5 8.5h4M7.5 11h2.5',
  outside: 'M7 3.5H3.5v9h9V9M9.5 2.5h4v4M13 3L7.8 8.2',
  picture: 'M2 3h12v10H2zM2 11.2L5.5 7.7l2.6 2.6 1.9-1.9 4 4M10.7 5.8h.01',
  video: 'M2 4h8.5v8H2zM10.5 7.2L14 5v6l-3.5-2.2',
  sound: 'M2.5 6.5v3M5.25 4v8M8 2.5v11M10.75 5v6M13.5 6.5v3',
  play: 'M5 3l8 5-8 5z',
  pause: 'M5.5 3.5v9M10.5 3.5v9',
  mic: 'M6.2 2.2h3.6v6.3H6.2zM3.6 7.2v1a4.4 4.4 0 0 0 8.8 0v-1M8 12.6v1.6',
  stop: 'M4 4h8v8H4z',
  crop: 'M4.5 1.8v9.7h9.7M1.8 4.5h9.7v9.7',
  camera: 'M2 4.8h3L6 3h4l1 1.8h3V13H2zM8 6.4a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6z',
  screen: 'M2 3h12v8H2zM5.5 13.8h5M8 11v2.8',
  volume: 'M2.5 6.2v3.6H5L8.5 13V3L5 6.2zM11 5.6a3.4 3.4 0 0 1 0 4.8',
  mute: 'M2.5 6.2v3.6H5L8.5 13V3L5 6.2zM11 6.4l3 3.2M14 6.4l-3 3.2',
  trim: 'M3 3v10M13 3v10M3 8h10',
  full: 'M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10',
  caption: 'M2 3h12v10H2zM4.5 10.4h7',
  minus: 'M3 8h10',
  flag: 'M3.5 2.5v11M3.5 3h9l-2.4 3 2.4 3h-9',
  files: 'M2.5 4.5h3.7l1.3 1.6h6V13h-11zM5 4.3V2.5h3.3l1.2 1.5h3.8v2',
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
