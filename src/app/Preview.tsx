import { useLayoutEffect, useRef } from 'preact/hooks';
import type { App } from '../core/app';
import { plainEditor } from '../editor/plain/plain';
import { richEditor } from '../editor/rich/rich';
import type { Ref } from '../storage/types';

/**
 * A page as it looks, only to read. Pictures come from the page `from`, or from the page `trashed` in the trash.
 * `thrown`: pictures of that page that are in the trash by themselves, by name.
 */
export function Preview({ app, text, format, from, label, trashed, thrown }: { app: App; text: string; format: 'txt' | 'md'; from: Ref; label: string; trashed?: string; thrown?: Map<string, string> }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ed = (format === 'md' ? richEditor : plainEditor)({
      text, label, readOnly: true, onEdit() {},
      page: { ref: () => from, storage: app.storage, fileUrl: (n) => (trashed ? app.storage.trashUrl(trashed, n) : thrown?.has(n) ? app.storage.trashUrl(thrown.get(n)!) : app.storage.fileUrl(from, n)), target: (h) => app.follow(from, h), address: (to) => app.address(from, to) },
    });
    host.current!.replaceChildren(ed.dom);
    return () => ed.destroy();
  }, [text, format, from, trashed, thrown]);
  return <div class="page-body preview-page" ref={host} tabIndex={0} role="region" aria-label={label} />;
}
