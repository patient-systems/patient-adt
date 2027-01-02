import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import type {
  AdmissionDto,
  DuplicateCheckResponse,
  Gender,
  MasterDataBundle,
  PatientDto,
} from "../types/api";
import { HttpApiError, logLocalWarning } from "../services/api";
import {
  clearRegistrationDraft,
  hasMeaningfulDraftContent,
  loadRegistrationDraft,
  saveRegistrationDraft,
} from "../services/drafts";
import { createIdempotencyKey, formatLocalDateTime } from "../utils/format";
import {
  approximateDobFromAge,
  calculateAgeFromDob,
  normalizeDigits,
  parseEgyptianNationalId,
  validatePhoneClient,
} from "../utils/nationalId";
import { ConfirmModal } from "./ConfirmModal";
import type { ComboboxOption } from "./SearchableCombobox";
import { AdmissionDataCard } from "./registration/AdmissionDataCard";
import { PatientDataCard } from "./registration/PatientDataCard";

interface RegistrationTabProps {
  api: ReturnType<typeof import("../services/api").createApiClient>;
  masterData: MasterDataBundle;
  onMasterDataChanged: () => Promise<void>;
  editingAdmission?: AdmissionDto | null;
  isActive: boolean;
  saveTrigger: number;
  resetTrigger: number;
  onSaved: (admission: AdmissionDto) => void;
  onPrintAdmission: (admission: AdmissionDto) => void;
  onNotify: (message: string, isError?: boolean) => void;
}

