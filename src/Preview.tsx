import React, { useEffect, useMemo, useRef, useState } from 'react';
import { inspectorRuntime } from './inspector-runtime';

export type ElementSelection = {
  versionId: string;
  tag: string;
  selector: string;
  text: string;
  label: string;
  classes: string;
  section: string;
  styles: Record<string, string>;
};
export type PreviewTarget = Omit<ElementSelection, 'versionId'>;

function isPreviewTarget(value: unknown): value is PreviewTarget {
  if (!value || typeof value !== 'object') return false;
  const fields = value as Record<string, unknown>;
  return (
    ['selector', 'text', 'label', 'classes', 'section', 'tag'].every(
      (key) => typeof fields[key] === 'string',
    ) &&
    typeof fields.styles === 'object' &&
    fields.styles !== null &&
    !Array.isArray(fields.styles) &&
    Object.values(fields.styles).every((v) => typeof v === 'string')
  );
}
type Props = {
  html: string;
  projectId: string;
  onError?: (s: string) => void;
  small?: boolean;
  inspect?: boolean;
  onSelect?: (element: PreviewTarget) => void;
  onOpenMenu?: (x: number, y: number, element: PreviewTarget | null) => void;
  onCancelInspect?: () => void;
};

export function Preview(props: Props) {
  return <ProjectPreview key={props.projectId} {...props} />;
}

function ProjectPreview({
  html,
  projectId,
  onError,
  small,
  inspect,
  onSelect,
  onCancelInspect,
  onOpenMenu,
}: Props) {
  const endpoint = '/api/projects/' + encodeURIComponent(projectId) + '/data';
  const [initial, setInitial] = useState<Record<string, string> | null>(null);
  const [failure, setFailure] = useState('');
  const [attempt, retry] = useState(0);
  const revision = useRef(0);
  const latest = useRef<Record<string, string>>({});
  const queue = useRef(Promise.resolve());
  async function persist(values: Record<string, string>) {
    const response = await fetch(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: revision.current, values }),
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || '保存失败');
    revision.current = data.revision;
  }
  useEffect(() => {
    let live = true;
    (async () => {
      const response = await fetch(endpoint);
      if (!response.ok) throw Error('无法读取作品数据');
      const snapshot = await response.json();
      if (!live) return;
      revision.current = snapshot.revision;
      // Import a previous browser's snapshot only into an empty shared record.
      let previous;
      try {
        previous = JSON.parse(window.localStorage.getItem('sprout-app:' + projectId) || 'null');
      } catch {}
      if (
        !snapshot.revision &&
        previous &&
        typeof previous === 'object' &&
        !Array.isArray(previous)
      ) {
        await persist(previous);
        snapshot.values = previous;
      }
      if (live) {
        latest.current = snapshot.values;
        setInitial(snapshot.values);
      }
    })().catch((e) => {
      if (live) setFailure(e.message);
    });
    return () => {
      live = false;
    };
  }, [endpoint, attempt]);
  const frame = useRef<HTMLIFrameElement>(null);
  const editable = Boolean(onSelect);
  const source = useMemo(() => {
    if (!initial) return '';
    const safe = JSON.stringify(latest.current)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    const content = html.replace('/*SPROUT_DATA*/{}', () => safe);
    return editable
      ? content.replace('</body>', () => `<script>${inspectorRuntime}</script></body>`)
      : content;
  }, [html, initial, editable]);
  const sendMode = () =>
    frame.current?.contentWindow?.postMessage(
      { channel: 'sprout-inspector', type: 'mode', enabled: inspect },
      '*',
    );
  useEffect(() => {
    sendMode();
  }, [inspect, source]);
  useEffect(() => {
    const listener = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      if (e.data?.channel === 'sprout-inspector') {
        if (e.data.type === 'context' && Number.isFinite(e.data.x) && Number.isFinite(e.data.y)) {
          const rect = frame.current!.getBoundingClientRect();
          onOpenMenu?.(
            rect.left + Math.max(0, Math.min(rect.width, e.data.x)),
            rect.top + Math.max(0, Math.min(rect.height, e.data.y)),
            isPreviewTarget(e.data.element) ? e.data.element : null,
          );
        }
        if (e.data.type === 'ready') sendMode();
        if (e.data.type === 'cancelled') onCancelInspect?.();
        if (e.data.type === 'selected' && inspect && isPreviewTarget(e.data.element))
          onSelect?.(e.data.element);
        return;
      }
      if (e.data?.channel !== 'sprout-preview') return;
      if (e.data.type === 'error') onError?.(String(e.data.message));
      if (e.data.type === 'storage') {
        const values = e.data.values;
        latest.current = values;
        queue.current = queue.current.then(() => persist(values));
        void queue.current.catch((e) => setFailure(e.message));
      }
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [projectId, onError, inspect, onSelect, onCancelInspect, onOpenMenu]);
  if (failure)
    return (
      <div className="center-message" role="alert">
        {failure}
        <button
          className="button secondary"
          onClick={() => {
            setInitial(null);
            setFailure('');
            queue.current = Promise.resolve();
            retry((n) => n + 1);
          }}
        >
          重新载入预览
        </button>
      </div>
    );
  if (!initial) return <div className="center-message">正在载入作品数据…</div>;
  return (
    <iframe
      ref={frame}
      title="生成应用预览"
      className={small ? 'app-frame phone' : 'app-frame'}
      sandbox="allow-scripts allow-forms"
      srcDoc={source}
      onLoad={sendMode}
    />
  );
}
