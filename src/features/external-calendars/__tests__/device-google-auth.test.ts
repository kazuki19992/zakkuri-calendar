import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { readDeviceGoogleToken } from '../device-google-auth';

jest.mock('../device-calendar-config', () => ({
  googleConfigured: true, googleClientId: '123-example.apps.googleusercontent.com',
}));
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(), getCurrentUser: jest.fn(), signInSilently: jest.fn(), getTokens: jest.fn(),
  },
  statusCodes: { SIGN_IN_REQUIRED: 'auth-required' },
}));

const account = (id: string): NonNullable<ReturnType<typeof GoogleSignin.getCurrentUser>> => ({
  user: { id, email: id + '@example.com', name: null, photo: null, givenName: null, familyName: null },
  scopes: ['https://www.googleapis.com/auth/calendar.events.owned.readonly'],
  idToken: null,
  serverAuthCode: null,
});

beforeEach(() => { jest.clearAllMocks(); });

test('別の Google アカウントが認可済みの場合はトークンを呼び出さない', async () => {
  jest.mocked(GoogleSignin.getCurrentUser).mockReturnValue(account('other'));
  expect(await readDeviceGoogleToken('intended')).toBeNull();
  expect(GoogleSignin.getTokens).not.toHaveBeenCalled();
});

test('トークンの更新中にアカウントが変わった場合は取得したトークンを使わない', async () => {
  jest.mocked(GoogleSignin.getCurrentUser).mockReturnValueOnce(account('intended')).mockReturnValue(account('other'));
  jest.mocked(GoogleSignin.getTokens).mockResolvedValue({ accessToken: 'test-token', idToken: 'test-id' });
  expect(await readDeviceGoogleToken('intended')).toBeNull();
});
