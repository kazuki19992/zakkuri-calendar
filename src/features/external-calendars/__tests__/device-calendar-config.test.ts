let mockPlatformOS = 'ios';

jest.mock('react-native', () => ({ get Platform() { return { OS: mockPlatformOS }; } }));

function emulationEnabled(profile: string | undefined, flag: string | undefined): boolean {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    EXPO_PUBLIC_ZAKKURI_BUILD_PROFILE: profile,
    EXPO_PUBLIC_ENABLE_HIROGARU_EMULATION: flag,
  });
  let enabled = false;
  jest.isolateModules(() => {
    const config = jest.requireActual<typeof import('../device-calendar-config')>('../device-calendar-config');
    enabled = config.hirogaruEmulationEnabled;
  });
  return enabled;
}

beforeEach(() => { mockPlatformOS = 'ios'; });
afterEach(() => { jest.restoreAllMocks(); });

it.each(['development', 'preview'])('%sではフラグがtrueのときだけ会員資格をエミュレートする', (profile) => {
  expect(emulationEnabled(profile, 'true')).toBe(true);
  expect(emulationEnabled(profile, undefined)).toBe(false);
  expect(emulationEnabled(profile, '1')).toBe(false);
});

it('本番用と未知のビルドプロファイルではフラグが紛れ込んでも無効にする', () => {
  expect(emulationEnabled('production', 'true')).toBe(false);
  expect(emulationEnabled('unrecognized', 'true')).toBe(false);
});

it('ローカルの開発JSではフラグがtrueで会員資格をエミュレートできる', () => {
  expect(emulationEnabled(undefined, 'true')).toBe(true);
});

it('プロファイルを指定していないリリースJSではフラグが紛れ込んでも無効にする', () => {
  jest.replaceProperty(globalThis as typeof globalThis & { __DEV__: boolean }, '__DEV__', false);
  expect(emulationEnabled(undefined, 'true')).toBe(false);
  expect(emulationEnabled('preview', 'true')).toBe(true);
});

it('Androidでは開発用ビルドでもiOSの会員資格をエミュレートしない', () => {
  mockPlatformOS = 'android';
  expect(emulationEnabled('preview', 'true')).toBe(false);
});
