import { Platform } from 'react-native';

export const googleClientId = Platform.OS === 'ios'
  ? process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim()
  : undefined;
export const googleConfigured = Boolean(googleClientId && /^[\w-]+\.apps\.googleusercontent\.com$/.test(googleClientId));
const productIdList: string = process.env.EXPO_PUBLIC_HIROGARU_PRODUCT_IDS ?? '';
export const membershipProductIds: readonly string[] = Platform.OS === 'ios'
  ? [...new Set(productIdList.split(',').map(id => id.trim()).filter(Boolean))]
  : [];

const buildProfile = process.env.EXPO_PUBLIC_ZAKKURI_BUILD_PROFILE;
// 本番やプロファイル不明のリリースビルドでは、開発用フラグを有効にしない。
export const hirogaruEmulationEnabled = Platform.OS === 'ios'
  && process.env.EXPO_PUBLIC_ENABLE_HIROGARU_EMULATION === 'true'
  && (buildProfile === 'development' || buildProfile === 'preview' || (buildProfile === undefined && __DEV__));
