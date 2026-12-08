import { Host, Toggle } from '@expo/ui/swift-ui';
import { disabled, labelsHidden, tint, toggleStyle } from '@expo/ui/swift-ui/modifiers';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CALENDAR_COLOR_PRESETS, getCalendarColorPreset } from '@/constants/calendar-color-presets';
import { DEFAULT_CALENDAR_COLOR_ID, parsePrimaryCalendarColorId } from '@/domain/calendar/calendar-color';
import { EVENT_COLOR_PALETTE, getEventColor, getEventColorLabel } from '@/constants/event-colors';
import { DEFAULT_EVENT_COLOR_ID, type EventColorId } from '@/domain/calendar/event-color';
import { Radii, Spacing, Typography } from '@/constants/theme';
import { useCalendarAppearance } from '@/hooks/calendar-appearance-context';
import { SingleSelectSheet } from '@/shared/components/single-select-sheet';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

const AnimatedSafeAreaView = Animated.createAnimatedComponent(SafeAreaView);
const CLOSED_TRANSLATE_X = -360;
const SLIDE_DURATION_MS = 220;

export type CalendarMenuEntry = Readonly<{
  id: string;
  name: string;
  sourceLabel?: string;
  colorId: EventColorId;
  visible: boolean;
  isBusy?: boolean;
  setVisible(visible: boolean): void;
  setColor(colorId: EventColorId): void;
  remove?(): void;
}>;

export type RemovedCalendarMenuEntry = Readonly<{
  id: string;
  name: string;
  sourceLabel: string;
  isBusy?: boolean;
  restore(): void;
}>;

