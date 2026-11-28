import { useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  ArrowLeft, CalendarDays, Stethoscope, Pill, FlaskConical,
  Droplet, Phone, Mail, ShieldPlus, UserRound, CalendarPlus,
  FileText, Pencil, Activity, Scan, ScanLine, Brain, Upload, X, RefreshCw,
  Sun, Contrast, AlertTriangle, TrendingUp,
} from "lucide-react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ResponsiveContainer,
} from "recharts";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import AppointmentStatusControl from "../components/AppointmentStatusControl";
import BookAppointmentForm from "../components/BookAppointmentForm";
import SoapEditor from "../components/SoapEditor";
import AddDiagnosisForm from "../components/AddDiagnosisForm";
import AddPrescriptionForm from "../components/AddPrescriptionForm";
import OrderLabForm from "../components/OrderLabForm";
import OrderImagingForm from "../components/OrderImagingForm";
import EnterLabResultForm from "../components/EnterLabResultForm";
import Modal from "../components/Modal";
import Select from "../components/ui/Select";
import { useToast } from "../components/Toast";
import { useAuthStore } from "../store/auth";

// ── Existing interfaces ────────────────────────────────────────────────────

interface LabItem {
  investigation_id: string;
  test_name: string;
  unit?: string | null;
  value: number | null;
  flag: string | null;
  ordered_at: string;
  ref_low?: number | null;
  ref_high?: number | null;
}

interface Detail {
  patient: {
    patient_id: string; mrn: string; first_name: string; last_name: string;
    age: number; gender: string; phone: string | null; blood_group: string | null;
  };
  email: string | null;
  insurance_number: string | null;
  emergency_contact: string | null;
  stats: Record<string, number>;
  appointments: {
    appointment_id: string; start_time: string; end_time: string;
    status: string; reason: string | null; doctor_name: string | null;
  }[];
  diagnoses: {
    diagnosis_id: string; icd10_code: string; description: string | null;
    severity: string; notes: string | null;
  }[];
  prescriptions: { prescription_id: string; issued_at: string; items: string[] }[];
  labs: LabItem[];
}

// ── New interfaces ─────────────────────────────────────────────────────────

interface VitalSign {
  vital_id: string;
  patient_id: string;
  recorded_by?: string | null;
  recorded_at: string;
  heart_rate: number | null;
  systolic_bp: number | null;
  diastolic_bp: number | null;
  temperature: number | null;
  spo2: number | null;
  respiratory_rate: number | null;
  weight_kg: number | null;
  height_cm: number | null;
  notes: string | null;
}

interface ImagingStudy {
  study_id: string;
  patient_id: string;
  modality: string;
  body_part: string;
  description: string | null;
  study_date: string;
  thumbnail_b64: string | null;
  pixel_shape: number[] | null;
}

interface ImagingStudyDetail extends ImagingStudy {
  image_b64: string | null;
}

interface AISummary {
  patient_name: string;
  age: number;
  gender: string;
  blood_group: string | null;
  mrn: string;
  summary: string;
  risk_score: number;
  risk_level: string;
  diagnoses: string[] | null;
  lab_summary: string[] | null;
  vitals_summary: string | null;
  recommendations: string[] | null;
  last_updated: string;
}

// ── Color maps ─────────────────────────────────────────────────────────────

const severityColor: Record<string, string> = {
  MILD:     "bg-emerald-50 text-emerald-600",
  MODERATE: "bg-amber-50   text-amber-600",
  SEVERE:   "bg-orange-50  text-orange-600",
  CRITICAL: "bg-red-50     text-red-600",
};
const flagColor: Record<string, string> = {
  NORMAL:   "bg-emerald-50 text-emerald-600",
  LOW:      "bg-blue-50    text-blue-600",
  HIGH:     "bg-amber-50   text-amber-600",
  CRITICAL: "bg-red-50     text-red-600",
};
const riskColor: Record<string, string> = {
  Low:      "bg-emerald-50 text-emerald-700 border border-emerald-200",
  Moderate: "bg-amber-50   text-amber-700   border border-amber-200",
  High:     "bg-orange-50  text-orange-700  border border-orange-200",
  Critical: "bg-red-50     text-red-700     border border-red-200",
};
const modalityBadge: Record<string, string> = {
  XR:  "bg-blue-100   text-blue-700",
  CT:  "bg-purple-100 text-purple-700",
  MRI: "bg-cyan-100   text-cyan-700",
  US:  "bg-green-100  text-green-700",
};

// ── Tab type ───────────────────────────────────────────────────────────────

type Tab = "overview" | "vitals" | "imaging" | "ai-summary";

// ── Main component ─────────────────────────────────────────────────────────

