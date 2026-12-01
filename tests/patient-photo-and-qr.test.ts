import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getPatientProfileUrl,
  generatePatientQrDataUrl,
  generatePatientQrBuffer,
} from "../src/lib/qr/patient-qr";
import {
  validatePatientPhotoBuffer,
  buildPatientPhotoR2Key,
  isValidPatientPhotoR2Key,
  MAX_PATIENT_PHOTO_BYTES,
} from "../src/lib/storage/patient-photo-utils";
import { MockPatientRepository } from "../src/lib/data/repositories/mock-patient-repository";
import { generatePrescriptionPdf } from "../src/lib/pdf/prescription-pdf-generator";
import { Prescription } from "../src/types/prescription";

describe("Patient Photo (Cloudflare R2) & Scannable QR Code Suite", () => {
  describe("1. Patient QR Code Generation", () => {
    it("builds canonical patient profile URL with encoded patientId", () => {
      const url = getPatientProfileUrl("DH-000042", "https://drtashfin.online/");
      assert.equal(url, "https://drtashfin.online/patients/DH-000042");
    });

    it("generates a valid PNG Data URL for browser UI and print views", async () => {
      const dataUrl = await generatePatientQrDataUrl("DH-000042", {
        baseUrl: "https://drtashfin.online",
      });
      assert.ok(dataUrl.startsWith("data:image/png;base64,"));
      assert.ok(dataUrl.length > 100);
    });

    it("generates a valid PNG Buffer with PNG magic bytes for PDFKit embedding", async () => {
      const buf = await generatePatientQrBuffer("DH-000042", {
        baseUrl: "https://drtashfin.online",
      });
      assert.ok(Buffer.isBuffer(buf));
      assert.equal(buf[0], 0x89);
      assert.equal(buf[1], 0x50); // P
      assert.equal(buf[2], 0x4e); // N
      assert.equal(buf[3], 0x47); // G
    });
  });

  describe("2. Patient Photo Validation & R2 Key Security", () => {
    it("accepts genuine JPEG, PNG, and WebP buffers", () => {
      const fakeJpeg = Buffer.alloc(32);
      fakeJpeg[0] = 0xff;
      fakeJpeg[1] = 0xd8;
      fakeJpeg[2] = 0xff;
      const jpegRes = validatePatientPhotoBuffer(fakeJpeg, "image/jpeg");
      assert.equal(jpegRes.valid, true);
      assert.equal(jpegRes.mimeType, "image/jpeg");
      assert.equal(jpegRes.extension, "jpg");

      const fakePng = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      ]);
      const pngRes = validatePatientPhotoBuffer(fakePng, "image/png");
      assert.equal(pngRes.valid, true);
      assert.equal(pngRes.mimeType, "image/png");
      assert.equal(pngRes.extension, "png");

      const fakeWebp = Buffer.from("RIFF0000WEBPdata", "ascii");
      const webpRes = validatePatientPhotoBuffer(fakeWebp, "image/webp");
      assert.equal(webpRes.valid, true);
      assert.equal(webpRes.mimeType, "image/webp");
      assert.equal(webpRes.extension, "webp");
    });

    it("rejects spoofed non-image files and oversized payloads", () => {
      const spoofed = Buffer.from("<script>alert(1)</script>", "utf-8");
      const spoofRes = validatePatientPhotoBuffer(spoofed, "image/jpeg");
      assert.equal(spoofRes.valid, false);

      const oversized = Buffer.alloc(MAX_PATIENT_PHOTO_BYTES + 1);
      oversized[0] = 0xff;
      oversized[1] = 0xd8;
      oversized[2] = 0xff;
      const sizeRes = validatePatientPhotoBuffer(oversized, "image/jpeg");
      assert.equal(sizeRes.valid, false);
    });

    it("generates sanitized R2 keys and rejects path traversal", () => {
      const key = buildPatientPhotoR2Key("DH-000042", "jpg");
      assert.ok(key.startsWith("patients/photos/DH-000042/"));
      assert.ok(key.endsWith(".jpg"));
      assert.equal(isValidPatientPhotoR2Key(key), true);

      assert.equal(
        isValidPatientPhotoR2Key("patients/photos/../prescriptions/secret.jpg"),
        false
      );
      assert.equal(isValidPatientPhotoR2Key("prescriptions/foo.pdf"), false);
    });
  });

  describe("3. Patient Repository Photo Persistence & PDF QR Integration", () => {
    it("persists photoR2Key and computes photoUrl on create and update", async () => {
      const repo = new MockPatientRepository();
      const created = await repo.createPatient({
        name: "QR Photo Test Patient",
        age: 34,
        gender: "male",
        photoR2Key: "patients/photos/DH-000099/1700000000-abcd.jpg",
      });

      assert.equal(
        created.photoR2Key,
        "patients/photos/DH-000099/1700000000-abcd.jpg"
      );
      assert.ok(created.photoUrl?.includes("/api/patients/"));

      const updated = await repo.updatePatient(created.id, {
        photoR2Key: null,
      });
      assert.equal(updated.photoR2Key, null);
      assert.equal(updated.photoUrl, null);
    });

    it("generates an A4 prescription PDF with embedded patient QR code", async () => {
      const repo = new MockPatientRepository();
      const patient = await repo.createPatient({
        name: "PDF QR Patient",
        age: 29,
        gender: "female",
        weight: 56,
        bloodGroup: "O+",
      });

      const rx: Prescription = {
        id: "rx-qr-test-1",
        prescriptionCode: "RX-2026-0099",
        patientId: patient.id,
        doctorId: "dr-tashfin",
        prescriptionDate: "2026-12-01",
        status: "finalized",
        advice: "Rest and ice pack",
        items: [
          {
            id: "item-1",
            prescriptionId: "rx-qr-test-1",
            brandName: "Napa 500mg",
            genericName: "Paracetamol",
            dosageForm: "Tablet",
            strength: "500 mg",
            dose: "1 tablet",
            frequency: "1+0+1",
            route: "Oral",
            duration: "5 days",
            timingInstructions: "After meal",
            orderIndex: 1,
          },
        ],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const pdfBuffer = await generatePrescriptionPdf({
        prescription: rx,
        patient,
        version: 1,
      });

      assert.ok(Buffer.isBuffer(pdfBuffer));
      assert.ok(pdfBuffer.length > 1500);
      assert.equal(pdfBuffer.subarray(0, 5).toString("ascii"), "%PDF-");
    });
  });
});
