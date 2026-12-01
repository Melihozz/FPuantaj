import { describe, it, expect } from 'vitest';
import { currentPeriodTR } from './employee.service';

describe('currentPeriodTR - Türkiye saatine göre içinde bulunulan ay', () => {
  it('ay ortasında doğru ayı verir', () => {
    expect(currentPeriodTR(new Date('2026-12-15T12:00:00Z'))).toEqual({ month: 12, year: 2026 });
  });

  it('UTC ile ay farkında Türkiye saatini esas alır (31 Ara 22:30 UTC = 1 Oca 01:30 TR)', () => {
    expect(currentPeriodTR(new Date('2026-12-31T22:30:00Z'))).toEqual({ month: 1, year: 2027 });
  });

  it('Türkiye saatiyle ayın son dakikası hâlâ o aydır', () => {
    expect(currentPeriodTR(new Date('2026-11-30T20:59:00Z'))).toEqual({ month: 11, year: 2026 });
  });
});
