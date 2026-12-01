"use client";

import * as React from "react";
import { Camera, Upload, Trash2, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

export interface PatientPhotoUploaderProps {
  patientId?: string;
  patientName?: string;
  initialPhotoR2Key?: string | null;
  initialPhotoUrl?: string | null;
  onChange: (photoR2Key: string | null, previewUrl: string | null) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Patient profile photograph uploader backed by Cloudflare R2 (/api/patients/photo).
 * Supports drag-and-drop, file picker, and mobile camera capture.
 */
export function PatientPhotoUploader({
  patientId,
  patientName,
  initialPhotoR2Key,
  initialPhotoUrl,
  onChange,
  disabled = false,
  className,
}: PatientPhotoUploaderProps) {
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(
    initialPhotoUrl ||
      (initialPhotoR2Key?.startsWith("data:image/") ? initialPhotoR2Key : null)
  );
  const [photoKey, setPhotoKey] = React.useState<string | null>(
    initialPhotoR2Key || null
  );
  const [isUploading, setIsUploading] = React.useState(false);
  const [uploadSuccess, setUploadSuccess] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [isDragOver, setIsDragOver] = React.useState(false);

  const initialLetter = (patientName?.trim().charAt(0) || "P").toUpperCase();

  const handleFile = async (file: File) => {
    setError(null);
    setUploadSuccess(false);

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Please select a JPG, PNG, or WebP image.");
      return;
    }

    if (file.size > MAX_BYTES) {
      setError("Photo must be smaller than 5 MB.");
      return;
    }

    // Optimistic local preview while uploading to Cloudflare R2
    const localPreview = URL.createObjectURL(file);
    setPreviewUrl(localPreview);
    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);
      if (patientId) {
        formData.append("patientId", patientId);
      }

      const res = await fetch("/api/patients/photo", {
        method: "POST",
        body: formData,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.photoR2Key) {
        throw new Error(data?.error || "Failed to upload photo to Cloudflare R2.");
      }

      setPhotoKey(data.photoR2Key);
      setPreviewUrl(data.photoUrl || localPreview);
      setUploadSuccess(true);
      onChange(data.photoR2Key, data.photoUrl || localPreview);
    } catch (err: unknown) {
      setPreviewUrl(initialPhotoUrl || null);
      setPhotoKey(initialPhotoR2Key || null);
      setError(err instanceof Error ? err.message : "Upload failed. Please try again.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFile(file);
    }
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (disabled || isUploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFile(file);
    }
  };

  const handleRemove = async () => {
    setPreviewUrl(null);
    setPhotoKey(null);
    setUploadSuccess(false);
    setError(null);
    onChange(null, null);

    if (patientId) {
      try {
        await fetch(`/api/patients/${encodeURIComponent(patientId)}/photo`, {
          method: "DELETE",
        });
      } catch {
        // Non-blocking cleanup
      }
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled && !isUploading) setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={cn(
        "rounded-xl border border-dashed p-3.5 sm:p-4 transition-colors",
        isDragOver
          ? "border-[#DE4F3C] bg-[#DE4F3C]/5"
          : "border-[#EAE3D9] bg-[#FAF5EE]/50",
        className
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        {/* Avatar / Preview Frame */}
        <div className="relative h-20 w-20 shrink-0 rounded-2xl overflow-hidden border border-[#EAE3D9] bg-white shadow-2xs flex items-center justify-center">
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt={patientName ? `${patientName} photo` : "Patient photo preview"}
              className="h-full w-full object-cover"
              onError={() => setPreviewUrl(null)}
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-[#DE4F3C]">
              <span className="font-serif text-2xl font-bold leading-none">
                {initialLetter}
              </span>
              <Camera className="h-3.5 w-3.5 text-[#7A746F] mt-1" />
            </div>
          )}

          {isUploading && (
            <div className="absolute inset-0 bg-white/80 flex items-center justify-center">
              <Loader2 className="h-5 w-5 text-[#DE4F3C] animate-spin" />
            </div>
          )}
        </div>

        {/* Upload Controls & Info */}
        <div className="flex-1 min-w-0 space-y-2">
          <div>
            <p className="text-xs font-semibold text-[#201C1A]">
              Patient Photograph{" "}
              <span className="text-[11px] font-normal text-[#7A746F]">
                (Optional • Stored in Cloudflare R2)
              </span>
            </p>
            <p className="text-[11px] text-[#7A746F] mt-0.5">
              Upload or capture a clear portrait (JPG, PNG, or WebP, max 5 MB).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleInputChange}
              disabled={disabled || isUploading}
              className="hidden"
              aria-label="Upload patient photograph"
            />

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="h-8 gap-1.5 text-xs bg-white"
            >
              {isUploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#DE4F3C]" />
              ) : (
                <Upload className="h-3.5 w-3.5 text-[#DE4F3C]" />
              )}
              <span>
                {isUploading
                  ? "Uploading to R2..."
                  : previewUrl
                  ? "Change Photo"
                  : "Upload Photo"}
              </span>
            </Button>

            {(previewUrl || photoKey) && !isUploading && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={handleRemove}
                className="h-8 gap-1 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Remove</span>
              </Button>
            )}

            {uploadSuccess && !isUploading && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Uploaded</span>
              </span>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-1.5 text-[11px] text-red-600 font-medium"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
