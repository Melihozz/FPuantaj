import { FormEvent, useState } from 'react';
import { AdvanceType, BulkAdvanceItem, MONTH_NAMES, PayrollEntry, formatCurrency } from '../api/payroll';
import { useCategories } from '../context/CategoryContext';
import EmployeeSearchSelect, { EmployeeOption } from './EmployeeSearchSelect';
import { describeOverpay, getPayrollBases, OVERPAY_EPSILON } from '../utils/payrollBases';
import { IconAlertTriangle, IconClose, IconPlus, IconTrash } from './Icons';

interface Row {
  id: string;
  employeeId: string;
  type: AdvanceType;
  amount: string;
}

interface Overpay {
  name: string;
  type: AdvanceType;
  base: number;
  next: number;
  excess: number;
  otherRemaining: number;
}

const newRowId = () => `adv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const parseAmount = (raw: string) => {
  const n = parseFloat(raw.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

interface BulkAdvanceModalProps {
  entries: PayrollEntry[];
  month: number;
  year: number;
  officialWorkingDaysBase: number;
  isSaving: boolean;
  onSave: (items: BulkAdvanceItem[]) => Promise<void>;
  onClose: () => void;
}

/**
 * Toplu avans ekleme. Her satırda çalışan, tür (G.R. / R.) ve tutar seçilir;
 * tutar o ayın mevcut avansının ÜZERİNE eklenir. Alacağı aşan avans için,
 * tablodaki tek tek girişte olduğu gibi kaydetmeden önce onay istenir.
 */
export default function BulkAdvanceModal({
  entries,
  month,
  year,
  officialWorkingDaysBase,
  isSaving,
  onSave,
  onClose,
}: BulkAdvanceModalProps) {
  const { labelOf } = useCategories();
  const entryOf = (employeeId: string) => entries.find((e) => e.employeeId === employeeId);

  const options: EmployeeOption[] = entries.map((e) => ({
    id: e.employeeId,
    name: e.employee.fullName,
    area: labelOf(e.employee.workArea),
  }));

  const makeRow = (type: AdvanceType = 'CASH'): Row => ({ id: newRowId(), employeeId: '', type, amount: '' });
  const [rows, setRows] = useState<Row[]>([makeRow()]);
  const [errors, setErrors] = useState<string[]>([]);
  const [confirmList, setConfirmList] = useState<Overpay[] | null>(null);

  const updateRow = (id: string, patch: Partial<Row>) =>
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        // Sigortasız çalışana resmi avans verilemez
        if (next.type === 'OFFICIAL' && next.employeeId && !entryOf(next.employeeId)?.employee.isInsured) {
          next.type = 'CASH';
        }
        return next;
      })
    );

  // Çalışan başına bekleyen eklemeler (aynı kişiye birden çok satır girilebilir)
  const pending = new Map<string, { cash: number; official: number }>();
  rows.forEach((r) => {
    if (!r.employeeId) return;
    const s = pending.get(r.employeeId) ?? { cash: 0, official: 0 };
    const amount = Math.max(0, parseAmount(r.amount));
    if (r.type === 'CASH') s.cash += amount;
    else s.official += amount;
    pending.set(r.employeeId, s);
  });

  /** Çalışanın bu tür için alacağı, mevcut avansı ve kayıttan sonraki avansı */
  const projection = (employeeId: string, type: AdvanceType) => {
    const entry = entryOf(employeeId);
    if (!entry) return null;
    const { officialBase, cashBase } = getPayrollBases(entry, officialWorkingDaysBase);
    const add = pending.get(employeeId) ?? { cash: 0, official: 0 };
    const current = type === 'CASH' ? entry.advance : entry.officialAdvance;
    const next = current + (type === 'CASH' ? add.cash : add.official);
    const base = type === 'CASH' ? cashBase : officialBase;
    // Fazlalığın düşülebileceği diğer taraftaki kalan (bu penceredeki eklemeler dahil)
    const otherRemaining =
      type === 'CASH'
        ? entry.employee.isInsured ? Math.max(0, officialBase - (entry.officialAdvance + add.official)) : 0
        : Math.max(0, cashBase - (entry.advance + add.cash));
    return { name: entry.employee.fullName, base, current, next, excess: Math.max(0, next - base), otherRemaining };
  };

  const totals = rows.reduce(
    (acc, r) => {
      const a = Math.max(0, parseAmount(r.amount));
      return r.type === 'CASH' ? { ...acc, cash: acc.cash + a } : { ...acc, official: acc.official + a };
    },
    { cash: 0, official: 0 }
  );

  const collectOverpays = (): Overpay[] => {
    const list: Overpay[] = [];
    pending.forEach((add, employeeId) => {
      (['CASH', 'OFFICIAL'] as const).forEach((type) => {
        if ((type === 'CASH' ? add.cash : add.official) <= 0) return;
        const p = projection(employeeId, type);
        if (p && p.excess > OVERPAY_EPSILON) list.push({ name: p.name, type, base: p.base, next: p.next, excess: p.excess, otherRemaining: p.otherRemaining });
      });
    });
    return list;
  };

  const submit = async () => {
    const items: BulkAdvanceItem[] = rows.map((r) => ({
      employeeId: r.employeeId,
      type: r.type,
      amount: Number(parseAmount(r.amount).toFixed(2)),
    }));
    try {
      await onSave(items);
      onClose();
    } catch {
      setConfirmList(null); // hata mesajı üst bileşende gösterilir
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const v: string[] = [];
    rows.forEach((r, i) => {
      if (!r.employeeId) v.push(`Satır ${i + 1}: çalışan seçin.`);
      if (parseAmount(r.amount) <= 0) v.push(`Satır ${i + 1}: tutar 0'dan büyük olmalıdır.`);
      if (r.type === 'OFFICIAL' && r.employeeId && !entryOf(r.employeeId)?.employee.isInsured) {
        v.push(`Satır ${i + 1}: sigortasız çalışana resmi avans verilemez.`);
      }
    });
    setErrors(v);
    if (v.length > 0) return;

    const overpays = collectOverpays();
    if (overpays.length > 0) {
      setConfirmList(overpays);
      return;
    }
    void submit();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-panel max-w-[min(1100px,95vw)] max-h-[90vh] flex flex-col">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Toplu Avans Ekle</h2>
            <p className="mt-0.5 text-xs text-ink-500">
              {MONTH_NAMES[month]} {year} · Girilen tutarlar mevcut avansın üzerine eklenir
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-icon" disabled={isSaving} aria-label="Kapat">
            <IconClose />
          </button>
        </div>

        {confirmList ? (
          <>
            <div className="flex-1 space-y-3 overflow-y-auto p-6 text-sm text-ink-700">
              <p className="flex items-center gap-2 font-semibold text-ink-900">
                <IconAlertTriangle className="h-5 w-5 text-amber-500" />
                Alacaktan fazla avans ({confirmList.length})
              </p>
              <ul className="divide-y divide-ink-200/60 rounded-xl border border-ink-200/70">
                {confirmList.map((o, i) => (
                  <li key={i} className="px-3.5 py-2.5">
                    <div className="font-semibold text-ink-900">{o.name}</div>
                    <div>
                      {o.type === 'CASH' ? 'Gayri resmi' : 'Resmi'} alacak: <strong>{formatCurrency(o.base)}</strong> ·
                      Kayıttan sonra {o.type === 'CASH' ? 'G.R.' : 'R.'} avans: <strong>{formatCurrency(o.next)}</strong>
                    </div>
                    <div className="font-medium text-rose-700">
                      {describeOverpay(o.excess, o.otherRemaining, o.type, false, formatCurrency)}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex justify-end gap-3 border-t border-ink-200/70 bg-ink-50/60 px-6 py-4">
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmList(null)} disabled={isSaving}>
                Geri dön
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={isSaving}>
                {isSaving ? 'Kaydediliyor...' : 'Evet, kaydet'}
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto bg-ink-50/40 p-5 sm:p-6">
              {errors.length > 0 && (
                <div className="alert alert-danger flex-col items-stretch gap-1.5">
                  <span className="flex items-center gap-2 font-semibold">
                    <IconAlertTriangle className="h-[18px] w-[18px] shrink-0" />
                    Lütfen aşağıdaki alanları düzeltin
                  </span>
                  {errors.map((err, i) => (
                    <div key={`${err}-${i}`} className="pl-6 text-[13px]">{err}</div>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="min-w-full overflow-hidden rounded-xl border border-ink-200 bg-white text-sm">
                  <thead className="bg-ink-50">
                    <tr className="text-left text-[11px] font-bold uppercase tracking-[0.04em] text-ink-500">
                      <th className="px-2 py-2.5">Kategori</th>
                      <th className="px-2 py-2.5">Çalışan</th>
                      <th className="px-2 py-2.5">Tür</th>
                      <th className="px-2 py-2.5 text-right">Tutar</th>
                      <th className="px-2 py-2.5 text-right">Avans (mevcut → yeni)</th>
                      <th className="px-2 py-2.5 text-right">Alacak</th>
                      <th className="px-2 py-2.5 text-right">İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const entry = row.employeeId ? entryOf(row.employeeId) : undefined;
                      const insured = entry?.employee.isInsured ?? true;
                      const p = row.employeeId ? projection(row.employeeId, row.type) : null;
                      const over = !!p && p.excess > OVERPAY_EPSILON;
                      return (
                        <tr key={row.id} className="border-t border-ink-200/70">
                          <td className="px-2 py-2 whitespace-nowrap">
                            <span className="badge badge-neutral">{entry ? labelOf(entry.employee.workArea) : '-'}</span>
                          </td>
                          <td className="px-2 py-2 min-w-[220px]">
                            <label htmlFor={`adv_emp_${row.id}`} className="sr-only">Çalışan</label>
                            <EmployeeSearchSelect
                              inputId={`adv_emp_${row.id}`}
                              options={options}
                              value={row.employeeId}
                              onChange={(id) => updateRow(row.id, { employeeId: id })}
                              disabled={isSaving}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <div className="inline-flex rounded-lg border border-ink-200 bg-ink-50 p-0.5" role="group" aria-label="Avans türü">
                              {(['CASH', 'OFFICIAL'] as const).map((t) => {
                                const active = row.type === t;
                                const disabled = isSaving || (t === 'OFFICIAL' && !insured);
                                return (
                                  <button
                                    key={t}
                                    type="button"
                                    aria-pressed={active}
                                    disabled={disabled}
                                    onClick={() => updateRow(row.id, { type: t })}
                                    title={t === 'OFFICIAL' && !insured ? 'Sigortasız çalışana resmi avans verilemez' : t === 'CASH' ? 'Gayri resmi avans' : 'Resmi avans'}
                                    className={`rounded-md px-3 py-1 text-xs font-bold transition-colors ${
                                      active
                                        ? t === 'CASH' ? 'bg-brand-600 text-white shadow-sm' : 'bg-emerald-600 text-white shadow-sm'
                                        : disabled ? 'cursor-not-allowed text-ink-300' : 'text-ink-600 hover:bg-white'
                                    }`}
                                  >
                                    {t === 'CASH' ? 'G.R.' : 'R.'}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                          <td className={`px-2 py-2 min-w-[120px] ${over ? 'bg-rose-100/70 ring-1 ring-inset ring-rose-200' : ''}`}>
                            <label htmlFor={`adv_amt_${row.id}`} className="sr-only">Tutar</label>
                            <input
                              id={`adv_amt_${row.id}`}
                              type="text"
                              inputMode="decimal"
                              value={row.amount}
                              onChange={(e) => updateRow(row.id, { amount: e.target.value })}
                              placeholder="0"
                              className={`field-cell text-right ${over ? 'border-rose-300 bg-rose-50 text-rose-700' : ''}`}
                              disabled={isSaving}
                            />
                          </td>
                          <td className="px-2 py-2 text-right whitespace-nowrap text-ink-700">
                            {p ? (
                              <>
                                {formatCurrency(p.current)} → <strong className={over ? 'text-rose-700' : 'text-ink-900'}>{formatCurrency(p.next)}</strong>
                              </>
                            ) : '-'}
                          </td>
                          <td className="px-2 py-2 text-right whitespace-nowrap">
                            {p ? (
                              <div>
                                <div className="text-ink-700">{formatCurrency(p.base)}</div>
                                {over && (
                                  <div className="text-xs font-semibold text-rose-700">
                                    {describeOverpay(p.excess, p.otherRemaining, row.type, false, formatCurrency)}
                                  </div>
                                )}
                              </div>
                            ) : '-'}
                          </td>
                          <td className="px-2 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => setRows((prev) => (prev.length === 1 ? prev : prev.filter((r) => r.id !== row.id)))}
                              className="link-danger text-sm"
                              disabled={isSaving || rows.length === 1}
                            >
                              <IconTrash className="h-4 w-4" />
                              Sil
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <button
                  type="button"
                  onClick={() => setRows((prev) => [...prev, makeRow(prev[prev.length - 1]?.type)])}
                  className="btn btn-sm mt-3 border border-dashed border-brand-300 bg-brand-50/60 text-brand-700 hover:bg-brand-100"
                  disabled={isSaving}
                >
                  <IconPlus className="h-4 w-4" />
                  Satır Ekle
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-200/70 bg-white px-5 py-4 sm:px-6">
              <p className="flex flex-wrap items-center gap-3 text-sm text-ink-500">
                <span>Toplam G.R.: <strong className="tabular-nums text-ink-900">{formatCurrency(totals.cash)}</strong></span>
                <span>Toplam R.: <strong className="tabular-nums text-ink-900">{formatCurrency(totals.official)}</strong></span>
              </p>
              <div className="flex gap-3">
                <button type="button" onClick={onClose} className="btn btn-secondary" disabled={isSaving}>İptal</button>
                <button type="submit" className="btn btn-primary" disabled={isSaving}>
                  {isSaving ? 'Kaydediliyor...' : 'Avansları Kaydet'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
