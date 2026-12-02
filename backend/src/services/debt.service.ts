import { z } from 'zod';
import { Prisma } from '@prisma/client';
import prisma from '../utils/prisma';
import { AppError } from '../middleware/errorHandler';
import { snapshotFromEmployee } from './payroll.service';
import { syncTotalsInTx } from './adjustment.service';
import {
  buildSchedule,
  collectedTotal,
  DEBT_EPSILON,
  DebtState,
  installmentFor,
  monthKey,
  remainingDebt,
} from './debt.calculation';

/**
 * Personel borçları (taksitli kesinti)
 *
 * Her ayın taksiti, o ayın puantajı açıldığında Kesinti kalemi olarak
 * otomatik yazılır (ensureDebtInstallmentsForMonth). Yazılan taksit sabittir;
 * "bu ay kesme" / farklı tutar değişiklikleri yazılmış taksiti de günceller.
 */

const dateString = z.string().refine((v) => !isNaN(Date.parse(v)), { message: 'Geçerli bir tarih giriniz' });
const money = (label: string) =>
  z.number().positive(`${label} 0'dan büyük olmalıdır`).max(100_000_000, `${label} çok büyük`);

export const createDebtSchema = z.object({
  employeeId: z.string().min(1, 'Çalışan zorunludur'),
  totalAmount: money('Borç tutarı'),
  monthlyAmount: money('Aylık kesinti'),
  startMonth: z.number().int().min(1).max(12),
  startYear: z.number().int().min(2000).max(2100),
  description: z.string().trim().min(1, 'Açıklama zorunludur').max(200, 'Açıklama en fazla 200 karakter olabilir'),
  givenDate: dateString,
});
export const updateDebtSchema = z.object({
  totalAmount: money('Borç tutarı').optional(),
  monthlyAmount: money('Aylık kesinti').optional(),
  description: z.string().trim().min(1, 'Açıklama zorunludur').max(200).optional(),
});
export const monthAmountSchema = z.object({
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2100),
  // null: normal taksite dön, 0: bu ay kesme
  amount: z.number().min(0, 'Tutar negatif olamaz').max(100_000_000).nullable(),
});
export const paymentSchema = z.object({
  amount: money('Ödeme tutarı'),
  paymentDate: dateString,
  description: z.string().trim().max(200).optional().nullable(),
});

export function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const errors: Record<string, string[]> = {};
  for (const e of r.error.errors) {
    const f = e.path.join('.');
    (errors[f] ??= []).push(e.message);
  }
  throw new AppError(400, 'VALIDATION_ERROR', 'Geçersiz veri', errors);
}

const debtInclude = {
  employee: true,
  installments: { select: { id: true, month: true, year: true, amount: true } },
  overrides: true,
  payments: { orderBy: { paymentDate: 'desc' as const } },
} satisfies Prisma.EmployeeDebtInclude;

type DebtWithRelations = Prisma.EmployeeDebtGetPayload<{ include: typeof debtInclude }>;

function toState(d: DebtWithRelations): DebtState {
  return {
    totalAmount: d.totalAmount,
    monthlyAmount: d.monthlyAmount,
    startKey: monthKey(d.startYear, d.startMonth),
    installments: new Map(d.installments.map((i) => [monthKey(i.year, i.month), i.amount])),
    overrides: new Map(d.overrides.map((o) => [monthKey(o.year, o.month), o.amount])),
    paidTotal: d.payments.reduce((acc, p) => acc + p.amount, 0),
  };
}

function summarize(d: DebtWithRelations) {
  const state = toState(d);
  const schedule = buildSchedule(state);
  const remaining = remainingDebt(state);
  const next = schedule.find((r) => r.status === 'PLANNED') ?? null;
  const last = [...schedule].reverse().find((r) => r.amount > 0) ?? null;
  return {
    id: d.id,
    employee: {
      id: d.employee.id,
      fullName: d.employee.fullName,
      workArea: d.employee.workArea,
      endDate: d.employee.endDate,
    },
    totalAmount: d.totalAmount,
    monthlyAmount: d.monthlyAmount,
    startMonth: d.startMonth,
    startYear: d.startYear,
    description: d.description,
    givenDate: d.givenDate,
    createdAt: d.createdAt,
    collected: collectedTotal(state),
    paid: state.paidTotal,
    remaining,
    status: remaining <= DEBT_EPSILON ? ('DONE' as const) : ('ACTIVE' as const),
    nextInstallment: next ? { month: next.month, year: next.year, amount: next.amount } : null,
    lastMonth: last ? { month: last.month, year: last.year } : null,
    schedule,
  };
}

