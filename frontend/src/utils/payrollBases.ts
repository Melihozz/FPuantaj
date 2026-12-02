import { PayrollEntry } from '../api/payroll';

/** Bu tutardan küçük farklar kuruş yuvarlaması sayılır, "fazla avans" değildir */
export const OVERPAY_EPSILON = 0.005;

/**
 * Bir satırın resmi ve gayri resmi alacağı (avanslar düşülmeden).
 * Backend'deki calculateOfficialAndCash ile aynı kural:
 * ek ücret ve kesinti sadece gayri resmi tarafı etkiler.
 */
export function getPayrollBases(entry: PayrollEntry, officialWorkingDaysBase: number) {
  const earned = Math.max(0, entry.earnedSalary);
  const officialDaily = entry.employee.officialSalary / officialWorkingDaysBase;
  const officialBase = entry.employee.isInsured
    ? Math.min(earned, Math.max(0, officialDaily * entry.daysWorked))
    : 0;
  const cashBase = Math.max(
    0,
    Math.max(0, earned - officialBase) +
      Math.max(0, entry.overtime50) +
      Math.max(0, entry.overtime100) +
      (entry.extraPayment || 0) -
      (entry.deduction || 0)
  );
  return { officialBase, cashBase };
}

/**
 * Fazla avansın nereye gittiğini anlatan metin.
 * Fazlalık önce diğer taraftaki kalan ödemeden düşülür; orada yeterli para
 * yoksa (ör. sigortasız çalışanda resmi taraf yok) kalan kısım Toplam'da eksi
 * (fazla ödeme) olarak görünür.
 *
 * @param side            Fazla yatırılan taraf: CASH = gayri resmi, OFFICIAL = resmi
 * @param otherRemaining  Diğer tarafta düşülebilecek kalan ödeme
 * @param done            true: olmuş iş ("düşüldü"), false: olacak iş ("düşülecek")
 */
export function describeOverpay(
  excess: number,
  otherRemaining: number,
  side: 'CASH' | 'OFFICIAL',
  done: boolean,
  fmt: (n: number) => string
): string {
  const other = side === 'CASH' ? 'resmi' : 'gayri resmi';
  const absorbed = Math.min(excess, Math.max(0, otherRemaining));
  const leftover = excess - absorbed;
  const dus = done ? 'düşüldü' : 'düşülecek';
  const gorun = done ? 'görünüyor' : 'görünecek';
  if (leftover <= OVERPAY_EPSILON) {
    return `Fazla ${fmt(excess)} ${other} ödemeden ${dus}.`;
  }
  if (absorbed <= OVERPAY_EPSILON) {
    return `Düşülecek ${other} ödeme yok; fazla ${fmt(excess)} Toplam'da eksi (fazla ödeme) olarak ${gorun}.`;
  }
  return `Fazla ${fmt(excess)}: ${fmt(absorbed)} ${other} ödemeden ${dus}, kalan ${fmt(leftover)} Toplam'da eksi (fazla ödeme) olarak ${gorun}.`;
}
