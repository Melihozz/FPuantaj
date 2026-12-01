import { z } from 'zod';
import prisma from '../utils/prisma';
import { AppError } from '../middleware/errorHandler';
import { FIXED_OFFICIAL_PAYMENT } from '../config/payroll.config';

export type WorkAreaType = string;

// Zod validation schemas
//
// workArea artık sabit bir enum değil: geçerli değerler WorkAreaCategory
// tablosundan gelir. Şema sadece biçimi kontrol eder, gerçek doğrulama
// assertWorkAreaExists ile DB'ye karşı yapılır.
export const createEmployeeSchema = z.object({
  fullName: z.string().min(1, 'Ad soyad zorunludur').max(255, 'Ad soyad çok uzun'),
  workArea: z.string().min(1, 'Çalışma alanı zorunludur'),
  isInsured: z.boolean().default(false),
  startDate: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: 'Geçerli bir tarih giriniz',
  }),
  endDate: z
    .string()
    .refine((val) => !isNaN(Date.parse(val)), {
      message: 'Geçerli bir tarih giriniz',
    })
    .optional()
    .nullable(),
  salary: z.number().positive('Maaş pozitif bir sayı olmalıdır'),
  // Sigortalı çalışanın resmi maaşı. Gönderilmezse varsayılan asgari ücret kullanılır.
  officialSalary: z.number().positive('Resmi maaş pozitif bir sayı olmalıdır').optional(),
  workingDays: z.number().int().min(1).max(31).default(30),
});

export const updateEmployeeSchema = createEmployeeSchema.partial().extend({
  // Değişiklik hangi aydan itibaren puantaja yansısın? Verilmezse içinde
  // bulunulan ay (Türkiye saati). Bu aydan önceki puantajlar değişmez.
  effectiveMonth: z.number().int().min(1).max(12).optional(),
  effectiveYear: z.number().int().min(2000).max(2100).optional(),
});

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

// Employee response type
export interface EmployeeResponse {
  id: string;
  fullName: string;
  workArea: string;
  isInsured: boolean;
  startDate: Date;
  endDate: Date | null;
  salary: number;
  officialSalary: number;
  workingDays: number;
  createdAt: Date;
  updatedAt: Date;
}


/**
 * Get all employees
 */
export async function getAllEmployees(): Promise<EmployeeResponse[]> {
  const employees = await prisma.employee.findMany({
    orderBy: { fullName: 'asc' },
  });
  return employees;
}

/**
 * Get employee by ID
 */
export async function getEmployeeById(id: string): Promise<EmployeeResponse> {
  const employee = await prisma.employee.findUnique({
    where: { id },
  });

  if (!employee) {
    throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Çalışan bulunamadı');
  }

  return employee;
}

/**
 * Çalışma alanının tanımlı bir kategori olduğunu doğrular.
 * Kategoriler kullanıcı tarafından yönetildiği için bu kontrol DB'ye karşı yapılır.
 */
async function assertWorkAreaExists(workArea: string): Promise<void> {
  const category = await prisma.workAreaCategory.findUnique({
    where: { code: workArea },
  });
  if (!category) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Geçersiz çalışma alanı', {
      workArea: ['Seçilen kategori bulunamadı. Kategoriler sayfasından tanımlayabilirsiniz.'],
    });
  }
}

/**
 * Create a new employee
 */
export async function createEmployee(input: CreateEmployeeInput): Promise<EmployeeResponse> {
  // Validate input
  const validatedData = createEmployeeSchema.parse(input);
  await assertWorkAreaExists(validatedData.workArea);

  const employee = await prisma.employee.create({
    data: {
      fullName: validatedData.fullName,
      workArea: validatedData.workArea,
      isInsured: validatedData.isInsured,
      startDate: new Date(validatedData.startDate),
      endDate: validatedData.endDate ? new Date(validatedData.endDate) : null,
      salary: validatedData.salary,
      officialSalary: validatedData.officialSalary ?? FIXED_OFFICIAL_PAYMENT,
      workingDays: validatedData.workingDays,
    },
  });

  return employee;
}

/** Türkiye saatine göre içinde bulunulan ay */
export function currentPeriodTR(now: Date = new Date()): { month: number; year: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  return { month, year };
}

