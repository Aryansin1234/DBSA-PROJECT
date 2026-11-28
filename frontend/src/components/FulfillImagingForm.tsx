/**
 * FulfillImagingForm — Lab tech uploads the actual scan for a PENDING order.
 */
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ScanLine, Upload, Loader2 } from "lucide-react";
import { AxiosError } from "axios";
import { api } from "../lib/api";
import { useToast } from "./Toast";
import Modal from "./Modal";
import { useAuthStore } from "../store/auth";

interface PendingStudy {
  study_id: string;
  patient_name: string;
  mrn: string;
  modality: string;
  body_part: string;
  clinical_indication: string | null;
  ordered_by_name: string | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  study: PendingStudy;
  onSuccess: () => void;
}

export default function FulfillImagingForm({ open, onClose, study, onSuccess }: Props) {
  const [file,    setFile]    = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileRef               = useRef<HTMLInputElement>(null);
  const user                  = useAuthStore(s => s.user);
  const { toast }             = useToast();
  const qc                    = useQueryClient();

  const handleFile = (f: File) => {
    setFile(f);
    const reader = new FileReader();
    reader.onload = e => setPreview(e.target?.result as string);
    reader.readAsDataURL(f);
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      form.append("professional_id", user?.id ?? "");
      form.append("file", file!);
      return api.post(`/imaging/study/${study.study_id}/fulfill`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
    },
    onSuccess: () => {
      toast("Scan uploaded — study completed", "success");
      qc.invalidateQueries({ queryKey: ["imaging-pending"] });
      setFile(null); setPreview(null);
      onSuccess(); onClose();
    },
    onError: (e: AxiosError<{ detail?: string }>) =>
      toast(e.response?.data?.detail ?? "Upload failed", "error"),
  });

  return (
    <Modal open={open} onClose={onClose}
      title="Upload Scan"
      subtitle={`${study.modality} · ${study.body_part} — ${study.patient_name}`}
      icon={ScanLine}
    >
      <div className="space-y-4">
        {/* Order summary */}
        <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-500">Patient</span>
            <span className="font-semibold text-navy">{study.patient_name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">MRN</span>
            <span className="font-mono text-xs text-slate-600">{study.mrn}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Study</span>
            <span className="font-semibold text-navy">{study.modality} — {study.body_part}</span>
          </div>
          {study.ordered_by_name && (
            <div className="flex justify-between">
              <span className="text-slate-500">Ordered by</span>
              <span className="text-slate-600">Dr. {study.ordered_by_name}</span>
            </div>
          )}
          {study.clinical_indication && (
            <div className="border-t border-slate-200 pt-2 text-xs text-slate-500">
              <span className="font-semibold">Indication: </span>{study.clinical_indication}
            </div>
          )}
        </div>

        {/* File upload */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400">
            Scan File <span className="text-red-400">*</span>
          </label>
          <input
            ref={fileRef}
            type="file"
            accept=".dcm,.png,.jpg,.jpeg,.tiff"
            className="hidden"
            onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])}
          />
          {preview ? (
            <div className="relative">
              <img
                src={preview}
                alt="Preview"
                className="w-full max-h-48 rounded-xl object-contain border border-slate-200 bg-black"
              />
              <button
                type="button"
                onClick={() => { setFile(null); setPreview(null); }}
                className="absolute right-2 top-2 rounded-lg bg-white/90 px-2 py-1 text-xs font-semibold text-slate-600 shadow hover:bg-white"
              >
                Change
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 py-8 text-slate-400 transition-colors hover:border-brand hover:text-brand hover:bg-brand/5"
            >
              <Upload className="h-8 w-8" />
              <span className="text-sm font-medium">Click to upload DICOM, PNG, JPEG</span>
              <span className="text-xs">.dcm · .png · .jpg · .jpeg · .tiff</span>
            </button>
          )}
        </div>

        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button
            type="button"
            disabled={!file || mutation.isPending}
            onClick={() => mutation.mutate()}
            className="btn-primary disabled:opacity-50"
          >
            {mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Upload & Complete
          </button>
        </div>
      </div>
    </Modal>
  );
}
