import { setImmediate } from 'node:timers/promises';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { appleDevice } from '@/data/external-calendars/apple-device';
import { setGoogleBackgroundRegistration } from '../device-google-background';
import { synchronizeDeviceGoogle } from '../device-google-sync';

let mockEmulationEnabled = false;

jest.mock('expo-background-task', () => ({
  BackgroundTaskStatus: { Restricted: 1, Available: 2 },
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  addExpirationListener: () => ({ remove() {} }),
  getStatusAsync: jest.fn(),
  registerTaskAsync: jest.fn(),
  unregisterTaskAsync: jest.fn(),
}));
jest.mock('expo-task-manager', () => ({
  isAvailableAsync: jest.fn(),
  defineTask: jest.fn(),
  isTaskDefined: () => false,
  isTaskRegisteredAsync: jest.fn(),
}));
jest.mock('../device-calendar-config', () => ({
  googleConfigured: true, membershipProductIds: [],
  get hirogaruEmulationEnabled() { return mockEmulationEnabled; },
}));
jest.mock('@/data/external-calendars/apple-device', () => ({ appleDevice: { getMembership: jest.fn() } }));
jest.mock('@/data/sqlite/background-google-sync-repository', () => ({
  withBackgroundGoogleSyncRepository: (work: (repository: object) => Promise<unknown>) => work({}),
}));
jest.mock('../device-google-sync', () => ({ synchronizeDeviceGoogle: jest.fn() }));

let registered: boolean;

beforeEach(() => {
  mockEmulationEnabled = false;
  registered = false;
  jest.mocked(TaskManager.isAvailableAsync).mockResolvedValue(true);
  jest.mocked(TaskManager.isTaskRegisteredAsync).mockImplementation(async () => registered);
  jest.mocked(BackgroundTask.getStatusAsync).mockResolvedValue(BackgroundTask.BackgroundTaskStatus.Available);
  jest.mocked(BackgroundTask.registerTaskAsync).mockImplementation(async () => { registered = true; });
  jest.mocked(BackgroundTask.unregisterTaskAsync).mockImplementation(async () => { registered = false; });
});

it('バックグラウンド同期も開発フラグが有効な場合はStoreKitに照会しない', async () => {
  mockEmulationEnabled = true;
  jest.mocked(appleDevice.getMembership).mockResolvedValue(false);
  jest.mocked(synchronizeDeviceGoogle).mockImplementation(async ({ getMembership }) => ({
    kind: await getMembership() ? 'skipped' : 'inactive',
  }));
  const [taskName, runTask] = jest.mocked(TaskManager.defineTask).mock.calls[0];
  await expect(runTask({ data: {}, error: null, executionInfo: { taskName, eventId: 'test' } }))
    .resolves.toBe(BackgroundTask.BackgroundTaskResult.Success);
  const sync = jest.mocked(synchronizeDeviceGoogle).mock.results[0].value;
  await expect(sync).resolves.toEqual({ kind: 'skipped' });
  expect(appleDevice.getMembership).not.toHaveBeenCalled();
});

it('登録中に解除を要求すると登録完了後に解除される', async () => {
  let startRegistration!: () => void;
  let finishRegistration!: () => void;
  const started = new Promise<void>((resolve) => { startRegistration = resolve; });
  const pending = new Promise<void>((resolve) => { finishRegistration = resolve; });
  jest.mocked(BackgroundTask.registerTaskAsync).mockImplementationOnce(async () => {
    startRegistration();
    await pending;
    registered = true;
  });

  const enabling = setGoogleBackgroundRegistration(true);
  await started;
  const disabling = setGoogleBackgroundRegistration(false);
  await setImmediate();
  finishRegistration();
  await Promise.all([enabling, disabling]);

  expect(registered).toBe(false);
});

it('登録に失敗した呼び出しは失敗を返し、後続の登録要求は実行される', async () => {
  const error = new Error('登録できませんでした');
  jest.mocked(BackgroundTask.registerTaskAsync).mockRejectedValueOnce(error);

  const failed = setGoogleBackgroundRegistration(true);
  const next = setGoogleBackgroundRegistration(true);

  await expect(failed).rejects.toBe(error);
  await expect(next).resolves.toBeUndefined();
  expect(registered).toBe(true);
});
