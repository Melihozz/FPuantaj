import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  CreateDebtInput,
  DebtDetail,
  DebtScheduleRow,
  DebtSummary,
  addDebtPayment,
  createDebt,
  deleteDebt,
  deleteDebtPayment,
  getDebt,
  getDebts,
  setDebtMonth,
  updateDebt,
} from '../api/debt';
import { Employee, getAllEmployees, isApiError } from '../api/employee';
import { MONTH_NAMES, formatCurrency } from '../api/payroll';
import { useCategories } from '../context/CategoryContext';
import { useToast } from '../context/ToastContext';
import { PanelLoader } from '../components/Loaders';
import EmployeeSearchSelect, { EmployeeOption } from '../components/EmployeeSearchSelect';
import { IconClose, IconInbox, IconInfo, IconPlus, IconSearch, IconTrash, IconWallet } from '../components/Icons';

const parseMoney = (raw: string) => {
  const n = parseFloat(raw.replace(/\./g, '').replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const formatDate = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { timeZone: 'UTC' });
const monthLabel = (m: { month: number; year: number }) => `${MONTH_NAMES[m.month]} ${m.year}`;
const errorText = (err: unknown, fallback: string) => {
  if (!isApiError(err)) return fallback;
  const first = err.details && Object.values(err.details)[0]?.[0];
  return first || err.message || fallback;
};

/** Girilen değerlerle kaç ay sürer (önizleme; atlanan ay yok varsayımıyla) */
function previewMonths(total: number, monthly: number) {
  if (total <= 0 || monthly <= 0) return 0;
  return Math.ceil(total / monthly - 1e-9);
}

// ---------------------------------------------------------------- Yeni borç

function CreateDebtModal({ onClose, onCreated }: { onClose: () => void; onCreated: (d: DebtDetail) => void }) {
  const { labelOf } = useCategories();
  const { showToast } = useToast();
  const now = new Date();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [total, setTotal] = useState('');
  const [monthly, setMonthly] = useState('');
  const [startMonth, setStartMonth] = useState(now.getMonth() + 1);
  const [startYear, setStartYear] = useState(now.getFullYear());
  const [givenDate, setGivenDate] = useState(todayStr());
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    getAllEmployees()
      .then((all) => setEmployees(all.filter((e) => !e.endDate)))
      .catch(() => showToast('Çalışanlar yüklenemedi', 'error'));
  }, [showToast]);

  const options: EmployeeOption[] = employees.map((e) => ({ id: e.id, name: e.fullName, area: labelOf(e.workArea) }));
  const totalN = parseMoney(total);
  const monthlyN = parseMoney(monthly);
  const months = previewMonths(totalN, monthlyN);
  const endKey = startYear * 12 + (startMonth - 1) + Math.max(0, months - 1);
  const yearOptions = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1, now.getFullYear() + 2];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const v: Record<string, string> = {};
    if (!employeeId) v.employeeId = 'Çalışan seçin';
    if (totalN <= 0) v.totalAmount = "Borç tutarı 0'dan büyük olmalıdır";
    if (monthlyN <= 0) v.monthlyAmount = "Aylık kesinti 0'dan büyük olmalıdır";
    if (!description.trim()) v.description = 'Açıklama zorunludur';
    setErrors(v);
    if (Object.keys(v).length) return;
    const input: CreateDebtInput = {
      employeeId,
      totalAmount: totalN,
      monthlyAmount: monthlyN,
      startMonth,
      startYear,
      description: description.trim(),
      givenDate,
    };
    setIsSaving(true);
    try {
      onCreated(await createDebt(input));
      showToast('Borç kaydedildi', 'success');
    } catch (err) {
      showToast(errorText(err, 'Borç kaydedilemedi'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-panel max-w-lg">
        <div className="modal-header">
          <h2 className="modal-title">Yeni Borç</h2>
          <button type="button" onClick={onClose} className="btn-icon" aria-label="Kapat" disabled={isSaving}>
            <IconClose />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-4 p-6">
          <div>
            <label htmlFor="debt_employee" className="form-label">Çalışan *</label>
            <EmployeeSearchSelect inputId="debt_employee" options={options} value={employeeId} onChange={setEmployeeId} disabled={isSaving} />
            {errors.employeeId && <p className="form-error">{errors.employeeId}</p>}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="debt_total" className="form-label">Verilen tutar (₺) *</label>
              <input id="debt_total" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)}
                placeholder="50000" className={`field ${errors.totalAmount ? 'field-invalid' : ''}`} disabled={isSaving} />
              {errors.totalAmount && <p className="form-error">{errors.totalAmount}</p>}
            </div>
            <div>
              <label htmlFor="debt_monthly" className="form-label">Aylık kesinti (₺) *</label>
              <input id="debt_monthly" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)}
                placeholder="10000" className={`field ${errors.monthlyAmount ? 'field-invalid' : ''}`} disabled={isSaving} />
              {errors.monthlyAmount && <p className="form-error">{errors.monthlyAmount}</p>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <span className="form-label">Kesinti başlangıcı *</span>
              <div className="flex gap-2">
                <label htmlFor="debt_start_month" className="sr-only">Ay</label>
                <select id="debt_start_month" value={startMonth} onChange={(e) => setStartMonth(Number(e.target.value))} className="field" disabled={isSaving}>
                  {Object.entries(MONTH_NAMES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <label htmlFor="debt_start_year" className="sr-only">Yıl</label>
                <select id="debt_start_year" value={startYear} onChange={(e) => setStartYear(Number(e.target.value))} className="field w-28" disabled={isSaving}>
                  {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="debt_given" className="form-label">Verildiği tarih</label>
              <input id="debt_given" type="date" value={givenDate} onChange={(e) => setGivenDate(e.target.value)} className="field" disabled={isSaving} />
            </div>
          </div>
          <div>
            <label htmlFor="debt_desc" className="form-label">Açıklama *</label>
            <input id="debt_desc" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)}
              placeholder="Örn: Ev kirası için verilen" className={`field ${errors.description ? 'field-invalid' : ''}`} disabled={isSaving} />
            {errors.description && <p className="form-error">{errors.description}</p>}
          </div>
          {months > 0 && (
            <div className="alert alert-info text-sm">
              <IconInfo className="h-[18px] w-[18px] shrink-0" />
              <span>
                {months} ay: {MONTH_NAMES[startMonth]} {startYear} – {MONTH_NAMES[(endKey % 12) + 1]} {Math.floor(endKey / 12)}.
                Her ay puantajın <strong>Kesinti</strong> kolonuna otomatik eklenir (sadece gayri resmiden düşer).
              </span>
            </div>
          )}
          <div className="-mx-6 -mb-6 flex justify-end gap-3 border-t border-ink-200/70 bg-ink-50/60 px-6 py-4">
            <button type="button" onClick={onClose} className="btn btn-secondary" disabled={isSaving}>İptal</button>
            <button type="submit" className="btn btn-primary" disabled={isSaving}>{isSaving ? 'Kaydediliyor...' : 'Borcu Kaydet'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Detay / plan

const STATUS_BADGE: Record<DebtScheduleRow['status'], { cls: string; text: string }> = {
  DEDUCTED: { cls: 'badge-success', text: 'Puantaja yazıldı' },
  PLANNED: { cls: 'badge-neutral', text: 'Planlandı' },
  SKIPPED: { cls: 'badge-warning', text: 'Kesilmeyecek' },
};

function DebtDetailModal({ debtId, onClose, onChanged }: { debtId: string; onClose: () => void; onChanged: () => void }) {
  const { showToast } = useToast();
  const [debt, setDebt] = useState<DebtDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [editKey, setEditKey] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayStr());
  const [payDesc, setPayDesc] = useState('');
  const [isEditingDebt, setIsEditingDebt] = useState(false);
  const [editTotal, setEditTotal] = useState('');
  const [editMonthly, setEditMonthly] = useState('');
  const [editDesc, setEditDesc] = useState('');

  useEffect(() => {
    getDebt(debtId).then(setDebt).catch(() => showToast('Borç yüklenemedi', 'error'));
  }, [debtId, showToast]);

  const run = async (fn: () => Promise<DebtDetail | void>, ok: string) => {
    setBusy(true);
    try {
      const next = await fn();
      if (next) setDebt(next);
      showToast(ok, 'success');
      onChanged();
    } catch (err) {
      showToast(errorText(err, 'İşlem yapılamadı'), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!debt) {
    return (
      <div className="modal-backdrop"><div className="modal-panel max-w-3xl p-10"><PanelLoader /></div></div>
    );
  }

  const keyOf = (r: { month: number; year: number }) => `${r.year}-${r.month}`;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal-panel max-w-3xl max-h-[92vh] flex flex-col">
        <div className="modal-header">
          <div className="min-w-0">
            <h2 className="modal-title truncate">{debt.employee.fullName} · Borç</h2>
            <p className="mt-0.5 text-sm text-ink-500">
              {debt.description} · Verildiği tarih {formatDate(debt.givenDate)}
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-icon" aria-label="Kapat" disabled={busy}><IconClose /></button>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="grid grid-cols-2 gap-3 px-6 pt-5 sm:grid-cols-4">
            <div className="stat-tile"><div className="stat-label">Borç</div><div className="stat-value">{formatCurrency(debt.totalAmount)}</div></div>
            <div className="stat-tile"><div className="stat-label">Kesilen</div><div className="stat-value">{formatCurrency(debt.collected)}</div></div>
            <div className="stat-tile"><div className="stat-label">Elden ödenen</div><div className="stat-value">{formatCurrency(debt.paid)}</div></div>
            <div className="stat-tile">
              <div className="stat-label">Kalan</div>
              <div className={`stat-value ${debt.remaining > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{formatCurrency(debt.remaining)}</div>
            </div>
          </div>

          {/* Borç bilgilerini düzenle */}
          <div className="px-6 pt-4">
            {isEditingDebt ? (
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-ink-200/70 p-3.5 sm:grid-cols-4">
                <div>
                  <label htmlFor="edit_total" className="form-label">Borç (₺)</label>
                  <input id="edit_total" inputMode="decimal" value={editTotal} onChange={(e) => setEditTotal(e.target.value)} className="field" />
                </div>
                <div>
                  <label htmlFor="edit_monthly" className="form-label">Aylık (₺)</label>
                  <input id="edit_monthly" inputMode="decimal" value={editMonthly} onChange={(e) => setEditMonthly(e.target.value)} className="field" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="edit_desc" className="form-label">Açıklama</label>
                  <input id="edit_desc" maxLength={200} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="field" />
                </div>
                <div className="flex justify-end gap-2 sm:col-span-4">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsEditingDebt(false)} disabled={busy}>Vazgeç</button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const d = await updateDebt(debt.id, {
                          totalAmount: parseMoney(editTotal),
                          monthlyAmount: parseMoney(editMonthly),
                          description: editDesc.trim(),
                        });
                        setIsEditingDebt(false);
                        return d;
                      }, 'Borç güncellendi')
                    }
                  >
                    Kaydet
                  </button>
                </div>
              </div>
            ) : (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-600">
                <span>Aylık kesinti: <strong>{formatCurrency(debt.monthlyAmount)}</strong></span>
                <span>Başlangıç: <strong>{MONTH_NAMES[debt.startMonth]} {debt.startYear}</strong></span>
                {debt.lastMonth && debt.remaining > 0 && <span>Tahmini bitiş: <strong>{monthLabel(debt.lastMonth)}</strong></span>}
                <button
                  type="button"
                  className="link-action text-sm"
                  onClick={() => {
                    setEditTotal(String(debt.totalAmount));
                    setEditMonthly(String(debt.monthlyAmount));
                    setEditDesc(debt.description);
                    setIsEditingDebt(true);
                  }}
                >
                  Düzenle
                </button>
              </p>
            )}
          </div>

          {/* Aylık plan */}
          <section className="px-6 py-4">
            <h3 className="mb-2 text-sm font-bold text-ink-800">Aylık kesinti planı</h3>
            {debt.schedule.length === 0 ? (
              <p className="text-sm text-ink-500">Kesilecek taksit kalmadı.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-ink-200/70">
                <table className="min-w-full text-sm">
                  <thead className="bg-ink-50 text-left text-[11px] font-bold uppercase tracking-[0.04em] text-ink-500">
                    <tr>
                      <th className="px-3 py-2">Ay</th>
                      <th className="px-3 py-2 text-right">Kesinti</th>
                      <th className="px-3 py-2">Durum</th>
                      <th className="px-3 py-2 text-right">İşlem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-200/60">
                    {debt.schedule.map((r) => {
                      const k = keyOf(r);
                      const badge = STATUS_BADGE[r.status];
                      return (
                        <tr key={k} className={r.status === 'SKIPPED' ? 'bg-amber-50/50' : ''}>
                          <td className="px-3 py-2 whitespace-nowrap text-ink-900">{monthLabel(r)}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {editKey === k ? (
                              <input
                                autoFocus
                                inputMode="decimal"
                                value={editAmount}
                                onChange={(e) => setEditAmount(e.target.value)}
                                className="field-cell w-28 text-right"
                                aria-label={`${monthLabel(r)} kesinti tutarı`}
                              />
                            ) : (
                              <span className={r.status === 'SKIPPED' ? 'text-ink-400' : 'font-semibold text-ink-900'}>{formatCurrency(r.amount)}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className={`badge ${badge.cls}`}>{badge.text}</span>
                            {r.overridden && r.status !== 'SKIPPED' && <span className="ml-1.5 text-xs text-ink-400">elle değiştirildi</span>}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {editKey === k ? (
                              <>
                                <button type="button" className="link-action mr-2 text-sm" disabled={busy}
                                  onClick={() => run(async () => { const d = await setDebtMonth(debt.id, r.month, r.year, parseMoney(editAmount)); setEditKey(null); return d; }, 'Tutar güncellendi')}>
                                  Kaydet
                                </button>
                                <button type="button" className="link-action text-sm" onClick={() => setEditKey(null)} disabled={busy}>Vazgeç</button>
                              </>
                            ) : r.status === 'SKIPPED' ? (
                              <button type="button" className="link-action text-sm" disabled={busy}
                                onClick={() => run(() => setDebtMonth(debt.id, r.month, r.year, null), `${monthLabel(r)} tekrar kesilecek`)}>
                                Kesmeye devam et
                              </button>
                            ) : (
                              <>
                                <button type="button" className="link-action mr-2 text-sm" disabled={busy}
                                  onClick={() => run(() => setDebtMonth(debt.id, r.month, r.year, 0), `${monthLabel(r)} kesilmeyecek; borç bir ay uzadı`)}>
                                  Bu ay kesme
                                </button>
                                <button type="button" className="link-action text-sm" disabled={busy}
                                  onClick={() => { setEditKey(k); setEditAmount(String(r.amount)); }}>
                                  Tutarı değiştir
                                </button>
                                {r.overridden && (
                                  <button type="button" className="link-action ml-2 text-sm" disabled={busy}
                                    onClick={() => run(() => setDebtMonth(debt.id, r.month, r.year, null), 'Normal taksite dönüldü')}>
                                    Normale dön
                                  </button>
                                )}
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-xs text-ink-500">
              "Bu ay kesme" ya da eksik kesilen tutar borcun sonuna eklenir. Puantaja yazılmış bir ayı değiştirirsen o ayın Kesinti kolonu da güncellenir.
            </p>
          </section>

          {/* Elden ödemeler */}
          <section className="border-t border-ink-200/70 bg-ink-50/60 px-6 py-4">
            <h3 className="mb-2 text-sm font-bold text-ink-800">Elden ödemeler</h3>
            {debt.payments.length > 0 && (
              <ul className="mb-3 divide-y divide-ink-200/60 rounded-xl border border-ink-200/70 bg-white text-sm">
                {debt.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className="text-ink-700">{formatDate(p.paymentDate)}{p.description ? ` · ${p.description}` : ''}</span>
                    <span className="flex items-center gap-2">
                      <strong>{formatCurrency(p.amount)}</strong>
                      <button type="button" className="link-danger" aria-label="Ödemeyi sil" disabled={busy}
                        onClick={() => window.confirm('Bu elden ödeme silinsin mi?') && run(() => deleteDebtPayment(p.id), 'Ödeme silindi')}>
                        <IconTrash className="h-4 w-4" />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {debt.remaining > 0 && (
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label htmlFor="pay_amount" className="form-label">Tutar (₺)</label>
                  <input id="pay_amount" inputMode="decimal" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="field w-32" disabled={busy} />
                </div>
                <div>
                  <label htmlFor="pay_date" className="form-label">Tarih</label>
                  <input id="pay_date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="field" disabled={busy} />
                </div>
                <div className="min-w-[160px] flex-1">
                  <label htmlFor="pay_desc" className="form-label">Açıklama</label>
                  <input id="pay_desc" maxLength={200} value={payDesc} onChange={(e) => setPayDesc(e.target.value)} className="field" disabled={busy} />
                </div>
                <button type="button" className="btn btn-secondary" disabled={busy || parseMoney(payAmount) <= 0}
                  onClick={() => run(async () => {
                    const d = await addDebtPayment(debt.id, { amount: parseMoney(payAmount), paymentDate: payDate, description: payDesc.trim() || null });
                    setPayAmount(''); setPayDesc('');
                    return d;
                  }, 'Elden ödeme kaydedildi')}>
                  <IconPlus className="h-4 w-4" /> Ekle
                </button>
              </div>
            )}
            <p className="mt-2 text-xs text-ink-500">Elden ödeme borçtan düşer, puantaja kesinti yazılmaz.</p>
          </section>

          <div className="flex justify-between gap-3 border-t border-ink-200/70 px-6 py-4">
            <button
              type="button"
              className="link-danger text-sm"
              disabled={busy}
              onClick={async () => {
                const msg = debt.collected > 0
                  ? `Bu borç silinecek ve puantaja yazılmış ${formatCurrency(debt.collected)} tutarındaki taksit kesintileri de kaldırılacak. Emin misin?`
                  : 'Bu borç silinsin mi?';
                if (!window.confirm(msg)) return;
                setBusy(true);
                try {
                  await deleteDebt(debt.id);
                  showToast('Borç silindi', 'success');
                  onChanged();
                  onClose();
                } catch (err) {
                  showToast(errorText(err, 'Silinemedi'), 'error');
                  setBusy(false);
                }
              }}
            >
              <IconTrash className="h-4 w-4" /> Borcu sil
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Kapat</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Sayfa

type Filter = 'ACTIVE' | 'DONE' | 'ALL';

export default function DebtsPage() {
  const { showToast } = useToast();
  const { labelOf } = useCategories();
  const [debts, setDebts] = useState<DebtSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('ACTIVE');
  const [search, setSearch] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDebts(await getDebts());
    } catch (err) {
      showToast(errorText(err, 'Borçlar yüklenemedi'), 'error');
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return debts.filter((d) =>
      (filter === 'ALL' || d.status === filter) &&
      (!q || d.employee.fullName.toLocaleLowerCase('tr-TR').includes(q) || d.description.toLocaleLowerCase('tr-TR').includes(q))
    );
  }, [debts, filter, search]);

  const activeTotal = debts.filter((d) => d.status === 'ACTIVE').reduce((acc, d) => acc + d.remaining, 0);

  return (
    <div className="space-y-6">
      <header className="page-header">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className="title-icon"><IconWallet className="h-[22px] w-[22px]" /></span>
            <div>
              <h1 className="page-title">
                Borçlar
                <span className="badge badge-neutral">{debts.filter((d) => d.status === 'ACTIVE').length} devam eden</span>
              </h1>
              <p className="page-desc">
                Personele fazladan verilen paralar. Her ay belirlediğin tutar puantajın Kesinti kolonuna otomatik eklenir.
                Toplam kalan: <strong>{formatCurrency(activeTotal)}</strong>
              </p>
            </div>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setIsCreateOpen(true)}>
            <IconPlus className="h-[18px] w-[18px]" /> Yeni Borç
          </button>
        </div>
      </header>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-ink-200/70 px-5 py-4">
          <div className="relative min-w-[220px] flex-1">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <label htmlFor="debt_search" className="sr-only">Ara</label>
            <input id="debt_search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Çalışan ya da açıklama ara..." className="field pl-9" />
          </div>
          <div className="inline-flex rounded-lg border border-ink-200 bg-ink-50 p-0.5" role="group" aria-label="Filtre">
            {([['ACTIVE', 'Devam eden'], ['DONE', 'Biten'], ['ALL', 'Tümü']] as const).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={filter === v} onClick={() => setFilter(v)}
                className={`rounded-md px-3 py-1 text-xs font-bold ${filter === v ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-600'}`}>
                {l}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="p-10"><PanelLoader /></div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-10 text-sm text-ink-500">
            <IconInbox className="h-6 w-6 text-ink-300" />
            {debts.length === 0 ? 'Henüz borç kaydı yok. "Yeni Borç" ile ekleyebilirsin.' : 'Gösterilecek borç yok.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-ink-200/60">
              <thead className="thead">
                <tr>
                  <th className="th">Çalışan</th>
                  <th className="th-right">Borç</th>
                  <th className="th-right">Kesilen</th>
                  <th className="th-right">Elden</th>
                  <th className="th-right">Kalan</th>
                  <th className="th">Aylık</th>
                  <th className="th">Sonraki kesinti</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-200/60">
                {visible.map((d) => (
                  <tr key={d.id} className="cursor-pointer hover:bg-brand-50/40" onClick={() => setOpenId(d.id)}>
                    <td className="px-6 py-3 text-sm">
                      <button type="button" className="text-left font-semibold text-ink-900 hover:text-brand-700"
                        onClick={(e) => { e.stopPropagation(); setOpenId(d.id); }}>
                        {d.employee.fullName}
                      </button>
                      <div className="text-xs text-ink-500">
                        {labelOf(d.employee.workArea)} · {d.description}
                        {d.employee.endDate && <span className="ml-1 text-rose-600">· ayrıldı</span>}
                      </div>
                    </td>
                    <td className="px-6 py-3 text-right text-sm whitespace-nowrap">{formatCurrency(d.totalAmount)}</td>
                    <td className="px-6 py-3 text-right text-sm whitespace-nowrap">{formatCurrency(d.collected)}</td>
                    <td className="px-6 py-3 text-right text-sm whitespace-nowrap">{formatCurrency(d.paid)}</td>
                    <td className="px-6 py-3 text-right text-sm whitespace-nowrap">
                      {d.status === 'DONE'
                        ? <span className="badge badge-success">Bitti</span>
                        : <strong className="text-rose-700">{formatCurrency(d.remaining)}</strong>}
                    </td>
                    <td className="px-6 py-3 text-sm whitespace-nowrap">{formatCurrency(d.monthlyAmount)}</td>
                    <td className="px-6 py-3 text-sm whitespace-nowrap text-ink-600">
                      {d.nextInstallment ? `${monthLabel(d.nextInstallment)} · ${formatCurrency(d.nextInstallment.amount)}` : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isCreateOpen && (
        <CreateDebtModal
          onClose={() => setIsCreateOpen(false)}
          onCreated={(d) => { setIsCreateOpen(false); load(); setOpenId(d.id); }}
        />
      )}
      {openId && <DebtDetailModal debtId={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}
