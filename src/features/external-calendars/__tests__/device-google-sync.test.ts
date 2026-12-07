import { synchronizeDeviceGoogle } from '../device-google-sync';

const first = { id: 'old', googleUserId: 'old-user', label: '旧アカウント' };
const second = { id: 'new', googleUserId: 'new-user', label: '新アカウント' };

function fixture() {
  const repository = {
    getDeviceConnection: jest.fn().mockResolvedValue(first),
    getSyncState: jest.fn().mockResolvedValue({ lastSyncedAt: '2026-12-01T00:00:00.000Z' }),
    getSyncSnapshot: jest.fn().mockResolvedValue({ state: null, revision: 0 }),
    clear: jest.fn().mockResolvedValue(true),
  };
  const getMembership = jest.fn().mockResolvedValue(true);
  const getAccessToken = jest.fn().mockResolvedValue('test-token');
  const download = jest.fn().mockResolvedValue(undefined);
  const options = { repository: repository as never, getMembership, getAccessToken, download };
  return { ...options, repository, options };
}

test('資格が失効している場合は Google の認可も予定も取得しない', async () => {
  const test = fixture();
  test.getMembership.mockResolvedValue(false);
  expect(await synchronizeDeviceGoogle(test.options)).toEqual({ kind: 'inactive' });
  expect(test.getAccessToken).not.toHaveBeenCalled();
  expect(test.download).not.toHaveBeenCalled();
});

test('認可取得中に切り替えたアカウントへ以前のデータを取得しない', async () => {
  const test = fixture();
  test.repository.getDeviceConnection.mockResolvedValueOnce(first).mockResolvedValue(second);
  expect(await synchronizeDeviceGoogle(test.options)).toEqual({ kind: 'skipped' });
  expect(test.download).not.toHaveBeenCalled();
  expect(test.repository.clear).not.toHaveBeenCalled();
});

test('保存された認可が失効したときは対象のキャッシュだけを消去する', async () => {
  const test = fixture();
  test.getAccessToken.mockResolvedValue(null);
  expect(await synchronizeDeviceGoogle(test.options)).toEqual({ kind: 'reconnect', calendarId: 'old' });
  expect(test.repository.clear).toHaveBeenCalledWith('old', { state: null, revision: 0 });
  expect(test.download).not.toHaveBeenCalled();
});

test('有効な資格と認可で差分取得を行い、保存済みの同期時刻を返す', async () => {
  const test = fixture();
  expect(await synchronizeDeviceGoogle(test.options)).toEqual({ kind: 'synced', calendarId: 'old', lastSyncedAt: '2026-12-01T00:00:00.000Z' });
  expect(test.getAccessToken).toHaveBeenCalledWith('old-user');
  expect(test.download).toHaveBeenCalledWith(expect.objectContaining({ connectionId: 'old', accessToken: 'test-token' }));
});

test('認可失効の取得中に別処理が同期した場合は取得済みの予定を消去しない', async () => {
  const check = fixture();
  check.getAccessToken.mockResolvedValue(null);
  check.repository.clear.mockResolvedValue(false);
  expect(await synchronizeDeviceGoogle(check.options)).toEqual({ kind: 'skipped' });
});
