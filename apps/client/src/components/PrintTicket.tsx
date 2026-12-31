import type { AdmissionDto, PrintMode } from "../types/api";
import { formatLocalDate, formatLocalDateTime } from "../utils/format";

interface PrintTicketProps {
  admission: AdmissionDto | null;
  hospitalName: string;
  mode: PrintMode;
}

export function PrintTicket({ admission, hospitalName, mode }: PrintTicketProps) {
  if (!admission) return null;

  const genderLabel =
    admission.patient.gender === "male"
      ? "ذكر"
      : admission.patient.gender === "female"
        ? "أنثى"
        : "—";

  const statusLabel = admission.status === "admitted" ? "مقيم / داخل" : "خروج";

  if (mode === "thermal_80mm") {
    return (
      <div className="print-only">
        <div className="ticket-thermal">
          <div className="ticket-header">
            <p className="ticket-hospital">{hospitalName}</p>
            <p className="ticket-app-name">تذكرة دخول وخروج المرضى</p>
          </div>
          <div className="ticket-thermal-number tabular">
            رقم الدخول: {admission.admission_number}
          </div>
          <div className="ticket-thermal-row">
            <span>الرقم الطبي</span>
            <strong className="tabular">{admission.patient.medical_number}</strong>
          </div>
          <div className="ticket-thermal-row">
            <span>اسم المريض</span>
            <strong>{admission.patient.full_name}</strong>
          </div>
          {admission.patient.national_id && (
            <div className="ticket-thermal-row">
              <span>الرقم القومي</span>
              <strong className="tabular">{admission.patient.national_id}</strong>
            </div>
          )}
          <div className="ticket-thermal-row">
            <span>الجنس / العمر</span>
            <strong>
              {genderLabel}
              {admission.patient.age_years != null
                ? ` - ${admission.patient.age_years} سنة`
                : ""}
            </strong>
          </div>
          <div className="ticket-thermal-row">
            <span>نوع الحجز</span>
            <strong>{admission.admission_type_name}</strong>
          </div>
          <div className="ticket-thermal-row">
            <span>القسم</span>
            <strong>
              {admission.department_name} ({admission.department_code})
            </strong>
          </div>
          {admission.diagnosis_name && (
            <div className="ticket-thermal-row">
              <span>التشخيص</span>
              <strong>{admission.diagnosis_name}</strong>
            </div>
          )}
          <div className="ticket-thermal-row">
            <span>الحالة</span>
            <strong>{statusLabel}</strong>
          </div>
          <div className="ticket-thermal-row">
            <span>تاريخ الدخول</span>
            <strong className="tabular">
              {formatLocalDateTime(admission.admitted_at)}
            </strong>
          </div>
          {admission.discharged_at && (
            <div className="ticket-thermal-row">
              <span>تاريخ الخروج</span>
              <strong className="tabular">
                {formatLocalDateTime(admission.discharged_at)}
              </strong>
            </div>
          )}
          <div className="ticket-thermal-footer">
            <div>المسجّل: {admission.created_by_name ?? "—"}</div>
            <div>نتمنى لكم الشفاء العاجل</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="print-only">
      <div className="ticket-a4">
        <div className="ticket-header">
          <p className="ticket-hospital">{hospitalName}</p>
          <p className="ticket-app-name">نظام دخول وخروج المرضى — تذكرة حجز رسمية</p>
        </div>

        <div className="ticket-badge-row tabular">
          <span>رقم الدخول: {admission.admission_number}</span>
          <span>الرقم الطبي: {admission.patient.medical_number}</span>
          <span>الحالة: {statusLabel}</span>
        </div>

        <div className="ticket-grid">
          <div className="ticket-field full">
            <div className="ticket-field-label">اسم المريض</div>
            <div className="ticket-field-value">{admission.patient.full_name}</div>
          </div>
          <div className="ticket-field">
            <div className="ticket-field-label">الرقم القومي</div>
            <div className="ticket-field-value tabular">
              {admission.patient.national_id ?? "—"}
            </div>
          </div>
          <div className="ticket-field">
            <div className="ticket-field-label">رقم الهاتف</div>
            <div className="ticket-field-value tabular">
              {admission.patient.phone ?? "—"}
            </div>
          </div>
          <div className="ticket-field">
            <div className="ticket-field-label">الجنس</div>
            <div className="ticket-field-value">{genderLabel}</div>
          </div>
          <div className="ticket-field">
            <div className="ticket-field-label">العمر / تاريخ الميلاد</div>
            <div className="ticket-field-value tabular">
              {admission.patient.age_years != null
                ? `${admission.patient.age_years} سنة`
                : "—"}{" "}
              ({formatLocalDate(admission.patient.date_of_birth)})
            </div>
          </div>
          <div className="ticket-field full">
            <div className="ticket-field-label">العنوان</div>
            <div className="ticket-field-value">
              {admission.patient.address_name ?? "—"}
            </div>
          </div>
          <div className="ticket-field">
            <div className="ticket-field-label">نوع الحجز</div>
            <div className="ticket-field-value">
              {admission.admission_type_name}
            </div>
          </div>
          <div className="ticket-field">
            <div className="ticket-field-label">القسم</div>
            <div className="ticket-field-value">
              {admission.department_name} ({admission.department_code})
            </div>
          </div>
          <div className="ticket-field full">
            <div className="ticket-field-label">التشخيص المبدئي</div>
            <div className="ticket-field-value">
              {admission.diagnosis_name
                ? `${admission.diagnosis_name} (${admission.diagnosis_code ?? ""})`
                : "—"}
            </div>
          </div>
          <div className="ticket-field">
            <div className="ticket-field-label">تاريخ ووقت الدخول</div>
            <div className="ticket-field-value tabular">
              {formatLocalDateTime(admission.admitted_at)}
            </div>
          </div>
          <div className="ticket-field">
            <div className="ticket-field-label">تاريخ ووقت الخروج</div>
            <div className="ticket-field-value tabular">
              {formatLocalDateTime(admission.discharged_at)}
            </div>
          </div>
          {admission.notes && (
            <div className="ticket-field full">
              <div className="ticket-field-label">ملاحظات</div>
              <div className="ticket-field-value">{admission.notes}</div>
            </div>
          )}
        </div>

        <div className="ticket-footer">
          <span>موظف التسجيل: {admission.created_by_name ?? "—"}</span>
          <span>تاريخ الطباعة: {formatLocalDateTime(new Date().toISOString())}</span>
        </div>
      </div>
    </div>
  );
}