async function loadDebt(id: string): Promise<DebtWithRelations> {
  const d = await prisma.employeeDebt.findUnique({ where: { id }, include: debtInclude });
  if (!d) throw new AppError(404, 'DEBT_NOT_FOUND', 'Borç kaydı bulunamadı');
  return d;
}

export async function listDebts() {
  const debts = await prisma.employeeDebt.findMany({ include: debtInclude, orderBy: { createdAt: 'desc' } });
  return debts.map((d) => {
    const { schedule: _schedule, ...rest } = summarize(d);
    void _schedule;
    return rest;
  });
}

export async function getDebtDetail(id: string) {
  const d = await loadDebt(id);
  return { ...summarize(d), payments: d.payments };
}

export async function createDebt(input: unknown) {
  const data = parseOrThrow(createDebtSchema, input);
  const employee = await prisma.employee.findUnique({ where: { id: data.employeeId } });
  if (!employee) throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Çalışan bulunamadı');
  const debt = await prisma.employeeDebt.create({
    data: {
      employeeId: data.employeeId,
      totalAmount: data.totalAmount,
      monthlyAmount: data.monthlyAmount,
      startMonth: data.startMonth,
      startYear: data.startYear,
      description: data.description,
      givenDate: new Date(data.givenDate),
    },
  });
  // Başlangıç ayının puantajı zaten açıldıysa taksiti hemen yaz
  await ensureInstallmentIfPayrollOpen(debt.id, data.startMonth, data.startYear);
  return { debt: await getDebtDetail(debt.id), employeeName: employee.fullName };
}

export async function updateDebt(id: string, input: unknown) {
  const data = parseOrThrow(updateDebtSchema, input);
  const d = await loadDebt(id);
  const state = toState(d);
  if (data.totalAmount !== undefined && data.totalAmount + DEBT_EPSILON < collectedTotal(state) + state.paidTotal) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Geçersiz veri', {
      totalAmount: ['Borç tutarı, şimdiye kadar kesilen ve ödenen toplamdan az olamaz'],
    });
  }
  await prisma.employeeDebt.update({ where: { id }, data });
  return { debt: await getDebtDetail(id), employeeName: d.employee.fullName };
}

export async function deleteDebt(id: string) {
  const d = await loadDebt(id);
  await prisma.$transaction(async (tx) => {
    // Puantaja yazılmış taksitleri kaldır ve o ayların toplamlarını güncelle
    for (const inst of d.installments) {
      await tx.payrollAdjustment.delete({ where: { id: inst.id } });
      await syncTotalsInTx(tx, d.employeeId, inst.month, inst.year);
    }
    await tx.employeeDebt.delete({ where: { id } });
  });
  return d;
}

/**
 * Bir ayın taksit tutarını değiştirir. amount=0: bu ay kesme; null: normal taksit.
 * O ayın taksiti puantaja yazılmışsa o da güncellenir.
 */
export async function setMonthAmount(id: string, input: unknown) {
  const data = parseOrThrow(monthAmountSchema, input);
  const d = await loadDebt(id);
  const key = monthKey(data.year, data.month);
  if (key < monthKey(d.startYear, d.startMonth)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Kesinti başlangıcından önceki bir ay seçilemez');
  }

  await prisma.$transaction(async (tx) => {
    if (data.amount === null) {
      await tx.debtMonthOverride.deleteMany({ where: { debtId: id, month: data.month, year: data.year } });
    } else {
      await tx.debtMonthOverride.upsert({
        where: { debtId_month_year: { debtId: id, month: data.month, year: data.year } },
        update: { amount: data.amount },
        create: { debtId: id, month: data.month, year: data.year, amount: data.amount },
      });
    }

    const existing = d.installments.find((i) => i.month === data.month && i.year === data.year);
    if (existing) {
      // Bu ayın taksiti hariç kalan borç + bu ayın mevcut taksiti kadar kesilebilir
      const state = toState(d);
      const capacity = remainingDebt(state) + existing.amount;
      const wanted = data.amount === null ? d.monthlyAmount : data.amount;
      const amount = Math.min(wanted, capacity);
      if (amount <= DEBT_EPSILON) {
        await tx.payrollAdjustment.delete({ where: { id: existing.id } });
      } else {
        await tx.payrollAdjustment.update({ where: { id: existing.id }, data: { amount } });
      }
      await syncTotalsInTx(tx, d.employeeId, data.month, data.year);
    }
  });

  // Taksit yoksa ama o ayın puantajı açıksa (ör. "bu ay kesme" geri alındı) hemen yaz
  await ensureInstallmentIfPayrollOpen(id, data.month, data.year);
  return { debt: await getDebtDetail(id), employeeName: d.employee.fullName };
}

