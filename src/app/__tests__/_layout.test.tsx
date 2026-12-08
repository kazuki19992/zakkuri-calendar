import { render, screen } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { preventAutoHideAsync } from 'expo-splash-screen';

import { Colors } from '@/constants/theme';
import { getContrastRatio } from '@/constants/event-colors';

import RootLayout from '../_layout';
import * as rootLayout from '../_layout';
import { renderRouter, testRouter } from 'expo-router/testing-library';

jest.mock('@/features/notifications/notification-context', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { NotificationProvider: ({children}: {children: React.ReactNode}) => React.createElement(View, {testID:'notification-provider'}, children) };
});
jest.mock('@/features/external-calendars/external-calendars-provider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { ExternalCalendarsProvider: ({ children }: { children: React.ReactNode }) =>
    React.createElement(View, { testID: 'external-calendars-provider' }, children) };
});
jest.mock('@/global.css', () => ({}));
jest.mock('@/features/external-calendars/device-calendar-config', () => ({ hirogaruEmulationEnabled: false }));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  requireNativeView: jest.fn(() => {
    const React = jest.requireActual<typeof import('react')>('react');
    const { View } = jest.requireActual<typeof import('react-native')>('react-native');
    return function NativeWarning(props: React.ComponentProps<typeof View>) {
      return React.createElement(View, props);
    };
  }),
}));

jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    GestureHandlerRootView: (props: React.ComponentProps<typeof View>) => React.createElement(View, props),
  };
});

jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text, View } = jest.requireActual<typeof import('react-native')>('react-native');
  const Stack = ({ children }: { children: React.ReactNode }) =>
    React.createElement(View, { testID: 'router-stack' }, children);
  function StackScreen({ name, options }: { name: string; options: Record<string, unknown> }) {
    return React.createElement(
      Text,
      { testID: `stack-screen.${name}`, ...options },
      String(options.presentation ?? 'screen'),
    );
  }
  Stack.Screen = StackScreen;
  return {
    DarkTheme: {},
    DefaultTheme: {},
    ThemeProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement(View, { testID: 'theme-provider' }, children),
    Stack,
  };
});

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(),
}));

jest.mock('@/data/sqlite/app-database-provider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const useRepositories = () => ({
    calendars: { getDefault: jest.fn().mockResolvedValue({ colorId: 'blue' }) },
    settings: { getPrimaryCalendarColor: jest.fn().mockResolvedValue(null) },
  });
  const repositories = useRepositories();
  return {
    useRepositories: () => repositories,
    AppDatabaseProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement(View, { testID: 'database-provider' }, children),
  };
});

jest.mock('@/features/calendar/calendar-refresh-context', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    CalendarRefreshProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement(View, { testID: 'calendar-refresh-provider' }, children),
  };
});

describe('ルートレイアウト', () => {
  afterEach(() => jest.restoreAllMocks());

  it('開発フラグが無効なら警告バッジを表示しない', async () => {
    await render(<RootLayout />);

    expect(screen.queryByTestId('development-flag-warning')).toBeNull();
  });

  it('開発フラグが有効なら全画面共通の赤い警告バッジを表示する', async () => {
    const config = jest.requireMock<typeof import('@/features/external-calendars/device-calendar-config')>(
      '@/features/external-calendars/device-calendar-config',
    );
    jest.replaceProperty(config, 'hirogaruEmulationEnabled', true);
    await render(<RootLayout />);

    const overlay = screen.getByTestId('development-flag-warning');
    const themeProvider = screen.getByTestId('theme-provider');
    expect(overlay.parent).toBe(themeProvider);
    expect(themeProvider.children.at(-1)).toBe(overlay);
    expect(overlay).toHaveProp('appearance', expect.objectContaining({
      text: '開発フラグ有効',
      fillColor: expect.stringMatching(new RegExp(`^(${Colors.light.danger}|${Colors.dark.danger})$`)),
    }));
    const { textColor, fillColor } = overlay.props.appearance;
    expect(getContrastRatio(textColor, fillColor)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['/events/new', '/events/event-1', '/events/external/event-1'])('直接起動した%sにもカレンダーへの戻り先を保持する', async (path) => {
    const { Stack: RouterStack } = jest.requireActual<typeof import('expo-router')>('expo-router');
    const view = await renderRouter({
      _layout: { default: () => <RouterStack />, unstable_settings: rootLayout.unstable_settings },
      index: () => null,
      'events/new': () => null,
      'events/[id]': () => null,
      'events/external/[id]': () => null,
    }, { initialUrl: path });

    expect(view.getPathname()).toBe(path);
    expect(testRouter.canGoBack()).toBe(true);
    await testRouter.back();
    expect(view.getPathname()).toBe('/');
  });

  it('データベースと再読み込みproviderの内側に通常のStackを置く', async () => {
    await render(<RootLayout />);

    expect(preventAutoHideAsync).not.toHaveBeenCalled();
    const databaseProvider = screen.getByTestId('database-provider');
    const calendarRefreshProvider = screen.getByTestId('calendar-refresh-provider');
    const stack = screen.getByTestId('router-stack');
    const notificationProvider = screen.getByTestId('notification-provider');

    expect(calendarRefreshProvider.parent).toBe(databaseProvider);
    expect(notificationProvider.parent).toBe(calendarRefreshProvider);
    const externalCalendarsProvider = screen.getByTestId('external-calendars-provider');
    expect(externalCalendarsProvider.parent).toBe(notificationProvider);
    expect(stack.parent).toBe(externalCalendarsProvider);
    for (const route of ['events/new', 'events/[id]', 'events/detail/[id]', 'events/external/[id]']) {
      expect(screen.getByTestId(`stack-screen.${route}`).props).toMatchObject(
        Platform.OS === 'ios'
          ? { presentation: 'formSheet', sheetAllowedDetents: [0.96] }
          : { presentation: 'modal' },
      );
    }
    expect(screen.getByTestId('stack-screen.settings/temporal/index')).toHaveProp('title', 'ざっくり時間のカスタム');
    expect(screen.getByTestId('stack-screen.settings/external-calendars')).toHaveProp('title', '外部カレンダー');
    expect(screen.getByTestId('stack-screen.settings').props).toMatchObject({
      headerShown: true,
      title: '設定',
      headerBackButtonDisplayMode: 'minimal',
      gestureEnabled: true,
      animation: 'slide_from_right',
    });
  });

  it('すべての画面をflex 1のgesture handler root配下へ置く', async () => {
    await render(<RootLayout />);

    const gestureRoot = screen.getByTestId('gesture-handler-root');
    expect(StyleSheet.flatten(gestureRoot.props.style)).toMatchObject({ flex: 1 });
    expect(screen.getByTestId('theme-provider').parent).toBe(gestureRoot);
  });
});
