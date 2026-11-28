import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import {
  Users, UserPlus, Stethoscope, HeartPulse, FlaskConical,
  ClipboardList, ShieldCheck, Building2, Search,
} from "lucide-react";
import { api } from "../lib/api";
import PageHeader from "../components/PageHeader";
import { useToast } from "../components/Toast";
import Modal from "../components/Modal";
import Select from "../components/ui/Select";
import { cn } from "../lib/cn";

interface Staff {
  professional_id: string;
  first_name: string;
  last_name: string;
  role: string;
  department: string | null;
}

interface Department {
  department_id: string;
  name: string;
}

type RoleFilter = "ALL" | "DOCTOR" | "NURSE" | "LAB_TECHNICIAN" | "RECEPTIONIST" | "ADMIN";

const ROLE_META: Record<string, { label: string; color: string; icon: typeof Stethoscope }> = {
  DOCTOR:          { label: "Doctor",         color: "bg-emerald-50 text-emerald-700", icon: Stethoscope  },
  NURSE:           { label: "Nurse",           color: "bg-rose-50 text-rose-700",      icon: HeartPulse   },
  LAB_TECHNICIAN:  { label: "Lab Technician",  color: "bg-cyan-50 text-cyan-700",      icon: FlaskConical },
  RECEPTIONIST:    { label: "Receptionist",    color: "bg-amber-50 text-amber-700",    icon: ClipboardList},
  ADMIN:           { label: "Administrator",   color: "bg-violet-50 text-violet-700",  icon: ShieldCheck  },
};

const ROLE_OPTIONS = [
  { value: "DOCTOR",         label: "Doctor"         },
  { value: "NURSE",          label: "Nurse"           },
  { value: "LAB_TECHNICIAN", label: "Lab Technician"  },
  { value: "RECEPTIONIST",   label: "Receptionist"    },
  { value: "ADMIN",          label: "Administrator"   },
];

const GENDER_OPTIONS = [
  { value: "MALE",   label: "Male"   },
  { value: "FEMALE", label: "Female" },
  { value: "OTHER",  label: "Other"  },
];

// Defined at module level — avoids remount on every parent render.
function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400">
        {label} {required && <span className="text-red-400">*</span>}
      </span>
      {children}
    </label>
  );
}