export async function addPayment(id: string, input: unknown) {
  const data = parseOrThrow(paymentSchema, input);
  const d = await loadDebt(id);
  const remaining = remainingDebt(toState(d));
  if (data.amount > remaining + DEBT_EPSILON) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Geçersiz veri', {
      amount: [`Ödeme kalan borçtan (${remaining.toLocaleString('tr-TR')} ₺) fazla olamaz`],
    });
  }
  await prisma.debtPayment.create({
    data: {
      debtId: id,
      amount: data.amount,
      paymentDate: new Date(data.paymentDate),
      description: data.description?.trim() || null,
    },
  });
  return { debt: await getDebtDetail(id), employeeName: d.employee.fullName };
}

export async function deletePayment(paymentId: string) {
  const p = await prisma.debtPayment.findUnique({ where: { id: paymentId }, include: { debt: { include: { employee: true } } } });
  if (!p) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Ödeme kaydı bulunamadı');
  await prisma.debtPayment.delete({ where: { id: paymentId } });
  return { payment: p, debt: await getDebtDetail(p.debtId), employeeName: p.debt.employee.fullName };
}

// ---------------------------------------------------------------- puantaja yazma

const monthOf = (date: Date) => date.getFullYear() * 12 + date.getMonth();

/** Çalışan o ayın puantajında görünüyor mu (işe girmiş, ayrılmamış) */
function activeInMonth(e: { startDate: Date; endDate: Date | null }, key: number): boolean {
  if (monthOf(new Date(e.startDate)) > key) return false;
  if (e.endDate && monthOf(new Date(e.endDate)) < key) return false;
  return true;
}

/** Tek bir borcun tek bir ayın taksitini (gerekiyorsa) puantaja yazar */
async function ensureInstallment(d: DebtWithRelations, month: number, year: number): Promise<void> {
  const key = monthKey(year, month);
  if (d.installments.some((i) => i.month === month && i.year === year)) return;
  if (!activeInMonth(d.employee, key)) return;
  const amount = installmentFor(toState(d), key);
  if (amount <= DEBT_EPSILON) return;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.payrollAdjustment.create({
        data: {
          employeeId: d.employeeId,
          month,
          year,
          type: 'DEDUCTION',
          amount,
          description: `Borç taksiti · ${d.description}`,
          entryDate: new Date(Date.UTC(year, month - 1, 1)),
          debtId: d.id,
        },
      });
      await tx.payrollEntry.upsert({
        where: { employeeId_month_year: { employeeId: d.employeeId, month, year } },
        update: {},
        create: {
          employeeId: d.employeeId,
          month,
          year,
          ...snapshotFromEmployee(d.employee),
          sortOrder: 0,
          daysWorked: d.employee.workingDays,
        },
      });
      await syncTotalsInTx(tx, d.employeeId, month, year);
    });
  } catch (err) {
    // Aynı anda iki istek aynı taksiti yazmaya çalıştıysa biri zaten yazdı
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return;
    throw err;
  }
}

/**
 * Puantaj ayı açılırken çağrılır: o ay kesilmesi gereken tüm borç taksitlerini
 * Kesinti kalemi olarak yazar.
 */
export async function ensureDebtInstallmentsForMonth(month: number, year: number): Promise<void> {
  const key = monthKey(year, month);
  const debts = await prisma.employeeDebt.findMany({
    where: { startYear: { lte: year } },
    include: debtInclude,
  });
  for (const d of debts) {
    if (monthKey(d.startYear, d.startMonth) > key) continue;
    await ensureInstallment(d, month, year);
  }
}

/** O ayın puantaj satırı zaten varsa taksiti hemen yazar (gelecek aylar için satır açmaz) */
async function ensureInstallmentIfPayrollOpen(debtId: string, month: number, year: number) {
  const d = await loadDebt(debtId);
  const open = await prisma.payrollEntry.findUnique({
    where: { employeeId_month_year: { employeeId: d.employeeId, month, year } },
  });
  if (open) await ensureInstallment(d, month, year);
}
