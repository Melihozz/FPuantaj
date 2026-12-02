import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { auditLogMiddleware } from '../middleware/auditLog';
import {
  addPayment,
  createDebt,
  deleteDebt,
  deletePayment,
  getDebtDetail,
  listDebts,
  setMonthAmount,
  updateDebt,
} from '../services/debt.service';

export const debtRouter = Router();
debtRouter.use(authenticate);

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const label = (name: string) => `${name} - Borç`;

/** GET /api/debts - tüm borçların özeti */
debtRouter.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await listDebts());
  } catch (error) {
    next(error);
  }
});

/** GET /api/debts/:id - borç detayı, aylık plan ve elden ödemeler */
debtRouter.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await getDebtDetail(req.params.id as string));
  } catch (error) {
    next(error);
  }
});

/** POST /api/debts - yeni borç */
debtRouter.post('/', auditLogMiddleware('EMPLOYEE'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { debt, employeeName } = await createDebt(req.body);
    req.auditLog = {
      entityType: 'EMPLOYEE',
      entityId: debt.employee.id,
      entityName: label(employeeName),
      actionOverride: 'UPDATE',
      newData: {
        debt: debt.description,
        debtTotal: debt.totalAmount,
        debtMonthly: debt.monthlyAmount,
        debtStart: `${MONTHS[debt.startMonth - 1]} ${debt.startYear}`,
      },
    };
    res.status(201).json({ ...debt, fullName: label(employeeName) });
  } catch (error) {
    next(error);
  }
});

/** PUT /api/debts/:id - borç tutarı / aylık kesinti / açıklama */
debtRouter.put('/:id', auditLogMiddleware('EMPLOYEE'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { debt, employeeName } = await updateDebt(req.params.id as string, req.body);
    req.auditLog = {
      entityType: 'EMPLOYEE',
      entityId: debt.employee.id,
      entityName: label(employeeName),
      actionOverride: 'UPDATE',
      newData: { debt: debt.description, debtTotal: debt.totalAmount, debtMonthly: debt.monthlyAmount },
    };
    res.json({ ...debt, fullName: label(employeeName) });
  } catch (error) {
    next(error);
  }
});

/** DELETE /api/debts/:id - borcu ve puantaja yazılmış taksitlerini siler */
debtRouter.delete('/:id', auditLogMiddleware('EMPLOYEE'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const d = await deleteDebt(req.params.id as string);
    req.auditLog = {
      entityType: 'EMPLOYEE',
      entityId: d.employeeId,
      entityName: label(d.employee.fullName),
      actionOverride: 'DELETE',
      oldData: { debt: d.description, debtTotal: d.totalAmount, debtMonthly: d.monthlyAmount },
    };
    res.json({ deleted: true });
  } catch (error) {
    next(error);
  }
});

/**
 * PUT /api/debts/:id/months - bir ayın taksiti
 * Body: { month, year, amount } amount=0: bu ay kesme, null: normal taksit
 */
debtRouter.put('/:id/months', auditLogMiddleware('EMPLOYEE'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { debt, employeeName } = await setMonthAmount(req.params.id as string, req.body);
    const { month, year, amount } = req.body as { month: number; year: number; amount: number | null };
    req.auditLog = {
      entityType: 'EMPLOYEE',
      entityId: debt.employee.id,
      entityName: label(employeeName),
      actionOverride: 'UPDATE',
      newData: {
        debt: debt.description,
        debtMonth: `${MONTHS[month - 1]} ${year}`,
        debtMonthAmount: amount === null ? 'Normal taksit' : amount === 0 ? 'Bu ay kesilmeyecek' : amount,
      },
    };
    res.json({ ...debt, fullName: label(employeeName) });
  } catch (error) {
    next(error);
  }
});

/** POST /api/debts/:id/payments - elden ödeme */
debtRouter.post('/:id/payments', auditLogMiddleware('EMPLOYEE'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { debt, employeeName } = await addPayment(req.params.id as string, req.body);
    req.auditLog = {
      entityType: 'EMPLOYEE',
      entityId: debt.employee.id,
      entityName: label(employeeName),
      actionOverride: 'UPDATE',
      newData: { debt: debt.description, debtPayment: (req.body as { amount: number }).amount },
    };
    res.status(201).json({ ...debt, fullName: label(employeeName) });
  } catch (error) {
    next(error);
  }
});

/** DELETE /api/debts/payments/:paymentId - elden ödeme kaydını siler */
debtRouter.delete('/payments/:paymentId', auditLogMiddleware('EMPLOYEE'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { payment, debt, employeeName } = await deletePayment(req.params.paymentId as string);
    req.auditLog = {
      entityType: 'EMPLOYEE',
      entityId: debt.employee.id,
      entityName: label(employeeName),
      actionOverride: 'DELETE',
      oldData: { debt: debt.description, debtPayment: payment.amount },
    };
    res.json(debt);
  } catch (error) {
    next(error);
  }
});
