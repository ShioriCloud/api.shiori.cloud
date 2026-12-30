export type DeliveryReasonKey =
  | 'blocked'
  | 'deactivated'
  | 'chat_not_found'
  | 'temporary'
  | 'other';

export type DeliveryReason = {
  key: DeliveryReasonKey;
  label: string;
  temporary: boolean;
};

const REASONS: Record<DeliveryReasonKey, DeliveryReason> = {
  blocked: {
    key: 'blocked',
    label: 'کاربر بات را مسدود کرده است',
    temporary: false,
  },
  deactivated: {
    key: 'deactivated',
    label: 'حساب کاربری غیرفعال یا حذف‌شده',
    temporary: false,
  },
  chat_not_found: {
    key: 'chat_not_found',
    label: 'خطای موقت تلگرام (محدودیت نرخ)',
    temporary: true,
  },
  temporary: {
    key: 'temporary',
    label: 'خطای موقت تلگرام',
    temporary: true,
  },
  other: { key: 'other', label: 'خطای دیگر', temporary: false },
};

/**
 * Classify a stored Telegram error. Only temporary failures are retried.
 * Rate-limit (429) is shown with its own label in the mockup but is temporary.
 */
export const classifyDeliveryError = (
  error: string | null | undefined,
): DeliveryReason => {
  const text = String(error ?? '').toLowerCase();
  if (
    /blocked|bot was kicked|forbidden: bot/.test(text) &&
    !/initiate/.test(text)
  ) {
    return REASONS.blocked;
  }
  if (/can't initiate conversation|cannot initiate/.test(text)) {
    return REASONS.blocked;
  }
  if (/deactivated|user is deleted/.test(text)) return REASONS.deactivated;
  if (/too many requests|retry after|\b429\b|rate limit/.test(text)) {
    return { ...REASONS.chat_not_found };
  }
  if (/chat not found|peer_id_invalid|user not found/.test(text)) {
    return { key: 'other', label: 'گفتگو پیدا نشد', temporary: false };
  }
  if (
    /fetch failed|econnrefused|etimedout|enotfound|network|timeout|socket|\b5\d\d\b|internal server|bad gateway|service unavailable|gateway/.test(
      text,
    )
  ) {
    return REASONS.temporary;
  }
  return REASONS.other;
};

export const AUDIENCE_LABELS: Record<string, string> = {
  all: 'همه کاربران',
  airing_reminder: 'دارندگان یادآوری پخش',
  in_list: 'کاربران دارای انیمه در فهرست',
  unknown: 'نامشخص',
};

export const audienceLabel = (
  kind: string,
  audience: string | null | undefined,
): { audience: string; audience_label: string } => {
  if (kind === 'new_episode') {
    return {
      audience: 'airing_reminder',
      audience_label: AUDIENCE_LABELS.airing_reminder,
    };
  }
  if (audience && AUDIENCE_LABELS[audience] && audience !== 'unknown') {
    return { audience, audience_label: AUDIENCE_LABELS[audience] };
  }
  return { audience: 'unknown', audience_label: AUDIENCE_LABELS.unknown };
};

export type DeliveryCounts = {
  delivered: number;
  queued: number;
  failed: number;
  outbox_rows: number;
};

export type DeliveryStatus =
  | 'inbox_only'
  | 'delivered'
  | 'queued'
  | 'partial_failed'
  | 'failed';

export const deliveryStatus = (
  counts: DeliveryCounts,
  telegramRequested: boolean,
): DeliveryStatus => {
  if (counts.failed > 0) {
    return counts.delivered > 0 || counts.queued > 0
      ? 'partial_failed'
      : 'failed';
  }
  if (counts.queued > 0) return 'queued';
  if (counts.delivered > 0) return 'delivered';
  return telegramRequested ? 'inbox_only' : 'inbox_only';
};

export const audienceSettingKey = (campaignId: string) =>
  `admin.notifications.audience.${campaignId}`;

export const escapeCsvCell = (value: unknown): string => {
  const raw = value == null ? '' : String(value);
  if (/[",\r\n]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
};
