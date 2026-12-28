/** `Ctrl+Shift+K` as keys to press. A reader hears it in one piece. */
export function Keys({ of }: { of: string }) {
  const keys = of.split(/\+(?!$)/); // the last + may be the key itself
  return <span class="keys" role="img" aria-label={of}>{keys.map((k, i) => <kbd key={i}>{k}</kbd>)}</span>;
}
