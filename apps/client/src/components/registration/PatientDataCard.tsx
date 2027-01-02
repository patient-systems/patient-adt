import { UserRound } from "lucide-react";
import type { Gender } from "../../types/api";
import { normalizeDigits } from "../../utils/nationalId";
import { SearchableCombobox, type ComboboxOption } from "../SearchableCombobox";

interface PatientDataCardProps {
  existingPatientId: string | null;
  medicalNumber: string;
  fullName: string;
  phone: string;
  nationalId: string;
  gender: Gender | "";
  ageYears: string;
  dateOfBirth: string;
  addressId: string | null;
  addressText: string;
  patientOptions: ComboboxOption[];
  addressOptions: ComboboxOption[];
  errors: Record<string, string>;
  nationalIdError: string | null;
  nationalIdInfo: string | null;
  isEditMode: boolean;
  nameInputRef: React.RefObject<HTMLInputElement | null>;
  onFullNameChange: (text: string) => void;
  onPatientRemoteSearch: (q: string) => void;
  onPatientSelect: (opt: ComboboxOption) => void;
  onPhoneChange: (val: string) => void;
  onNationalIdChange: (raw: string) => void;
  onGenderChange: (val: Gender | "") => void;
  onAgeChange: (raw: string) => void;
  onDobChange: (val: string) => void;
  onAddressInputChange: (text: string) => void;
  onAddressSelect: (opt: ComboboxOption) => void;
  onQuickAddAddress: (name: string) => Promise<void>;
}

export function PatientDataCard({
  existingPatientId,
  medicalNumber,
  fullName,
  phone,
  nationalId,
  gender,
  ageYears,
  dateOfBirth,
  addressId,
  addressText,
  patientOptions,
  addressOptions,
  errors,
  nationalIdError,
  nationalIdInfo,
  isEditMode,
  nameInputRef,
  onFullNameChange,
  onPatientRemoteSearch,
  onPatientSelect,
  onPhoneChange,
  onNationalIdChange,
  onGenderChange,
  onAgeChange,
  onDobChange,
  onAddressInputChange,
  onAddressSelect,
  onQuickAddAddress,
}: PatientDataCardProps) {
  return (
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
            onInputChange={onFullNameChange}
            onRemoteSearch={onPatientRemoteSearch}
            onSelect={onPatientSelect}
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
            onChange={(e) => onPhoneChange(normalizeDigits(e.target.value))}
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
            onChange={(e) => onNationalIdChange(e.target.value)}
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
            onChange={(e) => onGenderChange(e.target.value as Gender | "")}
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
            onChange={(e) => onAgeChange(e.target.value)}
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
            onChange={(e) => onDobChange(e.target.value)}
          />
        </div>

        <div className="col-12">
          <SearchableCombobox
            label="العنوان"
            placeholder="اختر عنوانًا أو اكتب عنوانًا جديدًا لإضافته سريعًا"
            value={addressText}
            selectedId={addressId}
            options={addressOptions}
            onInputChange={onAddressInputChange}
            onSelect={onAddressSelect}
            onQuickAdd={onQuickAddAddress}
            quickAddLabel="إضافة عنوان جديد"
          />
        </div>
      </div>
    </section>
  );
}
