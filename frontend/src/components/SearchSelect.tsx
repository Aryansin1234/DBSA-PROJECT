/**
 * SearchSelect — searchable combobox with portal-rendered dropdown.
 * Escapes any parent overflow / stacking context (Modals, scroll containers).
 */
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Check, ChevronDown, X } from "lucide-react";
import { cn } from "../lib/cn";
import { useFloatingMenu } from "../hooks/useFloatingMenu";

export interface Option {
  value: string;
  label: string;
  sublabel?: string;
}

interface Props {
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
  required?: boolean;
  onQueryChange?: (q: string) => void;
}

export default function SearchSelect({
  options, value, onChange,
  placeholder = "Search…", emptyText = "No matches",
  required, onQueryChange,
}: Props) {
  const [query, setQuery]  = useState("");
  const triggerRef         = useRef<HTMLDivElement>(null);
  const menu               = useFloatingMenu(triggerRef);
  const selected           = options.find(o => o.value === value) ?? null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 50);
    return options
      .filter(o =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel?.toLowerCase().includes(q) ?? false),
      )
      .slice(0, 50);
  }, [options, query]);

  /* close on outside click */
  useEffect(() => {
    if (!menu.open) return;
    const h = (e: MouseEvent) => {
      if (!triggerRef.current?.contains(e.target as Node)) menu.hide();
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menu.open]);

  return (
    <div ref={triggerRef} className="relative">
      {/* Trigger button */}
      <button
        type="button"
        onClick={() => menu.open ? menu.hide() : menu.show()}
        className={cn("input flex w-full items-center justify-between text-left", !selected && "text-slate-400")}
      >
        <span className="truncate">{selected?.label ?? placeholder}</span>
        <span className="flex shrink-0 items-center gap-1 text-slate-400">
          {selected && (
            <X
              className="h-3.5 w-3.5 hover:text-slate-600"
              onClick={e => { e.stopPropagation(); onChange(""); }}
            />
          )}
          <ChevronDown className={cn("h-4 w-4 transition-transform duration-150", menu.open && "rotate-180")} />
        </span>
      </button>

      {required && (
        <input
          tabIndex={-1} aria-hidden required value={value} onChange={() => {}}
          className="pointer-events-none absolute h-0 w-0 opacity-0"
        />
      )}

      {/* Portal dropdown */}
      {menu.open && menu.coords && createPortal(
        <>
          <div className="fixed inset-0 z-[200]" onClick={menu.hide} />
          <div
            className="fixed z-[201] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl ring-1 ring-black/5"
            style={{
              top:       menu.coords.top,
              bottom:    menu.coords.bottom,
              left:      menu.coords.left,
              width:     menu.coords.width,
              maxHeight: menu.coords.maxH,
            }}
          >
            {/* Search input */}
            <div className="sticky top-0 border-b border-slate-100 bg-white p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  autoFocus
                  className="w-full rounded-lg bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-brand/30"
                  placeholder="Type to search…"
                  value={query}
                  onChange={e => {
                    setQuery(e.target.value);
                    onQueryChange?.(e.target.value);
                  }}
                  onKeyDown={e => e.key === "Escape" && menu.hide()}
                />
              </div>
            </div>

            {/* Options list */}
            <ul className="max-h-52 overflow-y-auto py-1">
              {filtered.map(o => (
                <li key={o.value}>
                  <button
                    type="button"
                    onClick={() => { onChange(o.value); menu.hide(); setQuery(""); }}
                    className={cn(
                      "flex w-full items-center justify-between px-3 py-2.5 text-left text-sm transition-colors hover:bg-slate-50",
                      o.value === value && "bg-brand/5",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-navy">{o.label}</span>
                      {o.sublabel && (
                        <span className="block truncate text-xs text-slate-400">{o.sublabel}</span>
                      )}
                    </span>
                    {o.value === value && <Check className="h-4 w-4 shrink-0 text-brand" />}
                  </button>
                </li>
              ))}
              {filtered.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-slate-400">{emptyText}</li>
              )}
            </ul>
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
