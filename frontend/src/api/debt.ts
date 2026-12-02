import { ApiError } from './employee';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

export type ScheduleStatus = 'DEDUCTED' | 'PLANNED' | 'SKIPPED';

export interface DebtScheduleRow {
  month: number;
  year: number;
  amount: number;
  /** DEDUCTED: puantaja yazıldı, PLANNED: planlandı, SKIPPED: bu ay kesilmeyecek */
  status: ScheduleStatus;
  /** Bu ay için elle tutar girildi */
  overridden: boolean;
}

export interface DebtPayment {
  id: string;
  amount: number;
  paymentDate: string;
  description: string | null;
}

export interface DebtSummary {
  id: string;
  employee: { id: string; fullName: string; workArea: string; endDate: string | null };
  totalAmount: number;
  monthlyAmount: number;
  startMonth: number;
  startYear: number;
  description: string;
  givenDate: string;
  createdAt: string;
  /** Puantajdan kesilen */
  collected: number;
  /** Elden ödenen */
  paid: number;
  remaining: number;
  status: 'ACTIVE' | 'DONE';
  nextInstallment: { month: number; year: number; amount: number } | null;
  lastMonth: { month: number; year: number } | null;
}

export interface DebtDetail extends DebtSummary {
  schedule: DebtScheduleRow[];
  payments: DebtPayment[];
}

export interface CreateDebtInput {
  employeeId: string;
  totalAmount: number;
  monthlyAmount: number;
  startMonth: number;
  startYear: number;
  description: string;
  givenDate: string;
}

function headers(): HeadersInit {
  const h: HeadersInit = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem('puantaj_token');
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

async function handle<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const e = await response.json().catch(() => ({}));
    const error: ApiError = {
      status: response.status,
      code: e.code || 'UNKNOWN_ERROR',
      message: e.message || 'Bir hata oluştu',
      details: e.details,
    };
    throw error;
  }
  return response.json();
}

const call = <T>(path: string, init: RequestInit = {}) =>
  fetch(`${API_BASE_URL}/debts${path}`, { ...init, headers: headers() }).then((r) => handle<T>(r));

export const getDebts = () => call<DebtSummary[]>('');
export const getDebt = (id: string) => call<DebtDetail>(`/${id}`);
export const createDebt = (input: CreateDebtInput) =>
  call<DebtDetail>('', { method: 'POST', body: JSON.stringify(input) });
export const updateDebt = (id: string, input: Partial<Pick<CreateDebtInput, 'totalAmount' | 'monthlyAmount' | 'description'>>) =>
  call<DebtDetail>(`/${id}`, { method: 'PUT', body: JSON.stringify(input) });
export const deleteDebt = (id: string) => call<{ deleted: boolean }>(`/${id}`, { method: 'DELETE' });
/** amount: 0 = bu ay kesme, null = normal taksite dön */
export const setDebtMonth = (id: string, month: number, year: number, amount: number | null) =>
  call<DebtDetail>(`/${id}/months`, { method: 'PUT', body: JSON.stringify({ month, year, amount }) });
export const addDebtPayment = (id: string, input: { amount: number; paymentDate: string; description?: string | null }) =>
  call<DebtDetail>(`/${id}/payments`, { method: 'POST', body: JSON.stringify(input) });
export const deleteDebtPayment = (paymentId: string) =>
  call<DebtDetail>(`/payments/${paymentId}`, { method: 'DELETE' });