/** Puantaj satırlarında ay bazında kopyalanan çalışan alanları */
const SNAPSHOT_FIELDS = ['salary', 'officialSalary', 'isInsured', 'workingDays', 'workArea'] as const;

/**
 * Update an existing employee
 *
 * Çalışan kaydı her zaman güncellenir (yeni açılacak aylar bu bilgiyi alır).
 * Maaş, resmi maaş, sigorta, gün sayısı ve çalışma alanı değişiklikleri ise
 * puantajda sadece seçilen aydan (varsayılan: bu ay) itibaren uygulanır;
 * daha önceki ayların puantajı olduğu gibi kalır.
 */
export async function updateEmployee(
  id: string,
  input: UpdateEmployeeInput
): Promise<EmployeeResponse> {
  // Check if employee exists
  const existingEmployee = await prisma.employee.findUnique({
    where: { id },
  });

  if (!existingEmployee) {
    throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Çalışan bulunamadı');
  }

  // Validate input
  const validatedData = updateEmployeeSchema.parse(input);
  if (validatedData.workArea !== undefined) {
    await assertWorkAreaExists(validatedData.workArea);
  }

  // Build update data
  const updateData: Record<string, unknown> = {};

  if (validatedData.fullName !== undefined) {
    updateData.fullName = validatedData.fullName;
  }
  if (validatedData.workArea !== undefined) {
    updateData.workArea = validatedData.workArea;
  }
  if (validatedData.isInsured !== undefined) {
    updateData.isInsured = validatedData.isInsured;
  }
  if (validatedData.startDate !== undefined) {
    updateData.startDate = new Date(validatedData.startDate);
  }
  if (validatedData.endDate !== undefined) {
    updateData.endDate = validatedData.endDate ? new Date(validatedData.endDate) : null;
  }
  if (validatedData.salary !== undefined) {
    updateData.salary = validatedData.salary;
  }
  if (validatedData.officialSalary !== undefined) {
    updateData.officialSalary = validatedData.officialSalary;
  }
  if (validatedData.workingDays !== undefined) {
    updateData.workingDays = validatedData.workingDays;
  }

  // Puantaja yansıyacak alanlar
  const snapshotData: Record<string, unknown> = {};
  for (const field of SNAPSHOT_FIELDS) {
    if (field in updateData) snapshotData[field] = updateData[field];
  }

  const current = currentPeriodTR();
  const effectiveMonth = validatedData.effectiveMonth ?? current.month;
  const effectiveYear = validatedData.effectiveYear ?? current.year;
  if (effectiveYear * 12 + effectiveMonth > current.year * 12 + current.month) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Geçersiz veri', {
      effectiveMonth: ['Geçerlilik ayı ileri bir tarih olamaz'],
    });
  }

  const employee = await prisma.$transaction(async (tx) => {
    const updated = await tx.employee.update({
      where: { id },
      data: updateData,
    });

    if (Object.keys(snapshotData).length > 0) {
      await tx.payrollEntry.updateMany({
        where: {
          employeeId: id,
          OR: [
            { year: { gt: effectiveYear } },
            { year: effectiveYear, month: { gte: effectiveMonth } },
          ],
        },
        data: snapshotData,
      });
    }

    return updated;
  });

  return employee;
}

/**
 * Delete an employee
 */
export async function deleteEmployee(id: string): Promise<void> {
  // Check if employee exists
  const existingEmployee = await prisma.employee.findUnique({
    where: { id },
  });

  if (!existingEmployee) {
    throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Çalışan bulunamadı');
  }

  await prisma.employee.delete({
    where: { id },
  });
}

/**
 * Validate employee input and return validation errors if any
 */
export function validateEmployeeInput(
  input: unknown,
  isUpdate: boolean = false
): { success: true; data: CreateEmployeeInput | UpdateEmployeeInput } | { success: false; errors: Record<string, string[]> } {
  const schema = isUpdate ? updateEmployeeSchema : createEmployeeSchema;
  const result = schema.safeParse(input);

  if (result.success) {
    return { success: true, data: result.data };
  }

  // Transform Zod errors to our format
  const errors: Record<string, string[]> = {};
  for (const error of result.error.errors) {
    const field = error.path.join('.');
    if (!errors[field]) {
      errors[field] = [];
    }
    errors[field].push(error.message);
  }

  return { success: false, errors };
}
