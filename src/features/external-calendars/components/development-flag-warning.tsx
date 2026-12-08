import { requireNativeView } from 'expo';
import { Platform, type ColorValue, type ViewProps } from 'react-native';

import { Radii, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type WarningProps = ViewProps & {
  appearance: {
    text: string;
    fillColor: ColorValue;
    textColor: ColorValue;
    fontSize: number;
    cornerRadius: number;
    horizontalPadding: number;
    verticalPadding: number;
  };
};

const Warning = Platform.OS === 'ios' ? requireNativeView<WarningProps>('ZakkuriAppleCalendar') : null;

export function DevelopmentFlagWarning() {
  const theme = useTheme();
  if (Warning === null) return null;
  return (
    <Warning
      testID="development-flag-warning"
      style={{ position: 'absolute' }}
      appearance={{
        text: '開発フラグ有効',
        fillColor: theme.danger,
        textColor: theme.background,
        fontSize: Typography.caption,
        cornerRadius: Radii.large,
        horizontalPadding: Spacing.twelve,
        verticalPadding: Spacing.one,
      }}
    />
  );
}
