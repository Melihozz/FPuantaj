import { describe, it, expect } from 'vitest';
import { buildSchedule, DebtState, installmentFor, monthKey, remainingDebt } from './debt.calculation';

const state = (over: Partial<DebtState> = {}): DebtState => ({
  totalAmount: 50000,
  monthlyAmount: 10000,
  startKey: monthKey(2027, 1),
  installments: new Map(),
  overrides: new Map(),
  paidTotal: 0,
  ...over,
});
const fmt = (rows: ReturnType<typeof buildSchedule>) =>
  rows.map((r) => `${r.year}-${String(r.month).padStart(2, '0')}:${r.status}:${r.amount}`);

describe('borç taksit planı', () => {
  it('50 bin / ayda 10 bin: Ocak-Mayıs 5 taksit', () => {
    expect(fmt(buildSchedule(state()))).toEqual([
      '2027-01:PLANNED:10000',
      '2027-02:PLANNED:10000',
      '2027-03:PLANNED:10000',
      '2027-04:PLANNED:10000',
      '2027-05:PLANNED:10000',
    ]);
  });

  it('tam bölünmeyen tutarda son taksit kalan kadar', () => {
    const rows = buildSchedule(state({ totalAmount: 25000 }));
    expect(fmt(rows)).toEqual(['2027-01:PLANNED:10000', '2027-02:PLANNED:10000', '2027-03:PLANNED:5000']);
  });

  it('"bu ay kesme" (Mart) borcu bir ay uzatır, diğer aylar değişmez', () => {
    const rows = buildSchedule(state({ overrides: new Map([[monthKey(2027, 3), 0]]) }));
    expect(fmt(rows)).toEqual([
      '2027-01:PLANNED:10000',
      '2027-02:PLANNED:10000',
      '2027-03:SKIPPED:0',
      '2027-04:PLANNED:10000',
      '2027-05:PLANNED:10000',
      '2027-06:PLANNED:10000',
    ]);
  });

  it('bir ay farklı tutar (Şubat 5 bin): eksik kalan sona eklenir', () => {
    const rows = buildSchedule(state({ overrides: new Map([[monthKey(2027, 2), 5000]]) }));
    expect(fmt(rows)).toEqual([
      '2027-01:PLANNED:10000',
      '2027-02:PLANNED:5000',
      '2027-03:PLANNED:10000',
      '2027-04:PLANNED:10000',
      '2027-05:PLANNED:10000',
      '2027-06:PLANNED:5000',
    ]);
  });

  it('puantaja yazılmış taksitler sabit kalır, kalan onlara göre hesaplanır', () => {
    const s = state({ installments: new Map([[monthKey(2027, 1), 10000], [monthKey(2027, 2), 10000]]) });
    expect(remainingDebt(s)).toBe(30000);
    expect(fmt(buildSchedule(s))).toEqual([
      '2027-01:DEDUCTED:10000',
      '2027-02:DEDUCTED:10000',
      '2027-03:PLANNED:10000',
      '2027-04:PLANNED:10000',
      '2027-05:PLANNED:10000',
    ]);
  });

  it('elden ödeme kalan borçtan düşer ve planı kısaltır', () => {
    const s = state({ installments: new Map([[monthKey(2027, 1), 10000]]), paidTotal: 25000 });
    expect(remainingDebt(s)).toBe(15000);
    expect(fmt(buildSchedule(s))).toEqual(['2027-01:DEDUCTED:10000', '2027-02:PLANNED:10000', '2027-03:PLANNED:5000']);
  });

  it('borç tamamen ödendiyse yeni taksit çıkmaz', () => {
    const s = state({ paidTotal: 50000 });
    expect(remainingDebt(s)).toBe(0);
    expect(installmentFor(s, monthKey(2027, 1))).toBe(0);
    expect(buildSchedule(s)).toEqual([]);
  });

  it('installmentFor: başlangıçtan önce 0, kesilmeyen ayda 0, kalan borcu aşmaz', () => {
    const s = state({ totalAmount: 15000, installments: new Map([[monthKey(2027, 1), 10000]]) });
    expect(installmentFor(s, monthKey(2026, 12))).toBe(0);
    expect(installmentFor(s, monthKey(2027, 2))).toBe(5000);
    const skip = state({ overrides: new Map([[monthKey(2027, 1), 0]]) });
    expect(installmentFor(skip, monthKey(2027, 1))).toBe(0);
  });

  it('yıl geçişi: Kasım başlangıç, Aralık-Ocak-Şubat', () => {
    const rows = buildSchedule(state({ startKey: monthKey(2026, 11), totalAmount: 30000 }));
    expect(fmt(rows)).toEqual(['2026-11:PLANNED:10000', '2026-12:PLANNED:10000', '2027-01:PLANNED:10000']);
  });
});
