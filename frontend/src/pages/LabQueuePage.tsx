import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import {
  FlaskConical, Clock, Stethoscope, CheckCircle2,
  RefreshCw, Search, ScanLine,
} from "lucide-react";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import PageHeader from "../components/PageHeader";
import EnterLabResultForm from "../components/EnterLabResultForm";
import FulfillImagingForm from "../components/FulfillImagingForm";
import { useAuthStore } from "../store/auth";

interface PendingLab {
  investigation_id: string;
  appointment_id: string;
  patient_id: string;
  patient_name: string;
  mrn: string;
  test_id: string;
  test_name: string;
  unit: string | null;
  ref_low: number | null;
  ref_high: number | null;
  ordered_by_name: string | null;
  ordered_at: string;
}

interface PendingStudy {
  study_id: string;
  patient_id: string;
  patient_name: string;
  mrn: string;
  modality: string;
  body_part: string;
  clinical_indication: string | null;
  ordered_by_name: string | null;
  uploaded_at: string;
  status: string;
}

type Tab = "lab" | "imaging";

const MODALITY_BADGE: Record<string, string> = {
  XR:  "bg-blue-100 text-blue-700",
  CT:  "bg-purple-100 text-purple-700",
  MRI: "bg-orange-100 text-orange-700",
  US:  "bg-cyan-100 text-cyan-700",
  NM:  "bg-red-100 text-red-700",
  PET: "bg-pink-100 text-pink-700",
};

