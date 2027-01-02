import { ClipboardList, RotateCcw, Save } from "lucide-react";
import type { AdmissionDto, MasterDataBundle } from "../../types/api";
import { formatLocalDateTime } from "../../utils/format";
import { LinkedCodeNameField } from "../LinkedCodeNameField";
import { SearchableCombobox, type ComboboxOption } from "../SearchableCombobox";

interface AdmissionDataCardProps {
  editingAdmission: AdmissionDto | null;
  masterData: MasterDataBundle;
  admissionTypeId: string;
  admissionTypeText: string;
  admissionTypeOptions: ComboboxOption[];
  departmentId: string;
  diagnosisId: string;
  notes: string;
  errors: Record<string, string>;
  draftSavedAt: string | null;
  submitting: boolean;
  onAdmissionTypeInputChange: (text: string) => void;
  onAdmissionTypeSelect: (opt: ComboboxOption) => void;
  onDepartmentChange: (id: string) => void;
  onDiagnosisChange: (id: string) => void;
  onNotesChange: (text: string) => void;
  onReset: () => void;
  onSubmit: () => void;
}

export function AdmissionDataCard({
  editingAdmission,
  masterData,
  admissionTypeId,
  admissionTypeText,
  admissionTypeOptions,
  departmentId,
  diagnosisId,
  notes,
  errors,
  draftSavedAt,
  submitting,
  onAdmissionTypeInputChange,
  onAdmissionTypeSelect,
  onDepartmentChange,
  onDiagnosisChange,
  onNotesChange,
  onReset,
  onSubmit,
}: AdmissionDataCardProps) {
  const isEditMode = Boolean(editingAdmission);

  return (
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
            onInputChange={onAdmissionTypeInputChange}
            onSelect={onAdmissionTypeSelect}
            error={errors.admissionTypeId}
          />
        </div>

        <div className="col-6">
          <LinkedCodeNameField
            label="القسم (كود + اسم)"
            required
            items={masterData.departments}
            selectedId={departmentId}
            onChange={onDepartmentChange}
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
            onChange={onDiagnosisChange}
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
            onChange={(e) => onNotesChange(e.target.value)}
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
              onClick={onReset}
              disabled={submitting}
            >
              <RotateCcw size={15} />
              <span>مسح النموذج (F5)</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={onSubmit}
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
  );
}