export default function PatientDetailPage() {
  const { id }    = useParams<{ id: string }>();
  const navigate  = useNavigate();
  const role      = useAuthStore((s) => s.role);
  const user      = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  // ── tab state ─────────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<Tab>("overview");

  // ── existing modal state ──────────────────────────────────────────────────
  const [booking,      setBooking]      = useState(false);
  const [editOpen,     setEditOpen]     = useState(false);
  const [soapAppt,     setSoapAppt]     = useState<string | null>(null);
  const [diagAppt,     setDiagAppt]     = useState<string | null>(null);
  const [rxAppt,       setRxAppt]       = useState<string | null>(null);
  const [labAppt,      setLabAppt]      = useState<string | null>(null);
  const [imagingOpen,  setImagingOpen]  = useState(false);
  const [labResult,    setLabResult]    = useState<LabItem | null>(null);

  // ── imaging modal state ───────────────────────────────────────────────────
  const [selectedStudyId, setSelectedStudyId] = useState<string | null>(null);
  const [showUpload,      setShowUpload]       = useState(false);
  const [brightness,      setBrightness]       = useState(100);
  const [contrast,        setContrast]         = useState(100);
  const [uploadFile,      setUploadFile]       = useState<File | null>(null);
  const [uploadForm,      setUploadForm]       = useState({ modality: "XR", body_part: "", description: "" });
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── permissions ───────────────────────────────────────────────────────────
  const canEditNotes   = role === "DOCTOR" || role === "ADMIN";
  const canDiagnose    = role === "DOCTOR" || role === "ADMIN";
  const canPrescribe   = role === "DOCTOR" || role === "ADMIN";
  const canOrderLab    = role === "DOCTOR" || role === "ADMIN";
  const canEnterResult = role === "LAB_TECHNICIAN" || role === "ADMIN";
  const canSeeClinical = role === "DOCTOR" || role === "ADMIN" || role === "NURSE";
  const canSeeLabs     = role === "DOCTOR" || role === "ADMIN" || role === "NURSE" || role === "LAB_TECHNICIAN";
  const canBook        = role === "ADMIN" || role === "DOCTOR" || role === "RECEPTIONIST";
  const canUploadImage = role === "DOCTOR" || role === "ADMIN" || role === "NURSE";
  const canAccessPage  = role !== "RECEPTIONIST";

  // ── existing query ────────────────────────────────────────────────────────
  const { data, isLoading } = useQuery<Detail>({
    queryKey: ["patient-detail", id],
    queryFn:  async () => (await api.get(`/patients/${id}/detail`)).data,
    enabled:  !!id,
  });

  // ── vitals query ──────────────────────────────────────────────────────────
  const { data: vitals, isLoading: vitalsLoading } = useQuery<VitalSign[]>({
    queryKey: ["vitals", id],
    queryFn:  async () => (await api.get(`/vitals/${id}`)).data,
    enabled:  !!id && activeTab === "vitals",
  });

  // ── imaging queries ───────────────────────────────────────────────────────
  const { data: imagingStudies, isLoading: imagingLoading } = useQuery<ImagingStudy[]>({
    queryKey: ["imaging", id],
    queryFn:  async () => (await api.get(`/imaging/patient/${id}`)).data,
    enabled:  !!id && activeTab === "imaging",
  });

  const { data: studyDetail, isLoading: studyDetailLoading } = useQuery<ImagingStudyDetail>({
    queryKey: ["imaging-study", selectedStudyId],
    queryFn:  async () => (await api.get(`/imaging/study/${selectedStudyId}`)).data,
    enabled:  !!selectedStudyId,
  });

  // ── AI summary query ──────────────────────────────────────────────────────
  const { data: aiSummary, isLoading: aiSummaryLoading, refetch: refetchAI } = useQuery<AISummary>({
    queryKey: ["ai-summary", id],
    queryFn:  async () => (await api.get(`/ai-summary/${id}`)).data,
    enabled:  !!id && activeTab === "ai-summary",
  });

  // ── imaging upload mutation ───────────────────────────────────────────────
  const uploadMutation = useMutation({
    mutationFn: async (formData: FormData) =>
      (await api.post("/imaging/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      })).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["imaging", id] });
      setShowUpload(false);
      setUploadFile(null);
      setUploadForm({ modality: "XR", body_part: "", description: "" });
    },
  });

  // ── handlers ──────────────────────────────────────────────────────────────
  const handleUploadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile || !id || !user?.id) return;
    const fd = new FormData();
    fd.append("patient_id",      id);
    fd.append("professional_id", user.id);
    fd.append("modality",        uploadForm.modality);
    fd.append("body_part",       uploadForm.body_part);
    fd.append("description",     uploadForm.description);
    fd.append("file",            uploadFile);
    uploadMutation.mutate(fd);
  };

  // ── blocked role ──────────────────────────────────────────────────────────
  if (!canAccessPage) {
    return (
      <div className="card p-16 text-center text-slate-400">
        <button onClick={() => navigate("/patients")} className="btn-ghost mb-6 -ml-2">
          <ArrowLeft className="h-4 w-4" /> Back to patients
        </button>
        <ShieldPlus className="mx-auto mb-3 h-10 w-10 opacity-40" />
        <p>You do not have access to patient clinical details.</p>
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-40 animate-pulse rounded-lg bg-slate-200" />
        <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    );
  }

  const p   = data.patient;
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(undefined, {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  const stats = [
    { label: "Appointments",  value: data.stats.appointments,  icon: CalendarDays, color: "from-blue-500 to-blue-600",     show: true },
    { label: "Diagnoses",     value: data.stats.diagnoses,     icon: Stethoscope,  color: "from-brand to-brand-dark",       show: canSeeClinical },
    { label: "Prescriptions", value: data.stats.prescriptions, icon: Pill,         color: "from-violet-500 to-purple-600",  show: canSeeClinical },
    { label: "Lab Tests",     value: data.stats.labs,          icon: FlaskConical, color: "from-amber-500 to-orange-600",   show: canSeeLabs },
  ].filter((s) => s.show);

  // ── vitals chart data ─────────────────────────────────────────────────────
  const vitalsChartData = [...(vitals || [])].reverse().map(v => ({
    date:         fmtDate(v.recorded_at),
    heart_rate:   v.heart_rate,
    systolic_bp:  v.systolic_bp,
    diastolic_bp: v.diastolic_bp,
    temperature:  v.temperature,
    spo2:         v.spo2,
  }));

  // ── TABS CONFIG ───────────────────────────────────────────────────────────
  const allTabs: { key: Tab; label: string; Icon: typeof Activity; roles?: string[] }[] = [
    { key: "overview",   label: "Overview",   Icon: FileText                                    },
    { key: "vitals",     label: "Vitals",     Icon: Activity,  roles: ["DOCTOR","NURSE","ADMIN"]},
    { key: "imaging",    label: "Imaging",    Icon: Scan,      roles: ["DOCTOR","ADMIN","LAB_TECHNICIAN"] },
    { key: "ai-summary", label: "AI Summary", Icon: Brain,     roles: ["DOCTOR","ADMIN"]        },
  ];
  const tabs = allTabs.filter(t => !t.roles || (role && t.roles.includes(role)));

  return (
    <div>
      <button onClick={() => navigate("/patients")} className="btn-ghost mb-6 -ml-2">
        <ArrowLeft className="h-4 w-4" /> Back to patients
      </button>

      {/* ── Patient header ─────────────────────────────────────────────────── */}
      <motion.div
        initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
        className="card mb-6 flex flex-wrap items-center justify-between gap-6 p-6"
      >
        <div className="flex items-center gap-5">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-navy to-navy-700 text-xl font-extrabold text-white shadow-soft">
            {p.first_name[0]}{p.last_name[0]}
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-navy">{p.first_name} {p.last_name}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-sm text-slate-500">
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs">{p.mrn}</span>
              <span className="inline-flex items-center gap-1"><UserRound className="h-3.5 w-3.5" />{p.gender}, {p.age}y</span>
              {p.blood_group && <span className="inline-flex items-center gap-1 text-red-500"><Droplet className="h-3.5 w-3.5" />{p.blood_group}</span>}
              {p.phone        && <span className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{p.phone}</span>}
              {data.email     && <span className="inline-flex items-center gap-1"><Mail className="h-3.5 w-3.5" />{data.email}</span>}
              {data.emergency_contact && <span className="inline-flex items-center gap-1"><ShieldPlus className="h-3.5 w-3.5" />{data.emergency_contact}</span>}
            </div>
          </div>
        </div>
        {canBook && (
          <div className="flex items-center gap-2">
            {(role === "ADMIN" || role === "DOCTOR" || role === "NURSE") && (
              <button onClick={() => setEditOpen(true)} className="btn-ghost">
                <Pencil className="h-4 w-4" /> Edit
              </button>
            )}
            <button onClick={() => setBooking(true)} className="btn-primary">
              <CalendarPlus className="h-4 w-4" /> Book Appointment
            </button>
          </div>
        )}
      </motion.div>

      {/* ── Stat cards ─────────────────────────────────────────────────────── */}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s, i) => (
          <motion.div
            key={s.label}
            initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
            className="card flex items-center gap-4 p-5"
          >
            <div className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${s.color} text-white`}>
              <s.icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-extrabold text-navy">{s.value}</p>
              <p className="text-xs font-medium text-slate-400">{s.label}</p>
            </div>
          </motion.div>
        ))}
      </div>

      {/* ── Tab strip ──────────────────────────────────────────────────────── */}
      <div className="mb-6 flex border-b border-slate-200">
        {tabs.map(({ key, label, Icon }) => (
          <button
            key={key}
            onClick={() => setActiveTab(key)}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition-all",
              activeTab === key
                ? "border-brand text-brand"
                : "border-transparent text-slate-500 hover:border-slate-300 hover:text-navy"
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {/* ── Overview tab (existing content) ───────────────────────────────── */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">

          {/* Appointments */}
          <Section title="Appointments" icon={CalendarDays}>
            {data.appointments.length === 0 ? <Empty /> : data.appointments.map((a) => (
              <div key={a.appointment_id} className="flex items-center justify-between border-b border-slate-50 py-3 last:border-0">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-navy">{fmt(a.start_time)}</p>
                  <p className="truncate text-xs text-slate-400">{a.doctor_name} · {a.reason ?? "—"}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <AppointmentStatusControl
                    appointmentId={a.appointment_id}
                    currentStatus={a.status}
                    role={role}
                  />
                  {canEditNotes && (
                    <button
                      onClick={() => setSoapAppt(a.appointment_id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-navy-50 px-2 py-1 text-xs font-semibold text-navy transition-colors hover:bg-navy hover:text-white"
                    >
                      <FileText className="h-3 w-3" /> Note
                    </button>
                  )}
                  {canDiagnose && (
                    <button
                      onClick={() => setDiagAppt(a.appointment_id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-brand/10 px-2 py-1 text-xs font-semibold text-brand transition-colors hover:bg-brand hover:text-white"
                    >
                      <Stethoscope className="h-3 w-3" /> Dx
                    </button>
                  )}
                  {canPrescribe && (
                    <button
                      onClick={() => setRxAppt(a.appointment_id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-2 py-1 text-xs font-semibold text-violet-700 transition-colors hover:bg-violet-600 hover:text-white"
                    >
                      <Pill className="h-3 w-3" /> Rx
                    </button>
                  )}
                  {canOrderLab && (
                    <button
                      onClick={() => setLabAppt(a.appointment_id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-500 hover:text-white"
                    >
                      <FlaskConical className="h-3 w-3" /> Lab
                    </button>
                  )}
                  {canOrderLab && (
                    <button
                      onClick={() => setImagingOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-500 hover:text-white"
                    >
                      <ScanLine className="h-3 w-3" /> Imaging
                    </button>
                  )}
                </div>
              </div>
            ))}
          </Section>

          {/* Diagnoses */}
          {canSeeClinical && (
            <Section title="Diagnoses" icon={Stethoscope}>
              {data.diagnoses.length === 0 ? <Empty /> : data.diagnoses.map((d) => (
                <div key={d.diagnosis_id} className="flex items-center justify-between border-b border-slate-50 py-3 last:border-0">
                  <div>
                    <p className="text-sm font-semibold text-navy">{d.description ?? d.icd10_code}</p>
                    <p className="text-xs text-slate-400">ICD-10 {d.icd10_code}{d.notes ? ` · ${d.notes}` : ""}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${severityColor[d.severity] ?? "bg-slate-100 text-slate-500"}`}>
                    {d.severity}
                  </span>
                </div>
              ))}
            </Section>
          )}

          {/* Prescriptions */}
          {canSeeClinical && (
            <Section title="Prescriptions" icon={Pill}>
              {data.prescriptions.length === 0 ? <Empty /> : data.prescriptions.map((pr) => (
                <div key={pr.prescription_id} className="border-b border-slate-50 py-3 last:border-0">
                  <p className="mb-1 text-xs font-medium text-slate-400">{fmt(pr.issued_at)}</p>
                  <ul className="space-y-1">
                    {pr.items.map((it, idx) => (
                      <li key={idx} className="flex items-center gap-2 text-sm text-navy">
                        <span className="h-1.5 w-1.5 rounded-full bg-brand" />{it}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </Section>
          )}

          {/* Lab Investigations */}
          {canSeeLabs && (
            <Section title="Lab Investigations" icon={FlaskConical}>
              {data.labs.length === 0 ? <Empty /> : data.labs.map((l) => (
                <div key={l.investigation_id} className="flex items-center justify-between border-b border-slate-50 py-3 last:border-0">
                  <div>
                    <p className="text-sm font-semibold text-navy">{l.test_name}</p>
                    <p className="text-xs text-slate-400">{fmt(l.ordered_at)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {l.value != null ? (
                      <>
                        <span className="text-sm font-bold text-navy">{l.value}</span>
                        {l.flag && (
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${flagColor[l.flag] ?? "bg-slate-100 text-slate-500"}`}>
                            {l.flag}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="text-xs text-slate-400 italic">Pending</span>
                        {canEnterResult && (
                          <button
                            onClick={() => setLabResult(l)}
                            className="inline-flex items-center gap-1 rounded-lg bg-cyan-50 px-2 py-1 text-xs font-semibold text-cyan-700 transition-colors hover:bg-cyan-600 hover:text-white"
                          >
                            <Pencil className="h-3 w-3" /> Enter
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </Section>
          )}
        </div>
      )}

      {/* ── Vitals tab ─────────────────────────────────────────────────────── */}
      {activeTab === "vitals" && (
        <div>
          {vitalsLoading ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-64 animate-pulse rounded-2xl bg-slate-100" />
              ))}
            </div>
          ) : !vitals || vitals.length === 0 ? (
            <div className="card flex flex-col items-center justify-center gap-3 p-16 text-center text-slate-400">
              <Activity className="h-10 w-10 opacity-30" />
              <p className="text-sm">No vital signs recorded yet.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Heart Rate */}
              <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="card p-6">
                <div className="mb-4 flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-500">
                    <Activity className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-navy">Heart Rate</h3>
                    <p className="text-xs text-slate-400">bpm</p>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={vitalsChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
                    <Tooltip />
                    <Line type="monotone" dataKey="heart_rate" stroke="#ef4444" strokeWidth={2} dot={{ r: 3 }} name="Heart Rate (bpm)" connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </motion.div>

              {/* Blood Pressure */}
              <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="card p-6">
                <div className="mb-4 flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-500">
                    <TrendingUp className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-navy">Blood Pressure</h3>
                    <p className="text-xs text-slate-400">mmHg</p>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={vitalsChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="systolic_bp"  stroke="#ef4444" strokeWidth={2} dot={{ r: 3 }} name="Systolic"  connectNulls />
                    <Line type="monotone" dataKey="diastolic_bp" stroke="#3b82f6" strokeWidth={2} dot={{ r: 3 }} name="Diastolic" connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </motion.div>

              {/* Temperature */}
              <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="card p-6">
                <div className="mb-4 flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-50 text-orange-500">
                    <Sun className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-navy">Temperature</h3>
                    <p className="text-xs text-slate-400">°C</p>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={vitalsChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
                    <Tooltip />
                    <Line type="monotone" dataKey="temperature" stroke="#f97316" strokeWidth={2} dot={{ r: 3 }} name="Temp (°C)" connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </motion.div>

              {/* SpO₂ */}
              <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="card p-6">
                <div className="mb-4 flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-50 text-cyan-500">
                    <Droplet className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-navy">SpO₂</h3>
                    <p className="text-xs text-slate-400">%</p>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={vitalsChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} domain={[85, 100]} />
                    <Tooltip />
                    <Line type="monotone" dataKey="spo2" stroke="#06b6d4" strokeWidth={2} dot={{ r: 3 }} name="SpO₂ (%)" connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </motion.div>
            </div>
          )}
        </div>
      )}

      {/* ── Imaging tab ────────────────────────────────────────────────────── */}
      {activeTab === "imaging" && (
        <div>
          {/* Toolbar */}
          <div className="mb-4 flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
              {imagingStudies ? `${imagingStudies.length} stud${imagingStudies.length === 1 ? "y" : "ies"}` : "Studies"}
            </p>
            {canUploadImage && (
              <button onClick={() => setShowUpload(true)} className="btn-primary text-sm">
                <Upload className="h-4 w-4" /> Upload Study
              </button>
            )}
          </div>

          {imagingLoading ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-48 animate-pulse rounded-2xl bg-slate-100" />
              ))}
            </div>
          ) : !imagingStudies || imagingStudies.length === 0 ? (
            <div className="card flex flex-col items-center justify-center gap-3 p-16 text-center text-slate-400">
              <Scan className="h-10 w-10 opacity-30" />
              <p className="text-sm">No imaging studies found.</p>
              {canUploadImage && (
                <button onClick={() => setShowUpload(true)} className="btn-primary mt-2 text-sm">
                  <Upload className="h-4 w-4" /> Upload First Study
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {imagingStudies.map((study, i) => (
                <motion.button
                  key={study.study_id}
                  initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: i * 0.04 }}
                  onClick={() => { setSelectedStudyId(study.study_id); setBrightness(100); setContrast(100); }}
                  className="card overflow-hidden p-0 text-left transition-shadow hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-brand"
                >
                  <div className="relative h-36 bg-slate-900">
                    {study.thumbnail_b64 ? (
                      <img
                        src={study.thumbnail_b64}
                        alt={`${study.modality} — ${study.body_part}`}
                        className="h-full w-full object-cover opacity-90"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center">
                        <Scan className="h-10 w-10 text-slate-600" />
                      </div>
                    )}
                    <span className={cn(
                      "absolute left-2 top-2 rounded-md px-1.5 py-0.5 text-xs font-bold",
                      modalityBadge[study.modality] ?? "bg-slate-100 text-slate-700"
                    )}>
                      {study.modality}
                    </span>
                  </div>
                  <div className="p-3">
                    <p className="text-sm font-semibold text-navy">{study.body_part}</p>
                    <p className="truncate text-xs text-slate-400">{study.description ?? "—"}</p>
                    <p className="mt-1 text-xs text-slate-400">
                      {new Date(study.study_date).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })}
                    </p>
                  </div>
                </motion.button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── AI Summary tab ─────────────────────────────────────────────────── */}
      {activeTab === "ai-summary" && (
        <div>
          {aiSummaryLoading ? (
            <div className="space-y-4">
              <div className="h-24 animate-pulse rounded-2xl bg-slate-100" />
              <div className="h-48 animate-pulse rounded-2xl bg-slate-100" />
              <div className="h-48 animate-pulse rounded-2xl bg-slate-100" />
            </div>
          ) : !aiSummary ? (
            <div className="card flex flex-col items-center justify-center gap-3 p-16 text-center text-slate-400">
              <Brain className="h-10 w-10 opacity-30" />
              <p className="text-sm">AI summary unavailable.</p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Risk header card */}
              <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="card p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand to-brand-dark text-white shadow-soft">
                      <Brain className="h-7 w-7" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Clinical AI Summary</p>
                      <h2 className="text-xl font-extrabold text-navy">{aiSummary.patient_name}</h2>
                      <p className="text-sm text-slate-400">
                        {aiSummary.gender}, {aiSummary.age}y · MRN {aiSummary.mrn}
                        {aiSummary.blood_group ? ` · ${aiSummary.blood_group}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-1">Risk Score</p>
                      <div className="flex items-center gap-2">
                        <span className="text-3xl font-extrabold text-navy">{aiSummary.risk_score}</span>
                        <span className={cn("rounded-full px-3 py-1 text-sm font-semibold", riskColor[aiSummary.risk_level] ?? "bg-slate-100 text-slate-600")}>
                          {aiSummary.risk_level}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => refetchAI()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Regenerate
                    </button>
                  </div>
                </div>
              </motion.div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Summary */}
                <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="card p-6">
                  <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Clinical Summary</p>
                  <p className="text-sm leading-relaxed text-slate-700">{aiSummary.summary}</p>
                  {aiSummary.vitals_summary && (
                    <div className="mt-4 rounded-xl bg-slate-50 p-3">
                      <p className="mb-1 text-xs font-semibold text-slate-400">Vitals Snapshot</p>
                      <p className="text-sm text-slate-600">{aiSummary.vitals_summary}</p>
                    </div>
                  )}
                </motion.div>

                {/* Diagnoses */}
                <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }} className="card p-6">
                  <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Active Diagnoses</p>
                  {!aiSummary.diagnoses || aiSummary.diagnoses.length === 0 ? (
                    <p className="text-sm text-slate-300 italic">No active diagnoses listed.</p>
                  ) : (
                    <ul className="space-y-2">
                      {aiSummary.diagnoses.map((dx, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                          {dx}
                        </li>
                      ))}
                    </ul>
                  )}
                </motion.div>

                {/* Lab summary */}
                {aiSummary.lab_summary && aiSummary.lab_summary.length > 0 && (
                  <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.11 }} className="card p-6">
                    <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Recent Labs</p>
                    <ul className="space-y-2">
                      {aiSummary.lab_summary.map((lab, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                          {lab}
                        </li>
                      ))}
                    </ul>
                  </motion.div>
                )}

                {/* Recommendations */}
                {aiSummary.recommendations && aiSummary.recommendations.length > 0 && (
                  <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.14 }} className="card p-6">
                    <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Recommendations</p>
                    <ol className="space-y-2.5">
                      {aiSummary.recommendations.map((rec, i) => (
                        <li key={i} className="flex items-start gap-3 text-sm text-slate-700">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-bold text-brand">
                            {i + 1}
                          </span>
                          {rec}
                        </li>
                      ))}
                    </ol>
                  </motion.div>
                )}
              </div>

              <p className="text-center text-xs text-slate-300">
                Last updated: {new Date(aiSummary.last_updated).toLocaleString()}
              </p>
            </div>
          )}
        </div>
      )}

      {/* ── Existing modals ────────────────────────────────────────────────── */}
      <BookAppointmentForm
        open={booking}
        onClose={() => setBooking(false)}
        presetPatientId={id}
      />
      {soapAppt && (
        <SoapEditor
          open={!!soapAppt}
          onClose={() => setSoapAppt(null)}
          appointmentId={soapAppt}
        />
      )}
      {diagAppt && (
        <AddDiagnosisForm
          open={!!diagAppt}
          onClose={() => setDiagAppt(null)}
          appointmentId={diagAppt}
          patientId={id!}
        />
      )}
      {rxAppt && (
        <AddPrescriptionForm
          open={!!rxAppt}
          onClose={() => setRxAppt(null)}
          appointmentId={rxAppt}
          patientId={id!}
        />
      )}
      {labAppt && (
        <OrderLabForm
          open={!!labAppt}
          onClose={() => setLabAppt(null)}
          appointmentId={labAppt}
          patientId={id!}
        />
      )}
      <OrderImagingForm
        open={imagingOpen}
        onClose={() => setImagingOpen(false)}
        patientId={id!}
      />

      {/* ── Patient edit modal ──────────────────────────────────────────── */}
      <EditPatientModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        patient={p}
        emergencyContact={data.emergency_contact}
        insuranceNumber={data.insurance_number}
        onSaved={() => qc.invalidateQueries({ queryKey: ["patient-detail", id] })}
      />
      {labResult && (
        <EnterLabResultForm
          open={!!labResult}
          onClose={() => setLabResult(null)}
          investigationId={labResult.investigation_id}
          testName={labResult.test_name}
          unit={labResult.unit ?? null}
          refLow={labResult.ref_low ?? null}
          refHigh={labResult.ref_high ?? null}
          patientId={id!}
        />
      )}

      {/* ── Imaging viewer modal ────────────────────────────────────────────── */}
      {selectedStudyId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setSelectedStudyId(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
            className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-gray-950 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Viewer header */}
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
              <div className="flex items-center gap-3">
                {studyDetail && (
                  <>
                    <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", modalityBadge[studyDetail.modality] ?? "bg-slate-700 text-slate-200")}>
                      {studyDetail.modality}
                    </span>
                    <span className="text-sm font-semibold text-white">{studyDetail.body_part}</span>
                    {studyDetail.description && (
                      <span className="text-xs text-slate-400">{studyDetail.description}</span>
                    )}
                    <span className="text-xs text-slate-500">
                      {new Date(studyDetail.study_date).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })}
                    </span>
                  </>
                )}
              </div>
              <button
                onClick={() => setSelectedStudyId(null)}
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Image area */}
            <div className="flex flex-1 items-center justify-center overflow-hidden bg-black p-4">
              {studyDetailLoading ? (
                <div className="flex flex-col items-center gap-3 text-slate-500">
                  <div className="h-10 w-10 animate-spin rounded-full border-2 border-slate-600 border-t-brand" />
                  <p className="text-sm">Loading study…</p>
                </div>
              ) : studyDetail?.image_b64 ? (
                <img
                  src={studyDetail.image_b64}
                  alt={`${studyDetail.modality} ${studyDetail.body_part}`}
                  className="max-h-[55vh] max-w-full rounded object-contain"
                  style={{ filter: `brightness(${brightness}%) contrast(${contrast}%)` }}
                />
              ) : (
                <div className="flex flex-col items-center gap-3 text-slate-500">
                  <Scan className="h-12 w-12 opacity-30" />
                  <p className="text-sm">Image not available</p>
                </div>
              )}
            </div>

            {/* Controls */}
            <div className="border-t border-white/10 px-6 py-4">
              <div className="flex flex-wrap items-center gap-6">
                <div className="flex items-center gap-3">
                  <Sun className="h-4 w-4 text-slate-400" />
                  <span className="w-20 text-xs text-slate-400">Brightness</span>
                  <input
                    type="range" min={20} max={300} value={brightness}
                    onChange={(e) => setBrightness(Number(e.target.value))}
                    className="w-32 accent-brand"
                  />
                  <span className="w-10 text-right text-xs text-slate-400">{brightness}%</span>
                </div>
                <div className="flex items-center gap-3">
                  <Contrast className="h-4 w-4 text-slate-400" />
                  <span className="w-20 text-xs text-slate-400">Contrast</span>
                  <input
                    type="range" min={20} max={300} value={contrast}
                    onChange={(e) => setContrast(Number(e.target.value))}
                    className="w-32 accent-brand"
                  />
                  <span className="w-10 text-right text-xs text-slate-400">{contrast}%</span>
                </div>
                <button
                  onClick={() => { setBrightness(100); setContrast(100); }}
                  className="rounded-lg border border-white/10 px-3 py-1 text-xs font-medium text-slate-400 transition-colors hover:border-white/20 hover:text-white"
                >
                  Reset
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* ── Imaging upload modal ────────────────────────────────────────────── */}
      {showUpload && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setShowUpload(false)}
        >
          <motion.div
            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <Upload className="h-5 w-5 text-brand" />
                <h3 className="font-bold text-navy">Upload Imaging Study</h3>
              </div>
              <button onClick={() => setShowUpload(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleUploadSubmit} className="space-y-4 p-6">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-600">Modality</label>
                <select
                  value={uploadForm.modality}
                  onChange={(e) => setUploadForm(f => ({ ...f, modality: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-navy focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                  required
                >
                  <option value="XR">XR — X-Ray</option>
                  <option value="CT">CT — CT Scan</option>
                  <option value="MRI">MRI — MRI</option>
                  <option value="US">US — Ultrasound</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-600">Body Part</label>
                <input
                  type="text"
                  value={uploadForm.body_part}
                  onChange={(e) => setUploadForm(f => ({ ...f, body_part: e.target.value }))}
                  placeholder="e.g. Chest, Knee, Brain"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-navy placeholder-slate-300 focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                  required
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-600">Description</label>
                <input
                  type="text"
                  value={uploadForm.description}
                  onChange={(e) => setUploadForm(f => ({ ...f, description: e.target.value }))}
                  placeholder="Brief clinical notes (optional)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-navy placeholder-slate-300 focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-600">Image File</label>
                <div
                  className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 p-6 transition-colors hover:border-brand hover:bg-brand/5"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="h-6 w-6 text-slate-400" />
                  <p className="text-sm font-medium text-slate-500">
                    {uploadFile ? uploadFile.name : "Click to select file"}
                  </p>
                  <p className="text-xs text-slate-300">PNG, JPG, DCM</p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.dcm"
                  className="hidden"
                  onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowUpload(false)} className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!uploadFile || uploadMutation.isPending}
                  className="flex-1 rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
                >
                  {uploadMutation.isPending ? "Uploading…" : "Upload"}
                </button>
              </div>
              {uploadMutation.isError && (
                <p className="text-center text-xs text-red-500">Upload failed. Please try again.</p>
              )}
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}

// ── Shared sub-components ──────────────────────────────────────────────────

function Section({ title, icon: Icon, children }: {
  title: string; icon: typeof CalendarDays; children: React.ReactNode;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="card p-6">
      <div className="mb-3 flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-50 text-navy">
          <Icon className="h-4 w-4" />
        </div>
        <h2 className="font-bold text-navy">{title}</h2>
      </div>
      <div className="max-h-80 overflow-y-auto pr-1">{children}</div>
    </motion.div>
  );
}

function Empty() {
  return <p className="py-6 text-center text-sm text-slate-300">No records yet.</p>;
}

// ── Edit patient modal ────────────────────────────────────────────────────────

const BLOOD_GROUP_OPTIONS = [
  { value: "A+",  label: "A+"  }, { value: "A-",  label: "A-"  },
  { value: "B+",  label: "B+"  }, { value: "B-",  label: "B-"  },
  { value: "O+",  label: "O+"  }, { value: "O-",  label: "O-"  },
  { value: "AB+", label: "AB+" }, { value: "AB-", label: "AB-" },
];

function EditPatientModal({
  open, onClose, patient, emergencyContact, insuranceNumber, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  patient: { patient_id: string; first_name: string; last_name: string; phone: string | null; blood_group: string | null };
  emergencyContact: string | null;
  insuranceNumber: string | null;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    first_name:        patient.first_name,
    last_name:         patient.last_name,
    phone:             patient.phone ?? "",
    blood_group:       patient.blood_group ?? "",
    emergency_contact: emergencyContact ?? "",
    insurance_number:  insuranceNumber ?? "",
  });
  const { toast } = useToast();

  // Keep form in sync when patient prop changes
  useState(() => {
    setForm({
      first_name:        patient.first_name,
      last_name:         patient.last_name,
      phone:             patient.phone ?? "",
      blood_group:       patient.blood_group ?? "",
      emergency_contact: emergencyContact ?? "",
      insurance_number:  insuranceNumber ?? "",
    });
  });

  const mutation = useMutation({
    mutationFn: () => api.put(`/patients/${patient.patient_id}`, {
      first_name:        form.first_name  || null,
      last_name:         form.last_name   || null,
      phone:             form.phone       || null,
      blood_group:       form.blood_group || null,
      emergency_contact: form.emergency_contact || null,
      insurance_number:  form.insurance_number  || null,
    }),
    onSuccess: () => {
      toast("Patient record updated", "success");
      onSaved();
      onClose();
    },
    onError: (e: any) => toast(e.response?.data?.detail ?? "Update failed", "error"),
  });

  const F = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</span>
      {children}
    </label>
  );

  return (
    <Modal open={open} onClose={onClose} title="Edit Patient" subtitle="Update demographics and contact details" icon={Pencil}>
      <form onSubmit={e => { e.preventDefault(); mutation.mutate(); }} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <F label="First Name">
            <input className="input" value={form.first_name}
              onChange={e => setForm(p => ({ ...p, first_name: e.target.value }))} />
          </F>
          <F label="Last Name">
            <input className="input" value={form.last_name}
              onChange={e => setForm(p => ({ ...p, last_name: e.target.value }))} />
          </F>
        </div>
        <F label="Phone">
          <input className="input" value={form.phone}
            placeholder="+1-555-0000"
            onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} />
        </F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Blood Group">
            <Select
              value={form.blood_group}
              onChange={v => setForm(p => ({ ...p, blood_group: v }))}
              options={BLOOD_GROUP_OPTIONS}
              placeholder="Select…"
              clearable
            />
          </F>
          <F label="Emergency Contact">
            <input className="input" value={form.emergency_contact}
              placeholder="+1-555-0000"
              onChange={e => setForm(p => ({ ...p, emergency_contact: e.target.value }))} />
          </F>
        </div>
        <F label="Insurance Number">
          <input className="input" value={form.insurance_number}
            placeholder="INS-12345"
            onChange={e => setForm(p => ({ ...p, insurance_number: e.target.value }))} />
        </F>
        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="submit" disabled={mutation.isPending} className="btn-primary disabled:opacity-50">
            {mutation.isPending ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
