/**
 * Yıllık ücretli izin hesabı (4857 sayılı İş Kanunu, md. 53)
 *
 * Saf fonksiyonlar - veritabanına dokunmaz, test edilebilir.
 *
 * Kural: İşçi, işe girdiği günden itibaren her tam hizmet yılını
 * doldurduğu gün (yıl dönümü) o yılın iznini hak eder:
 *   - Hizmet süresi 1 yıldan 5 yıla kadar (5 dahil)  -> 14 gün
 *   - 5 yıldan fazla, 15 yıldan az                   -> 20 gün
 *   - 15 yıl (dahil) ve daha fazla                    -> 26 gün
 *
 * Not: 18 yaş ve altı ile 50 yaş ve üstü işçilere en az 20 gün verilmesi
 * gerekir. Sistemde doğum tarihi tutulmadığı için bu kural uygulanmaz.
 */

/** Tarihin takvim günü (UTC bileşenleri; tarihler gün başında saklanır) */
interface Ymd {
  y: number;
  m: number; // 1-12
  d: number;
}

function toYmd(date: Date): Ymd {
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

function fromYmd({ y, m, d }: Ymd): Date {
  return new Date(Date.UTC(y, m - 1, d));
}

function compareYmd(a: Ymd, b: Ymd): number {
  return a.y - b.y || a.m - b.m || a.d - b.d;
}

/**
 * İşe girişin n. yıl dönümü. 29 Şubat'ta işe girenler için artık yıl
 * olmayan yıllarda yıl dönümü 28 Şubat kabul edilir.
 */
export function anniversary(startDate: Date, years: number): Date {
  const s = toYmd(startDate);
  const y = s.y + years;
  const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const d = s.m === 2 && s.d === 29 && !isLeap ? 28 : s.d;
  return fromYmd({ y, m: s.m, d });
}

/** n. hizmet yılını dolduran işçinin o yıl için hak ettiği izin günü */
export function entitlementForServiceYear(serviceYear: number): number {
  if (serviceYear < 1) return 0;
  if (serviceYear <= 5) return 14;
  if (serviceYear < 15) return 20;
  return 26;
}

/** asOf tarihine kadar doldurulan tam hizmet yılı sayısı */
export function completedServiceYears(startDate: Date, asOf: Date): number {
  const s = toYmd(startDate);
  const a = toYmd(asOf);
  if (compareYmd(a, s) < 0) return 0;
  let years = a.y - s.y;
  if (compareYmd(toYmd(anniversary(startDate, years)), a) > 0) years -= 1;
  return Math.max(0, years);
}

export interface LeaveAccrual {
  /** Kaçıncı hizmet yılı */
  serviceYear: number;
  /** Hakkın doğduğu tarih (yıl dönümü) */
  accrualDate: Date;
  days: number;
}

export interface LeaveBalance {
  /** Hesabın yapıldığı tarih (bugün ya da işten çıkış tarihi) */
  asOf: Date;
  completedYears: number;
  /** Doldurulan her hizmet yılı için kazanılan izin */
  accruals: LeaveAccrual[];
  earnedDays: number;
  usedDays: number;
  remainingDays: number;
  /** Bir sonraki izin hakkı (çalışan ayrıldıysa null) */
  nextAccrual: LeaveAccrual | null;
}

/**
 * İzin bakiyesini hesaplar.
 *
 * @param startDate İşe giriş tarihi
 * @param endDate   İşten çıkış tarihi (varsa hesap bu tarihte durur)
 * @param today     Bugünün tarihi (Türkiye saatine göre gün)
 * @param usedDays  Kullanılmış izin günleri toplamı
 */
export function calculateLeaveBalance(
  startDate: Date,
  endDate: Date | null,
  today: Date,
  usedDays: number
): LeaveBalance {
  const left = endDate !== null && compareYmd(toYmd(endDate), toYmd(today)) <= 0;
  const asOf = left ? endDate! : today;

  const completedYears = completedServiceYears(startDate, asOf);
  const accruals: LeaveAccrual[] = [];
  for (let n = 1; n <= completedYears; n++) {
    accruals.push({
      serviceYear: n,
      accrualDate: anniversary(startDate, n),
      days: entitlementForServiceYear(n),
    });
  }
  const earnedDays = accruals.reduce((acc, a) => acc + a.days, 0);

  const nextYear = completedYears + 1;
  const nextAccrual: LeaveAccrual | null = left
    ? null
    : {
        serviceYear: nextYear,
        accrualDate: anniversary(startDate, nextYear),
        days: entitlementForServiceYear(nextYear),
      };

  return {
    asOf,
    completedYears,
    accruals,
    earnedDays,
    usedDays,
    remainingDays: earnedDays - usedDays,
    nextAccrual,
  };
}

/** Türkiye saatine göre bugünün tarihi (gün başı, UTC olarak) */
export function todayTR(now: Date = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now); // YYYY-MM-DD
  return new Date(`${parts}T00:00:00.000Z`);
}
