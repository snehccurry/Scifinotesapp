/** The app's own colours, by name: section tags, 3D things and ink. Their values are the `--c-*` tokens. */
export const COLORS = ['cyan', 'sky', 'violet', 'rose', 'amber', 'lime', 'white', 'grey', 'ink'] as const;
/** One of them, or any other as `#rrggbb`. */
export type Color = string;
export const isColor = (v: unknown): v is string => typeof v === 'string' && ((COLORS as readonly string[]).includes(v) || /^#[0-9a-f]{6}$/i.test(v));
export const HEX: Record<(typeof COLORS)[number], string> = { cyan: '#3ff0ff', sky: '#7cc4ff', violet: '#b59cff', rose: '#ff8fb1', amber: '#ffc061', lime: '#a8f07a', white: '#eaf4f8', grey: '#8494a3', ink: '#14202c' };
/** The same colours on white paper: dark enough to read there. White is what normal words are written in, so it is dark. */
export const ON_WHITE: typeof HEX = { cyan: '#08778a', sky: '#1f63b0', violet: '#6a45c4', rose: '#b8325f', amber: '#96590a', lime: '#3a7a12', white: '#14202c', grey: '#5b6b76', ink: '#14202c' };
export const hexOf = (c: Color, white = false) => (white ? ON_WHITE : HEX)[c as keyof typeof HEX] ?? c;
