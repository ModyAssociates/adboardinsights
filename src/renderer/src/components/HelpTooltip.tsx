import type { ReactNode } from 'react';
import { HelpCircle } from 'lucide-react';

interface HelpTooltipProps {
  text: string;
  align?: 'left' | 'right' | 'center';
  children?: ReactNode;
}

export function HelpTooltip({
  text,
  align = 'center',
  children
}: HelpTooltipProps) {
  const alignClass =
    align === 'right'
      ? 'right-0'
      : align === 'left'
        ? 'left-0'
        : 'left-1/2 -translate-x-1/2';

  return (
    <span className="relative inline-flex items-center group/tip">
      {children ?? (
        <span
          tabIndex={0}
          aria-label={text}
          className="inline-flex items-center justify-center rounded-full p-0.5 text-slate-400 hover:text-slate-700 focus:text-slate-700 focus:outline-hidden cursor-help"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </span>
      )}
      <span
        role="tooltip"
        className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 group-focus-within/tip:visible group-focus-within/tip:opacity-100 transition-opacity duration-150 absolute top-full mt-2 z-50 w-64 rounded-xl bg-slate-900 px-3 py-2 text-[11px] font-normal leading-relaxed text-slate-100 shadow-xl ${alignClass}`}
      >
        {text}
      </span>
    </span>
  );
}
