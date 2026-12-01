import { describe, it, expect } from 'vitest';
import {
  anniversary,
  calculateLeaveBalance,
  completedServiceYears,
  entitlementForServiceYear,
  todayTR,
} from './leave.calculation';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('entitlementForServiceYear - İş Kanunu md. 53', () => {
  it('1 yıldan az: izin yok', () => {
    expect(entitlementForServiceYear(0)).toBe(0);
  });
  it('1-5 yıl (5 dahil): 14 gün', () => {
    for (const n of [1, 2, 3, 4, 5]) expect(entitlementForServiceYear(n)).toBe(14);
  });
  it('5 yıldan fazla 15 yıldan az: 20 gün', () => {
    for (const n of [6, 10, 14]) expect(entitlementForServiceYear(n)).toBe(20);
  });
  it('15 yıl (dahil) ve üzeri: 26 gün', () => {
    for (const n of [15, 20, 30]) expect(entitlementForServiceYear(n)).toBe(26);
  });
});

describe('completedServiceYears - yıl dönümü', () => {
  it('yıl dönümünden bir gün önce yıl dolmamıştır', () => {
    expect(completedServiceYears(d('2025-03-10'), d('2026-03-09'))).toBe(0);
  });
  it('yıl dönümü günü yıl dolmuştur', () => {
    expect(completedServiceYears(d('2025-03-10'), d('2026-03-10'))).toBe(1);
  });
  it('işe girişten önceki tarih için 0', () => {
    expect(completedServiceYears(d('2025-03-10'), d('2024-01-01'))).toBe(0);
  });
  it('29 Şubat girişte artık olmayan yılda yıl dönümü 28 Şubat', () => {
    expect(anniversary(d('2024-02-29'), 1).toISOString().slice(0, 10)).toBe('2025-02-28');
    expect(completedServiceYears(d('2024-02-29'), d('2025-02-27'))).toBe(0);
    expect(completedServiceYears(d('2024-02-29'), d('2025-02-28'))).toBe(1);
    expect(anniversary(d('2024-02-29'), 4).toISOString().slice(0, 10)).toBe('2028-02-29');
  });
});

describe('calculateLeaveBalance', () => {
  it('1 yılı doldurmayan çalışan: 0 hak, sonraki hak 1. yıl dönümünde 14 gün', () => {
    const b = calculateLeaveBalance(d('2026-07-01'), null, d('2026-12-01'), 0);
    expect(b.earnedDays).toBe(0);
    expect(b.remainingDays).toBe(0);
    expect(b.nextAccrual?.accrualDate.toISOString().slice(0, 10)).toBe('2027-07-01');
    expect(b.nextAccrual?.days).toBe(14);
  });

  it('3 yıl: 3 x 14 = 42 gün, kullanılan düşülür', () => {
    const b = calculateLeaveBalance(d('2023-06-15'), null, d('2026-12-01'), 10);
    expect(b.completedYears).toBe(3);
    expect(b.earnedDays).toBe(42);
    expect(b.usedDays).toBe(10);
    expect(b.remainingDays).toBe(32);
  });

  it('6 yıl: 5 x 14 + 20 = 90 gün; 7. yıl 20 gün', () => {
    const b = calculateLeaveBalance(d('2020-01-01'), null, d('2026-12-01'), 0);
    expect(b.completedYears).toBe(6);
    expect(b.earnedDays).toBe(90);
    expect(b.nextAccrual?.days).toBe(20);
  });

  it('15 yıl: 5x14 + 9x20 + 26 = 276 gün', () => {
    const b = calculateLeaveBalance(d('2011-11-01'), null, d('2026-12-01'), 0);
    expect(b.completedYears).toBe(15);
    expect(b.earnedDays).toBe(70 + 180 + 26);
  });

  it('ayrılan çalışanda hesap çıkış tarihinde durur, sonraki hak yok', () => {
    const b = calculateLeaveBalance(d('2024-05-01'), d('2026-04-30'), d('2026-12-01'), 5);
    expect(b.completedYears).toBe(1); // 2. yıl dönümü 2026-05-01, çıkış ondan önce
    expect(b.earnedDays).toBe(14);
    expect(b.remainingDays).toBe(9);
    expect(b.nextAccrual).toBeNull();
  });

  it('ileri tarihli çıkışta bugüne kadar hesaplanır', () => {
    const b = calculateLeaveBalance(d('2024-05-01'), d('2027-01-31'), d('2026-12-01'), 0);
    expect(b.completedYears).toBe(2);
    expect(b.nextAccrual).not.toBeNull();
  });

  it('fazla kullanılan izin eksi bakiye olarak görünür', () => {
    const b = calculateLeaveBalance(d('2025-01-01'), null, d('2026-12-01'), 20);
    expect(b.earnedDays).toBe(14);
    expect(b.remainingDays).toBe(-6);
  });
});

describe('todayTR', () => {
  it('UTC gece yarısından önce Türkiye\'de ertesi gün olabilir', () => {
    expect(todayTR(new Date('2026-11-30T22:30:00Z')).toISOString().slice(0, 10)).toBe('2026-12-01');
  });
});
