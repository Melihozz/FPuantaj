import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { auditLogMiddleware } from '../middleware/auditLog';
import {
  ADJUSTMENT_LABELS,
  AdjustmentType,
  createAdjustment,
  deleteAdjustment,
  listAdjustments,
  validateCreateAdjustmentInput,
} from '../services/adjustment.service';

export const adjustmentRouter = Router();

adjustmentRouter.use(authenticate);

/**
 * GET /api/adjustments?month=..&year=..[&employeeId=...]
 * O aydaki ek ücret ve kesinti kalemleri; employeeId verilirse sadece o çalışanın
 */
adjustmentRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const employeeId = (req.query.employeeId as string | undefined) || undefined;
    const month = parseInt(req.query.month as string, 10);
    const year = parseInt(req.query.year as string, 10);

    if (isNaN(month) || isNaN(year)) {
      throw new AppError(400, 'INVALID_PARAMS', 'Ay ve yıl parametreleri gereklidir');
    }

    res.json(await listAdjustments(employeeId, month, year));
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/adjustments
 * Yeni ek ücret / kesinti kalemi. Cevapta güncel puantaj satırı da döner.
 */
adjustmentRouter.post('/', auditLogMiddleware('PAYROLL'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validation = validateCreateAdjustmentInput(req.body);
    if (!validation.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Geçersiz veri', validation.errors);
    }

    const result = await createAdjustment(validation.data);
    const a = result.adjustment;
    req.auditLog = {
      entityType: 'PAYROLL',
      entityId: a.id,
      entityName: `${result.employeeName} - ${ADJUSTMENT_LABELS[a.type as AdjustmentType]}`,
      actionOverride: 'UPDATE',
      newData: {
        month: a.month,
        year: a.year,
        type: ADJUSTMENT_LABELS[a.type as AdjustmentType],
        amount: a.amount,
        description: a.description,
      },
    };
    // employee/month/year üst seviyede: işlem geçmişi kaydı "Ad - ay/yıl" adını buradan alır
    res.status(201).json({
      ...a,
      employee: { id: a.employeeId, fullName: result.employeeName },
      payroll: result.payroll,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /api/adjustments/:id
 * Kalemi siler. Cevapta güncel puantaj satırı döner.
 */
adjustmentRouter.delete('/:id', auditLogMiddleware('PAYROLL'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const result = await deleteAdjustment(id);
    const a = result.deleted;
    req.auditLog = {
      entityType: 'PAYROLL',
      entityId: id,
      entityName: `${a.employee.fullName} - ${ADJUSTMENT_LABELS[a.type as AdjustmentType]}`,
      actionOverride: 'DELETE',
      oldData: {
        month: a.month,
        year: a.year,
        type: ADJUSTMENT_LABELS[a.type as AdjustmentType],
        amount: a.amount,
        description: a.description,
      },
    };
    res.json({ payroll: result.payroll });
  } catch (error) {
    next(error);
  }
});
