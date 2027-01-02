import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Archive,
  CalendarDays,
  CheckCircle2,
  Download,
  Edit3,
  LogOut,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  UserCheck,
} from "lucide-react";
import type {
  AdmissionDto,
  PaginatedAdmissionsResponse,
  UserSummary,
} from "../types/api";
import { formatLocalDateTime } from "../utils/format";
import { exportAdmissionsCsv } from "../utils/csvExport";
import { ConfirmModal } from "./ConfirmModal";

interface HomeTabProps {
  api: ReturnType<typeof import("../services/api").createApiClient>;
  user: UserSummary;
  refreshToken: number;
  archivedTrigger?: number;
  onNewAdmission: () => void;
  onEditAdmission: (admission: AdmissionDto) => void;
  onPrintAdmission: (admission: AdmissionDto) => void;
  onNotify: (message: string, isError?: boolean) => void;
}

export function HomeTab({
  api,
  user,
  refreshToken,
  archivedTrigger = 0,
  onNewAdmission,
  onEditAdmission,
  onPrintAdmission,
  onNotify,
}: HomeTabProps) {
  const isAdmin = user.role === "admin";
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "admitted" | "discharged">("all");
  const [todayOnly, setTodayOnly] = useState(false);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [includeArchived, setIncludeArchived] = useState(archivedTrigger > 0 && isAdmin);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const pageSize = 20;

  const [data, setData] = useState<PaginatedAdmissionsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Action modals
  const [dischargeTarget, setDischargeTarget] = useState<AdmissionDto | null>(null);
  const [dischargeNotes, setDischargeNotes] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<AdmissionDto | null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (archivedTrigger > 0 && isAdmin) {
      setIncludeArchived(true);
      setPage(1);
    }
  }, [archivedTrigger, isAdmin]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listAdmissions({
        search: debouncedSearch,
        status: statusFilter,
        todayOnly,
        fromDate: todayOnly ? undefined : fromDate || undefined,
        toDate: todayOnly ? undefined : toDate || undefined,
        includeArchived: includeArchived && isAdmin,
        page,
        pageSize,
      });
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "تعذر تحميل سجل الحجوزات.",
      );
    } finally {
      setLoading(false);
    }
  }, [api, debouncedSearch, statusFilter, todayOnly, fromDate, toDate, includeArchived, isAdmin, page]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshToken]);

  async function handleConfirmDischarge() {
    if (!dischargeTarget || actionBusy) return;
    setActionBusy(true);
    try {
      await api.dischargeAdmission(dischargeTarget.id, dischargeNotes);
      onNotify(`تم تسجيل خروج المريض (${dischargeTarget.patient.full_name}).`);
      setDischargeTarget(null);
      setDischargeNotes("");
      await loadData();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "تعذر تسجيل الخروج.",
        true,
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleConfirmArchive() {
    if (!archiveTarget || actionBusy) return;
    if (archiveReason.trim().length < 5) {
      onNotify("يرجى كتابة سبب واضح للإلغاء (5 أحرف على الأقل).", true);
      return;
    }
    setActionBusy(true);
    try {
      await api.softDeleteAdmission(archiveTarget.id, archiveReason.trim());
      onNotify(`تم أرشفة الحجز رقم (${archiveTarget.admission_number}).`);
      setArchiveTarget(null);
      setArchiveReason("");
      await loadData();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "تعذر أرشفة السجل.",
        true,
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleExportCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      const collected: AdmissionDto[] = [];
      let currPage = 1;
      const maxPages = 50; // up to 5,000 rows safely
      while (currPage <= maxPages) {
        const res = await api.listAdmissions({
          search: debouncedSearch,
          status: statusFilter,
          todayOnly,
          fromDate: todayOnly ? undefined : fromDate || undefined,
          toDate: todayOnly ? undefined : toDate || undefined,
          includeArchived: includeArchived && isAdmin,
          page: currPage,
          pageSize: 100,
        });
        collected.push(...res.items);
        if (collected.length >= res.total || res.items.length === 0) break;
        currPage += 1;
      }
      if (collected.length === 0) {
        onNotify("لا توجد سجلات لتصديرها حسب الفلاتر الحالية.", true);
        return;
      }
      exportAdmissionsCsv(collected);
      onNotify(`تم تصدير ${collected.length} سجل إلى ملف Excel (CSV).`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "تعذر تصدير السجلات.",
        true,
      );
    } finally {
      setExporting(false);
    }
  }

  async function handleRestore(admission: AdmissionDto) {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await api.restoreAdmission(admission.id);
      onNotify(`تمت استعادة الحجز رقم (${admission.admission_number}).`);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذرت استعادة السجل.", true);
    } finally {
      setActionBusy(false);
    }
  }

  const counters = data?.counters;
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize));

  return (
    <div>
      {/* Summary Counters */}
      <div className="counters-grid">
        <div className="counter-card">
          <div>
            <p className="counter-label">دخول اليوم</p>
            <p className="counter-value tabular">{counters?.admitted_today ?? 0}</p>
          </div>
          <div className="counter-icon teal">
            <CalendarDays size={20} />
          </div>
        </div>
        <div className="counter-card">
          <div>
            <p className="counter-label">مقيمون حاليًا</p>
            <p className="counter-value tabular">
              {counters?.currently_admitted ?? 0}
            </p>
          </div>
          <div className="counter-icon green">
            <Activity size={20} />
          </div>
        </div>
        <div className="counter-card">
          <div>
            <p className="counter-label">خروج اليوم</p>
            <p className="counter-value tabular">
              {counters?.discharged_today ?? 0}
            </p>
          </div>
          <div className="counter-icon blue">
            <UserCheck size={20} />
          </div>
        </div>
        {isAdmin && (
          <div className="counter-card">
            <div>
              <p className="counter-label">سجلات مؤرشفة</p>
              <p className="counter-value tabular">
                {counters?.archived_count ?? 0}
              </p>
            </div>
            <div className="counter-icon amber">
              <Archive size={20} />
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="banner error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={() => void loadData()}>
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Main Table Card */}
      <div className="card">
        <div className="toolbar">
          <div className="search-box">
            <Search size={16} className="search-icon" />
            <input
              type="text"
              className="input"
              placeholder="ابحث بالاسم، الرقم القومي، الهاتف، رقم الدخول أو القسم..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="filter-chips">
            <button
              type="button"
              className={`chip ${statusFilter === "all" ? "active" : ""}`}
              onClick={() => {
                setStatusFilter("all");
                setPage(1);
              }}
            >
              الكل
            </button>
            <button
              type="button"
              className={`chip ${statusFilter === "admitted" ? "active" : ""}`}
              onClick={() => {
                setStatusFilter("admitted");
                setPage(1);
              }}
            >
              مقيم
            </button>
            <button
              type="button"
              className={`chip ${statusFilter === "discharged" ? "active" : ""}`}
              onClick={() => {
                setStatusFilter("discharged");
                setPage(1);
              }}
            >
              خروج
            </button>
            <button
              type="button"
              className={`chip ${todayOnly ? "active" : ""}`}
              onClick={() => {
                setTodayOnly((v) => !v);
                setFromDate("");
                setToDate("");
                setPage(1);
              }}
            >
              اليوم فقط
            </button>
            <input
              type="date"
              className="input tabular"
              style={{ inlineSize: "auto", paddingBlock: 4, fontSize: 12 }}
              title="من تاريخ (UTC)"
              aria-label="من تاريخ"
              value={fromDate}
              disabled={todayOnly}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
            />
            <input
              type="date"
              className="input tabular"
              style={{ inlineSize: "auto", paddingBlock: 4, fontSize: 12 }}
              title="إلى تاريخ (UTC)"
              aria-label="إلى تاريخ"
              value={toDate}
              disabled={todayOnly}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
            />
            {isAdmin && (
              <button
                type="button"
                className={`chip ${includeArchived ? "active" : ""}`}
                onClick={() => {
                  setIncludeArchived((v) => !v);
                  setPage(1);
                }}
              >
                <Archive size={13} style={{ marginInlineEnd: 4, verticalAlign: "middle" }} />
                إظهار المؤرشف
              </button>
            )}
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn"
              onClick={() => void handleExportCsv()}
              disabled={exporting || loading}
              title="تصدير النتائج الحالية إلى ملف Excel (CSV)"
            >
              <Download size={15} />
              <span>{exporting ? "جاري التصدير..." : "تصدير Excel"}</span>
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void loadData()}
              disabled={loading}
              title="تحديث القائمة (F5)"
            >
              <RefreshCw size={15} />
              <span>تحديث</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onNewAdmission}
            >
              <Plus size={16} />
              <span>تسجيل جديد</span>
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>رقم الدخول</th>
                <th>الرقم الطبي</th>
                <th>اسم المريض</th>
                <th>الرقم القومي</th>
                <th>الهاتف</th>
                <th>النوع</th>
                <th>القسم</th>
                <th>الحالة</th>
                <th>وقت الدخول</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={10} className="empty-state">
                    جاري تحميل البيانات...
                  </td>
                </tr>
              ) : data && data.items.length > 0 ? (
                data.items.map((item) => {
                  const isArchived = Boolean(item.deleted_at);
                  return (
                    <tr
                      key={item.id}
                      className={isArchived ? "archived-row" : undefined}
                    >
                      <td className="tabular" style={{ fontWeight: 700 }}>
                        {item.admission_number}
                      </td>
                      <td className="tabular">{item.patient.medical_number}</td>
                      <td style={{ fontWeight: 600 }}>
                        {item.patient.full_name}
                        {isArchived && item.deleted_reason && (
                          <div className="field-error" style={{ fontSize: 11 }}>
                            سبب الأرشفة: {item.deleted_reason}
                          </div>
                        )}
                      </td>
                      <td className="tabular">{item.patient.national_id ?? "—"}</td>
                      <td className="tabular">{item.patient.phone ?? "—"}</td>
                      <td>{item.admission_type_name}</td>
                      <td>
                        <span>{item.department_name}</span>{" "}
                        <span className="field-hint tabular" dir="ltr">
                          ({item.department_code})
                        </span>
                      </td>
                      <td>
                        {isArchived ? (
                          <span className="badge archived">مؤرشف</span>
                        ) : item.status === "admitted" ? (
                          <span className="badge admitted">
                            <CheckCircle2 size={12} />
                            مقيم
                          </span>
                        ) : (
                          <span className="badge discharged">خروج</span>
                        )}
                      </td>
                      <td className="tabular" style={{ whiteSpace: "nowrap" }}>
                        {formatLocalDateTime(item.admitted_at)}
                      </td>
                      <td>
                        <div className="row-actions">
                          {!isArchived && (
                            <>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                title="عرض / تعديل"
                                onClick={() => onEditAdmission(item)}
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                title="طباعة التذكرة"
                                onClick={() => onPrintAdmission(item)}
                              >
                                <Printer size={14} />
                              </button>
                              {item.status === "admitted" && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  title="تسجيل خروج"
                                  onClick={() => {
                                    setDischargeTarget(item);
                                    setDischargeNotes("");
                                  }}
                                >
                                  <LogOut size={13} />
                                  <span>خروج</span>
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ color: "var(--color-danger)" }}
                                  title="إلغاء / أرشفة"
                                  onClick={() => {
                                    setArchiveTarget(item);
                                    setArchiveReason("");
                                  }}
                                >
                                  <Archive size={14} />
                                </button>
                              )}
                            </>
                          )}
                          {isArchived && isAdmin && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => void handleRestore(item)}
                            >
                              <RotateCcw size={13} />
                              <span>استعادة</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={10} className="empty-state">
                    لا توجد سجلات مطابقة لمعايير البحث الحالية.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="pagination">
          <span>
            إجمالي السجلات: <strong className="tabular">{data?.total ?? 0}</strong>
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              السابق
            </button>
            <span className="tabular">
              صفحة {page} من {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              التالي
            </button>
          </div>
        </div>
      </div>

      {/* Discharge Modal */}
      <ConfirmModal
        open={Boolean(dischargeTarget)}
        title="تأكيد تسجيل الخروج"
        description={
          dischargeTarget
            ? `هل تريد تسجيل خروج المريض "${dischargeTarget.patient.full_name}" (رقم الدخول ${dischargeTarget.admission_number})؟`
            : undefined
        }
        confirmLabel="تأكيد الخروج"
        cancelLabel="إلغاء"
        busy={actionBusy}
        onConfirm={() => void handleConfirmDischarge()}
        onCancel={() => setDischargeTarget(null)}
      >
        <div className="field">
          <label className="field-label" htmlFor="discharge-notes">
            ملاحظات الخروج (اختياري)
          </label>
          <textarea
            id="discharge-notes"
            className="textarea"
            rows={2}
            value={dischargeNotes}
            onChange={(e) => setDischargeNotes(e.target.value)}
            placeholder="مثال: تحسن وخروج حسب توجيهات الطبيب"
            autoFocus
          />
        </div>
      </ConfirmModal>

      {/* Soft Delete / Archive Modal (Admin Only) */}
      <ConfirmModal
        open={Boolean(archiveTarget)}
        title="أرشفة / إلغاء سجل حجز"
        description={
          archiveTarget
            ? `لن يتم حذف السجل نهائيًا من قاعدة البيانات. يرجى توضيح سبب إلغاء الحجز رقم ${archiveTarget.admission_number}.`
            : undefined
        }
        confirmLabel="تأكيد الأرشفة"
        cancelLabel="تراجع"
        variant="danger"
        busy={actionBusy}
        onConfirm={() => void handleConfirmArchive()}
        onCancel={() => setArchiveTarget(null)}
      >
        <div className="field">
          <label className="field-label" htmlFor="archive-reason">
            <span>سبب الإلغاء</span>
            <span className="required-mark">*</span>
          </label>
          <textarea
            id="archive-reason"
            className="textarea"
            rows={3}
            value={archiveReason}
            onChange={(e) => setArchiveReason(e.target.value)}
            placeholder="اكتب السبب (5 أحرف على الأقل)..."
            required
            autoFocus
          />
        </div>
      </ConfirmModal>
    </div>
  );
}
