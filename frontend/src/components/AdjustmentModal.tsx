import { useEffect, useState, FormEvent } from 'react';
import {
  ADJUSTMENT_LABELS,
  AdjustmentType,
  PayrollAdjustment,
  createAdjustment,
  deleteAdjustment,
  getAdjustments,
} from '../api/adjustment';
import { PayrollEntry, formatCurrency, MONTH_NAMES } from '../api/payroll';
import { isApiError } from '../api/employee';
import { useToast } from '../context/ToastContext';
import { IconClose, IconInbox, IconPlus, IconTrash } from './Icons';

interface AdjustmentModalProps {
  entry: PayrollEntry;
  type: AdjustmentType;
  onClose: () => void;
  /** Kalem eklenip silindikçe güncel puantaj satırı buraya verilir */
  onChanged: (entry: PayrollEntry) => void;
}

/** Bu dönem içindeyse bugünün, değilse dönemin ilk gününün tarihi (YYYY-MM-DD) */
function defaultDateFor(month: number, year: number): string {
  const today = new Date();
  if (today.getFullYear() === year && today.getMonth() + 1 === month) {
    const m = String(month).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    return `${year}-${m}-${d}`;
  }
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('tr-TR');

/**
 * Bir çalışanın bir aydaki ek ücret veya kesinti kalemleri: liste + ekleme + silme.
 * Ek ücret ve kesinti sadece gayri resmi (elden) kısmı etkiler.
 */
export default function AdjustmentModal({ entry, type, onClose, onChanged }: AdjustmentModalProps) {
  const { showToast } = useToast();
  const label = ADJUSTMENT_LABELS[type];
  const isDeduction = type === 'DEDUCTION';

  const [items, setItems] = useState<PayrollAdjustment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [entryDate, setEntryDate] = useState(defaultDateFor(entry.month, entry.year));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    getAdjustments(entry.employeeId, entry.month, entry.year)
      .then((all) => {
        if (!cancelled) setItems(all.filter((a) => a.type === type));
      })
      .catch(() => {
        if (!cancelled) showToast('Kayıtlar yüklenemedi', 'error');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [entry.employeeId, entry.month, entry.year, type, showToast]);

  const total = items.reduce((acc, a) => acc + a.amount, 0);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(amount.replace(',', '.'));
    const nextErrors: Record<string, string> = {};
    if (!Number.isFinite(parsed) || parsed <= 0) nextErrors.amount = "Tutar 0'dan büyük olmalıdır";
    if (!description.trim()) nextErrors.description = 'Açıklama zorunludur';
    if (!entryDate) nextErrors.entryDate = 'Tarih zorunludur';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSaving(true);
    try {
      const { payroll } = await createAdjustment({
        employeeId: entry.employeeId,
        month: entry.month,
        year: entry.year,
        type,
        amount: parsed,
        description: description.trim(),
        entryDate,
      });
      onChanged(payroll);
      const refreshed = await getAdjustments(entry.employeeId, entry.month, entry.year);
      setItems(refreshed.filter((a) => a.type === type));
      setAmount('');
      setDescription('');
      showToast(`${label} eklendi`, 'success');
    } catch (err) {
      showToast(isApiError(err) ? err.message : 'Kaydedilemedi', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (item: PayrollAdjustment) => {
    const ok = window.confirm(
      item.debtId
        ? `Bu bir borç taksiti (${formatCurrency(item.amount)}). Silersen bu ay kesilmez ve taksit borcun sonuna eklenir. Devam edilsin mi?`
        : `${formatCurrency(item.amount)} tutarındaki "${item.description}" kaydı silinsin mi?`
    );
    if (!ok) return;
    setIsSaving(true);
    try {
      const { payroll } = await deleteAdjustment(item.id);
      if (payroll) onChanged(payroll);
      setItems((prev) => prev.filter((a) => a.id !== item.id));
      showToast('Kayıt silindi', 'success');
    } catch (err) {
      showToast(isApiError(err) ? err.message : 'Silinemedi', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !isSaving && onClose()}>
      <div className="modal-panel max-w-lg max-h-[90vh] flex flex-col">
        <div className="modal-header">
          <div className="min-w-0">
            <h2 className="modal-title">{label}</h2>
            <p className="mt-0.5 truncate text-sm text-ink-500">
              {entry.employee.fullName} · {MONTH_NAMES[entry.month]} {entry.year}
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-icon" aria-label="Kapat" disabled={isSaving}>
            <IconClose />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="px-6 py-4">
            {isLoading ? (
              <p className="py-6 text-center text-sm text-ink-500">Yükleniyor...</p>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-6 text-sm text-ink-500">
                <IconInbox className="h-6 w-6 text-ink-300" />
                Bu ay için {label.toLocaleLowerCase('tr-TR')} kaydı yok.
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-ink-200 text-left text-[11px] font-bold uppercase tracking-[0.04em] text-ink-500">
                    <th className="py-2 pr-2">Tarih</th>
                    <th className="py-2 pr-2">Açıklama</th>
                    <th className="py-2 pr-2 text-right">Tutar</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-200/60">
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 pr-2 whitespace-nowrap text-ink-500">{formatDate(item.entryDate)}</td>
                      <td className="py-2 pr-2 break-words text-ink-900">
                        {item.debtId && <span className="badge badge-warning mr-1.5 !px-1.5 !text-[10px]">Borç</span>}
                        {item.description}
                      </td>
                      <td className={`py-2 pr-2 text-right whitespace-nowrap font-semibold ${isDeduction ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {formatCurrency(item.amount)}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="link-danger text-xs"
                          disabled={isSaving}
                          aria-label="Sil"
                        >
                          <IconTrash className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-ink-300">
                    <td className="py-2 pr-2 font-bold text-ink-900" colSpan={2}>Toplam</td>
                    <td className={`py-2 pr-2 text-right whitespace-nowrap font-bold ${isDeduction ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {formatCurrency(total)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            )}
          </div>

          <form onSubmit={handleAdd} className="space-y-3 border-t border-ink-200/70 bg-ink-50/60 px-6 py-4">
            <h3 className="text-sm font-bold text-ink-800">Yeni {label.toLocaleLowerCase('tr-TR')} ekle</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="adj_amount" className="form-label">Tutar (₺) *</label>
                <input
                  id="adj_amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={`field ${errors.amount ? 'field-invalid' : ''}`}
                  disabled={isSaving}
                />
                {errors.amount && <p className="form-error">{errors.amount}</p>}
              </div>
              <div>
                <label htmlFor="adj_date" className="form-label">Tarih *</label>
                <input
                  id="adj_date"
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className={`field ${errors.entryDate ? 'field-invalid' : ''}`}
                  disabled={isSaving}
                />
                {errors.entryDate && <p className="form-error">{errors.entryDate}</p>}
              </div>
            </div>
            <div>
              <label htmlFor="adj_description" className="form-label">Açıklama *</label>
              <input
                id="adj_description"
                type="text"
                maxLength={200}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={isDeduction ? 'Örn: Hasar kesintisi' : 'Örn: Yol parası, market harcaması'}
                className={`field ${errors.description ? 'field-invalid' : ''}`}
                disabled={isSaving}
              />
              {errors.description && <p className="form-error">{errors.description}</p>}
            </div>
            <p className="text-xs text-ink-500">
              {isDeduction
                ? 'Kesinti sadece gayri resmi (elden) ödemeden düşülür; resmi ödemeye dokunulmaz.'
                : 'Ek ücret sadece gayri resmi (elden) ödemeye eklenir; resmi ödemeye dokunulmaz.'}
            </p>
            <div className="flex justify-end">
              <button type="submit" className="btn btn-primary" disabled={isSaving}>
                <IconPlus className="h-4 w-4" />
                {isSaving ? 'Kaydediliyor...' : 'Ekle'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
