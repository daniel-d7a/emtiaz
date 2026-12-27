import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';
import { useEscapeDismiss } from '../../lib/useEscapeDismiss';
import { IconButton } from './IconButton';

export type ActionMenuItem = {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
};

export function ActionMenu({
  label,
  items,
  align = 'end',
}: {
  label: string;
  items: ActionMenuItem[];
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setOpen(false), []);
  const focusTrigger = useCallback(() => {
    containerRef.current?.querySelector('button')?.focus();
  }, []);
  const handleEscape = useCallback(() => {
    closeMenu();
    focusTrigger();
  }, [closeMenu, focusTrigger]);

  useEscapeDismiss(open, handleEscape);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      if (backdropRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => {
      setOpen(false);
    };
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  if (!items.length) return null;

  const handleToggle = () => {
    if (!open && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const shouldOpenUp = spaceBelow < 220 && spaceAbove > 220;
      const isRtl = document.documentElement.dir === 'rtl';

      const style: CSSProperties = {
        position: 'fixed',
        maxWidth: 'calc(100vw - 16px)',
      };

      if (shouldOpenUp) {
        style.bottom = `${Math.max(8, window.innerHeight - rect.top + 4)}px`;
      } else {
        style.top = `${Math.max(8, rect.bottom + 4)}px`;
      }

      if (align === 'end') {
        if (isRtl) {
          style.left = `${Math.max(8, rect.left)}px`;
        } else {
          style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
        }
      } else {
        if (isRtl) {
          style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
        } else {
          style.left = `${Math.max(8, rect.left)}px`;
        }
      }

      setMenuStyle(style);
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative inline-flex">
      <IconButton
        label={label}
        ariaHasPopup="menu"
        ariaExpanded={open}
        onClick={handleToggle}
      >
        <MoreVertical size={16} />
      </IconButton>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <button
              ref={backdropRef}
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-[60] cursor-default bg-transparent"
            />
            <div
              ref={menuRef}
              role="menu"
              style={menuStyle}
              className="popover-enter fixed z-[70] min-w-44 rounded-xl border border-line bg-surface p-1 shadow-lg"
            >
              {items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                  className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-start text-sm font-semibold transition disabled:opacity-40 ${
                    item.danger
                      ? 'text-danger hover:bg-danger/10'
                      : 'text-ink hover:bg-line/40'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
