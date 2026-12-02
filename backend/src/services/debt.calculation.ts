/**
 * Borç taksit planı (saf fonksiyonlar, veritabanına dokunmaz)
 *
 * Kurallar:
 *  - Kesinti başlangıç ayından itibaren her ay "aylık taksit" kadar kesilir.
 *  - Bir ay için farklı tutar girilebilir (override). 0 girilirse o ay kesilmez;
 *    kesilmeyen ya da eksik kesilen kısım borcun sonuna eklenir (borç uzar).
 *  - Elden ödemeler borçtan düşer ama puantaja kesinti yazılmaz.
 *  - Bir ayın taksiti puantaja yazıldıktan sonra (materialized) o tutar sabittir.
 */

export const DEBT_EPSILON = 0.005;

/** Ay anahtarı: yıl * 12 + (ay - 1) — sıralanabilir */
export const monthKey = (year: number, month: number) => year * 12 + (month - 1);
export const fromMonthKey = (key: number) => ({ year: Math.floor(key / 12), month: (key % 12) + 1 });

export interface DebtState {
  totalAmount: number;
  monthlyAmount: number;
  startKey: number;
  /** Puantaja yazılmış taksitler: ay anahtarı -> tutar */
  installments: Map<number, number>;
  /** Ay bazında tutar değişiklikleri (0 = bu ay kesme) */
  overrides: Map<number, number>;
  /** Elden ödemeler toplamı */
  paidTotal: number;
}

export type ScheduleStatus = 'DEDUCTED' | 'PLANNED' | 'SKIPPED';

export interface ScheduleRow {
  month: number;
  year: number;
  amount: number;
  status: ScheduleStatus;
  /** Bu ay için elle tutar girildi mi */
  overridden: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function collectedTotal(state: DebtState): number {
  let sum = 0;
  state.installments.forEach((v) => (sum += v));
  return round2(sum);
}

/** Şu an kalan borç (puantaja yazılmış taksitler ve elden ödemeler düşülmüş) */
export function remainingDebt(state: DebtState): number {
  return Math.max(0, round2(state.totalAmount - collectedTotal(state) - state.paidTotal));
}

/**
 * Henüz puantaja yazılmamış bir ay için kesilecek tutar.
 * Kalan borcu aşamaz; "bu ay kesme" ise 0 döner.
 */
export function installmentFor(state: DebtState, key: number): number {
  if (key < state.startKey) return 0;
  const planned = state.overrides.has(key) ? state.overrides.get(key)! : state.monthlyAmount;
  return Math.max(0, round2(Math.min(planned, remainingDebt(state))));
}

/**
 * Başlangıçtan borç bitene kadar ay ay plan.
 * Yazılmış aylar olduğu gibi, gelecek aylar kalan borca göre hesaplanır.
 */
export function buildSchedule(state: DebtState, maxMonths = 240): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  let remaining = remainingDebt(state);
  let lastFixedKey = state.startKey - 1;
  state.installments.forEach((_, k) => (lastFixedKey = Math.max(lastFixedKey, k)));
  state.overrides.forEach((_, k) => (lastFixedKey = Math.max(lastFixedKey, k)));

  for (let key = state.startKey; key < state.startKey + maxMonths; key++) {
    if (remaining <= DEBT_EPSILON && key > lastFixedKey) break;
    const { month, year } = fromMonthKey(key);
    const overridden = state.overrides.has(key);

    if (state.installments.has(key)) {
      rows.push({ month, year, amount: state.installments.get(key)!, status: 'DEDUCTED', overridden });
      continue;
    }
    const planned = overridden ? state.overrides.get(key)! : state.monthlyAmount;
    if (planned <= DEBT_EPSILON) {
      rows.push({ month, year, amount: 0, status: 'SKIPPED', overridden });
      continue;
    }
    if (remaining <= DEBT_EPSILON) continue; // borç bitti; sadece sabit aylar gösteriliyordu
    const amount = round2(Math.min(planned, remaining));
    remaining = round2(remaining - amount);
    rows.push({ month, year, amount, status: 'PLANNED', overridden });
  }
  return rows;
}
