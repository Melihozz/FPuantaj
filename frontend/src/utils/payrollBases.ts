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