export function CalendarSideMenu({
  visible,
  calendarName,
  calendarColorId,
  isCalendarVisible,
  isCalendarVisibilityUpdating,
  calendarVisibilityError,
  onRetryExternalCalendars,
  reduceMotion,
  onSetCalendarVisible,
  onOpenSettings,
  calendars = [],
  removedCalendars = [],
  onCreateCalendar,
  onOpenExternalSettings,
  isAddingCalendar = false,
  onClose,
}: Readonly<{
  visible: boolean;
  calendarName: string;
  calendarColorId: EventColorId;
  isCalendarVisible: boolean;
  isCalendarVisibilityUpdating: boolean;
  calendarVisibilityError: string | null;
  onRetryExternalCalendars?(): void;
  reduceMotion: boolean;
  onSetCalendarVisible(visible: boolean): Promise<boolean>;
  onOpenSettings(): void;
  calendars?: readonly CalendarMenuEntry[];
  removedCalendars?: readonly RemovedCalendarMenuEntry[];
  onCreateCalendar?(name: string): Promise<boolean>;
  onOpenExternalSettings?(): void;
  isAddingCalendar?: boolean;
  onClose(): void;
}>) {
  const theme = useTheme();
  const colorScheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const appearance = useCalendarAppearance();
  const fallbackColor = calendarColorId === DEFAULT_EVENT_COLOR_ID ? null : parsePrimaryCalendarColorId(calendarColorId);
  const preset = getCalendarColorPreset(appearance?.colorId ?? fallbackColor ?? DEFAULT_CALENDAR_COLOR_ID);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const [addStep, setAddStep] = useState<'choices' | 'local' | null>(null);
  const [name, setName] = useState('');
  const canSave = name.trim().length > 0 && !isAddingCalendar;
  const [colorTargetId, setColorTargetId] = useState<string | null>(null);
  const colorTarget = calendars.find(({ id }) => id === colorTargetId);
  const swatchColor = preset[colorScheme].accent;
  const [translateX] = useState(() => new Animated.Value(CLOSED_TRANSLATE_X));
  const closingRef = useRef(false);
  const isBusy = isCalendarVisibilityUpdating;
  const calendarVisibilityLabel = `${calendarName}を表示`;

  const setCalendarVisibility = (value: boolean) => {
    if (!isBusy && !closingRef.current) void onSetCalendarVisible(value);
  };

  useEffect(() => {
    if (!visible) {
      return;
    }
    closingRef.current = false;
    if (reduceMotion) {
      translateX.setValue(0);
      return;
    }
    translateX.setValue(CLOSED_TRANSLATE_X);
    Animated.timing(translateX, {
      toValue: 0,
      duration: SLIDE_DURATION_MS,
      useNativeDriver: true,
    }).start();
  }, [reduceMotion, translateX, visible]);

  const close = useCallback((afterClose?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    const finish = () => {
      setColorPickerOpen(false);
      setColorTargetId(null);
      setAddStep(null);
      setShowRemoved(false);
      setName('');
      onClose();
      afterClose?.();
      closingRef.current = false;
    };
    if (reduceMotion) {
      finish();
      return;
    }
    Animated.timing(translateX, {
      toValue: CLOSED_TRANSLATE_X,
      duration: SLIDE_DURATION_MS,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) finish();
      else closingRef.current = false;
    });
  }, [onClose, reduceMotion, translateX]);

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent navigationBarTranslucent
      onRequestClose={() => close()}>
      <Pressable testID="calendar-side-menu.backdrop"
        style={[styles.backdrop, { backgroundColor: theme.calendarBackdrop }]}
        accessible={false} onPress={() => close()}>
        <AnimatedSafeAreaView testID="calendar-side-menu.panel" accessibilityViewIsModal
          style={[styles.panel, {
            backgroundColor: theme.calendarOverlay,
            transform: [{ translateX }],
          }]}
          onStartShouldSetResponder={() => true}>
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            <Text accessibilityRole="header" style={[styles.appName, { color: theme.text }]}>ざっくりカレンダー</Text>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>カレンダー</Text>
            <View style={styles.calendarRow}>
              {appearance ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`${calendarName}の色、${preset.label}`}
                  accessibilityHint="カレンダーの色を変更します" disabled={appearance.isBusy}
                  onPress={() => setColorPickerOpen(true)} style={styles.colorButton}>
                  <View style={[styles.colorDot, { backgroundColor: swatchColor }]} />
                </Pressable>
              ) : (
                <View accessible accessibilityLabel={`${calendarName}の色、${preset.label}`}
                  style={[styles.colorDot, styles.staticColorDot, { backgroundColor: swatchColor }]} />
              )}
              <Text style={[styles.calendarName, { color: theme.text }]} numberOfLines={1}>{calendarName}</Text>
              {/* iOSではスイッチのSwiftUI描画サイズに合わせて行中央へ配置する。 */}
              {Platform.OS === 'ios' ? (
                <Host matchContents alignment="center" testID="calendar-side-menu.visibility-switch-host">
                  <Toggle
                    testID="calendar-side-menu.visibility-switch"
                    label={calendarVisibilityLabel}
                    isOn={isCalendarVisible}
                    onIsOnChange={setCalendarVisibility}
                    modifiers={[toggleStyle('switch'), labelsHidden(), tint(theme.calendarAccent), disabled(isBusy)]}
                  />
                </Host>
              ) : (
                <Switch accessibilityLabel={calendarVisibilityLabel} value={isCalendarVisible}
                  disabled={isBusy} onValueChange={setCalendarVisibility}
                  trackColor={{ false: theme.calendarBorder, true: theme.calendarAccent }} />
              )}
            </View>
            {calendars.map((calendar) => (
              <View key={calendar.id} style={styles.calendarRow}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${calendar.name}の色、${getEventColorLabel(calendar.colorId)}`}
                  disabled={calendar.isBusy} onPress={() => setColorTargetId(calendar.id)} style={styles.colorButton}>
                  <View style={[styles.colorDot, { backgroundColor: getEventColor(calendar.colorId, colorScheme) }]} />
                </Pressable>
                <View style={styles.calendarName}>
                  <Text style={[styles.additionalName, { color: theme.text }]} numberOfLines={1}>{calendar.name}</Text>
                  {calendar.sourceLabel ? (
                    <Text style={[styles.source, { color: theme.textSecondary }]} numberOfLines={1}>{calendar.sourceLabel}</Text>
                  ) : null}
                </View>
                {Platform.OS === 'ios' ? (
                  <Host matchContents alignment="center">
                    <Toggle testID={`calendar-side-menu.visibility-switch.${calendar.id}`}
                      label={`${calendar.name}を表示`} isOn={calendar.visible} onIsOnChange={calendar.setVisible}
                      modifiers={[toggleStyle('switch'), labelsHidden(), tint(theme.calendarAccent), disabled(calendar.isBusy === true)]} />
                  </Host>
                ) : (
                  <Switch accessibilityLabel={`${calendar.name}を表示`} value={calendar.visible}
                    disabled={calendar.isBusy} onValueChange={calendar.setVisible}
                    trackColor={{ false: theme.calendarBorder, true: theme.calendarAccent }} />
                )}
                {calendar.remove ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`${calendar.name}をサイドバーから外す`}
                    disabled={calendar.isBusy} onPress={calendar.remove} style={styles.removeButton}>
                    <SymbolView name={{ ios: 'minus.circle', android: 'remove_circle_outline', web: 'remove_circle_outline' }}
                      size={20} tintColor={theme.danger} accessible={false} />
                  </Pressable>
                ) : null}
              </View>
            ))}
            {removedCalendars.length > 0 ? (
              <>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: showRemoved }}
                  onPress={() => setShowRemoved((expanded) => !expanded)} style={styles.row}>
                  <Text style={[styles.label, { color: theme.textSecondary }]}>サイドバーから外したカレンダー</Text>
                  <SymbolView name={showRemoved
                    ? { ios: 'chevron.up', android: 'expand_less', web: 'expand_less' }
                    : { ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }}
                    size={16} tintColor={theme.textSecondary} accessible={false} />
                </Pressable>
                {showRemoved ? removedCalendars.map((calendar) => (
                  <Pressable key={calendar.id} accessibilityRole="button"
                    accessibilityLabel={`${calendar.name}をサイドバーに戻す`}
                    accessibilityHint={calendar.sourceLabel} disabled={calendar.isBusy}
                    onPress={calendar.restore} style={styles.row}>
                    <View style={styles.calendarName}>
                      <Text style={[styles.additionalName, { color: theme.text }]} numberOfLines={1}>{calendar.name}</Text>
                      <Text style={[styles.source, { color: theme.textSecondary }]} numberOfLines={1}>{calendar.sourceLabel}</Text>
                    </View>
                    <Text style={[styles.source, { color: theme.calendarAccentText }]}>戻す</Text>
                  </Pressable>
                )) : null}
              </>
            ) : null}
            {onCreateCalendar ? (
              <>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: addStep !== null }}
                  disabled={isAddingCalendar}
                  onPress={() => setAddStep(addStep === null ? 'choices' : null)}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} size={20}
                    tintColor={theme.calendarAccentText} accessible={false} style={styles.icon} />
                  <Text style={[styles.label, { color: theme.calendarAccentText }]}>カレンダーを追加</Text>
                </Pressable>
                {addStep === 'choices' ? (
                  <View style={styles.addForm}>
                    <Pressable accessibilityRole="button" style={styles.addAction} onPress={() => setAddStep('local')}>
                      <Text style={[styles.additionalName, { color: theme.text }]}>ローカルカレンダー</Text>
                    </Pressable>
                    {onOpenExternalSettings ? (
                      <Pressable accessibilityRole="button" style={styles.addAction} onPress={() => close(onOpenExternalSettings)}>
                        <Text style={[styles.additionalName, { color: theme.text }]}>外部カレンダーを連携</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
                {addStep === 'local' ? (
                  <View style={styles.addForm}>
                    <TextInput accessibilityLabel="カレンダー名" placeholder="カレンダー名"
                      placeholderTextColor={theme.textSecondary} value={name} onChangeText={setName}
                      maxLength={80} editable={!isAddingCalendar}
                      style={[styles.nameInput, { color: theme.text, borderColor: theme.calendarBorder }]} />
                    <Pressable accessibilityRole="button" disabled={!canSave}
                      accessibilityState={{ disabled: !canSave, busy: isAddingCalendar }} style={styles.addAction}
                      onPress={() => {
                        if (!canSave) return;
                        void onCreateCalendar(name.trim()).then((created) => {
                          if (!created) return;
                          setName('');
                          setAddStep(null);
                        });
                      }}>
                      <Text style={[styles.additionalName, { color: canSave ? theme.calendarAccentText : theme.textDisabled }]}>
                        作成
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </>
            ) : null}
            {appearance?.error ? (
              <Text accessibilityRole="alert" style={[styles.error, { color: theme.danger }]}>
                {appearance.error}
              </Text>
            ) : null}
            {calendarVisibilityError === null ? null : (
              <Text accessibilityRole="alert" style={[styles.error, { color: theme.calendarHoliday }]}>
                {calendarVisibilityError}
              </Text>
            )}
            {onRetryExternalCalendars ? (
              <Pressable accessibilityRole="button" onPress={onRetryExternalCalendars} style={styles.row}>
                <Text style={[styles.label, { color: theme.calendarAccentText }]}>外部カレンダーを再読み込み</Text>
              </Pressable>
            ) : null}
            <View style={[styles.divider, { backgroundColor: theme.calendarBorder }]} />
            <Pressable accessibilityRole="button" accessibilityLabel="設定を開く"
              disabled={isBusy} onPress={() => close(onOpenSettings)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <SymbolView name={{ ios: 'gearshape', android: 'settings', web: 'settings' }} size={20}
                tintColor={theme.textSecondary} accessible={false} style={styles.icon} />
              <Text style={[styles.label, { color: theme.text }]}>設定</Text>
            </Pressable>
          </ScrollView>
          {appearance && colorPickerOpen ? (
            <SingleSelectSheet visible={visible} title="カレンダーの色" value={appearance.colorId}
              options={CALENDAR_COLOR_PRESETS.map((item) => ({
                value: item.id,
                label: item.label,
                accessory: <View style={[styles.colorDot, { backgroundColor: item[colorScheme].accent }]} />,
              }))}
              onSelect={(value) => { void appearance.setColor(value); }}
              onClose={() => setColorPickerOpen(false)} />
          ) : null}
          {colorTarget ? (
            <SingleSelectSheet visible={visible} title={`${colorTarget.name}の色`} value={colorTarget.colorId}
              options={EVENT_COLOR_PALETTE.map((item) => ({
                value: item.id,
                label: item.label,
                accessory: <View style={[styles.colorDot, { backgroundColor: item[colorScheme] }]} />,
              }))}
              onSelect={colorTarget.setColor} onClose={() => setColorTargetId(null)} />
          ) : null}
        </AnimatedSafeAreaView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  panel: {
    width: '80%',
    maxWidth: 360,
    height: '100%',
    paddingTop: Spacing.twelve,
    paddingBottom: Spacing.four,
  },
  appName: { fontSize: Typography.title, fontWeight: '600', paddingHorizontal: Spacing.four, paddingBottom: Spacing.four },
  sectionLabel: { fontSize: Typography.caption, paddingHorizontal: Spacing.four, paddingVertical: Spacing.two },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', marginHorizontal: Spacing.twelve,
    paddingHorizontal: Spacing.two },
  icon: { marginHorizontal: Spacing.two },
  label: { flex: 1, fontSize: Typography.row },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: Spacing.two },
  calendarRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.four },
  colorDot: { width: 16, height: 16, borderRadius: Radii.full },
  staticColorDot: { marginRight: Spacing.three },
  colorButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -Spacing.twelve },
  additionalName: { fontSize: Typography.row },
  removeButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginRight: -Spacing.two },
  source: { fontSize: Typography.caption },
  addForm: { paddingHorizontal: Spacing.three },
  addAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.two },
  nameInput: { minHeight: 44, fontSize: Typography.row, borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radii.small, paddingHorizontal: Spacing.two },
  calendarName: { flex: 1, fontSize: Typography.row, marginRight: Spacing.two },
  error: { fontSize: Typography.caption, lineHeight: 16, paddingHorizontal: Spacing.four, paddingBottom: Spacing.two },
  pressed: { opacity: 0.64 },
});
