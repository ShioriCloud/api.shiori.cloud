/** Only shift calendar dates corroborated by an actual Japanese broadcast slot. */
export function localEpisodeDate(day: string | null, seconds?: number) {
  if (
    !day ||
    !seconds ||
    !Number.isSafeInteger(seconds) ||
    seconds > 253402300799 ||
    seconds < 0
  )
    return day;
  const dateIn = (timeZone: string) =>
    new Intl.DateTimeFormat('sv-SE', { timeZone }).format(seconds * 1000);
  return dateIn('Asia/Tokyo') === day ? dateIn('Asia/Tehran') : day;
}

export function tehranBroadcastDate(
  day: string,
  time: string,
  weekday: string,
) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return day;
  const date = new Date(day + 'T00:00:00Z');
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== day
  )
    return day;
  const expected = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
  }).format(date);
  if (weekday.replace(/s$/i, '').toLowerCase() !== expected.toLowerCase())
    return day;
  return localEpisodeDate(
    day,
    Date.parse(day + 'T' + time + ':00+09:00') / 1000,
  );
}
