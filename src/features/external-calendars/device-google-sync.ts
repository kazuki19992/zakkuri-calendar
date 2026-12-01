import type { GoogleSyncRepository } from '@/domain/google-sync/google-event';
import { GoogleCalendarSyncError, syncGoogleCalendar } from '@/features/google-sync/sync-google-calendar';

type SyncResult =
  | { kind: 'inactive' | 'disconnected' | 'skipped' }
  | { kind: 'reconnect'; calendarId: string }
  | { kind: 'synced'; calendarId: string; lastSyncedAt: string | null };

export async function synchronizeDeviceGoogle({
  repository, getMembership, getAccessToken, download = syncGoogleCalendar, now = new Date(), signal,
}: {
  repository: GoogleSyncRepository;
  getMembership(): Promise<boolean>;
  getAccessToken(userId: string): Promise<string | null>;
  download?: typeof syncGoogleCalendar;
  now?: Date;
  signal?: AbortSignal;
}): Promise<SyncResult> {
  const connection = await repository.getDeviceConnection();
  if (!connection) return { kind: 'disconnected' };
  if (!await getMembership()) return { kind: 'inactive' };
  const previous = await repository.getSyncSnapshot(connection.id);
  if (!previous) return { kind: 'skipped' };
  const stillCurrent = async () => {
    const active = (await repository.getDeviceConnection())?.id === connection.id;
    return active && !signal?.aborted;
  };
  const reconnect = async (): Promise<SyncResult> => {
    if (!await stillCurrent()) return { kind: 'skipped' };
    return await repository.clear(connection.id, previous)
      ? { kind: 'reconnect', calendarId: connection.id }
      : { kind: 'skipped' };
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (signal?.aborted) return { kind: 'skipped' };
    const accessToken = await getAccessToken(connection.googleUserId);
    if (!await stillCurrent()) return { kind: 'skipped' };
    if (!accessToken) return reconnect();
    try {
      await download({ connectionId: connection.id, accessToken, repository, now, signal });
      const state = await repository.getSyncState(connection.id);
      if (!await stillCurrent()) return { kind: 'skipped' };
      return { kind: 'synced', calendarId: connection.id, lastSyncedAt: state?.lastSyncedAt ?? null };
    } catch (failure) {
      if (failure instanceof GoogleCalendarSyncError) {
        if (failure.code === 'cancelled') return { kind: 'skipped' };
        if (failure.code === 'authorization') continue;
      }
      throw failure;
    }
  }
  return reconnect();
}
