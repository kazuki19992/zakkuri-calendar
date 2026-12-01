module.exports = ({ config }) => {
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  const prefix = /^([\w-]+)\.apps\.googleusercontent\.com$/.exec(clientId ?? '')?.[1];
  if (!prefix) return config;
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ['@react-native-google-signin/google-signin', { iosUrlScheme: 'com.googleusercontent.apps.' + prefix }],
    ],
  };
};
