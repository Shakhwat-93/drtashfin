"use client";

import * as React from "react";
import { QrCode, Download, Printer, Copy, Check, ExternalLink } from "lucide-react";
import {
  generatePatientQrDataUrl,
  getPatientProfileUrl,
} from "@/lib/qr/patient-qr";
import {
  Modal,
  ModalHeader,
  ModalTitle,
  ModalDescription,
  ModalBody,
  ModalFooter,
  Button,
  Badge,
} from "@/components/ui";
import { cn } from "@/lib/utils";

export interface PatientQrCodeProps {
  patientId: string;
  patientName?: string;
  size?: number;
  showCaption?: boolean;
  caption?: string;
  className?: string;
}

/**
 * Reusable scannable Patient QR Code component.
 * Renders a crisp high-contrast QR image suitable for screen, prescriptions, invoices, and browser print.
 */
export function PatientQrCode({
  patientId,
  patientName,
  size = 84,
  showCaption = true,
  caption,
  className,
}: PatientQrCodeProps) {
  const [dataUrl, setDataUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    generatePatientQrDataUrl(patientId, {
      width: Math.max(size * 2, 180),
      margin: 1,
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch((err) => {
        console.error("Failed to generate patient QR code:", err);
      });
    return () => {
      active = false;
    };
  }, [patientId, size]);

  return (
    <div
      className={cn(
        "inline-flex flex-col items-center justify-center rounded-xl border border-[#EAE3D9] bg-white p-2 text-center print:border-[#201C1A]/30",
        className
      )}
    >
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center overflow-hidden rounded-lg bg-white"
      >
        {dataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={dataUrl}
            alt={`QR code for patient ${patientName || patientId}`}
            width={size}
            height={size}
            className="h-full w-full object-contain"
          />
        ) : (
          <QrCode className="h-6 w-6 text-[#7A746F] animate-pulse" />
        )}
      </div>

      {showCaption && (
        <div className="mt-1.5 leading-tight">
          <p className="font-mono text-[10px] font-bold text-[#201C1A]">
            {patientId}
          </p>
          <p className="text-[9px] text-[#7A746F]">
            {caption || "Scan for Patient Info"}
          </p>
        </div>
      )}
    </div>
  );
}

export interface PatientQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  patientId: string;
  patientName: string;
  phone?: string;
  chamberName?: string;
}

/**
 * Printable & Downloadable Patient QR ID Card Modal.
 */
export function PatientQrModal({
  isOpen,
  onClose,
  patientId,
  patientName,
  phone,
  chamberName,
}: PatientQrModalProps) {
  const [dataUrl, setDataUrl] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const profileUrl = React.useMemo(
    () => getPatientProfileUrl(patientId),
    [patientId]
  );

  React.useEffect(() => {
    if (!isOpen) return;
    let active = true;
    generatePatientQrDataUrl(patientId, { width: 320, margin: 2 })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, patientId]);

  const handleDownloadPng = () => {
    if (!dataUrl) return;
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = `patient-qr-${patientId}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCopyUrl = () => {
    navigator.clipboard?.writeText(profileUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrintCard = () => {
    if (!dataUrl) return;
    const printWin = window.open("", "_blank", "width=460,height=600");
    if (!printWin) {
      window.print();
      return;
    }
    printWin.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Patient QR Card — ${patientId}</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
              display: flex;
              align-items: center;
              justify-content: center;
              min-height: 100vh;
              margin: 0;
              background: #fff;
              color: #201C1A;
            }
            .card {
              width: 320px;
              border: 1.5px solid #201C1A;
              border-radius: 16px;
              padding: 24px;
              text-align: center;
            }
            .label { font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; color: #7A746F; font-weight: 700; }
            .name { font-size: 20px; font-weight: 700; margin: 6px 0 4px; }
            .id { font-family: monospace; font-size: 13px; font-weight: 700; color: #DE4F3C; margin-bottom: 14px; }
            img { width: 200px; height: 200px; display: block; margin: 0 auto 12px; }
            .meta { font-size: 11px; color: #504A45; margin-top: 4px; }
            .hint { font-size: 10px; color: #7A746F; margin-top: 12px; border-top: 1px dashed #EAE3D9; padding-top: 10px; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="label">Patient Clinical Identity Card</div>
            <div class="name">${patientName.replace(/</g, "&lt;")}</div>
            <div class="id">${patientId}</div>
            <img src="${dataUrl}" alt="QR Code" />
            ${chamberName ? `<div class="meta">${chamberName.replace(/</g, "&lt;")}</div>` : ""}
            ${phone ? `<div class="meta">Phone: ${phone.replace(/</g, "&lt;")}</div>` : ""}
            <div class="hint">Scan this QR code to open the patient&apos;s clinical profile directly.</div>
          </div>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    printWin.document.close();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} className="max-w-sm">
      <ModalHeader>
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FAF5EE] border border-[#EAE3D9] text-[#DE4F3C]">
            <QrCode className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <ModalTitle className="text-base">Patient QR Identity Card</ModalTitle>
            <ModalDescription className="text-xs">
              Scan to open {patientName}&apos;s clinical profile directly
            </ModalDescription>
          </div>
        </div>
      </ModalHeader>

      <ModalBody className="flex flex-col items-center space-y-4 py-5">
        <div className="rounded-2xl border border-[#EAE3D9] bg-[#FAF5EE]/50 p-5 w-full flex flex-col items-center text-center">
          <Badge variant="neutral" className="font-mono text-xs font-bold mb-2">
            {patientId}
          </Badge>
          <p className="font-serif text-base font-bold text-[#201C1A] mb-3">
            {patientName}
          </p>

          <div className="rounded-xl border border-[#EAE3D9] bg-white p-3 shadow-2xs">
            {dataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={dataUrl}
                alt={`QR Code for ${patientName}`}
                className="h-44 w-44 object-contain"
              />
            ) : (
              <div className="h-44 w-44 flex items-center justify-center">
                <QrCode className="h-10 w-10 text-[#7A746F] animate-pulse" />
              </div>
            )}
          </div>

          {chamberName && (
            <p className="text-[11px] text-[#7A746F] mt-3">{chamberName}</p>
          )}
        </div>

        <div className="w-full flex items-center gap-1.5 rounded-lg border border-[#EAE3D9] bg-[#FAF5EE]/40 px-2.5 py-1.5">
          <ExternalLink className="h-3.5 w-3.5 text-[#7A746F] shrink-0" />
          <code className="text-[11px] text-[#201C1A] truncate flex-1 font-mono">
            {profileUrl}
          </code>
          <button
            type="button"
            onClick={handleCopyUrl}
            className="p-1 rounded hover:bg-[#EAE3D9]/60 text-[#7A746F] hover:text-[#201C1A] shrink-0"
            title="Copy Patient Profile URL"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </ModalBody>

      <ModalFooter className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleDownloadPng}
          disabled={!dataUrl}
          className="gap-1.5 text-xs"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Download PNG</span>
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={handlePrintCard}
          disabled={!dataUrl}
          className="gap-1.5 text-xs"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>Print QR Card</span>
        </Button>
      </ModalFooter>
    </Modal>
  );
}
