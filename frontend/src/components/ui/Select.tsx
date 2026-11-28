/**
 * Custom Select — renders its dropdown via React portal so it always
 * escapes parent overflow / stacking contexts (Modals, scroll containers).
 */
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { cn } from "../../lib/cn";

export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
  disabled?: boolean;
}

export interface SelectProps {
  value: string;
  onChange: (v: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  required?: boolean;
  clearable?: boolean;
  size?: "sm" | "md";
}

function coords(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const viewH = window.innerHeight;
  const below = viewH - r.bottom - 8;
  const above = r.top - 8;
  const up = below < 160 && above > below;
  return {
    top:    up ? undefined : r.bottom + 3,
    bottom: up ? viewH - r.top + 3 : undefined,
    left:   r.left,
    width:  r.width,
    maxH:   Math.min(up ? above : below, 288),
  };
}

export default function Select({
  value, onChange, options,
  placeholder = "Select…", className, required, clearable, size = "md",
}: SelectProps) {
  const [open, setOpen]   = useState(false);
  const [pos,  setPos]    = useState<ReturnType<typeof coords> | null>(null);
  const triggerRef        = useRef<HTMLButtonElement>(null);
  const selected          = options.find(o => o.value === value) ?? null;

  const openMenu = useCallback(() => {
    if (triggerRef.current) setPos(coords(triggerRef.current));
    setOpen(true);
  }, []);

  /* close on outside click / scroll / Escape */
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, { passive: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openMenu}
        className={cn(
          "input flex items-center justify-between gap-2 text-left",
          size === "sm" && "h-9 text-sm",
          !selected && "text-slate-400",
          className,
        )}
      >
        <span className="truncate">{selected?.label ?? placeholder}</span>
        <span className="flex shrink-0 items-center gap-1 text-slate-400">
          {clearable && selected && (
            <X
              className="h-3.5 w-3.5 hover:text-slate-700"
              onClick={e => { e.stopPropagation(); onChange(""); }}
            />
          )}
          <ChevronDown className={cn("h-4 w-4 transition-transform duration-150", open && "rotate-180")} />
        </span>
      </button>

      {required && (
        <input
          tabIndex={-1} aria-hidden required value={value} onChange={() => {}}
          className="pointer-events-none absolute h-0 w-0 opacity-0"
        />
      )}

      {open && pos && createPortal(
        <>
          {/* backdrop — closes menu on click */}
          <div className="fixed inset-0 z-[300]" onClick={() => setOpen(false)} />

          <div
            className="fixed z-[301] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-2xl ring-1 ring-black/5"
            style={{
              top:       pos.top,
              bottom:    pos.bottom,
              left:      pos.left,
              width:     pos.width,
              maxHeight: pos.maxH,
            }}
          >
            {options.length === 0 && (
              <p className="px-4 py-6 text-center text-sm text-slate-400">No options</p>
            )}
            {options.map(opt => (
              <button
                key={opt.value}
                type="button"
                disabled={opt.disabled}
                onClick={() => { onChange(opt.value); setOpen(false); }}
                className={cn(
                  "flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors",
                  opt.disabled ? "cursor-not-allowed opacity-40" : "hover:bg-slate-50 active:bg-slate-100",
                  opt.value === value && "bg-brand/5",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-navy">{opt.label}</span>
                  {opt.sublabel && (
                    <span className="block truncate text-xs text-slate-400">{opt.sublabel}</span>
                  )}
                </span>
                {opt.value === value && <Check className="h-4 w-4 shrink-0 text-brand" />}
              </button>
            ))}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
