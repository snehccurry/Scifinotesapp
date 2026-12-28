import { useLayoutEffect, useRef } from 'preact/hooks';
import type { App } from '../core/app';
import { plainEditor } from '../editor/plain/plain';
import { richEditor } from '../editor/rich/rich';
import type { Ref } from '../storage/types';

/** A page as it looks, only to read. Pictures come from the page `from`. */
export function Preview({ app, text, format, from, label }: { app: App; text: string; format: 'txt' | 'md'; from: Ref; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ed = (format === 'md' ? richEditor : plainEditor)({
      text, label, readOnly: true, onEdit() {},
      page: { ref: () => from, storage: app.storage, fileUrl: (n) => app.storage.fileUrl(from, n), target: (h) => app.follow(from, h), address: (to) => app.address(from, to) },
    });
    host.current!.replaceChildren(ed.dom);
    return () => ed.destroy();
  }, [text, format, from]);
  return <div class="page-body preview-page" ref={host} tabIndex={0} role="region" aria-label={label} />;
}
