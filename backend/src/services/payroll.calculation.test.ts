import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { calculateOfficialAndCash } from './payroll.service';
import {
  FIXED_OFFICIAL_PAYMENT,
  OFFICIAL_WORKING_DAYS_BASE,
} from '../config/payroll.config';

/**
 * Resmi/elden dağılımının MEVCUT davranışını sabitler.
 *
 * Bu dosyadaki beklenen değerler, üretimde bugün alınan sonuçlardır.
 * Refactor sırasında bir test kırılırsa: hesaplama sonucu değişmiş demektir,
 * refactor geri alınmalıdır.
 */

const OFFICIAL_DAILY = FIXED_OFFICIAL_PAYMENT / OFFICIAL_WORKING_DAYS_BASE;
const NO_ADJ = { extraPayment: 0, deduction: 0 };

describe('calculateOfficialAndCash - sabitler', () => {
  it('resmi taban 28075 / 30 gün', () => {
    expect(FIXED_OFFICIAL_PAYMENT).toBe(28075);
    expect(OFFICIAL_WORKING_DAYS_BASE).toBe(30);
  });
});

describe('calculateOfficialAndCash - SİGORTASIZ', () => {
  it('resmi ödeme her zaman 0, her şey elden', () => {
    const result = calculateOfficialAndCash(false, 40000, 30, 30, 1000, 500, 0, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBe(0);
    expect(result.cashPayment).toBeCloseTo(41500, 6); // 40000 + 1000 + 500
  });

  it('elden avans elden ödemeden düşülür', () => {
    const result = calculateOfficialAndCash(false, 40000, 30, 30, 0, 0, 5000, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBe(0);
    expect(result.cashPayment).toBeCloseTo(35000, 6);
  });

  it('sigortasızda resmi avans yok sayılır', () => {
    const withOfficialAdvance = calculateOfficialAndCash(false, 40000, 30, 30, 0, 0, 0, 9999, FIXED_OFFICIAL_PAYMENT, NO_ADJ);
    const withoutOfficialAdvance = calculateOfficialAndCash(false, 40000, 30, 30, 0, 0, 0, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(withOfficialAdvance).toEqual(withoutOfficialAdvance);
  });

  it('avans hak edişten büyükse elden ödeme 0 olur (negatife düşmez)', () => {
    const result = calculateOfficialAndCash(false, 40000, 30, 30, 0, 0, 99999, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.cashPayment).toBe(0);
  });

  it('yarım ay çalışma', () => {
    const result = calculateOfficialAndCash(false, 30000, 30, 15, 0, 0, 0, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBe(0);
    expect(result.cashPayment).toBeCloseTo(15000, 6);
  });
});

describe('calculateOfficialAndCash - SİGORTALI', () => {
  it('tam ay: resmi taban 28075, kalanı + mesailer elden', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 30, 1000, 500, 0, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBeCloseTo(28075, 6);
    // (40000 - 28075) + 1000 + 500
    expect(result.cashPayment).toBeCloseTo(13425, 6);
  });

  it('yarım ay: resmi taban da yarıya iner', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 15, 0, 0, 0, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    const expectedOfficial = OFFICIAL_DAILY * 15; // 14037.5
    expect(result.officialPayment).toBeCloseTo(expectedOfficial, 6);
    expect(result.cashPayment).toBeCloseTo(20000 - expectedOfficial, 6);
  });

  it('maaş resmi tabanın altındaysa TAMAMI resmi, elden 0', () => {
    const result = calculateOfficialAndCash(true, 20000, 30, 30, 0, 0, 0, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBeCloseTo(20000, 6);
    expect(result.cashPayment).toBeCloseTo(0, 6);
  });

  it('maaş resmi tabanın altında ama mesai varsa: mesai elden gider', () => {
    const result = calculateOfficialAndCash(true, 20000, 30, 30, 800, 200, 0, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBeCloseTo(20000, 6);
    expect(result.cashPayment).toBeCloseTo(1000, 6);
  });

  it('iki avans kendi kanalından düşülür', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 30, 1000, 500, 2000, 5000, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBeCloseTo(28075 - 5000, 6); // 23075
    expect(result.cashPayment).toBeCloseTo(13425 - 2000, 6); // 11425
  });

  it('resmi avans resmi alacağı aşarsa resmi 0 olur, fazlası gayri resmiden düşülür', () => {
    // resmi alacak 28075, gayri resmi alacak 11925; resmiye 30000 yatırıldı
    const result = calculateOfficialAndCash(true, 40000, 30, 30, 0, 0, 0, 30000, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBe(0);
    expect(result.cashPayment).toBeCloseTo(11925 - (30000 - 28075), 6); // 10000
  });

  it('gayri resmi avans gayri resmi alacağı aşarsa fazlası resmiden düşülür', () => {
    // gayri resmi alacak 11925; 15000 yatırıldı -> 3075 fazla resmiden düşer
    const result = calculateOfficialAndCash(true, 40000, 30, 30, 0, 0, 15000, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.cashPayment).toBe(0);
    expect(result.officialPayment).toBeCloseTo(28075 - 3075, 6); // 25000
  });

  it('kullanıcı örneği: G.R. alacak 30000, 35000 yatırıldı -> 5000 resmiden düşer', () => {
    // maaş 58075: resmi 28075 + gayri resmi 30000
    const result = calculateOfficialAndCash(true, 58075, 30, 30, 0, 0, 35000, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.cashPayment).toBe(0);
    expect(result.officialPayment).toBeCloseTo(28075 - 5000, 6);
  });

  it('iki taraf birlikte aşılırsa ikisi de 0 olur, eksiye düşmez', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 30, 0, 0, 99999, 99999, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBe(0);
    expect(result.cashPayment).toBe(0);
  });

  it('avanslar alacakları aşmıyorsa sonuç eskisiyle aynıdır', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 30, 0, 0, 11925, 28075, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBeCloseTo(0, 6);
    expect(result.cashPayment).toBeCloseTo(0, 6);
  });

  it('çalışılan gün 0 ise her iki ödeme de 0', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 0, 0, 0, 0, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    expect(result.officialPayment).toBe(0);
    expect(result.cashPayment).toBe(0);
  });

  it('30 günden fazla çalışma (31 gün) resmi tabanı orantılı büyütür', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 31, 0, 0, 0, 0, FIXED_OFFICIAL_PAYMENT, NO_ADJ);

    const earned = (40000 / 30) * 31;
    const expectedOfficial = Math.min(earned, OFFICIAL_DAILY * 31);
    expect(result.officialPayment).toBeCloseTo(expectedOfficial, 6);
    expect(result.cashPayment).toBeCloseTo(earned - expectedOfficial, 6);
  });
});

