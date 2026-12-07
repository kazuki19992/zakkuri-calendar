import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { appleDevice } from '@/data/external-calendars/apple-device';
import { withBackgroundGoogleSyncRepository } from '@/data/sqlite/background-google-sync-repository';
import { googleConfigured, membershipProductIds } from './device-calendar-config';
import { readDeviceGoogleToken } from './device-google-auth';
import { synchronizeDeviceGoogle } from './device-google-sync';

const taskName = 'google-calendar-device-sync';

if (googleConfigured && !TaskManager.isTaskDefined(taskName)) {
  // 画面のマウントを待たず、iOS によるバックグラウンド起動でも実行される。
  TaskManager.defineTask(taskName, async ({ error }) => {
    if (error) return BackgroundTask.BackgroundTaskResult.Failed;
    const controller = new AbortController();
    const expiry = BackgroundTask.addExpirationListener(() => controller.abort());
    try {
      await withBackgroundGoogleSyncRepository(repository => synchronizeDeviceGoogle({
        repository, signal: controller.signal,
        getMembership: () => appleDevice.getMembership(membershipProductIds),
        getAccessToken: readDeviceGoogleToken,
      }));
      return controller.signal.aborted ? BackgroundTask.BackgroundTaskResult.Failed : BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    } finally {
      expiry.remove();
    }
  });
}

let registrationQueue = Promise.resolve();

export function setGoogleBackgroundRegistration(enabled: boolean): Promise<void> {
  // 直前の要求を反映してから登録状態を読み直す。
  const registration = registrationQueue.then(async () => {
    if (!googleConfigured || !await TaskManager.isAvailableAsync()) return;
    const registered = await TaskManager.isTaskRegisteredAsync(taskName);
    if (!enabled && registered) {
      await BackgroundTask.unregisterTaskAsync(taskName);
    } else if (enabled && !registered && await BackgroundTask.getStatusAsync() === BackgroundTask.BackgroundTaskStatus.Available) {
      // 15分は iOS に指定できる実行間隔の下限。実際のタイミングは OS が決める。
      await BackgroundTask.registerTaskAsync(taskName, { minimumInterval: 15 });
    }
  });
  registrationQueue = registration.catch(() => undefined);
  return registration;
}
