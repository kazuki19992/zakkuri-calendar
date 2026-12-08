import { StyleSheet, View } from 'react-native';
import { getEventColor, type EventColorId } from '@/constants/event-colors';
import { Radii, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

export function CalendarEventColorDot({ colorId }: Readonly<{ colorId: EventColorId }>) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return <View accessible={false} style={[styles.dot, { backgroundColor: getEventColor(colorId, scheme) }]} />;
}

const styles = StyleSheet.create({
  dot: { width: Spacing.two, height: Spacing.two, borderRadius: Radii.full, marginRight: Spacing.two },
});
