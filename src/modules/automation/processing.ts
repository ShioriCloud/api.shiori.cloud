export type Mapping = {
  source: 'direct' | 'encode';
  from: number;
  to: number;
  first: number;
  part: number;
  season: number;
  title: string;
};
export type Processing = {
  mode: 'direct' | 'encode' | 'hybrid';
  group: string;
  waitMinutes: number;
  rules: Mapping[];
  preset: ReturnType<typeof parsePreset> | null;
};

function record(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}
function integer(x: unknown, min = 0, max = 999): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;
}

export function parsePreset(value: unknown) {
  if (
    !record(value) ||
    JSON.stringify(value).length > 48000 ||
    !Array.isArray(value.PresetList) ||
    value.PresetList.length !== 1 ||
    !integer(value.VersionMajor, 1) ||
    !integer(value.VersionMinor) ||
    !integer(value.VersionMicro)
  )
    throw new Error('فایل خروجی HandBrake باید دقیقاً یک پریست داشته باشد.');
  const item: unknown = value.PresetList[0];
  if (
    !record(item) ||
    item.Folder ||
    typeof item.PresetName !== 'string' ||
    !/^[\p{L}\d][\p{L}\d _.()-]{0,79}$/u.test(item.PresetName) ||
    !['av_mkv', 'av_mp4', 'mkv', 'mp4'].includes(String(item.FileFormat)) ||
    typeof item.VideoEncoder !== 'string' ||
    !/^[\w.-]+$/.test(item.VideoEncoder) ||
    (item.VideoOptionExtra != null && item.VideoOptionExtra !== '') ||
    item.x264UseAdvancedOptions ||
    item.x264Option
  )
    throw new Error('پریست ویدیو معتبر نیست یا گزینه‌های پیشرفتهٔ انکدر دارد.');
  return {
    VersionMajor: value.VersionMajor,
    VersionMinor: value.VersionMinor,
    VersionMicro: value.VersionMicro,
    PresetList: [
      { ...item, PresetName: item.PresetName, VideoEncoder: item.VideoEncoder },
    ],
  };
}

export function processing(value: unknown): Processing {
  if (
    !record(value) ||
    !['direct', 'encode', 'hybrid'].includes(String(value.mode)) ||
    typeof value.mode !== 'string' ||
    typeof value.group !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$/.test(value.group) ||
    !integer(value.waitMinutes, 1, 10080) ||
    !Array.isArray(value.rules) ||
    value.rules.length > 40
  )
    throw new Error('حالت، گروه انکد یا زمان انتظار نامعتبر است.');
  const preset = value.preset == null ? null : parsePreset(value.preset);
  if (value.mode !== 'direct' && !preset)
    throw new Error('پریست HandBrake را وارد کنید.');
  const rules: Mapping[] = [];
  for (const r of value.rules as unknown[]) {
    if (
      !record(r) ||
      (r.source !== 'direct' && r.source !== 'encode') ||
      !integer(r.from, 1) ||
      !integer(r.to, r.from) ||
      !integer(r.first, 1) ||
      r.first + r.to - r.from > 999 ||
      !integer(r.part, 0, 99) ||
      !integer(r.season, 0, 99) ||
      typeof r.title !== 'string' ||
      !r.title.trim() ||
      r.title.length > 150 ||
      /[\r\n]/.test(r.title) ||
      rules.some(
        (x) =>
          x.source === r.source &&
          x.from <= Number(r.to) &&
          x.to >= Number(r.from),
      )
    )
      throw new Error(
        'عنوان و بازهٔ نگاشت را بررسی کنید. بازه‌های یک منبع نباید هم‌پوشانی داشته باشند.',
      );
    rules.push({
      source: r.source,
      from: r.from,
      to: r.to,
      first: r.first,
      part: r.part,
      season: r.season,
      title: r.title.trim(),
    });
  }
  return {
    mode: value.mode as Processing['mode'],
    group: value.group,
    waitMinutes: value.waitMinutes,
    rules,
    preset,
  };
}
