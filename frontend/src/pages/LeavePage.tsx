import { useCallback, useEffect, useMemo, useState, FormEvent } from 'react';
import {
  LeaveDetail,
  LeaveSummary,
  createLeave,
  deleteLeave,
  getLeaveDetail,
  getLeaveSummaries,
  leaveStartOf,
  setSeniorityDate,
  suggestLeaveDays,
} from '../api/leave';
import { isApiError } from '../api/employee';
import { useCategories } from '../context/CategoryContext';
import { useToast } from '../context/ToastContext';
import { PanelLoader } from '../components/Loaders';
import { IconCalendar, IconClose, IconInbox, IconInfo, IconPlus, IconSearch, IconTrash } from '../components/Icons';

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { timeZone: 'UTC' });
const formatDays = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1).replace('.', ',')} gün`;
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** İşe girişten hesap tarihine kadar geçen süre: "3 yıl 4 ay" */
function seniorityText(startIso: string, asOfIso: string): string {
  const s = new Date(startIso);
  const a = new Date(asOfIso);
  let months = (a.getUTCFullYear() - s.getUTCFullYear()) * 12 + (a.getUTCMonth() - s.getUTCMonth());
  if (a.getUTCDate() < s.getUTCDate()) months -= 1;
  if (months < 0) return '-';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m} ay`;
  return m === 0 ? `${y} yıl` : `${y} yıl ${m} ay`;
}

function RemainingBadge({ days }: { days: number }) {
  const cls = days < 0 ? 'badge-danger' : days === 0 ? 'badge-neutral' : 'badge-success';
  return <span className={`badge ${cls}`}>{formatDays(days)}</span>;
}

// ---------------------------------------------------------------- Detay penceresi

