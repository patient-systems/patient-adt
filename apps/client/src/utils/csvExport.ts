import type { AdmissionDto } from "../types/api";
import { formatLocalDate, formatLocalDateTime } from "./format";

/** Neutralizes spreadsheet formula injection (CWE-1236) and escapes RFC-4180 CSV cells. */
function csvCell(raw: string | number | null | undefined): string {
  const str = raw == null ? "" : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function exportAdmissionsCsv(rows: AdmissionDto[], filenamePrefix = "patient-adt"): void {
  const headers = [
    "رقم الدخول",
    "الرقم الطبي",
    "اسم المريض",
    "الرقم القومي",
    "رقم الهاتف",
    "الجنس",
    "العمر",
    "تاريخ الميلاد",
    "العنوان",
    "نوع الحجز",
    "كود القسم",
    "القسم",
    "كود التشخيص",
    "التشخيص",
    "الحالة",
    "تاريخ الدخول",
    "تاريخ الخروج",
    "الملاحظات",
    "المسجّل",
    "مؤرشف",
    "سبب الأرشفة",
  ];

  const lines: string[] = [headers.map(csvCell).join(",")];
  for (const a of rows) {
    const genderLabel =
      a.patient.gender === "male"
        ? "ذكر"
        : a.patient.gender === "female"
          ? "أنثى"
          : "";
    const statusLabel = a.status === "admitted" ? "مقيم" : "خروج";
    lines.push(
      [
        a.admission_number,
        a.patient.medical_number,
        a.patient.full_name,
        a.patient.national_id ?? "",
        a.patient.phone ?? "",
        genderLabel,
        a.patient.age_years ?? "",
        a.patient.date_of_birth ? formatLocalDate(a.patient.date_of_birth) : "",
        a.patient.address_name ?? "",
        a.admission_type_name,
        a.department_code,
        a.department_name,
        a.diagnosis_code ?? "",
        a.diagnosis_name ?? "",
        statusLabel,
        formatLocalDateTime(a.admitted_at),
        a.discharged_at ? formatLocalDateTime(a.discharged_at) : "",
        a.notes ?? "",
        a.created_by_name ?? "",
        a.deleted_at ? "نعم" : "لا",
        a.deleted_reason ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
  }

  // UTF-8 BOM ensures Microsoft Excel displays Arabic text cleanly without encoding glitches.
  const csvContent = "\uFEFF" + lines.join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 10);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filenamePrefix}-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
