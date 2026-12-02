import { ApiError } from './employee';
import { PayrollEntry } from './payroll';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

/** EXTRA_PAY: ek ücret (yol parası, harcama...), DEDUCTION: kesinti */
export type AdjustmentType = 'EXTRA_PAY' | 'DEDUCTION';

export const ADJUSTMENT_LABELS: Record<AdjustmentType, string> = {
  EXTRA_PAY: 'Ek Ücret',
  DEDUCTION: 'Kesinti',
};

export interface PayrollAdjustment {
  id: string;
  employeeId: string;
  month: number;
  year: number;
  type: AdjustmentType;
  amount: number;
  description: string;
  entryDate: string;
  createdAt: string;
  /** Borç taksiti ise bağlı borç (Borçlar sayfasından otomatik eklenir) */
  debtId?: string | null;
}

export interface CreateAdjustmentInput {
  employeeId: string;
  month: number;
  year: number;
  type: AdjustmentType;
  amount: number;
  description: string;
  entryDate: string;
}

function createHeaders(): HeadersInit {
  const headers: HeadersInit = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem('puantaj_token');
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const error: ApiError = {
      status: response.status,
      code: errorData.code || 'UNKNOWN_ERROR',
      message: errorData.message || 'Bir hata oluştu',
      details: errorData.details,
    };
    throw error;
  }
  return response.json();
}

/** Bir aydaki tüm çalışanların kalemleri (Excel çıktısı için) */
export async function getMonthAdjustments(month: number, year: number): Promise<PayrollAdjustment[]> {
  const url = new URL(`${API_BASE_URL}/adjustments`);
  url.searchParams.set('month', String(month));
  url.searchParams.set('year', String(year));
  const response = await fetch(url.toString(), { method: 'GET', headers: createHeaders() });
  return handleResponse<PayrollAdjustment[]>(response);
}

export async function getAdjustments(
  employeeId: string,
  month: number,
  year: number
): Promise<PayrollAdjustment[]> {
  const url = new URL(`${API_BASE_URL}/adjustments`);
  url.searchParams.set('employeeId', employeeId);
  url.searchParams.set('month', String(month));
  url.searchParams.set('year', String(year));
  const response = await fetch(url.toString(), { method: 'GET', headers: createHeaders() });
  return handleResponse<PayrollAdjustment[]>(response);
}

/** Kalem ekler; cevapta güncel puantaj satırı döner */
export async function createAdjustment(
  input: CreateAdjustmentInput
): Promise<{ payroll: PayrollEntry }> {
  const response = await fetch(`${API_BASE_URL}/adjustments`, {
    method: 'POST',
    headers: createHeaders(),
    body: JSON.stringify(input),
  });
  return handleResponse<{ payroll: PayrollEntry }>(response);
}

/** Kalemi siler; cevapta güncel puantaj satırı döner */
export async function deleteAdjustment(id: string): Promise<{ payroll: PayrollEntry | null }> {
  const response = await fetch(`${API_BASE_URL}/adjustments/${id}`, {
    method: 'DELETE',
    headers: createHeaders(),
  });
  return handleResponse<{ payroll: PayrollEntry | null }>(response);
}