function LeaveDetailModal({
  employeeId,
  onClose,
  onChanged,
}: {
  employeeId: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { showToast } = useToast();
  const [detail, setDetail] = useState<LeaveDetail | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [startDate, setStartDate] = useState(todayStr());
  const [endDate, setEndDate] = useState(todayStr());
  const [days, setDays] = useState(String(suggestLeaveDays(todayStr(), todayStr())));
  const [daysTouched, setDaysTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [seniorityInput, setSeniorityInput] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await getLeaveDetail(employeeId);
      setDetail(d);
      setSeniorityInput(leaveStartOf(d.employee).split('T')[0]);
    } catch {
      showToast('İzin bilgileri yüklenemedi', 'error');
    }
  }, [employeeId, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  // Gün sayısı elle değiştirilmediyse tarihlere göre önerilir (Pazarlar hariç)
  useEffect(() => {
    if (!daysTouched) setDays(String(suggestLeaveDays(startDate, endDate)));
  }, [startDate, endDate, daysTouched]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    const parsedDays = parseFloat(days.replace(',', '.'));
    const next: Record<string, string> = {};
    if (!startDate) next.startDate = 'Başlangıç tarihi zorunludur';
    if (!endDate) next.endDate = 'Bitiş tarihi zorunludur';
    if (startDate && endDate && endDate < startDate) next.endDate = 'Bitiş başlangıçtan önce olamaz';
    if (!Number.isFinite(parsedDays) || parsedDays <= 0) next.days = "Gün 0'dan büyük olmalıdır";
    else if (!Number.isInteger(parsedDays * 2)) next.days = 'Tam veya yarım gün girin';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setIsSaving(true);
    try {
      await createLeave({ employeeId, startDate, endDate, days: parsedDays, description: description.trim() || null });
      showToast('İzin kaydedildi', 'success');
      setDescription('');
      setDaysTouched(false);
      await load();
      onChanged();
    } catch (err) {
      showToast(isApiError(err) ? err.message : 'İzin kaydedilemedi', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const saveSeniority = async (value: string | null) => {
    setIsSaving(true);
    try {
      await setSeniorityDate(employeeId, value);
      showToast(value ? 'Kıdem başlangıcı kaydedildi' : 'Kıdem başlangıcı işe giriş tarihine döndü', 'success');
      await load();
      onChanged();
    } catch (err) {
      showToast(isApiError(err) ? err.message : 'Kaydedilemedi', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string, label: string) => {
    if (!window.confirm(`${label} izin kaydı silinsin mi?`)) return;
    setIsSaving(true);
    try {
      await deleteLeave(id);
      showToast('İzin kaydı silindi', 'success');
      await load();
      onChanged();
    } catch (err) {
      showToast(isApiError(err) ? err.message : 'Silinemedi', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !isSaving && onClose()}>
      <div className="modal-panel max-w-2xl max-h-[92vh] flex flex-col">
        <div className="modal-header">
          <div className="min-w-0">
            <h2 className="modal-title truncate">{detail?.employee.fullName ?? 'Yıllık İzin'}</h2>
            {detail && (
              <p className="mt-0.5 text-sm text-ink-500">
                İşe giriş {formatDate(detail.employee.startDate)} · Kıdem{' '}
                {seniorityText(leaveStartOf(detail.employee), detail.asOf)}
                {detail.employee.endDate && ` · Çıkış ${formatDate(detail.employee.endDate)}`}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="btn-icon" aria-label="Kapat" disabled={isSaving}>
            <IconClose />
          </button>
        </div>

        {!detail ? (
          <div className="p-10"><PanelLoader /></div>
        ) : (
          <div className="flex-1 overflow-y-auto">
            <div className="grid grid-cols-3 gap-3 px-6 pt-5">
              <div className="stat-tile">
                <div className="stat-label">Hak Edilen</div>
                <div className="stat-value">{formatDays(detail.earnedDays)}</div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Kullanılan</div>
                <div className="stat-value">{formatDays(detail.usedDays)}</div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Kalan</div>
                <div className={`stat-value ${detail.remainingDays < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                  {formatDays(detail.remainingDays)}
                </div>
              </div>
            </div>
            <div className="mx-6 mt-4 rounded-xl border border-ink-200/70 px-3.5 py-3">
              <label htmlFor="leave_seniority" className="form-label">Kıdem başlangıcı (izin hesabı)</label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="leave_seniority"
                  type="date"
                  value={seniorityInput}
                  onChange={(e) => setSeniorityInput(e.target.value)}
                  className="field w-auto"
                  disabled={isSaving}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={isSaving || !seniorityInput || seniorityInput === leaveStartOf(detail.employee).split('T')[0]}
                  onClick={() => saveSeniority(seniorityInput)}
                >
                  Kaydet
                </button>
                {detail.employee.seniorityDate && (
                  <button type="button" className="link-action text-sm" disabled={isSaving} onClick={() => saveSeniority(null)}>
                    İşe giriş tarihine dön
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs text-ink-500">
                Çalışan sisteme eklenmeden önce işe başladıysa gerçek başlangıç tarihini buraya yaz.
                Sadece izin hesabını etkiler, puantaja dokunmaz.
              </p>
            </div>

            {detail.nextAccrual && (
              <p className="px-6 pt-3 text-sm text-ink-600">
                Sonraki hak: <strong>{formatDate(detail.nextAccrual.accrualDate)}</strong> tarihinde{' '}
                <strong>{formatDays(detail.nextAccrual.days)}</strong> ({detail.nextAccrual.serviceYear}. hizmet yılı)
              </p>
            )}

            <div className="grid gap-5 px-6 py-5 md:grid-cols-2">
              <section>
                <h3 className="mb-2 text-sm font-bold text-ink-800">Hak ediş geçmişi</h3>
                {detail.accruals.length === 0 ? (
                  <p className="text-sm text-ink-500">Henüz 1 yıllık hizmet dolmadı.</p>
                ) : (
                  <ul className="divide-y divide-ink-200/60 rounded-xl border border-ink-200/70 text-sm">
                    {[...detail.accruals].reverse().map((a) => (
                      <li key={a.serviceYear} className="flex justify-between px-3 py-2">
                        <span className="text-ink-600">
                          {a.serviceYear}. yıl · {formatDate(a.accrualDate)}
                        </span>
                        <span className="font-semibold text-ink-900">{formatDays(a.days)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="mb-2 text-sm font-bold text-ink-800">Kullanılan izinler</h3>
                {detail.records.length === 0 ? (
                  <div className="flex items-center gap-2 text-sm text-ink-500">
                    <IconInbox className="h-5 w-5 text-ink-300" />
                    Kayıt yok.
                  </div>
                ) : (
                  <ul className="divide-y divide-ink-200/60 rounded-xl border border-ink-200/70 text-sm">
                    {detail.records.map((r) => {
                      const range = `${formatDate(r.startDate)} – ${formatDate(r.endDate)}`;
                      return (
                        <li key={r.id} className="flex items-start justify-between gap-2 px-3 py-2">
                          <div className="min-w-0">
                            <div className="text-ink-900">{range}</div>
                            {r.description && <div className="break-words text-xs text-ink-500">{r.description}</div>}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-semibold text-ink-900">{formatDays(r.days)}</span>
                            <button
                              type="button"
                              className="link-danger"
                              onClick={() => handleDelete(r.id, range)}
                              disabled={isSaving}
                              aria-label="İzin kaydını sil"
                            >
                              <IconTrash className="h-4 w-4" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>

            <form onSubmit={handleAdd} className="space-y-3 border-t border-ink-200/70 bg-ink-50/60 px-6 py-4">
              <h3 className="text-sm font-bold text-ink-800">Kullanılan izin ekle</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="leave_start" className="form-label">Başlangıç *</label>
                  <input id="leave_start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}
                    className={`field ${errors.startDate ? 'field-invalid' : ''}`} disabled={isSaving} />
                  {errors.startDate && <p className="form-error">{errors.startDate}</p>}
                </div>
                <div>
                  <label htmlFor="leave_end" className="form-label">Bitiş *</label>
                  <input id="leave_end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)}
                    className={`field ${errors.endDate ? 'field-invalid' : ''}`} disabled={isSaving} />
                  {errors.endDate && <p className="form-error">{errors.endDate}</p>}
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label htmlFor="leave_days" className="form-label">Gün *</label>
                  <input id="leave_days" type="number" min="0.5" step="0.5" value={days}
                    onChange={(e) => { setDays(e.target.value); setDaysTouched(true); }}
                    className={`field ${errors.days ? 'field-invalid' : ''}`} disabled={isSaving} />
                  {errors.days && <p className="form-error">{errors.days}</p>}
                </div>
              </div>
              <div>
                <label htmlFor="leave_desc" className="form-label">Açıklama</label>
                <input id="leave_desc" type="text" maxLength={200} value={description}
                  onChange={(e) => setDescription(e.target.value)} placeholder="Örn: Yaz izni"
                  className="field" disabled={isSaving} />
              </div>
              <p className="text-xs text-ink-500">
                Gün sayısı tarihlere göre Pazar günleri hariç önerilir; resmi tatil varsa elle düşebilirsin.
              </p>
              <div className="flex justify-end">
                <button type="submit" className="btn btn-primary" disabled={isSaving}>
                  <IconPlus className="h-4 w-4" />
                  {isSaving ? 'Kaydediliyor...' : 'İzni Kaydet'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Sayfa

export default function LeavePage() {
  const { showToast } = useToast();
  const { labelOf } = useCategories();
  const [summaries, setSummaries] = useState<LeaveSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [openEmployeeId, setOpenEmployeeId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSummaries(await getLeaveSummaries());
    } catch (err) {
      showToast(isApiError(err) ? err.message : 'İzin bilgileri yüklenemedi', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return summaries.filter(
      (s) =>
        (showInactive || !s.employee.endDate) &&
        (!q || s.employee.fullName.toLocaleLowerCase('tr-TR').includes(q))
    );
  }, [summaries, search, showInactive]);

  const activeCount = summaries.filter((s) => !s.employee.endDate).length;

  return (
    <div className="space-y-6">
      <header className="page-header">
        <div className="flex items-start gap-4">
          <span className="title-icon">
            <IconCalendar className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h1 className="page-title">
              Yıllık İzin
              <span className="badge badge-neutral">{activeCount} aktif çalışan</span>
            </h1>
            <p className="page-desc">
              Hak edilen izin kıdem başlangıcına (girilmediyse işe giriş tarihine) göre otomatik
              hesaplanır. Kullanılan izinleri ve kıdem başlangıcını çalışanın satırına tıklayarak girebilirsin.
            </p>
          </div>
        </div>
      </header>

      <div className="alert alert-info items-start text-sm">
        <IconInfo className="mt-0.5 h-[18px] w-[18px] shrink-0" />
        <span>
          İş Kanunu md. 53: hizmet süresi 1–5 yıl (5 dahil) olanlara yılda <strong>14 gün</strong>, 5–15 yıl
          arası olanlara <strong>20 gün</strong>, 15 yıl ve üzeri olanlara <strong>26 gün</strong>. İzin her
          işe giriş yıl dönümünde hak edilir. 18 yaş altı ve 50 yaş üstü için en az 20 gün kuralı doğum
          tarihi tutulmadığından uygulanmaz.
        </span>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-ink-200/70 px-5 py-4">
          <div className="relative min-w-[220px] flex-1">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <label htmlFor="leave_search" className="sr-only">Çalışan ara</label>
            <input id="leave_search" type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Çalışan ara..." className="field pl-9" />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-700">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)}
              className="h-4 w-4 rounded border-ink-300" />
            Ayrılanları da göster
          </label>
        </div>

        {isLoading ? (
          <div className="p-10"><PanelLoader /></div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-10 text-sm text-ink-500">
            <IconInbox className="h-6 w-6 text-ink-300" />
            Gösterilecek çalışan yok.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-ink-200/60">
              <thead className="thead">
                <tr>
                  <th className="th">Çalışan</th>
                  <th className="th">Kıdem Başlangıcı</th>
                  <th className="th">Kıdem</th>
                  <th className="th-right">Hak Edilen</th>
                  <th className="th-right">Kullanılan</th>
                  <th className="th-right">Kalan</th>
                  <th className="th">Sonraki Hak</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-200/60">
                {visible.map((s) => (
                  <tr
                    key={s.employee.id}
                    className={`cursor-pointer hover:bg-brand-50/40 ${s.employee.endDate ? 'bg-ink-50/60' : ''}`}
                    onClick={() => setOpenEmployeeId(s.employee.id)}
                  >
                    <td className="px-6 py-3 text-sm">
                      <button type="button" className="text-left font-semibold text-ink-900 hover:text-brand-700"
                        onClick={(e) => { e.stopPropagation(); setOpenEmployeeId(s.employee.id); }}>
                        {s.employee.fullName}
                      </button>
                      <div className="text-xs text-ink-500">
                        {labelOf(s.employee.workArea)}
                        {s.employee.endDate && <span className="ml-1 text-rose-600">· Çıkış {formatDate(s.employee.endDate)}</span>}
                      </div>
                    </td>
                    <td className="px-6 py-3 text-sm whitespace-nowrap text-ink-600">
                      {formatDate(leaveStartOf(s.employee))}
                      {!s.employee.seniorityDate && <div className="text-xs text-ink-400">işe giriş tarihi</div>}
                    </td>
                    <td className="px-6 py-3 text-sm whitespace-nowrap text-ink-600">{seniorityText(leaveStartOf(s.employee), s.asOf)}</td>
                    <td className="px-6 py-3 text-sm whitespace-nowrap text-right text-ink-900">{formatDays(s.earnedDays)}</td>
                    <td className="px-6 py-3 text-sm whitespace-nowrap text-right text-ink-900">{formatDays(s.usedDays)}</td>
                    <td className="px-6 py-3 text-sm whitespace-nowrap text-right"><RemainingBadge days={s.remainingDays} /></td>
                    <td className="px-6 py-3 text-sm whitespace-nowrap text-ink-600">
                      {s.nextAccrual ? `${formatDate(s.nextAccrual.accrualDate)} · +${s.nextAccrual.days} gün` : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {openEmployeeId && (
        <LeaveDetailModal employeeId={openEmployeeId} onClose={() => setOpenEmployeeId(null)} onChanged={load} />
      )}
    </div>
  );
}
