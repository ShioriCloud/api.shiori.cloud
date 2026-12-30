import { BadRequestException } from '@nestjs/common';

export const TEHRAN_TZ = 'Asia/Tehran';
export const TEHRAN_OFFSET = '+03:30';
export type TrendBucket = 'day' | 'week' | 'month';

export type ResolvedDownloadDateRange = {
  from: string;
  to: string;
  days: number;
  fromUtc: Date;
  toExclusiveUtc: Date;
  prevFrom: string;
  prevTo: string;
  prevFromUtc: Date;
  prevToExclusiveUtc: Date;
};

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export function tehranTodayYmd(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: TEHRAN_TZ });
}

export function isValidYmd(ymd: string): boolean {
  if (!YMD_RE.test(ymd)) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const [fy, fm, fd] = fromYmd.split('-').map(Number);
  const [ty, tm, td] = toYmd.split('-').map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86_400_000);
}

export function tehranDayStartUtc(ymd: string): Date {
  return new Date(`${ymd}T00:00:00${TEHRAN_OFFSET}`);
}

export function tehranDayEndExclusiveUtc(ymd: string): Date {
  return tehranDayStartUtc(addDaysYmd(ymd, 1));
}

export function resolveDownloadDateRange(
  input: { from?: string; to?: string; defaultDays?: number },
  now = new Date(),
): ResolvedDownloadDateRange {
  const defaultDays = input.defaultDays ?? 30;
  const today = tehranTodayYmd(now);
  const rawTo = String(input.to ?? '').trim();
  const rawFrom = String(input.from ?? '').trim();

  const to = rawTo || today;
  if (!isValidYmd(to)) {
    throw new BadRequestException('تاریخ پایان نامعتبر است');
  }

  const from = rawFrom || addDaysYmd(to, -(defaultDays - 1));
  if (!isValidYmd(from)) {
    throw new BadRequestException('تاریخ شروع نامعتبر است');
  }

  const diff = diffDaysYmd(from, to);
  if (diff < 0) {
    throw new BadRequestException('تاریخ شروع باید پیش از تاریخ پایان باشد');
  }
  const days = diff + 1;
  if (days > 366) {
    throw new BadRequestException('بازهٔ تاریخ نباید بیش از ۳۶۶ روز باشد');
  }

  const prevTo = addDaysYmd(from, -1);
  const prevFrom = addDaysYmd(prevTo, -(days - 1));

  return {
    from,
    to,
    days,
    fromUtc: tehranDayStartUtc(from),
    toExclusiveUtc: tehranDayEndExclusiveUtc(to),
    prevFrom,
    prevTo,
    prevFromUtc: tehranDayStartUtc(prevFrom),
    prevToExclusiveUtc: tehranDayEndExclusiveUtc(prevTo),
  };
}

export function calcChangePercent(
  current: number,
  previous: number,
): number | null {
  if (previous > 0) {
    return Math.round(((current - previous) / previous) * 1000) / 10;
  }
  if (current === 0) return 0;
  return null;
}

/**
 * Returns the Saturday (YYYY-MM-DD) starting the Iranian week containing ymd.
 */
export function tehranSaturdayWeekStartYmd(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const daysSinceSaturday = (dow + 1) % 7;
  return addDaysYmd(ymd, -daysSinceSaturday);
}

export function normalizeSqlDay(day: string | Date): string {
  if (day instanceof Date) {
    return day.toLocaleDateString('en-CA', { timeZone: TEHRAN_TZ });
  }
  return String(day).slice(0, 10);
}

export function buildTrendBuckets(
  from: string,
  to: string,
  bucket: TrendBucket,
): string[] {
  const out: string[] = [];
  if (bucket === 'day') {
    const days = diffDaysYmd(from, to) + 1;
    for (let i = 0; i < days; i++) {
      out.push(addDaysYmd(from, i));
    }
    return out;
  }
  if (bucket === 'week') {
    let cur = tehranSaturdayWeekStartYmd(from);
    while (cur <= to) {
      out.push(cur);
      cur = addDaysYmd(cur, 7);
    }
    return out;
  }
  // month
  let [y, m] = from.split('-').map(Number);
  const endYm = to.slice(0, 7);
  while (true) {
    const ym = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
    if (ym > endYm) break;
    out.push(`${ym}-01`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/**
 * Postgres EXTRACT(DOW) returns 0=Sunday..6=Saturday.
 * Map to Persian week order: 0=Saturday..6=Friday.
 */
export function pgDowToPersianDay(pgDow: number): number {
  return ((pgDow % 7) + 7 + 1) % 7;
}