export function RegistrationTab({
  api,
  masterData,
  onMasterDataChanged,
  editingAdmission = null,
  isActive,
  saveTrigger,
  resetTrigger,
  onSaved,
  onPrintAdmission,
  onNotify,
}: RegistrationTabProps) {
  const isEditMode = Boolean(editingAdmission);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const initialDraft = useMemo(() => {
    if (editingAdmission) return null;
    return loadRegistrationDraft();
  }, [editingAdmission]);

  const [idempotencyKey, setIdempotencyKey] = useState(
    () => initialDraft?.idempotencyKey ?? createIdempotencyKey(),
  );
  const [existingPatientId, setExistingPatientId] = useState<string | null>(
    () => editingAdmission?.patient.id ?? initialDraft?.existingPatientId ?? null,
  );
  const [medicalNumber, setMedicalNumber] = useState(
    () => editingAdmission?.patient.medical_number ?? initialDraft?.medicalNumber ?? "",
  );
  const [fullName, setFullName] = useState(
    () => editingAdmission?.patient.full_name ?? initialDraft?.fullName ?? "",
  );
  const [phone, setPhone] = useState(
    () => editingAdmission?.patient.phone ?? initialDraft?.phone ?? "",
  );
  const [addressId, setAddressId] = useState<string | null>(
    () => editingAdmission?.patient.address_id ?? initialDraft?.addressId ?? null,
  );
  const [addressText, setAddressText] = useState(
    () => editingAdmission?.patient.address_name ?? initialDraft?.addressText ?? "",
  );
  const [nationalId, setNationalId] = useState(
    () => editingAdmission?.patient.national_id ?? initialDraft?.nationalId ?? "",
  );
  const [gender, setGender] = useState<Gender | "">(
    () => editingAdmission?.patient.gender ?? initialDraft?.gender ?? "",
  );
  const [dateOfBirth, setDateOfBirth] = useState(
    () => editingAdmission?.patient.date_of_birth ?? initialDraft?.dateOfBirth ?? "",
  );
  const [ageYears, setAgeYears] = useState(
    () =>
      editingAdmission?.patient.age_years != null
        ? String(editingAdmission.patient.age_years)
        : (initialDraft?.ageYears ?? ""),
  );

  const [admissionTypeId, setAdmissionTypeId] = useState(
    () => editingAdmission?.admission_type_id ?? initialDraft?.admissionTypeId ?? "",
  );
  const [admissionTypeText, setAdmissionTypeText] = useState(() => {
    if (editingAdmission) return editingAdmission.admission_type_name;
    const found = masterData.admission_types.find(
      (t) => t.id === initialDraft?.admissionTypeId,
    );
    return found?.name ?? "";
  });
  const [departmentId, setDepartmentId] = useState(
    () => editingAdmission?.department_id ?? initialDraft?.departmentId ?? "",
  );
  const [diagnosisId, setDiagnosisId] = useState(
    () => editingAdmission?.diagnosis_id ?? initialDraft?.diagnosisId ?? "",
  );
  const [notes, setNotes] = useState(
    () => editingAdmission?.notes ?? initialDraft?.notes ?? "",
  );

  const [patientSuggestions, setPatientSuggestions] = useState<PatientDto[]>([]);
  const [nationalIdInfo, setNationalIdInfo] = useState<string | null>(null);
  const [nationalIdError, setNationalIdError] = useState<string | null>(null);
  const [duplicateCheck, setDuplicateCheck] =
    useState<DuplicateCheckResponse | null>(null);
  const [allowDuplicateConfirm, setAllowDuplicateConfirm] = useState(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(
    initialDraft && hasMeaningfulDraftContent(initialDraft)
      ? initialDraft.savedAt
      : null,
  );
  const [printPromptAdmission, setPrintPromptAdmission] =
    useState<AdmissionDto | null>(null);

  const searchTimerRef = useRef<number | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const pendingDraftRef = useRef<ReturnType<typeof loadRegistrationDraft>>(null);
  const lastSaveTriggerRef = useRef(saveTrigger);
  const lastResetTriggerRef = useRef(resetTrigger);

  useEffect(() => {
    const flushPendingDraft = () => {
      if (pendingDraftRef.current) {
        saveRegistrationDraft(pendingDraftRef.current);
        pendingDraftRef.current = null;
      }
    };
    window.addEventListener("pagehide", flushPendingDraft);
    return () => {
      window.removeEventListener("pagehide", flushPendingDraft);
      if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current);
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
      flushPendingDraft();
    };
  }, []);

  useEffect(() => {
    if (!isEditMode && admissionTypeId && !admissionTypeText) {
      const found = masterData.admission_types.find((t) => t.id === admissionTypeId);
      if (found) setAdmissionTypeText(found.name);
    }
  }, [isEditMode, admissionTypeId, admissionTypeText, masterData.admission_types]);

  useEffect(() => {
    if (isEditMode) return;
    const draft = {
      existingPatientId,
      medicalNumber,
      fullName,
      phone,
      addressId,
      addressText,
      nationalId,
      gender,
      dateOfBirth,
      ageYears,
      admissionTypeId,
      departmentId,
      diagnosisId,
      notes,
      idempotencyKey,
      savedAt: new Date().toISOString(),
    };
    if (hasMeaningfulDraftContent(draft)) {
      pendingDraftRef.current = draft;
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = window.setTimeout(() => {
        if (pendingDraftRef.current) {
          saveRegistrationDraft(pendingDraftRef.current);
          setDraftSavedAt(pendingDraftRef.current.savedAt);
          pendingDraftRef.current = null;
        }
      }, 300);
    }
  }, [
    isEditMode,
    existingPatientId,
    medicalNumber,
    fullName,
    phone,
    addressId,
    addressText,
    nationalId,
    gender,
    dateOfBirth,
    ageYears,
    admissionTypeId,
    departmentId,
    diagnosisId,
    notes,
    idempotencyKey,
  ]);

  const handleReset = useCallback(() => {
    if (isEditMode) return;
    if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    pendingDraftRef.current = null;
    clearRegistrationDraft();
    setIdempotencyKey(createIdempotencyKey());
    setExistingPatientId(null);
    setMedicalNumber("");
    setFullName("");
    setPhone("");
    setAddressId(null);
    setAddressText("");
    setNationalId("");
    setGender("");
    setDateOfBirth("");
    setAgeYears("");
    setAdmissionTypeId("");
    setAdmissionTypeText("");
    setDepartmentId("");
    setDiagnosisId("");
    setNotes("");
    setNationalIdInfo(null);
    setNationalIdError(null);
    setDuplicateCheck(null);
    setAllowDuplicateConfirm(false);
    setErrors({});
    setSubmitError(null);
    setDraftSavedAt(null);
    nameInputRef.current?.focus();
  }, [isEditMode]);

  const handlePatientRemoteSearch = useCallback(
    (q: string) => {
      if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current);
      if (q.trim().length < 2) {
        setPatientSuggestions([]);
        return;
      }
      searchTimerRef.current = window.setTimeout(async () => {
        try {
          const rows = await api.searchPatients(q.trim());
          setPatientSuggestions(rows);
        } catch (err) {
          void logLocalWarning(
            err instanceof Error ? err.message : String(err),
            "patientAutocomplete",
          );
        }
      }, 180);
    },
    [api],
  );

  const applyExistingPatient = useCallback((p: PatientDto) => {
    setExistingPatientId(p.id);
    setMedicalNumber(p.medical_number);
    setFullName(p.full_name);
    setPhone(p.phone ?? "");
    setAddressId(p.address_id);
    setAddressText(p.address_name ?? "");
    setNationalId(p.national_id ?? "");
    setGender(p.gender ?? "");
    setDateOfBirth(p.date_of_birth ?? "");
    setAgeYears(p.age_years != null ? String(p.age_years) : "");
    setNationalIdError(null);
    setNationalIdInfo(null);
    setDuplicateCheck(null);
    setAllowDuplicateConfirm(false);
    setSubmitError(null);
    setErrors({});
    setPatientSuggestions([]);
  }, []);

  const handleNationalIdChange = useCallback(
    (raw: string) => {
      const normalized = normalizeDigits(raw).slice(0, 14);
      setNationalId(normalized);
      setDuplicateCheck(null);
      setAllowDuplicateConfirm(false);

      if (!normalized) {
        setNationalIdError(null);
        setNationalIdInfo(null);
        return;
      }
      if (normalized.length < 14) {
        setNationalIdError(null);
        setNationalIdInfo(`تم إدخال ${normalized.length} من 14 رقمًا`);
        return;
      }
      const parsed = parseEgyptianNationalId(normalized);
      if (!parsed.ok) {
        setNationalIdError(parsed.error);
        setNationalIdInfo(null);
        return;
      }
      setNationalIdError(null);
      setNationalIdInfo(`المحافظة: ${parsed.data.governorateName}`);
      setDateOfBirth(parsed.data.dateOfBirth);
      setAgeYears(String(parsed.data.ageYears));
      setGender(parsed.data.gender);

      if (!isEditMode) {
        void api
          .checkNationalId(parsed.data.normalized)
          .then((res) => setDuplicateCheck(res))
          .catch((err) => {
            void logLocalWarning(
              err instanceof Error ? err.message : String(err),
              "checkNationalId",
            );
          });
      }
    },
    [api, isEditMode],
  );

  const handleDobChange = (nextDob: string) => {
    setDateOfBirth(nextDob);
    if (!nextDob) return;
    const computed = calculateAgeFromDob(nextDob);
    if (computed !== null) setAgeYears(String(computed));
  };

  const handleAgeChange = (rawAge: string) => {
    const clean = normalizeDigits(rawAge).replace(/[^\d]/g, "");
    setAgeYears(clean);
    if (!clean) return;
    const num = Number(clean);
    if (Number.isFinite(num) && num >= 0 && num <= 150) {
      const est = approximateDobFromAge(num);
      if (est) setDateOfBirth(est);
    }
  };

  const handleQuickAddAddress = async (name: string) => {
    try {
      const created = await api.quickAddAddress(name);
      await onMasterDataChanged();
      setAddressId(created.id);
      setAddressText(created.name);
      onNotify(`تمت إضافة العنوان "${created.name}".`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "تعذر إضافة العنوان.",
        true,
      );
    }
  };

  const handleSubmit = useCallback(async () => {
    if (submitting || printPromptAdmission) return;
    setSubmitError(null);
    const nextErrors: Record<string, string> = {};

    if (!fullName.trim()) nextErrors.fullName = "اسم المريض مطلوب.";
    if (phone.trim()) {
      const phoneErr = validatePhoneClient(phone);
      if (phoneErr) nextErrors.phone = phoneErr;
    }
    if (nationalId.trim()) {
      const parsed = parseEgyptianNationalId(nationalId);
      if (!parsed.ok) nextErrors.nationalId = parsed.error;
    }
    if (!admissionTypeId) nextErrors.admissionTypeId = "يرجى اختيار نوع الحجز.";
    if (!departmentId) nextErrors.departmentId = "يرجى اختيار القسم.";

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setSubmitError("يرجى تصحيح الحقول المحددة قبل الحفظ.");
      return;
    }

    const payload = {
      patient: {
        existing_patient_id: existingPatientId,
        full_name: fullName.trim(),
        phone: phone.trim() || null,
        address_id: addressId,
        address_text: !addressId && addressText.trim() ? addressText.trim() : null,
        national_id: nationalId.trim() || null,
        gender: gender || null,
        date_of_birth: dateOfBirth || null,
        age_years: ageYears.trim() ? Number(ageYears) : null,
      },
      admission_type_id: admissionTypeId,
      department_id: departmentId,
      diagnosis_id: diagnosisId || null,
      notes: notes.trim() || null,
    };

    setSubmitting(true);
    try {
      if (isEditMode && editingAdmission) {
        const saved = await api.updateAdmission(editingAdmission.id, payload);
        onNotify(`تم تحديث بيانات الحجز رقم ${saved.admission_number}.`);
        onSaved(saved);
      } else {
        const saved = await api.createAdmission(
          { ...payload, allow_duplicate_open_admission: allowDuplicateConfirm },
          idempotencyKey,
        );
        if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
        pendingDraftRef.current = null;
        clearRegistrationDraft();
        setDraftSavedAt(null);
        onSaved(saved);
        setPrintPromptAdmission(saved);
      }
    } catch (err) {
      if (
        err instanceof HttpApiError &&
        err.apiError.code === "DUPLICATE_NATIONAL_ID_OPEN_ADMISSION"
      ) {
        setSubmitError(err.apiError.message);
        setAllowDuplicateConfirm(true);
      } else {
        setSubmitError(
          err instanceof Error
            ? err.message
            : "تعذر حفظ البيانات. تم الاحتفاظ ببياناتك غير المحفوظة.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }, [
    submitting,
    printPromptAdmission,
    fullName,
    phone,
    nationalId,
    admissionTypeId,
    departmentId,
    diagnosisId,
    notes,
    existingPatientId,
    addressId,
    addressText,
    gender,
    dateOfBirth,
    ageYears,
    isEditMode,
    editingAdmission,
    allowDuplicateConfirm,
    idempotencyKey,
    api,
    onSaved,
    onNotify,
  ]);

  useEffect(() => {
    if (isActive && saveTrigger !== lastSaveTriggerRef.current) {
      lastSaveTriggerRef.current = saveTrigger;
      void handleSubmit();
    } else {
      lastSaveTriggerRef.current = saveTrigger;
    }
  }, [isActive, saveTrigger, handleSubmit]);

  useEffect(() => {
    if (isActive && resetTrigger !== lastResetTriggerRef.current) {
      lastResetTriggerRef.current = resetTrigger;
      handleReset();
    } else {
      lastResetTriggerRef.current = resetTrigger;
    }
  }, [isActive, resetTrigger, handleReset]);

  const patientOptions: ComboboxOption[] = useMemo(
    () =>
      patientSuggestions.map((p) => ({
        id: p.id,
        label: p.full_name,
        sublabel: [p.medical_number, p.national_id, p.phone].filter(Boolean).join(" • "),
      })),
    [patientSuggestions],
  );
  const addressOptions: ComboboxOption[] = useMemo(
    () => masterData.addresses.map((a) => ({ id: a.id, label: a.name })),
    [masterData.addresses],
  );
  const admissionTypeOptions: ComboboxOption[] = useMemo(
    () => masterData.admission_types.map((t) => ({ id: t.id, label: t.name })),
    [masterData.admission_types],
  );

  return (
    <div>
      {submitError && (
        <div className="banner error" role="alert">
          <div className="banner-content">
            <AlertTriangle size={17} />
            <span>{submitError}</span>
          </div>
          {allowDuplicateConfirm && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => void handleSubmit()}
              disabled={submitting}
            >
              تأكيد المتابعة وحفظ حجز جديد
            </button>
          )}
        </div>
      )}

      {duplicateCheck?.open_admission_number && !isEditMode && (
        <div className="banner warning" role="status">
          <div className="banner-content">
            <AlertTriangle size={17} />
            <span>
              تنبيه: المريض لديه حجز مفتوح حاليًا برقم{" "}
              <strong className="tabular">{duplicateCheck.open_admission_number}</strong>{" "}
              في قسم <strong>{duplicateCheck.open_department_name}</strong> (
              {formatLocalDateTime(duplicateCheck.open_admitted_at)}).
            </span>
          </div>
          {duplicateCheck.existing_patient && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => applyExistingPatient(duplicateCheck.existing_patient!)}
            >
              تحميل ملف المريض
            </button>
          )}
        </div>
      )}

      {duplicateCheck?.existing_patient &&
        !duplicateCheck.open_admission_number &&
        !existingPatientId &&
        !isEditMode && (
          <div className="banner info">
            <div className="banner-content">
              <span>
                تم العثور على ملف مسجّل مسبقًا لهذا الرقم القومي:{" "}
                <strong>{duplicateCheck.existing_patient.full_name}</strong> (
                <span className="tabular">
                  {duplicateCheck.existing_patient.medical_number}
                </span>
                ).
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => applyExistingPatient(duplicateCheck.existing_patient!)}
            >
              استخدام البيانات السابقة
            </button>
          </div>
        )}

      <PatientDataCard
        existingPatientId={existingPatientId}
        medicalNumber={medicalNumber}
        fullName={fullName}
        phone={phone}
        nationalId={nationalId}
        gender={gender}
        ageYears={ageYears}
        dateOfBirth={dateOfBirth}
        addressId={addressId}
        addressText={addressText}
        patientOptions={patientOptions}
        addressOptions={addressOptions}
        errors={errors}
        nationalIdError={nationalIdError}
        nationalIdInfo={nationalIdInfo}
        isEditMode={isEditMode}
        nameInputRef={nameInputRef}
        onFullNameChange={(text) => {
          setFullName(text);
          if (existingPatientId && !isEditMode) {
            setExistingPatientId(null);
            setMedicalNumber("");
          }
        }}
        onPatientRemoteSearch={handlePatientRemoteSearch}
        onPatientSelect={(opt) => {
          const found = patientSuggestions.find((p) => p.id === opt.id);
          if (found) applyExistingPatient(found);
        }}
        onPhoneChange={setPhone}
        onNationalIdChange={handleNationalIdChange}
        onGenderChange={setGender}
        onAgeChange={handleAgeChange}
        onDobChange={handleDobChange}
        onAddressInputChange={(text) => {
          setAddressText(text);
          setAddressId(null);
        }}
        onAddressSelect={(opt) => {
          setAddressId(opt.id);
          setAddressText(opt.label);
        }}
        onQuickAddAddress={handleQuickAddAddress}
      />

      <AdmissionDataCard
        editingAdmission={editingAdmission}
        masterData={masterData}
        admissionTypeId={admissionTypeId}
        admissionTypeText={admissionTypeText}
        admissionTypeOptions={admissionTypeOptions}
        departmentId={departmentId}
        diagnosisId={diagnosisId}
        notes={notes}
        errors={errors}
        draftSavedAt={draftSavedAt}
        submitting={submitting}
        onAdmissionTypeInputChange={(text) => {
          setAdmissionTypeText(text);
          setAdmissionTypeId("");
        }}
        onAdmissionTypeSelect={(opt) => {
          setAdmissionTypeId(opt.id);
          setAdmissionTypeText(opt.label);
        }}
        onDepartmentChange={setDepartmentId}
        onDiagnosisChange={setDiagnosisId}
        onNotesChange={setNotes}
        onReset={handleReset}
        onSubmit={() => void handleSubmit()}
      />

      <ConfirmModal
        open={Boolean(printPromptAdmission)}
        title="هل تريد الطباعة؟"
        description={
          printPromptAdmission
            ? `تم حفظ الحجز بنجاح برقم دخول (${printPromptAdmission.admission_number}) ورقم طبي (${printPromptAdmission.patient.medical_number}).`
            : undefined
        }
        confirmLabel="نعم"
        cancelLabel="لا"
        onConfirm={() => {
          const target = printPromptAdmission;
          setPrintPromptAdmission(null);
          if (target) onPrintAdmission(target);
          handleReset();
        }}
        onCancel={() => {
          setPrintPromptAdmission(null);
          handleReset();
        }}
      />
    </div>
  );
}
