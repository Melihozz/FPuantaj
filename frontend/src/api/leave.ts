import { ApiError } from './employee';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

export interface LeaveAccrual {
  serviceYear: number;
  accrualDate: string;
  days: number;
}

export interface LeaveEmployeeInfo {
  id: string;
  fullName: string;
  workArea: string;
  startDate: string;
  endDate: string | null;
  /** İzin için kıdem başlangıcı; boşsa işe giriş tarihi kullanılır */
  seniorityDate: string | null;
}

/** İzin hesabının başladığı tarih */
export const leaveStartOf = (e: LeaveEmployeeInfo) => e.seniorityDate ?? e.startDate;

export interface LeaveSummary {
  employee: LeaveEmployeeInfo;
  /** Hesabın yapıldığı tarih (bugün ya da işten çıkış tarihi) */
  asOf: string;
  completedYears: number;
  earnedDays: number;
  usedDays: number;
  remainingDays: number;
  nextAccrual: LeaveAccrual | null;
}

export interface LeaveRecord {
  id: string;
  employeeId: string;
  startDate: string;
  endDate: string;
  days: number;
  description: string | null;
  createdAt: string;
}

export interface LeaveDetail extends LeaveSummary {
  accruals: LeaveAccrual[];
  records: LeaveRecord[];
}

export interface CreateLeaveInput {
  employeeId: string;
  startDate: string;
  endDate: string;
  days: number;
  description?: string | null;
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

export async function getLeaveSummaries(): Promise<LeaveSummary[]> {
  const response = await fetch(`${API_BASE_URL}/leaves`, { headers: createHeaders() });
  return handleResponse<LeaveSummary[]>(response);
}

export async function getLeaveDetail(employeeId: string): Promise<LeaveDetail> {
  const response = await fetch(`${API_BASE_URL}/leaves/${employeeId}`, { headers: createHeaders() });
  return handleResponse<LeaveDetail>(response);
}

export async function createLeave(input: CreateLeaveInput): Promise<LeaveRecord> {
  const response = await fetch(`${API_BASE_URL}/leaves`, {
    method: 'POST',
    headers: createHeaders(),
    body: JSON.stringify(input),
  });
  return handleResponse<LeaveRecord>(response);
}

/** Kıdem başlangıcını ayarlar; null verilirse işe giriş tarihine döner */
export async function setSeniorityDate(employeeId: string, seniorityDate: string | null): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/leaves/${employeeId}/seniority`, {
    method: 'PUT',
    headers: createHeaders(),
    body: JSON.stringify({ seniorityDate }),
  });
  await handleResponse<unknown>(response);
}

export async function deleteLeave(id: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/leaves/records/${id}`, {
    method: 'DELETE',
    headers: createHeaders(),
  });
  await handleResponse<{ deleted: boolean }>(response);
}

/**
 * İki tarih arasındaki izin günü önerisi: Pazar günleri sayılmaz
 * (hafta tatili izinden sayılmaz). Resmi tatiller elle düşülmelidir.
 */
export function suggestLeaveDays(start: string, end: string): number {
  if (!start || !end) return 0;
  const s = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return 0;
  let count = 0;
  for (const d = new Date(s); d <= e; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() !== 0) count += 1;
  }
  return count;
}
