import QRCode from "qrcode";

const DEFAULT_PUBLIC_ORIGIN = "https://drtashfin.online";

/**
 * Builds the canonical direct URL to a patient's profile page.
 * Scanning this QR code opens the patient's profile directly (or routes through login with redirect).
 */
export function getPatientProfileUrl(
  patientId: string,
  baseUrl?: string
): string {
  const origin = (
    baseUrl ||
    process.env.NEXT_PUBLIC_APP_URL ||
    (typeof window !== "undefined" ? window.location.origin : "") ||
    DEFAULT_PUBLIC_ORIGIN
  ).replace(/\/+$/, "");

  const safePatientId = encodeURIComponent(patientId.trim());
  return `${origin}/patients/${safePatientId}`;
}

/**
 * Generates a high-contrast PNG data URL for browser UI and print views.
 */
export async function generatePatientQrDataUrl(
  patientId: string,
  options?: {
    baseUrl?: string;
    width?: number;
    margin?: number;
  }
): Promise<string> {
  const url = getPatientProfileUrl(patientId, options?.baseUrl);
  return QRCode.toDataURL(url, {
    width: options?.width ?? 220,
    margin: options?.margin ?? 1,
    errorCorrectionLevel: "M",
    color: {
      dark: "#201C1A",
      light: "#FFFFFF",
    },
  });
}

/**
 * Generates a crisp PNG Buffer for embedding directly inside server-side PDFKit documents.
 */
export async function generatePatientQrBuffer(
  patientId: string,
  options?: {
    baseUrl?: string;
    width?: number;
    margin?: number;
  }
): Promise<Buffer> {
  const url = getPatientProfileUrl(patientId, options?.baseUrl);
  return QRCode.toBuffer(url, {
    type: "png",
    width: options?.width ?? 200,
    margin: options?.margin ?? 1,
    errorCorrectionLevel: "M",
    color: {
      dark: "#201C1A",
      light: "#FFFFFF",
    },
  });
}