function AddStaffModal({ open, onClose, departments }: { open: boolean; onClose: () => void; departments: Department[] }) {
  const [form, setForm] = useState({
    first_name: "", last_name: "", email: "", password: "",
    role: "DOCTOR", gender: "MALE", phone: "", department_name: "", license_number: "",
  });
  const { toast } = useToast();
  const qc = useQueryClient();

  const deptOptions = departments.map(d => ({ value: d.name, label: d.name }));

  const mutation = useMutation({
    mutationFn: () => api.post("/professionals", {
      ...form,
      phone:           form.phone || null,
      department_name: form.department_name || null,
      license_number:  form.license_number || null,
    }),
    onSuccess: () => {
      toast("Staff member created", "success");
      qc.invalidateQueries({ queryKey: ["staff"] });
      onClose();
      setForm({ first_name: "", last_name: "", email: "", password: "", role: "DOCTOR", gender: "MALE", phone: "", department_name: "", license_number: "" });
    },
    onError: (e: any) => toast(e.response?.data?.detail ?? "Failed to create staff", "error"),
  });

  return (
    <Modal open={open} onClose={onClose} title="Add Staff Member" subtitle="Create a new doctor, nurse or technician account" icon={UserPlus}>
      <form onSubmit={e => { e.preventDefault(); mutation.mutate(); }} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First Name" required>
            <input className="input" required value={form.first_name} onChange={e => setForm(p => ({ ...p, first_name: e.target.value }))} />
          </Field>
          <Field label="Last Name" required>
            <input className="input" required value={form.last_name} onChange={e => setForm(p => ({ ...p, last_name: e.target.value }))} />
          </Field>
        </div>

        <Field label="Email" required>
          <input className="input" type="email" required value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} />
        </Field>

        <Field label="Password" required>
          <input className="input" type="password" required minLength={6} value={form.password} onChange={e => setForm(p => ({ ...p, password: e.target.value }))} placeholder="Minimum 6 characters" />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Role" required>
            <Select value={form.role} onChange={v => setForm(p => ({ ...p, role: v }))} options={ROLE_OPTIONS} required />
          </Field>
          <Field label="Gender">
            <Select value={form.gender} onChange={v => setForm(p => ({ ...p, gender: v }))} options={GENDER_OPTIONS} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Department">
            <Select
              value={form.department_name}
              onChange={v => setForm(p => ({ ...p, department_name: v }))}
              options={deptOptions}
              placeholder="Select department…"
              clearable
            />
          </Field>
          <Field label="Phone">
            <input className="input" value={form.phone} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} placeholder="+1-555-0000" />
          </Field>
        </div>

        {(form.role === "DOCTOR" || form.role === "NURSE") && (
          <Field label="License Number">
            <input className="input" value={form.license_number} onChange={e => setForm(p => ({ ...p, license_number: e.target.value }))} placeholder="e.g. MED-12345" />
          </Field>
        )}

        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="submit" disabled={mutation.isPending} className="btn-primary disabled:opacity-50">
            {mutation.isPending ? "Creating…" : "Create Staff Member"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function StaffManagementPage() {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL");
  const [search,     setSearch]     = useState("");
  const [addOpen,    setAddOpen]    = useState(false);

  const { data: staff = [], isLoading } = useQuery<Staff[]>({
    queryKey: ["staff"],
    queryFn:  async () => (await api.get("/professionals")).data,
  });

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ["departments"],
    queryFn:  async () => (await api.get("/professionals/departments")).data,
  });

  const roleCounts = staff.reduce((acc, s) => {
    acc[s.role] = (acc[s.role] ?? 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const filtered = staff.filter(s => {
    if (roleFilter !== "ALL" && s.role !== roleFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return `${s.first_name} ${s.last_name}`.toLowerCase().includes(q) ||
      (s.department ?? "").toLowerCase().includes(q);
  });

  const ROLE_FILTERS: RoleFilter[] = ["ALL", "DOCTOR", "NURSE", "LAB_TECHNICIAN", "RECEPTIONIST", "ADMIN"];

  return (
    <div>
      <PageHeader
        title="Staff Management"
        subtitle="Manage doctors, nurses, lab technicians and administrative staff"
        icon={Users}
        action={
          <button onClick={() => setAddOpen(true)} className="btn-primary">
            <UserPlus className="h-4 w-4" /> Add Staff
          </button>
        }
      />

      {/* Role summary cards */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {(["DOCTOR","NURSE","LAB_TECHNICIAN","RECEPTIONIST","ADMIN"] as RoleFilter[]).map(r => {
          const meta = ROLE_META[r];
          const Icon = meta.icon;
          return (
            <motion.button
              key={r}
              initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
              onClick={() => setRoleFilter(roleFilter === r ? "ALL" : r)}
              className={cn(
                "card flex flex-col items-start p-4 text-left transition-all",
                roleFilter === r && "ring-2 ring-brand",
              )}
            >
              <Icon className="mb-2 h-5 w-5 text-slate-400" />
              <p className="text-2xl font-extrabold text-navy">{roleCounts[r] ?? 0}</p>
              <p className="mt-0.5 text-xs font-medium text-slate-500">{meta.label}s</p>
            </motion.button>
          );
        })}
      </div>

      {/* Search + role filter */}
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative max-w-sm flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-10" placeholder="Search by name or department…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {ROLE_FILTERS.map(r => (
            <button
              key={r}
              onClick={() => setRoleFilter(r)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                roleFilter === r
                  ? "border-navy bg-navy text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300",
              )}
            >
              {r === "ALL" ? "All roles" : ROLE_META[r]?.label ?? r}
            </button>
          ))}
        </div>
      </div>

      {/* Staff table */}
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="card overflow-hidden">
        {isLoading ? (
          <div className="space-y-3 p-6">
            {[...Array(5)].map((_, i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-400">
                <th className="px-6 py-4">Staff Member</th>
                <th className="px-6 py-4">Role</th>
                <th className="px-6 py-4">Department</th>
              </tr>
            </thead>
            <tbody>
              <AnimatePresence>
                {filtered.map((s, i) => {
                  const meta = ROLE_META[s.role];
                  const Icon = meta?.icon ?? Users;
                  const initials = (s.first_name[0] ?? "").toUpperCase() + (s.last_name[0] ?? "").toUpperCase();
                  return (
                    <motion.tr
                      key={s.professional_id}
                      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                      transition={{ delay: i * 0.02 }}
                      className="border-b border-slate-50 transition-colors hover:bg-slate-50"
                    >
                      <td className="px-6 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-navy to-navy-700 text-sm font-bold text-white">
                            {initials}
                          </div>
                          <div>
                            <p className="font-semibold text-navy">
                              {s.role === "DOCTOR" ? "Dr. " : ""}{s.first_name} {s.last_name}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-3.5">
                        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", meta?.color)}>
                          <Icon className="h-3 w-3" />
                          {meta?.label ?? s.role}
                        </span>
                      </td>
                      <td className="px-6 py-3.5">
                        {s.department ? (
                          <span className="flex items-center gap-1.5 text-sm text-slate-600">
                            <Building2 className="h-3.5 w-3.5 text-slate-400" />
                            {s.department}
                          </span>
                        ) : (
                          <span className="text-sm text-slate-400">—</span>
                        )}
                      </td>
                    </motion.tr>
                  );
                })}
              </AnimatePresence>
              {filtered.length === 0 && !isLoading && (
                <tr>
                  <td colSpan={3} className="px-6 py-16 text-center text-slate-400">
                    <Users className="mx-auto mb-3 h-10 w-10 opacity-30" />
                    <p className="font-medium">No staff found.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </motion.div>

      <AddStaffModal open={addOpen} onClose={() => setAddOpen(false)} departments={departments} />
    </div>
  );
}
