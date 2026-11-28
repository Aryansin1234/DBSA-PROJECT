/**
 * AddPrescriptionForm — Doctor/Admin issues a prescription.
 * All dropdowns use React portals so they escape Modal overflow clipping.
 */
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Pill, Plus, Trash2, Loader2, Search, X,
  CheckCircle2, ChevronDown, PackageOpen, AlertTriangle,
} from "lucide-react";
import { AxiosError } from "axios";
import { api } from "../lib/api";
import { useToast } from "./Toast";
import Modal from "./Modal";
import { cn } from "../lib/cn";
import { useFloatingMenu } from "../hooks/useFloatingMenu";
import Select from "./ui/Select";

interface Props {
  open: boolean;
  onClose: () => void;
  appointmentId: string;
  patientId: string;
}

interface Medicine {
  medicine_id: string;
  name: string;
  stock_count: number;
  category: string | null;
}

interface PrescItem {
  medicine_id: string;
  dosage: string;
  frequency: string;
  duration_days: number;
}

const FREQUENCY_OPTIONS = [
  { value: "OD",  label: "OD",  sublabel: "Once daily"       },
  { value: "BID", label: "BID", sublabel: "Twice daily"       },
  { value: "TID", label: "TID", sublabel: "Three times daily" },
  { value: "QID", label: "QID", sublabel: "Four times daily"  },
  { value: "HS",  label: "HS",  sublabel: "At bedtime"        },
  { value: "SOS", label: "SOS", sublabel: "As needed"         },
];

const DOSAGE_OPTIONS = [
  "125mg","250mg","500mg","1g",
  "2.5mg","5mg","10mg","20mg","40mg",
  "650mg","0.5mg","1mg",
].map(d => ({ value: d, label: d }));

