import { z } from 'zod';
import prisma from '../utils/prisma';
import { AppError } from '../middleware/errorHandler';
import {
  calculateOfficialAndCash,
  getPayrollById,
  PayrollEntryResponse,
  snapshotFromEmployee,
} from './payroll.service';

/**
 * Toplu avans ekleme
 *
 * Girilen tutarlar çalışanın o aydaki mevcut avansının ÜZERİNE eklenir.
 * CASH = gayri resmi (G.R.) avans, OFFICIAL = resmi (R.) avans.
 * Avans alacağı aşabilir; fazlası diğer taraftan düşülür (calculateOfficialAndCash).
 * Tümü tek transaction'da: biri hatalıysa hiçbiri kaydedilmez.
 */

export const bulkAdvanceSchema = z.object({
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2100),
  items: z
    .array(
      z.object({
        employeeId: z.string().min(1, 'Çalışan zorunludur'),
        type: z.enum(['CASH', 'OFFICIAL']),
        amount: z.number().positive("Tutar 0'dan büyük olmalıdır").max(10_000_000, 'Tutar çok büyük'),
      })
    )
    .min(1, 'En az bir avans satırı gereklidir')
    .max(300, 'Tek seferde en fazla 300 satır eklenebilir'),
});

export type BulkAdvanceInput = z.infer<typeof bulkAdvanceSchema>;

export function validateBulkAdvanceInput(
  input: unknown
): { success: true; data: BulkAdvanceInput } | { success: false; errors: Record<string, string[]> } {
  const result = bulkAdvanceSchema.safeParse(input);
  if (result.success) return { success: true, data: result.data };
  const errors: Record<string, string[]> = {};
  for (const error of result.error.errors) {
    const field = error.path.join('.');
    if (!errors[field]) errors[field] = [];
    errors[field].push(error.message);
  }
  return { success: false, errors };
}

export async function addAdvancesBulk(input: BulkAdvanceInput): Promise<{
  entries: PayrollEntryResponse[];
  totalCash: number;
  totalOfficial: number;
  employeeNames: string[];
}> {
  const { month, year } = input;

  // Aynı çalışana birden çok satır girildiyse türlerine göre toplanır
  const sums = new Map<string, { cash: number; official: number }>();
  for (const item of input.items) {
    const s = sums.get(item.employeeId) ?? { cash: 0, official: 0 };
    if (item.type === 'CASH') s.cash += item.amount;
    else s.official += item.amount;
    sums.set(item.employeeId, s);
  }

  const employees = await prisma.employee.findMany({ where: { id: { in: [...sums.keys()] } } });
  const employeeMap = new Map(employees.map((e) => [e.id, e]));
  for (const id of sums.keys()) {
    if (!employeeMap.has(id)) {
      throw new AppError(404, 'EMPLOYEE_NOT_FOUND', `Çalışan bulunamadı: ${id}`);
    }
  }

  const entryIds = await prisma.$transaction(async (tx) => {
    const ids: string[] = [];
    for (const [employeeId, add] of sums) {
      const employee = employeeMap.get(employeeId)!;

      // Satır yoksa (ay henüz açılmamışsa) çalışanın güncel bilgileriyle oluşturulur
      const entry =
        (await tx.payrollEntry.findUnique({
          where: { employeeId_month_year: { employeeId, month, year } },
        })) ??
        (await tx.payrollEntry.create({
          data: {
            employeeId,
            month,
            year,
            ...snapshotFromEmployee(employee),
            sortOrder: 0,
            daysWorked: employee.workingDays,
          },
        }));

      if (add.official > 0 && !entry.isInsured) {
        throw new AppError(400, 'VALIDATION_ERROR', `${employee.fullName} sigortasız; resmi avans eklenemez`);
      }

      const advance = entry.advance + add.cash;
      const officialAdvance = entry.officialAdvance + add.official;
      const split = calculateOfficialAndCash(
        entry.isInsured,
        entry.salary,
        entry.workingDays,
        entry.daysWorked,
        entry.overtime50,
        entry.overtime100,
        advance,
        officialAdvance,
        entry.officialSalary,
        entry
      );

      await tx.payrollEntry.update({
        where: { id: entry.id },
        data: {
          advance,
          officialAdvance,
          officialPayment: split.officialPayment,
          cashPayment: split.cashPayment,
        },
      });
      ids.push(entry.id);
    }
    return ids;
  });

  const entries = await Promise.all(entryIds.map((id) => getPayrollById(id)));
  const totals = [...sums.values()].reduce(
    (acc, s) => ({ cash: acc.cash + s.cash, official: acc.official + s.official }),
    { cash: 0, official: 0 }
  );
  return {
    entries,
    totalCash: totals.cash,
    totalOfficial: totals.official,
    employeeNames: [...sums.keys()].map((id) => employeeMap.get(id)!.fullName),
  };
}
