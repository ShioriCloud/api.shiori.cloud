export function airingSeason(now = new Date()): {
  season: 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL';
  year: number;
} {
  const jalaliParts = new Intl.DateTimeFormat('en-US-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);
  const gregorianParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);

  const jalaliMonth = Number(
    jalaliParts.find((p) => p.type === 'month')?.value,
  );
  const gYear = Number(gregorianParts.find((p) => p.type === 'year')?.value);
  const gMonth = Number(gregorianParts.find((p) => p.type === 'month')?.value);

  const jm = Number.isFinite(jalaliMonth) ? jalaliMonth : 1;
  const gy = Number.isFinite(gYear) ? gYear : new Date().getFullYear();
  const gm = Number.isFinite(gMonth) ? gMonth : new Date().getMonth() + 1;

  let season: 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL';
  if (jm >= 1 && jm <= 3) season = 'SPRING';
  else if (jm >= 4 && jm <= 6) season = 'SUMMER';
  else if (jm >= 7 && jm <= 9) season = 'FALL';
  else season = 'WINTER';

  // AniList/catalog winter year is the January year of that winter.
  const year = season === 'WINTER' && gm === 12 ? gy + 1 : gy;

  return { season, year };
}
