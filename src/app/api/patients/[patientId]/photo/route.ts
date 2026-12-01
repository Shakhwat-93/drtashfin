import { NextRequest, NextResponse } from "next/server";
import { Readable } from "stream";
import { requireDoctorAuth, applySessionCookies } from "@/lib/auth/session";
import { CLINICAL_API_SECURITY_HEADERS } from "@/lib/security/api-security";
import { getPatientRepository } from "@/lib/data";
import { getFromR2, deleteFromR2, listR2Objects } from "@/lib/storage/r2-client";
import { isValidPatientPhotoR2Key } from "@/lib/storage/patient-photo-utils";

export const runtime = "nodejs";

function getSafePatientPhotoPrefix(patientCode: string): string {
  const safeId = patientCode.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return `patients/photos/${safeId}/`;
}

async function findLatestR2PhotoKeyForPatient(patientCode: string): Promise<string | null> {
  const prefix = getSafePatientPhotoPrefix(patientCode);
  const listed = await listR2Objects(prefix, 25);
  const contents = (listed.Contents || []).filter(
    (obj) => obj.Key && isValidPatientPhotoR2Key(obj.Key)
  );
  if (contents.length === 0) return null;

  contents.sort((a, b) => {
    const timeA = a.LastModified ? new Date(a.LastModified).getTime() : 0;
    const timeB = b.LastModified ? new Date(b.LastModified).getTime() : 0;
    if (timeB !== timeA) return timeB - timeA;
    return (b.Key || "").localeCompare(a.Key || "");
  });

  return contents[0]?.Key || null;
}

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
 * GET /api/patients/[patientId]/photo
 * Authenticated stream of a patient's profile photograph from private Cloudflare R2 storage.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ patientId: string }> }
) {
  try {
    const auth = await requireDoctorAuth(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const { patientId } = await params;
    const repo = getPatientRepository(auth.supabaseClient);
    const patient = await repo.getPatientByIdentifier(patientId);

    if (!patient) {
      return NextResponse.json(
        { error: "Patient not found." },
        { status: 404, headers: CLINICAL_API_SECURITY_HEADERS }
      );
    }

    // Handle Demo Mode Data URL gracefully if ever requested via endpoint
    if (patient.photoR2Key?.startsWith("data:image/")) {
      const match = patient.photoR2Key.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
      if (match) {
        const buffer = Buffer.from(match[2], "base64");
        return new NextResponse(new Uint8Array(buffer), {
          status: 200,
          headers: {
            ...CLINICAL_API_SECURITY_HEADERS,
            "Content-Type": match[1],
            "Content-Length": String(buffer.length),
            "Cache-Control": "private, max-age=3600",
          },
        });
      }
    }

    // Fast path: DB photo_r2_key; Fallback: latest R2 object under patients/photos/{patientId}/
    let resolvedKey = isValidPatientPhotoR2Key(patient.photoR2Key)
      ? patient.photoR2Key!
      : null;

    if (!resolvedKey && !auth.user.isDemo) {
      resolvedKey = await findLatestR2PhotoKeyForPatient(patient.patientId);
    }

    if (!resolvedKey) {
      return NextResponse.json(
        { error: "Patient photograph not found." },
        { status: 404, headers: CLINICAL_API_SECURITY_HEADERS }
      );
    }

    const obj = await getFromR2(resolvedKey);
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
    console.error("[Patient Photo Fetch Error]", err);
    return NextResponse.json(
      { error: "Unable to retrieve patient photograph." },
      { status: 404, headers: CLINICAL_API_SECURITY_HEADERS }
    );
  }
}

/**
 * DELETE /api/patients/[patientId]/photo
 * Removes a patient's photograph from Cloudflare R2 and clears photo_r2_key in database.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ patientId: string }> }
) {
  try {
    const auth = await requireDoctorAuth(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const { patientId } = await params;
    const repo = getPatientRepository(auth.supabaseClient);
    const patient = await repo.getPatientByIdentifier(patientId);

    if (!patient) {
      return NextResponse.json(
        { error: "Patient not found." },
        { status: 404, headers: CLINICAL_API_SECURITY_HEADERS }
      );
    }

    const oldKey = patient.photoR2Key;
    if (!auth.user.isDemo) {
      const keysToDelete = new Set<string>();
      if (oldKey && isValidPatientPhotoR2Key(oldKey)) {
        keysToDelete.add(oldKey);
      }
      try {
        const prefix = getSafePatientPhotoPrefix(patient.patientId);
        const listed = await listR2Objects(prefix, 25);
        for (const item of listed.Contents || []) {
          if (item.Key && isValidPatientPhotoR2Key(item.Key)) {
            keysToDelete.add(item.Key);
          }
        }
      } catch (listErr) {
        console.warn("[Patient Photo R2 List Warning]", listErr);
      }

      for (const key of keysToDelete) {
        try {
          await deleteFromR2(key);
        } catch (r2Err) {
          console.warn("[Patient Photo R2 Delete Warning]", r2Err);
        }
      }
    }

    await repo.updatePatient(patient.id, { photoR2Key: null });

    const response = NextResponse.json(
      { success: true },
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
    console.error("[Patient Photo Delete Error]", err);
    return NextResponse.json(
      { error: "Failed to remove patient photograph." },
      { status: 500, headers: CLINICAL_API_SECURITY_HEADERS }
    );
  }
}
