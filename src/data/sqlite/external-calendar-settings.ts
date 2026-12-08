import type { GoogleDeviceConnection } from '@/domain/google-sync/google-event';

export const GOOGLE_CONNECTION_KEY = 'google_calendar_connection';
export const APPLE_CALENDAR_IDS_KEY = 'apple_calendar_ids';
export const EXTERNAL_CALENDAR_DISPLAY_PREFIX = 'external_calendar_display:';

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function parseDeviceConnection(value: unknown): GoogleDeviceConnection | null {
  if (typeof value !== 'object' || value === null) return null;
  if (!('id' in value) || !isNonEmptyString(value.id) ||
      !('googleUserId' in value) || !isNonEmptyString(value.googleUserId) ||
      !('label' in value) || !isNonEmptyString(value.label)) return null;
  return { id: value.id, googleUserId: value.googleUserId, label: value.label };
}

export function parseVersionedSetting(value: string): (object & { version: 1 }) | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null && 'version' in parsed && parsed.version === 1
      ? { ...parsed, version: 1 }
      : null;
  } catch {
    return null;
  }
}
