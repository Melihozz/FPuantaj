import { z } from 'zod';
import prisma from '../utils/prisma';
import { AppError } from '../middleware/errorHandler';
import { calculateLeaveBalance, LeaveBalance, todayTR } from './leave.calculation';

/**
 * Yıllık izin servisi
 *
 * Hak edilen izin işe giriş tarihinden otomatik hesaplanır; burada sadece
 * kullanılan izin kayıtları tutulur. Kalan = hak edilen - kullanılan.
 */

const dateString = z.string().refine((val) => !isNaN(Date.parse(val)), {
  message: 'Geçerli bir tarih giriniz',
});

export const createLeaveSchema = z
  .object({
    employeeId: z.string().min(1, 'Çalışan zorunludur'),
    startDate: dateString,
    endDate: dateString,
    days: z
      .number()
      .positive("İzin günü 0'dan büyük olmalıdır")
      .max(365, 'İzin günü en fazla 365 olabilir')
      .refine((v) => Number.isInteger(v * 2), { message: 'İzin günü tam veya yarım gün olmalıdır' }),
    description: z.string().trim().max(200, 'Açıklama en fazla 200 karakter olabilir').optional().nullable(),
  })
  .refine((v) => Date.parse(v.endDate) >= Date.parse(v.startDate), {
    message: 'Bitiş tarihi başlangıçtan önce olamaz',
    path: ['endDate'],
  });

export type CreateLeaveInput = z.infer<typeof createLeaveSchema>;

export function validateCreateLeaveInput(
  input: unknown
): { success: true; data: CreateLeaveInput } | { success: false; errors: Record<string, string[]> } {
  const result = createLeaveSchema.safeParse(input);
  if (result.success) return { success: true, data: result.data };
  const errors: Record<string, string[]> = {};
  for (const error of result.error.errors) {
    const field = error.path.join('.');
    if (!errors[field]) errors[field] = [];
    errors[field].push(error.message);
  }
  return { success: false, errors };
}

interface EmployeeForLeave {
  id: string;
  fullName: string;
  workArea: string;
  startDate: Date;
  endDate: Date | null;
  seniorityDate: Date | null;
}

/** İzin hesabının başladığı tarih: kıdem başlangıcı girildiyse o, yoksa işe giriş */
function leaveStartOf(e: EmployeeForLeave): Date {
  return e.seniorityDate ?? e.startDate;
}

function serializeBalance(balance: LeaveBalance) {
  return {
    asOf: balance.asOf,
    completedYears: balance.completedYears,
    earnedDays: balance.earnedDays,
    usedDays: balance.usedDays,
    remainingDays: balance.remainingDays,
    nextAccrual: balance.nextAccrual,
  };
}

function employeeInfo(e: EmployeeForLeave) {
  return {
    id: e.id,
    fullName: e.fullName,
    workArea: e.workArea,
    startDate: e.startDate,
    endDate: e.endDate,
    seniorityDate: e.seniorityDate,
  };
}

/** Tüm çalışanların izin özeti (kullanılan günler tek sorguda toplanır) */
export async function getLeaveSummaries() {
  const [employees, usedSums] = await Promise.all([
    prisma.employee.findMany({ orderBy: { fullName: 'asc' } }),
    prisma.leaveRecord.groupBy({ by: ['employeeId'], _sum: { days: true } }),
  ]);
  const usedMap = new Map(usedSums.map((u) => [u.employeeId, u._sum.days ?? 0]));
  const today = todayTR();

  return employees.map((e) => ({
    employee: employeeInfo(e),
    ...serializeBalance(calculateLeaveBalance(leaveStartOf(e), e.endDate, today, usedMap.get(e.id) ?? 0)),
  }));
}

/** Bir çalışanın izin detayı: yıl yıl hak edişler ve kullanılan izin kayıtları */
export async function getLeaveDetail(employeeId: string) {
  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) {
    throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Çalışan bulunamadı');
  }
  const records = await prisma.leaveRecord.findMany({
    where: { employeeId },
    orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
  });
  const used = records.reduce((acc, r) => acc + r.days, 0);
  const balance = calculateLeaveBalance(leaveStartOf(employee), employee.endDate, todayTR(), used);

  return {
    employee: employeeInfo(employee),
    ...serializeBalance(balance),
    accruals: balance.accruals,
    records,
  };
}

export async function createLeaveRecord(input: CreateLeaveInput) {
  const employee = await prisma.employee.findUnique({ where: { id: input.employeeId } });
  if (!employee) {
    throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Çalışan bulunamadı');
  }
  const record = await prisma.leaveRecord.create({
    data: {
      employeeId: input.employeeId,
      startDate: new Date(input.startDate),
      endDate: new Date(input.endDate),
      days: input.days,
      description: input.description?.trim() || null,
    },
  });
  return { record, employeeName: employee.fullName };
}

export async function deleteLeaveRecord(id: string) {
  const record = await prisma.leaveRecord.findUnique({ where: { id }, include: { employee: true } });
  if (!record) {
    throw new AppError(404, 'LEAVE_NOT_FOUND', 'İzin kaydı bulunamadı');
  }
  await prisma.leaveRecord.delete({ where: { id } });
  return record;
}

export const setSeniorityDateSchema = z.object({
  // null: kıdem başlangıcını temizle, işe giriş tarihi kullanılsın
  seniorityDate: dateString.nullable(),
});

/**
 * İzin hesabının kıdem başlangıcını ayarlar. Sadece izin hesabını etkiler;
 * puantaj işe giriş tarihine (startDate) göre çalışmaya devam eder.
 */
export async function setSeniorityDate(employeeId: string, input: unknown) {
  const parsed = setSeniorityDateSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Geçersiz veri', {
      seniorityDate: parsed.error.errors.map((e) => e.message),
    });
  }
  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) {
    throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Çalışan bulunamadı');
  }
  const value = parsed.data.seniorityDate ? new Date(parsed.data.seniorityDate) : null;
  if (value && value > todayTR()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Geçersiz veri', {
      seniorityDate: ['Kıdem başlangıcı ileri bir tarih olamaz'],
    });
  }
  return prisma.employee.update({ where: { id: employeeId }, data: { seniorityDate: value } });
}
