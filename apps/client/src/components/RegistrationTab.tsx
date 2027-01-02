import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ClipboardList,
  RotateCcw,
  Save,
  UserRound,
} from "lucide-react";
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
import { LinkedCodeNameField } from "./LinkedCodeNameField";
import { SearchableCombobox, type ComboboxOption } from "./SearchableCombobox";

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
  const lastSaveTriggerRef = useRef(saveTrigger);
  const lastResetTriggerRef = useRef(resetTrigger);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current);
    };
  }, []);

  // Sync admission type label when masterData arrives after restoring draft.
  useEffect(() => {
    if (!isEditMode && admissionTypeId && !admissionTypeText) {
      const found = masterData.admission_types.find((t) => t.id === admissionTypeId);
      if (found) setAdmissionTypeText(found.name);
    }
  }, [isEditMode, admissionTypeId, admissionTypeText, masterData.admission_types]);

  // Persist unsaved registration draft locally so crashes/power flickers never wipe data.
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
      saveRegistrationDraft(draft);
      setDraftSavedAt(draft.savedAt);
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
      // Auto-fill extracted demographics (user can still manually override afterwards).
      setDateOfBirth(parsed.data.dateOfBirth);
      setAgeYears(String(parsed.data.ageYears));
      setGender(parsed.data.gender);

      // Server-side duplicate profile & open admission warning check.
      if (!isEditMode) {
        void api
          .checkNationalId(parsed.data.normalized)
          .then((res) => {
            setDuplicateCheck(res);
          })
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
    if (computed !== null) {
      setAgeYears(String(computed));
    }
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

    if (!fullName.trim()) {
      nextErrors.fullName = "اسم المريض مطلوب.";
    }
    if (phone.trim()) {
      const phoneErr = validatePhoneClient(phone);
      if (phoneErr) nextErrors.phone = phoneErr;
    }
    if (nationalId.trim()) {
      const parsed = parseEgyptianNationalId(nationalId);
      if (!parsed.ok) {
        nextErrors.nationalId = parsed.error;
      }
    }
    if (!admissionTypeId) {
      nextErrors.admissionTypeId = "يرجى اختيار نوع الحجز.";
    }
    if (!departmentId) {
      nextErrors.departmentId = "يرجى اختيار القسم.";
    }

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
      let saved: AdmissionDto;
      if (isEditMode && editingAdmission) {
        saved = await api.updateAdmission(editingAdmission.id, payload);
        onNotify(`تم تحديث بيانات الحجز رقم ${saved.admission_number}.`);
        onSaved(saved);
      } else {
        saved = await api.createAdmission(
          {
            ...payload,
            allow_duplicate_open_admission: allowDuplicateConfirm,
          },
          idempotencyKey,
        );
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
    printPromptAdmission,
    api,
    onSaved,
    onNotify,
  ]);

  // Listen to F1 (save) and F5 (reset) triggers dispatched from App shell.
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

      {/* Patient Data Section */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <UserRound size={18} color="var(--color-primary)" />
            <span>بيانات المريض</span>
          </h2>
          {existingPatientId && (
            <span className="badge admitted">
              ملف مريض مسجّل ({medicalNumber})
            </span>
          )}
        </div>

        <div className="form-grid">
          <div className="col-3 field">
            <label className="field-label" htmlFor="mrn">
              الرقم الطبي
            </label>
            <input
              id="mrn"
              type="text"
              className="input tabular"
              readOnly
              tabIndex={-1}
              value={medicalNumber || "يُنشأ تلقائيًا عند الحفظ"}
            />
          </div>

          <div className="col-5">
            <SearchableCombobox
              label="اسم المريض"
              required
              placeholder="ابحث بالاسم أو الهاتف أو الرقم القومي، أو اكتب اسمًا جديدًا"
              value={fullName}
              selectedId={existingPatientId}
              options={patientOptions}
              inputRef={nameInputRef}
              autoFocus={!isEditMode}
              onInputChange={(text) => {
                setFullName(text);
                if (existingPatientId && !isEditMode) {
                  setExistingPatientId(null);
                  setMedicalNumber("");
                }
              }}
              onRemoteSearch={handlePatientRemoteSearch}
              onSelect={(opt) => {
                const found = patientSuggestions.find((p) => p.id === opt.id);
                if (found) applyExistingPatient(found);
              }}
              error={errors.fullName}
            />
          </div>

          <div className="col-4 field">
            <label className="field-label" htmlFor="phone">
              رقم الهاتف
            </label>
            <input
              id="phone"
              type="tel"
              dir="ltr"
              className={`input tabular ${errors.phone ? "invalid" : ""}`}
              style={{ textAlign: "start" }}
              placeholder="01012345678"
              value={phone}
              onChange={(e) => setPhone(normalizeDigits(e.target.value))}
            />
            {errors.phone && <span className="field-error">{errors.phone}</span>}
          </div>

          <div className="col-5 field">
            <label className="field-label" htmlFor="national-id">
              الرقم القومي (14 رقمًا — اختياري للمجهول/الأجنبي)
            </label>
            <input
              id="national-id"
              type="text"
              dir="ltr"
              inputMode="numeric"
              maxLength={24}
              className={`input tabular ${nationalIdError || errors.nationalId ? "invalid" : ""}`}
              style={{ textAlign: "start", letterSpacing: "0.06em" }}
              placeholder="29205140101234"
              value={nationalId}
              onChange={(e) => handleNationalIdChange(e.target.value)}
            />
            {nationalIdError || errors.nationalId ? (
              <span className="field-error">
                {nationalIdError ?? errors.nationalId}
              </span>
            ) : (
              nationalIdInfo && (
                <span className="field-success">{nationalIdInfo}</span>
              )
            )}
          </div>

          <div className="col-2 field">
            <label className="field-label" htmlFor="gender">
              الجنس
            </label>
            <select
              id="gender"
              className="select"
              value={gender}
              onChange={(e) => setGender(e.target.value as Gender | "")}
            >
              <option value="">غير محدد</option>
              <option value="male">ذكر</option>
              <option value="female">أنثى</option>
            </select>
          </div>

          <div className="col-2 field">
            <label className="field-label" htmlFor="age">
              العمر (سنة)
            </label>
            <input
              id="age"
              type="number"
              min={0}
              max={150}
              className="input tabular"
              placeholder="—"
              value={ageYears}
              onChange={(e) => handleAgeChange(e.target.value)}
            />
          </div>

          <div className="col-3 field">
            <label className="field-label" htmlFor="dob">
              تاريخ الميلاد
            </label>
            <input
              id="dob"
              type="date"
              className="input tabular"
              value={dateOfBirth}
              onChange={(e) => handleDobChange(e.target.value)}
            />
          </div>

          <div className="col-12">
            <SearchableCombobox
              label="العنوان"
              placeholder="اختر عنوانًا أو اكتب عنوانًا جديدًا لإضافته سريعًا"
              value={addressText}
              selectedId={addressId}
              options={addressOptions}
              onInputChange={(text) => {
                setAddressText(text);
                setAddressId(null);
              }}
              onSelect={(opt) => {
                setAddressId(opt.id);
                setAddressText(opt.label);
              }}
              onQuickAdd={handleQuickAddAddress}
              quickAddLabel="إضافة عنوان جديد"
            />
          </div>
        </div>
      </section>

      {/* Admission Data Section */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <ClipboardList size={18} color="var(--color-primary)" />
            <span>بيانات الحجز</span>
          </h2>
          {editingAdmission && (
            <span
              className={`badge ${editingAdmission.status === "admitted" ? "admitted" : "discharged"}`}
            >
              {editingAdmission.status === "admitted" ? "مقيم" : "خروج"}
            </span>
          )}
        </div>

        <div className="form-grid">
          <div className="col-3 field">
            <label className="field-label" htmlFor="adm-num">
              رقم الدخول
            </label>
            <input
              id="adm-num"
              type="text"
              className="input tabular"
              readOnly
              tabIndex={-1}
              value={
                editingAdmission?.admission_number ?? "يُنشأ تلقائيًا عند الحفظ"
              }
            />
          </div>

          <div className="col-3 field">
            <label className="field-label" htmlFor="admitted-at">
              تاريخ ووقت الدخول
            </label>
            <input
              id="admitted-at"
              type="text"
              className="input tabular"
              readOnly
              tabIndex={-1}
              value={
                editingAdmission
                  ? formatLocalDateTime(editingAdmission.admitted_at)
                  : "يُسجّل تلقائيًا وقت الحفظ"
              }
            />
          </div>

          <div className="col-6">
            <SearchableCombobox
              label="نوع الحجز"
              required
              placeholder="مثال: طوارئ، داخلي، عناية مركزة..."
              value={admissionTypeText}
              selectedId={admissionTypeId || null}
              options={admissionTypeOptions}
              onInputChange={(text) => {
                setAdmissionTypeText(text);
                setAdmissionTypeId("");
              }}
              onSelect={(opt) => {
                setAdmissionTypeId(opt.id);
                setAdmissionTypeText(opt.label);
              }}
              error={errors.admissionTypeId}
            />
          </div>

          <div className="col-6">
            <LinkedCodeNameField
              label="القسم (كود + اسم)"
              required
              items={masterData.departments}
              selectedId={departmentId}
              onChange={setDepartmentId}
              codePlaceholder="ER"
              namePlaceholder="ابحث عن القسم بالكود أو الاسم..."
              error={errors.departmentId}
            />
          </div>

          <div className="col-6">
            <LinkedCodeNameField
              label="التشخيص (كود + اسم)"
              items={masterData.diagnoses}
              selectedId={diagnosisId}
              onChange={setDiagnosisId}
              codePlaceholder="J18"
              namePlaceholder="ابحث عن التشخيص بالكود أو الاسم..."
            />
          </div>

          {editingAdmission?.discharged_at && (
            <div className="col-4 field">
              <label className="field-label">تاريخ ووقت الخروج</label>
              <input
                type="text"
                className="input tabular"
                readOnly
                value={formatLocalDateTime(editingAdmission.discharged_at)}
              />
            </div>
          )}

          <div className={editingAdmission?.discharged_at ? "col-8 field" : "col-12 field"}>
            <label className="field-label" htmlFor="notes">
              ملاحظات (اختياري)
            </label>
            <textarea
              id="notes"
              className="textarea"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="أي ملاحظات سريرية أو إدارية مختصرة..."
            />
          </div>
        </div>

        <div className="form-footer">
          <div className="draft-badge">
            {!isEditMode && draftSavedAt ? (
              <span>تم حفظ المسودة محليًا تلقائيًا</span>
            ) : (
              <span>اضغط <kbd className="kbd">F1</kbd> للحفظ السريع</span>
            )}
          </div>

          <div style={{ display: "flex", gap: 10 }}>
            {!isEditMode && (
              <button
                type="button"
                className="btn"
                onClick={handleReset}
                disabled={submitting}
              >
                <RotateCcw size={15} />
                <span>مسح النموذج (F5)</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => void handleSubmit()}
              disabled={submitting}
            >
              <Save size={17} />
              <span>
                {submitting
                  ? "جاري الحفظ..."
                  : isEditMode
                    ? "حفظ التعديلات (F1)"
                    : "حفظ (F1)"}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Print confirmation popup after successful save */}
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
