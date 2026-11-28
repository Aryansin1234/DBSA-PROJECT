/**
 * OrderImagingForm — Doctor orders an imaging study for a patient.
 * Creates a PENDING DicomStudy; lab tech fulfils it later.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ScanLine, Loader2 } from "lucide-react";
import { AxiosError } from "axios";
import { api } from "../lib/api";
import { useToast } from "./Toast";
import Modal from "./Modal";
import Select from "./ui/Select";

interface Props {
  open: boolean;
  onClose: () => void;
  patientId: string;
  appointmentId?: string;
}

const MODALITIES = [
  { value: "XR",  label: "XR",  sublabel: "X-Ray / Radiograph"      },
  { value: "CT",  label: "CT",  sublabel: "Computed Tomography"      },
  { value: "MRI", label: "MRI", sublabel: "Magnetic Resonance"       },
  { value: "US",  label: "US",  sublabel: "Ultrasound"               },
  { value: "NM",  label: "NM",  sublabel: "Nuclear Medicine"         },
  { value: "PET", label: "PET", sublabel: "Positron Emission Tomography" },
];

const BODY_PARTS = [
  { value: "chest",    label: "Chest"    },
  { value: "abdomen",  label: "Abdomen"  },
  { value: "pelvis",   label: "Pelvis"   },
  { value: "head",     label: "Head / Brain" },
  { value: "spine",    label: "Spine"    },
  { value: "knee",     label: "Knee"     },
  { value: "shoulder", label: "Shoulder" },
  { value: "hand",     label: "Hand / Wrist" },
  { value: "ankle",    label: "Ankle / Foot" },
  { value: "neck",     label: "Neck"     },
];

export default function OrderImagingForm({ open, onClose, patientId, appointmentId }: Props) {
  const [modality,   setModality]   = useState("XR");
  const [bodyPart,   setBodyPart]   = useState("");
  const [indication, setIndication] = useState("");
  const { toast } = useToast();
  const qc        = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => api.post("/imaging/order", {
      patient_id:          patientId,
      modality,
      body_part:           bodyPart,
      clinical_indication: indication.trim() || null,
      appointment_id:      appointmentId ?? null,
    }),
    onSuccess: () => {
      toast("Imaging order placed — lab queue updated", "success");
      qc.invalidateQueries({ queryKey: ["imaging", patientId] });
      onClose();
      setModality("XR"); setBodyPart(""); setIndication("");
    },
    onError: (e: AxiosError<{ detail?: string }>) =>
      toast(e.response?.data?.detail ?? "Failed to place order", "error"),
  });

  return (
    <Modal open={open} onClose={onClose}
      title="Order Imaging Study"
      subtitle="Creates a pending order visible in the lab/radiology queue"
      icon={ScanLine}
    >
      <form onSubmit={e => { e.preventDefault(); mutation.mutate(); }} className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400">
            Modality <span className="text-red-400">*</span>
          </label>
          <Select value={modality} onChange={setModality} options={MODALITIES} required />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400">
            Body Part <span className="text-red-400">*</span>
          </label>
          <Select
            value={bodyPart} onChange={setBodyPart}
            options={BODY_PARTS} placeholder="Select body part…" required
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400">
            Clinical Indication
          </label>
          <textarea
            className="input min-h-[72px] resize-none text-sm leading-relaxed"
            placeholder="Reason for imaging, relevant clinical history…"
            value={indication}
            onChange={e => setIndication(e.target.value)}
          />
        </div>

        {modality && bodyPart && (
          <div className="flex items-center gap-2 rounded-xl bg-blue-50 px-3.5 py-2.5 text-xs text-blue-700">
            <ScanLine className="h-3.5 w-3.5 shrink-0" />
            <span>{modality} · {bodyPart} — will appear in lab queue as PENDING</span>
          </div>
        )}

        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="submit" disabled={mutation.isPending || !modality || !bodyPart}
            className="btn-primary disabled:opacity-50">
            {mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
            Place Order
          </button>
        </div>
      </form>
    </Modal>
  );
}
