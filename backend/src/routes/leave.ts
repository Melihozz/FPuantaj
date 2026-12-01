import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { auditLogMiddleware } from '../middleware/auditLog';
import {
  createLeaveRecord,
  deleteLeaveRecord,
  getLeaveDetail,
  getLeaveSummaries,
  setSeniorityDate,
  validateCreateLeaveInput,
} from '../services/leave.service';

export const leaveRouter = Router();

leaveRouter.use(authenticate);

const day = (d: Date) => d.toISOString().slice(0, 10);

/** GET /api/leaves - tüm çalışanların izin özeti */
leaveRouter.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await getLeaveSummaries());
  } catch (error) {
    next(error);
  }
});

/** GET /api/leaves/:employeeId - bir çalışanın izin detayı */
leaveRouter.get('/:employeeId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await getLeaveDetail(req.params.employeeId as string));
  } catch (error) {
    next(error);
  }
});

/**
 * PUT /api/leaves/:employeeId/seniority - izin kıdem başlangıcını ayarlar
 * Body: { seniorityDate: "YYYY-MM-DD" | null }
 */
leaveRouter.put('/:employeeId/seniority', auditLogMiddleware('EMPLOYEE'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const before = await getLeaveDetail(req.params.employeeId as string);
    const employee = await setSeniorityDate(req.params.employeeId as string, req.body);
    req.auditLog = {
      entityType: 'EMPLOYEE',
      entityId: employee.id,
      entityName: `${employee.fullName} - Yıllık İzin`,
      actionOverride: 'UPDATE',
      oldData: { seniorityDate: before.employee.seniorityDate ? day(before.employee.seniorityDate) : null },
      newData: { seniorityDate: employee.seniorityDate ? day(employee.seniorityDate) : null },
    };
    res.json({ id: employee.id, fullName: `${employee.fullName} - Yıllık İzin`, seniorityDate: employee.seniorityDate });
  } catch (error) {
    next(error);
  }
});

/** POST /api/leaves - kullanılan izin kaydı ekler */
leaveRouter.post('/', auditLogMiddleware('EMPLOYEE'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = validateCreateLeaveInput(req.body);
    if (!validation.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Geçersiz veri', validation.errors);
    }
    const { record, employeeName } = await createLeaveRecord(validation.data);
    req.auditLog = {
      entityType: 'EMPLOYEE',
      entityId: record.employeeId,
      entityName: `${employeeName} - Yıllık İzin`,
      actionOverride: 'UPDATE',
      newData: {
        leaveStart: day(record.startDate),
        leaveEnd: day(record.endDate),
        leaveDays: record.days,
        description: record.description,
      },
    };
    // fullName üst seviyede: işlem geçmişi kaydı adını buradan alır ("Ad - Yıllık İzin")
    res.status(201).json({ ...record, fullName: `${employeeName} - Yıllık İzin` });
  } catch (error) {
    next(error);
  }
});

/** DELETE /api/leaves/records/:id - izin kaydını siler */
leaveRouter.delete('/records/:id', auditLogMiddleware('EMPLOYEE'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const record = await deleteLeaveRecord(req.params.id as string);
    req.auditLog = {
      entityType: 'EMPLOYEE',
      entityId: record.employeeId,
      entityName: `${record.employee.fullName} - Yıllık İzin`,
      actionOverride: 'DELETE',
      oldData: {
        leaveStart: day(record.startDate),
        leaveEnd: day(record.endDate),
        leaveDays: record.days,
        description: record.description,
      },
    };
    res.json({ deleted: true });
  } catch (error) {
    next(error);
  }
});
