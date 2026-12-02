import { z } from 'zod';
import { Prisma } from '@prisma/client';
import prisma from '../utils/prisma';
import { AppError } from '../middleware/errorHandler';
import {
  calculateOfficialAndCash,
  getPayrollById,
  PayrollEntryResponse,
  snapshotFromEmployee,
} from './payroll.service';

/**
 * Ek ücret / kesinti servisi
 *
 * Puantaja elle girilen ek ücret (yol parası, harcama...) ve kesinti kalemleri.
 * Her kalem ayrı kayıttır; o ayın toplamları PayrollEntry.extraPayment /
 * PayrollEntry.deduction alanlarına yazılır. Toplamlar her değişiklikte
 * kalemlerden YENİDEN toplanır (artırıp azaltmak yerine), böylece kayıtlarla
 * puantaj toplamı hiçbir zaman birbirinden kopmaz.
 *
 * Her ikisi de sadece gayri resmi (elden) kısmı etkiler.
 */

export const ADJUSTMENT_TYPES = ['EXTRA_PAY', 'DEDUCTION'] as const;
export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

export const ADJUSTMENT_LABELS: Record<AdjustmentType, string> = {
  EXTRA_PAY: 'Ek Ücret',
  DEDUCTION: 'Kesinti',
};

export const createAdjustmentSchema = z.object({
  employeeId: z.string().min(1, 'Çalışan zorunludur'),
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2100),
  type: z.enum(ADJUSTMENT_TYPES),
  amount: z.number().positive("Tutar 0'dan büyük olmalıdır").max(10_000_000, 'Tutar çok büyük'),
  description: z
    .string()
    .trim()
    .min(1, 'Açıklama zorunludur')
    .max(200, 'Açıklama en fazla 200 karakter olabilir'),
  entryDate: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: 'Geçerli bir tarih giriniz',
  }),
});

export type CreateAdjustmentInput = z.infer<typeof createAdjustmentSchema>;

export function validateCreateAdjustmentInput(
  input: unknown
): { success: true; data: CreateAdjustmentInput } | { success: false; errors: Record<string, string[]> } {
  const result = createAdjustmentSchema.safeParse(input);
  if (result.success) return { success: true, data: result.data };

  const errors: Record<string, string[]> = {};
  for (const error of result.error.errors) {
    const field = error.path.join('.');
    if (!errors[field]) errors[field] = [];
    errors[field].push(error.message);
  }
  return { success: false, errors };
}

function assertPeriod(month: number, year: number) {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new AppError(400, 'INVALID_MONTH', 'Ay 1-12 arasında olmalıdır');
  }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new AppError(400, 'INVALID_YEAR', 'Yıl 2000-2100 arasında olmalıdır');
  }
}

/**
 * Bir aydaki ek ücret/kesinti kalemleri (en yeni başta).
 * employeeId verilmezse o ayın tüm çalışanlarının kalemleri döner (Excel için).
 */
export async function listAdjustments(employeeId: string | undefined, month: number, year: number) {
  assertPeriod(month, year);
  return prisma.payrollAdjustment.findMany({
    where: { month, year, ...(employeeId ? { employeeId } : {}) },
    orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
  });
}

/**
 * Kalemlerden o ayın toplamlarını yeniden hesaplar ve puantaj satırına yazar.
 * Resmi/elden dağılımı da o ayın kopyası (maaş, sigorta...) ile güncellenir.
 */
export async function syncTotalsInTx(
  tx: Prisma.TransactionClient,
  employeeId: string,
  month: number,
  year: number
) {
  const sums = await tx.payrollAdjustment.groupBy({
    by: ['type'],
    where: { employeeId, month, year },
    _sum: { amount: true },
  });
  const extraPayment = sums.find((s) => s.type === 'EXTRA_PAY')?._sum.amount ?? 0;
  const deduction = sums.find((s) => s.type === 'DEDUCTION')?._sum.amount ?? 0;

  const entry = await tx.payrollEntry.findUnique({
    where: { employeeId_month_year: { employeeId, month, year } },
  });
  if (!entry) return null;

  const split = calculateOfficialAndCash(
    entry.isInsured,
    entry.salary,
    entry.workingDays,
    entry.daysWorked,
    entry.overtime50,
    entry.overtime100,
    entry.advance,
    entry.officialAdvance,
    entry.officialSalary,
    { extraPayment, deduction }
  );

  return tx.payrollEntry.update({
    where: { id: entry.id },
    data: {
      extraPayment,
      deduction,
      officialPayment: split.officialPayment,
      cashPayment: split.cashPayment,
    },
  });
}

/**
 * Yeni kalem ekler. O ay için puantaj satırı yoksa (ör. ay henüz açılmamışsa)
 * çalışanın güncel bilgileriyle oluşturulur - mesai eklemedeki davranışla aynı.
 */
export async function createAdjustment(input: CreateAdjustmentInput) {
  const employee = await prisma.employee.findUnique({ where: { id: input.employeeId } });
  if (!employee) {
    throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Çalışan bulunamadı');
  }

  const { adjustment, entryId } = await prisma.$transaction(async (tx) => {
    const adjustment = await tx.payrollAdjustment.create({
      data: {
        employeeId: input.employeeId,
        month: input.month,
        year: input.year,
        type: input.type,
        amount: input.amount,
        description: input.description,
        entryDate: new Date(input.entryDate),
      },
    });

    await tx.payrollEntry.upsert({
      where: {
        employeeId_month_year: {
          employeeId: input.employeeId,
          month: input.month,
          year: input.year,
        },
      },
      update: {},
      create: {
        employeeId: input.employeeId,
        month: input.month,
        year: input.year,
        ...snapshotFromEmployee(employee),
        sortOrder: 0,
        daysWorked: employee.workingDays,
      },
    });

    const entry = await syncTotalsInTx(tx, input.employeeId, input.month, input.year);
    return { adjustment, entryId: entry!.id };
  });

  const payroll: PayrollEntryResponse = await getPayrollById(entryId);
  return { adjustment, payroll, employeeName: employee.fullName };
}

/** Kalemi siler ve o ayın toplamlarını yeniden hesaplar */
export async function deleteAdjustment(id: string) {
  const existing = await prisma.payrollAdjustment.findUnique({
    where: { id },
    include: { employee: true },
  });
  if (!existing) {
    throw new AppError(404, 'ADJUSTMENT_NOT_FOUND', 'Kayıt bulunamadı');
  }

  const entry = await prisma.$transaction(async (tx) => {
    await tx.payrollAdjustment.delete({ where: { id } });
    // Borç taksiti silinirse "bu ay kesme" sayılır: taksit borcun sonuna eklenir
    // (aksi halde puantaj tekrar açıldığında otomatik olarak geri gelirdi)
    if (existing.debtId) {
      await tx.debtMonthOverride.upsert({
        where: { debtId_month_year: { debtId: existing.debtId, month: existing.month, year: existing.year } },
        update: { amount: 0 },
        create: { debtId: existing.debtId, month: existing.month, year: existing.year, amount: 0 },
      });
    }
    return syncTotalsInTx(tx, existing.employeeId, existing.month, existing.year);
  });

  const payroll = entry ? await getPayrollById(entry.id) : null;
  return { deleted: existing, payroll };
}
