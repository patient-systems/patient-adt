import type { Gender } from "../types/api";

const DRAFT_KEY = "patient_adt_registration_draft_v1";

export interface RegistrationDraft {
  existingPatientId: string | null;
  medicalNumber: string;
  fullName: string;
  phone: string;
  addressId: string | null;
  addressText: string;
  nationalId: string;
  gender: Gender | "";
  dateOfBirth: string;
  ageYears: string;
  admissionTypeId: string;
  departmentId: string;
  diagnosisId: string;
  notes: string;
  idempotencyKey: string;
  savedAt: string;
}

export function saveRegistrationDraft(draft: RegistrationDraft): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch (err) {
    console.warn("Failed to persist registration draft locally:", err);
  }
}

export function loadRegistrationDraft(): RegistrationDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RegistrationDraft>;
    if (!parsed || typeof parsed.idempotencyKey !== "string") return null;
    return {
      existingPatientId: parsed.existingPatientId ?? null,
      medicalNumber: parsed.medicalNumber ?? "",
      fullName: parsed.fullName ?? "",
      phone: parsed.phone ?? "",
      addressId: parsed.addressId ?? null,
      addressText: parsed.addressText ?? "",
      nationalId: parsed.nationalId ?? "",
      gender: parsed.gender ?? "",
      dateOfBirth: parsed.dateOfBirth ?? "",
      ageYears: parsed.ageYears ?? "",
      admissionTypeId: parsed.admissionTypeId ?? "",
      departmentId: parsed.departmentId ?? "",
      diagnosisId: parsed.diagnosisId ?? "",
      notes: parsed.notes ?? "",
      idempotencyKey: parsed.idempotencyKey,
      savedAt: parsed.savedAt ?? new Date().toISOString(),
    };
  } catch (err) {
    console.warn("Failed to load registration draft:", err);
    return null;
  }
}

export function clearRegistrationDraft(): void {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch (err) {
    console.warn("Failed to clear registration draft:", err);
  }
}

export function hasMeaningfulDraftContent(draft: RegistrationDraft): boolean {
  return Boolean(
    draft.fullName.trim() ||
      draft.phone.trim() ||
      draft.nationalId.trim() ||
      draft.addressText.trim() ||
      draft.notes.trim(),
  );
}