describe('calculateOfficialAndCash - çalışana özel resmi maaş', () => {
  it('resmi maaş 33000 ise tam ayda resmi ödeme 33000, kalanı elden', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 30, 0, 0, 0, 0, 33000, NO_ADJ);

    expect(result.officialPayment).toBeCloseTo(33000, 6);
    expect(result.cashPayment).toBeCloseTo(7000, 6);
  });

  it('yarım ayda resmi ödeme resmi maaşın yarısı', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 15, 0, 0, 0, 0, 33000, NO_ADJ);

    expect(result.officialPayment).toBeCloseTo(16500, 6);
    expect(result.cashPayment).toBeCloseTo(20000 - 16500, 6);
  });

  it('resmi maaş toplam maaştan büyükse resmi ödeme hak edişi aşmaz', () => {
    const result = calculateOfficialAndCash(true, 30000, 30, 30, 0, 0, 0, 0, 35000, NO_ADJ);

    expect(result.officialPayment).toBeCloseTo(30000, 6);
    expect(result.cashPayment).toBeCloseTo(0, 6);
  });

  it('sigortasızda resmi maaş yok sayılır', () => {
    const result = calculateOfficialAndCash(false, 40000, 30, 30, 0, 0, 0, 0, 33000, NO_ADJ);

    expect(result.officialPayment).toBe(0);
    expect(result.cashPayment).toBeCloseTo(40000, 6);
  });
});