export default function LabQueuePage() {
  const role = useAuthStore((s) => s.role);
  const qc   = useQueryClient();
  const [tab,      setTab]      = useState<Tab>("lab");
  const [search,   setSearch]   = useState("");
  const [selected, setSelected] = useState<PendingLab | null>(null);
  const [selectedStudy, setSelectedStudy] = useState<PendingStudy | null>(null);

  const { data: queue = [], isLoading: labLoading } = useQuery<PendingLab[]>({
    queryKey: ["lab-pending"],
    queryFn:  async () => (await api.get("/lab/pending")).data,
    refetchInterval: 10_000,
    enabled: role === "LAB_TECHNICIAN" || role === "ADMIN",
  });

  const { data: imagingQueue = [], isLoading: imagingLoading } = useQuery<PendingStudy[]>({
    queryKey: ["imaging-pending"],
    queryFn:  async () => (await api.get("/imaging/pending")).data,
    refetchInterval: 10_000,
    enabled: role === "LAB_TECHNICIAN" || role === "ADMIN",
  });

  const filteredLab = queue.filter((item) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.patient_name.toLowerCase().includes(q) ||
      item.mrn.toLowerCase().includes(q) ||
      item.test_name.toLowerCase().includes(q) ||
      (item.ordered_by_name ?? "").toLowerCase().includes(q)
    );
  });

  const filteredImaging = imagingQueue.filter((item) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.patient_name.toLowerCase().includes(q) ||
      item.mrn.toLowerCase().includes(q) ||
      item.modality.toLowerCase().includes(q) ||
      item.body_part.toLowerCase().includes(q) ||
      (item.ordered_by_name ?? "").toLowerCase().includes(q)
    );
  });

  const uniquePatients = new Set([
    ...queue.map((q) => q.patient_id),
    ...imagingQueue.map((q) => q.patient_id),
  ]).size;

  const fmtTime = (iso: string) =>
    new Date(iso).toLocaleString(undefined, {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });

  return (
    <div>
      <PageHeader
        title="Lab Work Queue"
        subtitle="Pending lab tests and imaging orders"
        icon={FlaskConical}
        action={
          <button
            onClick={() => {
              qc.invalidateQueries({ queryKey: ["lab-pending"] });
              qc.invalidateQueries({ queryKey: ["imaging-pending"] });
            }}
            className="btn-ghost"
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
        }
      />

      {/* Stats bar */}
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-2xl font-extrabold text-navy">{queue.length}</p>
          <p className="mt-0.5 text-xs font-medium text-slate-500">Pending lab tests</p>
        </div>
        <div className="card p-4">
          <p className="text-2xl font-extrabold text-navy">{imagingQueue.length}</p>
          <p className="mt-0.5 text-xs font-medium text-slate-500">Pending imaging</p>
        </div>
        <div className="card p-4">
          <p className="text-2xl font-extrabold text-navy">{uniquePatients}</p>
          <p className="mt-0.5 text-xs font-medium text-slate-500">Patients waiting</p>
        </div>
      </div>

      {/* Tab switcher (chip/pill style) */}
      <div className="mb-4 flex items-center gap-2">
        <button
          onClick={() => setTab("lab")}
          className={cn(
            "flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all",
            tab === "lab"
              ? "bg-navy text-white shadow-sm"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200",
          )}
        >
          <FlaskConical className="h-4 w-4" />
          Lab Tests
          <span className={cn(
            "rounded-full px-1.5 py-0.5 text-xs font-bold",
            tab === "lab" ? "bg-white/20 text-white" : "bg-slate-200 text-slate-500",
          )}>
            {queue.length}
          </span>
        </button>
        <button
          onClick={() => setTab("imaging")}
          className={cn(
            "flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all",
            tab === "imaging"
              ? "bg-navy text-white shadow-sm"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200",
          )}
        >
          <ScanLine className="h-4 w-4" />
          Imaging Queue
          <span className={cn(
            "rounded-full px-1.5 py-0.5 text-xs font-bold",
            tab === "imaging" ? "bg-white/20 text-white" : "bg-slate-200 text-slate-500",
          )}>
            {imagingQueue.length}
          </span>
        </button>
      </div>

      {/* Search */}
      <div className="mb-4 relative max-w-md">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          className="input pl-10"
          placeholder={tab === "lab" ? "Search patient, MRN or test…" : "Search patient, MRN, modality…"}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {/* ── Lab Tests tab ─────────────────────────────────────────────────── */}
      {tab === "lab" && (
        <motion.div
          key="lab-tab"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="card overflow-hidden"
        >
          {labLoading ? (
            <div className="space-y-3 p-6">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : (
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-400">
                  <th className="px-6 py-4">Patient</th>
                  <th className="px-6 py-4">Test</th>
                  <th className="px-6 py-4">Ordered by</th>
                  <th className="px-6 py-4">Ordered at</th>
                  <th className="px-6 py-4">Action</th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence>
                  {filteredLab.map((item, i) => (
                    <motion.tr
                      key={item.investigation_id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ delay: i * 0.02 }}
                      className="border-b border-slate-50 transition-colors hover:bg-slate-50"
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-sky-600 text-xs font-bold text-white">
                            {item.patient_name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <p className="font-semibold text-navy">{item.patient_name}</p>
                            <p className="font-mono text-xs text-slate-400">{item.mrn}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <FlaskConical className="h-4 w-4 shrink-0 text-cyan-500" />
                          <div>
                            <p className="font-medium text-navy">{item.test_name}</p>
                            {(item.ref_low != null && item.ref_high != null) && (
                              <p className="text-xs text-slate-400">
                                Ref: {item.ref_low}–{item.ref_high} {item.unit ?? ""}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">
                          <Stethoscope className="h-3.5 w-3.5 text-slate-400" />
                          {item.ordered_by_name ?? "—"}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center gap-1.5 text-sm text-slate-500">
                          <Clock className="h-3.5 w-3.5 text-slate-400" />
                          {fmtTime(item.ordered_at)}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <button
                          onClick={() => setSelected(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-50 px-3 py-1.5 text-xs font-semibold text-cyan-700 transition-colors hover:bg-cyan-600 hover:text-white"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Enter Result
                        </button>
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>

                {filteredLab.length === 0 && !labLoading && (
                  <tr>
                    <td colSpan={5} className="px-6 py-20 text-center text-slate-400">
                      <FlaskConical className="mx-auto mb-3 h-10 w-10 opacity-30" />
                      <p className="font-medium">
                        {queue.length === 0
                          ? "No pending lab tests — all clear!"
                          : "No results match your search."}
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </motion.div>
      )}

      {/* ── Imaging Queue tab ─────────────────────────────────────────────── */}
      {tab === "imaging" && (
        <motion.div
          key="imaging-tab"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="card overflow-hidden"
        >
          {imagingLoading ? (
            <div className="space-y-3 p-6">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : (
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-400">
                  <th className="px-6 py-4">Patient</th>
                  <th className="px-6 py-4">Study</th>
                  <th className="px-6 py-4">Clinical Indication</th>
                  <th className="px-6 py-4">Ordered by</th>
                  <th className="px-6 py-4">Action</th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence>
                  {filteredImaging.map((study, i) => (
                    <motion.tr
                      key={study.study_id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ delay: i * 0.02 }}
                      className="border-b border-slate-50 transition-colors hover:bg-slate-50"
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-xs font-bold text-white">
                            {study.patient_name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <p className="font-semibold text-navy">{study.patient_name}</p>
                            <p className="font-mono text-xs text-slate-400">{study.mrn}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <span className={cn(
                            "rounded-md px-2 py-0.5 text-xs font-bold",
                            MODALITY_BADGE[study.modality] ?? "bg-slate-100 text-slate-700",
                          )}>
                            {study.modality}
                          </span>
                          <span className="text-sm font-medium text-navy">{study.body_part}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <p className="max-w-[200px] truncate text-sm text-slate-500">
                          {study.clinical_indication ?? "—"}
                        </p>
                      </td>
                      <td className="px-6 py-4">
                        <div>
                          <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">
                            <Stethoscope className="h-3.5 w-3.5 text-slate-400" />
                            {study.ordered_by_name ?? "—"}
                          </span>
                          {study.uploaded_at && (
                            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
                              <Clock className="h-3 w-3" />
                              {fmtTime(study.uploaded_at)}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <button
                          onClick={() => setSelectedStudy(study)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-600 hover:text-white"
                        >
                          <ScanLine className="h-3.5 w-3.5" />
                          Upload Scan
                        </button>
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>

                {filteredImaging.length === 0 && !imagingLoading && (
                  <tr>
                    <td colSpan={5} className="px-6 py-20 text-center text-slate-400">
                      <ScanLine className="mx-auto mb-3 h-10 w-10 opacity-30" />
                      <p className="font-medium">
                        {imagingQueue.length === 0
                          ? "No pending imaging orders — all clear!"
                          : "No results match your search."}
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </motion.div>
      )}

      {/* Enter lab result modal */}
      {selected && (
        <EnterLabResultForm
          open={!!selected}
          onClose={() => setSelected(null)}
          investigationId={selected.investigation_id}
          testName={selected.test_name}
          unit={selected.unit}
          refLow={selected.ref_low}
          refHigh={selected.ref_high}
          patientId={selected.patient_id}
          onSuccess={() => {
            qc.invalidateQueries({ queryKey: ["lab-pending"] });
            setSelected(null);
          }}
        />
      )}

      {/* Fulfill imaging modal */}
      {selectedStudy && (
        <FulfillImagingForm
          open={!!selectedStudy}
          onClose={() => setSelectedStudy(null)}
          study={selectedStudy}
          onSuccess={() => qc.invalidateQueries({ queryKey: ["imaging-pending"] })}
        />
      )}
    </div>
  );
}
