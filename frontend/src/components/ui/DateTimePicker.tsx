/**
 * DateTimePicker — compact portal panel.
 * Calendar (Mon-Sun grid) + single-row time strip in ~240px total height.
 */
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../../lib/cn";
import { useFloatingMenu } from "../../hooks/useFloatingMenu";

interface Props {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  min?: string;
  required?: boolean;
}

const PANEL_W  = 288; // px — fits comfortably in a modal
const MONTHS   = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MONTHS_FULL = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAYS     = ["Mo","Tu","We","Th","Fr","Sa","Su"];

const pad = (n: number) => String(n).padStart(2, "0");

function daysInMonth(y: number, m: number) { return new Date(y, m + 1, 0).getDate(); }
function firstWd(y: number, m: number)     { return (new Date(y, m, 1).getDay() + 6) % 7; }
function dateStr(y: number, m: number, d: number) { return `${y}-${pad(m+1)}-${pad(d)}`; }

function fmt(value: string) {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, {
    weekday: "short", day: "2-digit", month: "short",
    year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export default function DateTimePicker({
  value, onChange, placeholder = "Pick date & time…", min, required,
}: Props) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef   = useRef<HTMLDivElement>(null);
  const menu       = useFloatingMenu(triggerRef);

  const parsed  = value ? new Date(value) : null;
  const today   = new Date();

  const [vy, setVy] = useState(parsed?.getFullYear()  ?? today.getFullYear());
  const [vm, setVm] = useState(parsed?.getMonth()     ?? today.getMonth());

  const [h12,  setH12]  = useState(() => { if (!parsed) return 9; const h = parsed!.getHours(); return h === 0 ? 12 : h > 12 ? h - 12 : h; });
  const [min_,  setMin]  = useState(parsed ? Math.round(parsed.getMinutes() / 5) * 5 % 60 : 0);
  const [ampm,  setAmpm] = useState<"AM"|"PM">(() => !parsed ? "AM" : parsed.getHours() < 12 ? "AM" : "PM");

  useEffect(() => {
    if (!value) return;
    const d = new Date(value);
    if (isNaN(d.getTime())) return;
    setVy(d.getFullYear()); setVm(d.getMonth());
    const h = d.getHours();
    setH12(h === 0 ? 12 : h > 12 ? h - 12 : h);
    setMin(Math.round(d.getMinutes() / 5) * 5 % 60);
    setAmpm(h < 12 ? "AM" : "PM");
  }, [value]);

  const commit = useCallback((ds: string, h: number, m: number, ap: "AM"|"PM") => {
    const h24 = ap === "AM" ? (h === 12 ? 0 : h) : (h === 12 ? 12 : h + 12);
    onChange(`${ds}T${pad(h24)}:${pad(m)}`);
  }, [onChange]);

  const selDs  = parsed ? dateStr(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()) : null;
  const minDt  = min ? new Date(min) : null;
  const minDs  = minDt ? dateStr(minDt.getFullYear(), minDt.getMonth(), minDt.getDate()) : null;

  const disabled = (d: number) => !!minDs && dateStr(vy, vm, d) < minDs;
  const isToday  = (d: number) => d === today.getDate() && vm === today.getMonth() && vy === today.getFullYear();

  const prevM = () => vm === 0  ? (setVy(y => y-1), setVm(11)) : setVm(m => m-1);
  const nextM = () => vm === 11 ? (setVy(y => y+1), setVm(0))  : setVm(m => m+1);

  // Calendar cells
  const cells: (number|null)[] = [...Array(firstWd(vy, vm)).fill(null),
    ...Array.from({length: daysInMonth(vy, vm)}, (_,i) => i+1)];
  while (cells.length % 7 !== 0) cells.push(null);

  // Portal position — clamp to right edge
  const portalStyle = menu.coords ? {
    top:    menu.coords.top,
    bottom: menu.coords.bottom,
    left:   Math.min(menu.coords.left, window.innerWidth - PANEL_W - 8),
    width:  PANEL_W,
  } : {};

  // Outside click
  useEffect(() => {
    if (!menu.open) return;
    const h = (e: MouseEvent) => {
      if (!triggerRef.current?.contains(e.target as Node) &&
          !panelRef.current?.contains(e.target as Node)) menu.hide();
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menu.open]);

  // Hour / minute stepper helpers
  const stepH  = (dir: 1|-1) => { const n = dir === 1 ? (h12 === 12 ? 1 : h12+1) : (h12 === 1 ? 12 : h12-1); setH12(n); if (selDs) commit(selDs, n, min_, ampm); };
  const stepM  = (dir: 1|-1) => { const n = dir === 1 ? (min_+5)%60 : (min_ === 0 ? 55 : min_-5); setMin(n); if (selDs) commit(selDs, h12, n, ampm); };
  const pickAP = (ap: "AM"|"PM") => { setAmpm(ap); if (selDs) commit(selDs, h12, min_, ap); };

  return (
    <>
      <button ref={triggerRef} type="button" onClick={menu.show}
        className={cn("input flex items-center gap-2 text-left", !value && "text-slate-400")}>
        <Calendar className="h-4 w-4 shrink-0 text-slate-400" />
        <span className="flex-1 truncate text-sm">{value ? fmt(value) : placeholder}</span>
      </button>

      {required && (
        <input tabIndex={-1} aria-hidden required value={value} onChange={() => {}}
          className="pointer-events-none absolute h-0 w-0 opacity-0" />
      )}

      {menu.open && menu.coords && createPortal(
        <>
          <div className="fixed inset-0 z-[300]" onClick={menu.hide} />
          <div ref={panelRef} style={portalStyle}
            className="fixed z-[301] rounded-xl border border-slate-200 bg-white shadow-2xl ring-1 ring-black/5 overflow-hidden">

            {/* ─ Month nav ─ */}
            <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
              <button type="button" onClick={prevM}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-navy">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-xs font-bold text-navy">
                {MONTHS_FULL[vm]} {vy}
              </span>
              <button type="button" onClick={nextM}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-navy">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* ─ Calendar grid ─ */}
            <div className="px-2 pt-1.5 pb-1">
              {/* Day headers */}
              <div className="mb-0.5 grid grid-cols-7 text-center">
                {DAYS.map(d => (
                  <div key={d} className="py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-400">{d}</div>
                ))}
              </div>
              {/* Day cells */}
              <div className="grid grid-cols-7">
                {cells.map((day, i) => {
                  if (!day) return <div key={i} className="h-7" />;
                  const dis = disabled(day);
                  const sel = selDs === dateStr(vy, vm, day);
                  const tod = isToday(day);
                  return (
                    <button key={i} type="button" disabled={dis}
                      onClick={() => { const ds = dateStr(vy, vm, day); commit(ds, h12, min_, ampm); }}
                      className={cn(
                        "mx-auto flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium transition-colors",
                        dis  && "cursor-not-allowed text-slate-300",
                        !dis && !sel && !tod && "text-slate-700 hover:bg-slate-100",
                        tod  && !sel && "text-brand ring-1 ring-brand font-bold",
                        sel  && "bg-brand text-white font-bold shadow-sm",
                      )}>
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ─ Time strip ─ */}
            <div className="flex items-center gap-1.5 border-t border-slate-100 px-3 py-2">
              {/* Hour */}
              <div className="flex items-center rounded-lg border border-slate-200 overflow-hidden">
                <button type="button" onClick={() => stepH(-1)}
                  className="flex h-7 w-6 items-center justify-center text-slate-400 hover:bg-slate-100">
                  <ChevronLeft className="h-3 w-3" />
                </button>
                <span className="w-6 text-center text-xs font-bold text-navy">{pad(h12)}</span>
                <button type="button" onClick={() => stepH(1)}
                  className="flex h-7 w-6 items-center justify-center text-slate-400 hover:bg-slate-100">
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>

              <span className="text-sm font-bold text-slate-400">:</span>

              {/* Minute */}
              <div className="flex items-center rounded-lg border border-slate-200 overflow-hidden">
                <button type="button" onClick={() => stepM(-1)}
                  className="flex h-7 w-6 items-center justify-center text-slate-400 hover:bg-slate-100">
                  <ChevronLeft className="h-3 w-3" />
                </button>
                <span className="w-6 text-center text-xs font-bold text-navy">{pad(min_)}</span>
                <button type="button" onClick={() => stepM(1)}
                  className="flex h-7 w-6 items-center justify-center text-slate-400 hover:bg-slate-100">
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>

              {/* AM/PM */}
              <div className="flex overflow-hidden rounded-lg border border-slate-200">
                {(["AM","PM"] as const).map(ap => (
                  <button key={ap} type="button" onClick={() => pickAP(ap)}
                    className={cn(
                      "h-7 px-2 text-[11px] font-bold transition-colors",
                      ampm === ap ? "bg-brand text-white" : "text-slate-500 hover:bg-slate-50",
                    )}>
                    {ap}
                  </button>
                ))}
              </div>

              {/* Done */}
              <button type="button" onClick={menu.hide}
                className="ml-auto rounded-lg bg-navy px-2.5 py-1 text-[11px] font-bold text-white hover:bg-navy-700">
                Done
              </button>
            </div>

          </div>
        </>,
        document.body,
      )}
    </>
  );
}
