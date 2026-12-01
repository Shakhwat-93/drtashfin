import { NextRequest, NextResponse } from "next/server";
import { Readable } from "stream";
import { requireDoctorAuth, applySessionCookies } from "@/lib/auth/session";
import { CLINICAL_API_SECURITY_HEADERS } from "@/lib/security/api-security";
import { uploadToR2, getFromR2 } from "@/lib/storage/r2-client";
import {
  validatePatientPhotoBuffer,
  buildPatientPhotoR2Key,
  isValidPatientPhotoR2Key,
} from "@/lib/storage/patient-photo-utils";

export const runtime = "nodejs";

async function streamToBuffer(stream: unknown): Promise<Buffer> {
  if (Buffer.isBuffer(stream)) return stream;
  if (stream instanceof Uint8Array) return Buffer.from(stream);
  if (!stream || typeof (stream as Readable)[Symbol.asyncIterator] !== "function") {
    throw new Error("Invalid or empty stream returned from R2 storage.");
  }
  const chunks: Buffer[] = [];
  for await (const chunk of stream as AsyncIterable<Buffer | Uint8Array>) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * POST /api/patients/photo
 * Uploads a patient profile photograph to private Cloudflare R2 storage.
 * In Demo Mode, returns a self-contained Data URL so production R2 is never touched.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireDoctorAuth(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const patientIdRaw = formData.get("patientId");
    const patientIdentifier =
      typeof patientIdRaw === "string" && patientIdRaw.trim()
        ? patientIdRaw.trim()
        : undefined;

    if (!file || !(file instanceof Blob)) {
      return NextResponse.json(
        { error: "No image file provided." },
        { status: 400, headers: CLINICAL_API_SECURITY_HEADERS }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const validation = validatePatientPhotoBuffer(buffer, file.type);
    if (!validation.valid || !validation.mimeType || !validation.extension) {
      return NextResponse.json(
        { error: validation.error || "Invalid image file." },
        { status: 400, headers: CLINICAL_API_SECURITY_HEADERS }
      );
    }

    // Demo Mode isolation: keep demo images out of production Cloudflare R2
    if (auth.user.isDemo) {
      const dataUrl = `data:${validation.mimeType};base64,${buffer.toString("base64")}`;
      const response = NextResponse.json(
        {
          success: true,
          photoR2Key: dataUrl,
          photoUrl: dataUrl,
          isDemo: true,
        },
        { status: 200, headers: CLINICAL_API_SECURITY_HEADERS }
      );
      return response;
    }

    const r2Key = buildPatientPhotoR2Key(patientIdentifier, validation.extension);

    await uploadToR2({
      key: r2Key,
      body: buffer,
      contentType: validation.mimeType,
      metadata: {
        uploaded_by: auth.user.doctorCode || auth.user.id,
        patient_ref: patientIdentifier || "pending",
      },
    });

    const photoUrl = `/api/patients/photo?key=${encodeURIComponent(r2Key)}`;

    const response = NextResponse.json(
      {
        success: true,
        photoR2Key: r2Key,
        photoUrl,
        sizeBytes: buffer.length,
        contentType: validation.mimeType,
      },
      { status: 200, headers: CLINICAL_API_SECURITY_HEADERS }
    );

    if (auth.refreshed) {
      applySessionCookies(response, request, {
        accessToken: auth.accessToken,
        refreshToken: auth.refreshToken,
      });
    }

    return response;
  } catch (err: unknown) {
    console.error("[Patient Photo Upload Error]", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Failed to upload patient photo: ${err.message}`
            : "Failed to upload patient photo to Cloudflare R2.",
      },
      { status: 500, headers: CLINICAL_API_SECURITY_HEADERS }
    );
  }
}

/**
 * GET /api/patients/photo?key=patients/photos/...
 * Authenticated preview stream for a freshly uploaded R2 photo key.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireDoctorAuth(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const { searchParams } = new URL(request.url);
    const key = searchParams.get("key");

    if (!isValidPatientPhotoR2Key(key)) {
      return NextResponse.json(
        { error: "Invalid photo storage key." },
        { status: 400, headers: CLINICAL_API_SECURITY_HEADERS }
      );
    }

    const obj = await getFromR2(key!);
    const buffer = await streamToBuffer(obj.Body);

    const response = new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        ...CLINICAL_API_SECURITY_HEADERS,
        "Content-Type": obj.ContentType || "image/jpeg",
        "Content-Length": String(buffer.length),
        "Cache-Control": "private, max-age=3600",
      },
    });

    if (auth.refreshed) {
      applySessionCookies(response, request, {
        accessToken: auth.accessToken,
        refreshToken: auth.refreshToken,
      });
    }

    return response;
  } catch (err: unknown) {
    console.error("[Patient Photo Preview Fetch Error]", err);
    return NextResponse.json(
      { error: "Patient photo not found." },
      { status: 404, headers: CLINICAL_API_SECURITY_HEADERS }
    );
  }
}
