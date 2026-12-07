import { setImmediate } from 'node:timers/promises';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { setGoogleBackgroundRegistration } from '../device-google-background';

jest.mock('expo-background-task', () => ({
  BackgroundTaskStatus: { Restricted: 1, Available: 2 },
  getStatusAsync: jest.fn(),
  registerTaskAsync: jest.fn(),
  unregisterTaskAsync: jest.fn(),
}));
jest.mock('expo-task-manager', () => ({
  isAvailableAsync: jest.fn(),
  isTaskDefined: () => true,
  isTaskRegisteredAsync: jest.fn(),
}));
jest.mock('../device-calendar-config', () => ({ googleConfigured: true, membershipProductIds: [] }));

let registered: boolean;

beforeEach(() => {
  registered = false;
  jest.mocked(TaskManager.isAvailableAsync).mockResolvedValue(true);
  jest.mocked(TaskManager.isTaskRegisteredAsync).mockImplementation(async () => registered);
  jest.mocked(BackgroundTask.getStatusAsync).mockResolvedValue(BackgroundTask.BackgroundTaskStatus.Available);
  jest.mocked(BackgroundTask.registerTaskAsync).mockImplementation(async () => { registered = true; });
  jest.mocked(BackgroundTask.unregisterTaskAsync).mockImplementation(async () => { registered = false; });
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
