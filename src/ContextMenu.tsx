import { useEffect, useLayoutEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';

export type MenuAction = { label: string; icon: LucideIcon; run: () => void; disabled?: boolean };

export function ContextMenu({
  x,
  y,
  actions,
  close,
}: {
  x: number;
  y: number;
  actions: MenuAction[];
  close: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const origin = useRef(document.activeElement);
  useLayoutEffect(() => {
    const menu = root.current!;
    const pad = 6;
    menu.style.left = Math.max(pad, Math.min(x, innerWidth - menu.offsetWidth - pad)) + 'px';
    menu.style.top = Math.max(pad, Math.min(y, innerHeight - menu.offsetHeight - pad)) + 'px';
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [x, y]);
  useEffect(() => {
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    window.addEventListener('scroll', outside);
    document.addEventListener('wheel', outside, { capture: true, passive: true });
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      window.removeEventListener('scroll', outside);
      document.removeEventListener('wheel', outside, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [close]);
  return (
    <div
      ref={root}
      className="context-menu"
      role="menu"
      aria-label="快捷操作"
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape' || event.key === 'Tab') {
          close();
          if (origin.current instanceof HTMLElement) origin.current.focus({ preventScroll: true });
          if (event.key === 'Escape') event.preventDefault();
          return;
        }
        const items = Array.from(
          root.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
        );
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        const positions: Record<string, number> = {
          Home: 0,
          End: items.length - 1,
          ArrowDown: index + 1,
          ArrowUp: index - 1,
        };
        if (Object.hasOwn(positions, event.key)) {
          event.preventDefault();
          items[(positions[event.key] + items.length) % items.length]?.focus();
        }
      }}
    >
      {actions.map(({ label, icon: Icon, run, disabled }) => (
        <button
          key={label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          disabled={disabled}
          onClick={() => {
            close();
            run();
          }}
        >
          <Icon size={16} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}
