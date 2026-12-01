import { googleClientId, googleConfigured } from './device-calendar-config';

const calendarScope = 'https://www.googleapis.com/auth/calendar.events.owned.readonly';
let configured = false;

function googleSDK() {
  if (!googleConfigured || !googleClientId) throw new Error('Google カレンダー連携が未設定です。');
  // 未設定のビルドではネイティブの Google モジュールを実行しない。
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GoogleSignin, statusCodes }: typeof import('@react-native-google-signin/google-signin') = require('@react-native-google-signin/google-signin');
  if (!configured) {
    GoogleSignin.configure({ iosClientId: googleClientId, scopes: [calendarScope], offlineAccess: false });
    configured = true;
  }
  return { GoogleSignin, statusCodes };
}

export async function authorizeDeviceGoogle() {
  const { GoogleSignin } = googleSDK();
  const result = await GoogleSignin.signIn();
  if (result.type !== 'success') return null;
  const account = result.data;
  if (!account.scopes.includes(calendarScope)) {
    const additional = await GoogleSignin.addScopes({ scopes: [calendarScope] });
    if (additional?.type === 'cancelled') return null;
    if (additional?.type !== 'success' || additional.data.user.id !== account.user.id ||
        !additional.data.scopes.includes(calendarScope)) {
      throw new Error('Google カレンダーの認可がありません。');
    }
  }
  return { googleUserId: account.user.id, label: account.user.email };
}

export async function readDeviceGoogleToken(userId: string): Promise<string | null> {
  const { GoogleSignin, statusCodes } = googleSDK();
  try {
    let account = GoogleSignin.getCurrentUser();
    if (!account) {
      const restored = await GoogleSignin.signInSilently();
      if (restored.type !== 'success') return null;
      account = restored.data;
    }
    if (account.user.id !== userId || !account.scopes.includes(calendarScope)) return null;
    const { accessToken } = await GoogleSignin.getTokens();
    return GoogleSignin.getCurrentUser()?.user.id === userId ? accessToken : null;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === statusCodes.SIGN_IN_REQUIRED) return null;
    throw new Error('Google の認可情報を確認できませんでした。');
  }
}

export async function disconnectDeviceGoogle() {
  const { GoogleSignin } = googleSDK();
  try {
    await GoogleSignin.revokeAccess();
  } catch {
    // 通信できない場合も端末に保存した認可を解除する。
  } finally {
    await GoogleSignin.signOut();
  }
}
