/** A long job: lit segments like the opacity meter, what is being done, and how far it is. */
export function Progress({ done, of, name, side }: { done: number; of: number; name: string; side?: string }) {
  return (
    <div class="progress">
      <progress value={Math.min(done, of)} max={Math.max(1, of)} aria-label={name} style={{ '--fill': `${Math.min(100, (done / Math.max(1, of)) * 100)}%` }} />
      <p><span>{name}</span><small>{side ?? `${done} of ${of}`}</small></p>
    </div>
  );
}