// ── Per-item medicine picker ─────────────────────────────────────────────────
function MedicinePicker({
  medicines,
  value,
  onChange,
}: {
  medicines: Medicine[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [query,    setQuery]    = useState("");
  const triggerRef              = useRef<HTMLDivElement>(null);
  const menu                    = useFloatingMenu(triggerRef);
  const selected                = medicines.find(m => m.medicine_id === value) ?? null;

  /* close on outside click */
  useEffect(() => {
    if (!menu.open) return;
    const h = (e: MouseEvent) => {
      if (!triggerRef.current?.contains(e.target as Node)) menu.hide();
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menu.open]);

  const filtered = query.trim()
    ? medicines.filter(m =>
        m.name.toLowerCase().includes(query.toLowerCase()) ||
        (m.category ?? "").toLowerCase().includes(query.toLowerCase()),
      )
    : medicines;

  /* group by category */
  const buckets: Record<string, Medicine[]> = {};
  for (const m of filtered) {
    const cat = m.category ?? "Other";
    (buckets[cat] ??= []).push(m);
  }

  const pick  = (m: Medicine) => { onChange(m.medicine_id); setQuery(""); menu.hide(); };
  const clear = ()             => { onChange("");            setQuery("");             };

  /* selected state */
  if (selected) {
    return (
      <div className="flex items-center gap-2.5 rounded-xl border border-violet-200 bg-violet-50/60 px-3 py-2.5">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-violet-600" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-navy">{selected.name}</p>
          <p className="text-xs text-slate-400">
            {selected.category ?? "Medicine"}
            {selected.stock_count <= 10
              ? <span className="ml-1.5 text-red-500">· Low stock ({selected.stock_count})</span>
              : <span className="ml-1.5 text-emerald-600">· In stock ({selected.stock_count})</span>
            }
          </p>
        </div>
        <button
          type="button" onClick={clear}
          className="shrink-0 rounded p-0.5 text-violet-400 hover:bg-violet-100 hover:text-violet-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <>
      {/* trigger wrapper — ref used for position calculation */}
      <div ref={triggerRef} className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            className="input pl-9 text-sm"
            placeholder="Search medicine…"
            value={query}
            autoComplete="off"
            onChange={e => { setQuery(e.target.value); menu.show(); }}
            onFocus={menu.show}
            onKeyDown={e => e.key === "Escape" && menu.hide()}
          />
        </div>
        <button
          type="button"
          onClick={() => menu.open ? menu.hide() : menu.show()}
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors",
            menu.open
              ? "border-violet-400 bg-violet-50 text-violet-600"
              : "border-slate-200 bg-white text-slate-500 hover:border-slate-300",
          )}
        >
          <ChevronDown className={cn("h-4 w-4 transition-transform duration-150", menu.open && "rotate-180")} />
        </button>
      </div>

      {/* portal dropdown */}
      {menu.open && menu.coords && createPortal(
        <>
          <div className="fixed inset-0 z-[200]" onClick={menu.hide} />
          <div
            className="fixed z-[201] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl ring-1 ring-black/5"
            style={{
              top:       menu.coords.top,
              bottom:    menu.coords.bottom,
              left:      menu.coords.left,
              width:     menu.coords.width,
              maxHeight: menu.coords.maxH,
            }}
          >
            {filtered.length === 0 ? (
              <p className="px-4 py-5 text-center text-sm text-slate-400">
                No medicines match "<strong>{query}</strong>"
              </p>
            ) : (
              Object.entries(buckets).map(([cat, items]) => (
                <div key={cat}>
                  <p className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50/95 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400 backdrop-blur-sm">
                    {cat}
                  </p>
                  {items.map(m => (
                    <button
                      key={m.medicine_id}
                      type="button"
                      disabled={m.stock_count === 0}
                      onClick={() => pick(m)}
                      className={cn(
                        "flex w-full items-center justify-between px-3.5 py-2.5 text-left transition-colors",
                        m.stock_count === 0
                          ? "cursor-not-allowed opacity-40"
                          : "hover:bg-slate-50 active:bg-slate-100",
                      )}
                    >
                      <span className="text-sm font-medium text-navy">{m.name}</span>
                      <span className={cn(
                        "ml-2 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        m.stock_count === 0
                          ? "bg-red-50 text-red-500"
                          : m.stock_count <= 10
                            ? "bg-amber-50 text-amber-600"
                            : "bg-emerald-50 text-emerald-600",
                      )}>
                        {m.stock_count === 0 ? "Out of stock" : `${m.stock_count} left`}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}

// ── Main form ────────────────────────────────────────────────────────────────
export default function AddPrescriptionForm({ open, onClose, appointmentId, patientId }: Props) {
  const [items, setItems] = useState<PrescItem[]>([
    { medicine_id: "", dosage: "", frequency: "OD", duration_days: 5 },
  ]);
  const { toast } = useToast();
  const qc        = useQueryClient();

  const { data: medicines = [] } = useQuery<Medicine[]>({
    queryKey: ["medicines"],
    queryFn:  async () => (await api.get("/lab/medicines")).data,
    enabled:  open,
  });

  useEffect(() => {
    if (!open) setItems([{ medicine_id: "", dosage: "", frequency: "OD", duration_days: 5 }]);
  }, [open]);

  const updateItem = (idx: number, patch: Partial<PrescItem>) =>
    setItems(prev => prev.map((it, i) => i === idx ? { ...it, ...patch } : it));

  const addItem    = () =>
    setItems(prev => [...prev, { medicine_id: "", dosage: "", frequency: "OD", duration_days: 5 }]);

  const removeItem = (idx: number) =>
    setItems(prev => prev.filter((_, i) => i !== idx));

  const mutation = useMutation({
    mutationFn: () =>
      api.post("/prescriptions", {
        appointment_id: appointmentId,
        items: items.map(it => ({
          medicine_id:   it.medicine_id,
          dosage:        it.dosage,
          frequency:     it.frequency,
          duration_days: it.duration_days,
        })),
      }),
    onSuccess: () => {
      toast("Prescription issued", "success");
      qc.invalidateQueries({ queryKey: ["patient-detail", patientId] });
      qc.invalidateQueries({ queryKey: ["kpis"] });
      onClose();
    },
    onError: (e: AxiosError<{ detail?: string }>) =>
      toast(e.response?.data?.detail ?? "Failed to issue prescription", "error"),
  });

  const valid = items.length > 0 &&
    items.every(it => it.medicine_id && it.dosage && it.duration_days > 0);

  return (
    <Modal open={open} onClose={onClose}
      title="Issue Prescription"
      subtitle="Add one or more medicines with dosage instructions"
      icon={Pill}
    >
      <form
        onSubmit={e => { e.preventDefault(); if (valid) mutation.mutate(); }}
        className="space-y-3"
      >
        {items.map((item, idx) => {
          const med = medicines.find(m => m.medicine_id === item.medicine_id);
          return (
            <div key={idx} className="rounded-xl border border-slate-100 bg-slate-50/60 p-4 space-y-3">
              {/* Row header */}
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-400">
                  <PackageOpen className="h-3.5 w-3.5" />
                  Medicine {idx + 1}
                </span>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    className="rounded-lg p-1 text-red-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Medicine picker */}
              <MedicinePicker
                medicines={medicines}
                value={item.medicine_id}
                onChange={id => updateItem(idx, { medicine_id: id, dosage: "" })}
              />

              {/* Dosage / Frequency / Duration — only after medicine chosen */}
              {med && (
                <div className="grid grid-cols-3 gap-3">
                  {/* Dosage — custom Select with portal */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                      Dosage
                    </label>
                    <Select
                      value={item.dosage}
                      onChange={d => updateItem(idx, { dosage: d })}
                      options={DOSAGE_OPTIONS}
                      placeholder="Pick…"
                      required
                      size="sm"
                    />
                  </div>

                  {/* Frequency — custom Select with portal */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                      Frequency
                    </label>
                    <Select
                      value={item.frequency}
                      onChange={f => updateItem(idx, { frequency: f })}
                      options={FREQUENCY_OPTIONS}
                      size="sm"
                    />
                  </div>

                  {/* Duration */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                      Days
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      required
                      className="input h-9 text-sm"
                      value={item.duration_days}
                      onChange={e =>
                        updateItem(idx, { duration_days: Math.max(1, Number(e.target.value)) })
                      }
                    />
                  </div>
                </div>
              )}

              {/* Summary pill once fully filled */}
              {med && item.dosage && item.frequency && (
                <div className="flex items-center gap-2 rounded-lg bg-violet-50 px-3 py-1.5 text-xs text-violet-700">
                  <Pill className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {med.name} · {item.dosage} · {item.frequency} · {item.duration_days} day
                    {item.duration_days !== 1 ? "s" : ""}
                  </span>
                </div>
              )}
            </div>
          );
        })}

        {/* Add another */}
        <button
          type="button"
          onClick={addItem}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 py-2.5 text-sm font-semibold text-slate-500 transition-colors hover:border-brand hover:bg-brand/5 hover:text-brand"
        >
          <Plus className="h-4 w-4" /> Add another medicine
        </button>

        {/* Validation hint */}
        {!valid && items.some(it => it.medicine_id && !it.dosage) && (
          <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Please select a dosage for every medicine.
          </div>
        )}

        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button
            type="submit"
            disabled={mutation.isPending || !valid}
            className="btn-primary disabled:opacity-50"
          >
            {mutation.isPending
              ? <Loader2 className="h-4 w-4 animate-spin" />
              : <Pill className="h-4 w-4" />
            }
            Issue Prescription
          </button>
        </div>
      </form>
    </Modal>
  );
}
