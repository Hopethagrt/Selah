import { useEffect, useRef, useState } from 'react';
import { MoreVertical } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface CompactMenuItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  active?: boolean;
}

interface CompactActionMenuProps {
  items: CompactMenuItem[];
  label: string;
  triggerLabel?: string;
  triggerIcon?: LucideIcon;
  align?: 'left' | 'right';
  size?: 'sm' | 'md';
}

export function CompactActionMenu({
  items,
  label,
  triggerLabel,
  triggerIcon: TriggerIcon = MoreVertical,
  align = 'right',
  size = 'sm',
}: CompactActionMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const padClass = triggerLabel
    ? size === 'sm'
      ? 'px-2.5 py-1.5 gap-1.5'
      : 'px-3 py-2 gap-1.5'
    : size === 'sm'
      ? 'p-1.5'
      : 'p-2';

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center justify-center rounded-lg border border-[#E6E6EB] dark:border-[#2A2A32] bg-[#F7F7FA] dark:bg-[#18181D] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#222228] transition-colors whitespace-nowrap shrink-0 ${padClass}`}
      >
        <TriggerIcon className="w-3.5 h-3.5 shrink-0" />
        {triggerLabel && <span>{triggerLabel}</span>}
      </button>

      {open && (
        <div
          role="menu"
          aria-label={label}
          className={`absolute top-full mt-1.5 z-40 min-w-[180px] rounded-xl border border-[#E6E6EB] dark:border-[#2A2A32] bg-white dark:bg-[#141418] shadow-lg py-1 overflow-hidden ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  item.onClick();
                }}
                className={`w-full px-3 py-2 flex items-center gap-2 text-left text-xs transition-colors disabled:opacity-40 disabled:pointer-events-none ${
                  item.danger
                    ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
                    : item.active
                      ? 'text-[#3F6212] dark:text-[#B5E635] bg-[#ECFCCB]/60 dark:bg-[#B5E635]/10 font-medium'
                      : 'text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1E1E24]'
                }`}
              >
                {Icon && <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
