import crypto from "crypto";

export const MAX_PATIENT_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_PATIENT_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedPatientPhotoMimeType =
  (typeof ALLOWED_PATIENT_PHOTO_MIME_TYPES)[number];

const MIME_TO_EXT: Record<AllowedPatientPhotoMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Inspects file magic bytes to verify the buffer is a genuine JPEG, PNG, or WebP image.
 */
export function detectImageMimeFromBytes(
  buffer: Buffer | Uint8Array
): AllowedPatientPhotoMimeType | null {
  if (!buffer || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export interface PhotoValidationResult {
  valid: boolean;
  error?: string;
  mimeType?: AllowedPatientPhotoMimeType;
  extension?: string;
}

/**
 * Validates size, declared MIME type, and actual magic bytes of an uploaded patient photograph.
 */
export function validatePatientPhotoBuffer(
  buffer: Buffer,
  declaredMimeType?: string
): PhotoValidationResult {
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: "Uploaded image file is empty." };
  }

  if (buffer.length > MAX_PATIENT_PHOTO_BYTES) {
    return {
      valid: false,
      error: "Image exceeds the maximum allowed size of 5 MB.",
    };
  }

  const detectedMime = detectImageMimeFromBytes(buffer);
  if (!detectedMime) {
    return {
      valid: false,
      error: "Unsupported image format. Please upload a valid JPG, PNG, or WebP photo.",
    };
  }

  if (
    declaredMimeType &&
    declaredMimeType !== "application/octet-stream" &&
    !ALLOWED_PATIENT_PHOTO_MIME_TYPES.includes(
      declaredMimeType as AllowedPatientPhotoMimeType
    )
  ) {
    return {
      valid: false,
      error: "Only JPG, PNG, and WebP images are permitted.",
    };
  }

  return {
    valid: true,
    mimeType: detectedMime,
    extension: MIME_TO_EXT[detectedMime],
  };
}

/**
 * Generates a collision-resistant private R2 key for a patient photograph.
 */
export function buildPatientPhotoR2Key(
  patientIdentifier: string | undefined | null,
  extension: string
): string {
  const safeId = (patientIdentifier || "pending")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64) || "pending";
  const timestamp = Date.now();
  const shortUuid = crypto.randomUUID().split("-")[0];
  return `patients/photos/${safeId}/${timestamp}-${shortUuid}.${extension}`;
}

/**
 * Ensures an R2 key belongs strictly to the patients/photos/ namespace and has no path traversal.
 */
export function isValidPatientPhotoR2Key(key: string | null | undefined): boolean {
  if (!key || typeof key !== "string") return false;
  if (key.includes("..") || key.includes("\\")) return false;
  return /^patients\/photos\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$/.test(
    key
  );
}