describe('calculateOfficialAndCash - ek ücret ve kesinti', () => {
  it('ek ücret sadece gayri resmiye eklenir, resmi değişmez', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 30, 0, 0, 0, 0, 28075, { extraPayment: 1500, deduction: 0 });

    expect(result.officialPayment).toBeCloseTo(28075, 6);
    expect(result.cashPayment).toBeCloseTo(40000 - 28075 + 1500, 6);
  });

  it('kesinti sadece gayri resmiden düşer, resmi değişmez', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 30, 0, 0, 0, 0, 28075, { extraPayment: 0, deduction: 2000 });

    expect(result.officialPayment).toBeCloseTo(28075, 6);
    expect(result.cashPayment).toBeCloseTo(40000 - 28075 - 2000, 6);
  });

  it('kesinti gayri resmiden büyükse gayri resmi 0 olur, resmiye dokunulmaz', () => {
    const result = calculateOfficialAndCash(true, 30000, 30, 30, 0, 0, 0, 0, 28075, { extraPayment: 0, deduction: 99999 });

    expect(result.officialPayment).toBeCloseTo(28075, 6);
    expect(result.cashPayment).toBe(0);
  });

  it('resmi avans resmiden, ek ücret ve kesinti gayri resmiden', () => {
    const result = calculateOfficialAndCash(true, 40000, 30, 30, 1000, 0, 2000, 5000, 28075, { extraPayment: 750, deduction: 250 });

    expect(result.officialPayment).toBeCloseTo(28075 - 5000, 6);
    // (40000 - 28075) + 1000 mesai + 750 ek - 250 kesinti - 2000 G.R. avans
    expect(result.cashPayment).toBeCloseTo(40000 - 28075 + 1000 + 750 - 250 - 2000, 6);
  });

  it('sigortasızda ek ücret ve kesinti elden ödemeye yansır', () => {
    const result = calculateOfficialAndCash(false, 30000, 30, 30, 0, 0, 0, 0, 28075, { extraPayment: 500, deduction: 1500 });

    expect(result.officialPayment).toBe(0);
    expect(result.cashPayment).toBeCloseTo(29000, 6);
  });
});

describe('calculateOfficialAndCash - değişmezler (property)', () => {
  const arbInput = fc.record({
    isInsured: fc.boolean(),
    salary: fc.double({ min: 0, max: 500_000, noNaN: true }),
    workingDays: fc.integer({ min: 1, max: 31 }),
    daysWorked: fc.integer({ min: 0, max: 31 }),
    overtime50: fc.double({ min: 0, max: 50_000, noNaN: true }),
    overtime100: fc.double({ min: 0, max: 50_000, noNaN: true }),
    cashAdvance: fc.double({ min: 0, max: 100_000, noNaN: true }),
    officialAdvance: fc.double({ min: 0, max: 100_000, noNaN: true }),
    officialSalary: fc.double({ min: 0, max: 200_000, noNaN: true }),
    extraPayment: fc.constant(0),
    deduction: fc.constant(0),
  });

  interface SplitInput {
    isInsured: boolean;
    salary: number;
    workingDays: number;
    daysWorked: number;
    overtime50: number;
    overtime100: number;
    cashAdvance: number;
    officialAdvance: number;
    officialSalary: number;
    extraPayment: number;
    deduction: number;
  }

  const run = (i: SplitInput) =>
    calculateOfficialAndCash(
      i.isInsured,
      i.salary,
      i.workingDays,
      i.daysWorked,
      i.overtime50,
      i.overtime100,
      i.cashAdvance,
      i.officialAdvance,
      i.officialSalary,
      { extraPayment: i.extraPayment, deduction: i.deduction }
    );

  it('hiçbir ödeme negatif olamaz', () => {
    fc.assert(
      fc.property(arbInput, (i) => {
        const result = run(i);
        expect(result.officialPayment).toBeGreaterThanOrEqual(0);
        expect(result.cashPayment).toBeGreaterThanOrEqual(0);
      })
    );
  });

  it('sigortasızda resmi ödeme daima 0', () => {
    fc.assert(
      fc.property(arbInput, (i) => {
        const result = run({ ...i, isInsured: false });
        expect(result.officialPayment).toBe(0);
      })
    );
  });

  it('avans yokken resmi + elden = hak ediş + mesailer', () => {
    fc.assert(
      fc.property(arbInput, (i) => {
        const result = run({ ...i, cashAdvance: 0, officialAdvance: 0 });
        const earned = (i.salary / i.workingDays) * i.daysWorked;
        const expectedTotal = earned + i.overtime50 + i.overtime100;

        expect(result.officialPayment + result.cashPayment).toBeCloseTo(expectedTotal, 4);
      })
    );
  });

  it('resmi ödeme hiçbir zaman hak edişi aşmaz', () => {
    fc.assert(
      fc.property(arbInput, (i) => {
        const result = run(i);
        const earned = (i.salary / i.workingDays) * i.daysWorked;
        expect(result.officialPayment).toBeLessThanOrEqual(earned + 1e-6);
      })
    );
  });
});
