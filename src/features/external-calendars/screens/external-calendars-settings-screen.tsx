import { format } from 'date-fns';
import { Fragment, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Text } from 'react-native';
import { SettingsDivider, SettingsGroup, SettingsListScroll, SettingsRow, SettingsSwitchRow, settingsListStyles } from '@/features/settings/components/settings-list';
import { useTheme } from '@/hooks/use-theme';
import { EXTERNAL_CALENDAR_LABELS } from '../external-calendar-labels';
import type { useExternalCalendars } from '../external-calendars-provider';
import { useMembershipProducts } from '../hooks/use-membership-products';

type SettingsState = ReturnType<typeof useExternalCalendars>;

function GoogleSettings({ state }: Readonly<{ state: SettingsState }>) {
  const { google, googleAvailable, busy, lastGoogleSyncAt } = state;
  const theme = useTheme();
  const canConnect = googleAvailable && state.membership === 'active';
  const confirmDisconnect = () => Alert.alert(
    'Google カレンダーの連携を解除',
    'このアカウントで取得した予定をアプリから削除します。',
    [
      { text: 'キャンセル', style: 'cancel' },
      { text: '解除', style: 'destructive', onPress: () => { void state.disconnectGoogle(); } },
    ],
  );
  return (
    <SettingsGroup title={EXTERNAL_CALENDAR_LABELS.google} footer="Google アカウントのメインカレンダーを読み取り専用で表示します。">
      {!googleAvailable ? <Text style={[settingsListStyles.note, { color: theme.textSecondary }]}>
        このアプリでは現在 Google カレンダーの連携を開始できません。
      </Text> : null}
      {google.kind === 'connected' ? <>
        <Text selectable style={[settingsListStyles.note, { color: theme.textSecondary }]}>
          {google.label}{'\n'}{lastGoogleSyncAt === null ? '同期前' : `最終同期 ${format(new Date(lastGoogleSyncAt), 'yyyy/MM/dd HH:mm')}`}
        </Text>
        {canConnect ? <SettingsRow title="今すぐ同期" showChevron={false} disabled={busy} onPress={() => { void state.syncGoogle(); }} /> : null}
      </> : canConnect ? (
        <SettingsRow title={google.kind === 'reconnect' ? 'Google カレンダーを再連携' : 'Google カレンダーを連携'}
          description={google.kind === 'reconnect' ? '予定を表示するには Google のアクセス許可を更新してください。' : undefined}
          disabled={busy} onPress={() => { void state.connectGoogle(); }} />
      ) : null}
      {google.kind !== 'disconnected' ? <>
        <SettingsDivider />
        <SettingsRow title="連携を解除" showChevron={false} disabled={busy} onPress={confirmDisconnect} />
      </> : null}
    </SettingsGroup>
  );
}

function AppleCalendarSettings({ state }: Readonly<{ state: SettingsState }>) {
  const { applePermission, appleCalendars, appleCalendarIds, busy } = state;
  const theme = useTheme();
  const [settingsError, setSettingsError] = useState(false);
  return (
    <SettingsGroup title={EXTERNAL_CALENDAR_LABELS.apple}>
      {applePermission === 'granted' ? (
        appleCalendars.length === 0 ? <Text style={[settingsListStyles.note, { color: theme.textSecondary }]}>
          この端末で選べるカレンダーはありません。
        </Text> : appleCalendars.map((calendar, index) => (
          <Fragment key={calendar.id}>
            {index > 0 ? <SettingsDivider /> : null}
            <SettingsSwitchRow title={calendar.title} description={calendar.accountName}
              value={appleCalendarIds.includes(calendar.id)} disabled={busy}
              onValueChange={() => { void state.toggleAppleCalendar(calendar.id); }} />
          </Fragment>
        ))
      ) : applePermission === 'undetermined' ? (
        <SettingsRow title="端末のカレンダーへのアクセスを許可"
          description="選んだ予定を表示するには、iOS の「フルアクセス」が必要です。読み取り専用で使います。"
          disabled={busy} onPress={() => { void state.requestApplePermission(); }} />
      ) : applePermission === 'denied' ? (
        <SettingsRow title="設定アプリを開く" description="カレンダーの「フルアクセス」を許可すると、選んだカレンダーの予定を表示できます。"
          disabled={busy} onPress={() => {
            setSettingsError(false);
            void Linking.openSettings().catch(() => setSettingsError(true));
          }} />
      ) : <Text style={[settingsListStyles.note, { color: theme.textSecondary }]}>この端末でカレンダーへのアクセスが制限されています。</Text>}
      {settingsError ? <Text accessibilityRole="alert" style={[settingsListStyles.note, { color: theme.danger }]}>
        設定アプリを開けませんでした。
      </Text> : null}
    </SettingsGroup>
  );
}

function MembershipPlanRows({ busy, purchase }: Pick<SettingsState, 'busy' | 'purchase'>) {
  const theme = useTheme();
  const { result, reload } = useMembershipProducts();
  if (result.status === 'ready' && result.products.length > 0) {
    return result.products.map((product) => (
      <Fragment key={product.id}>
        <SettingsRow title={product.title} value={product.period === null ? product.price : `${product.price} / ${product.period}`}
          showChevron={false} disabled={busy} onPress={() => { void purchase(product.id); }} />
        <SettingsDivider />
      </Fragment>
    ));
  }
  if (result.status === 'loading') {
    return <>
      <Text style={[settingsListStyles.note, { color: theme.textSecondary }]}>プランを読み込み中</Text>
      <SettingsDivider />
    </>;
  }
  const failed = result.status === 'error';
  return <>
    <Text accessibilityRole={failed ? 'alert' : undefined}
      style={[settingsListStyles.note, { color: failed ? theme.danger : theme.textSecondary }]}>
      {failed ? '購入プランを読み込めませんでした。' : '現在利用できるプランがありません。'}
    </Text>
    <SettingsRow title="プランを再読み込み" showChevron={false} disabled={busy} onPress={reload} />
    <SettingsDivider />
  </>;
}

export function ExternalCalendarsSettingsScreen({ state }: Readonly<{ state: SettingsState }>) {
  const theme = useTheme();
  if (!state.enabled) {
    return <SettingsListScroll>
      <Text style={[settingsListStyles.note, { color: theme.textSecondary }]}>外部カレンダー連携は現在利用できません。</Text>
    </SettingsListScroll>;
  }
  const { busy, error, membership, membershipEmulated } = state;
  return (
    <SettingsListScroll testID="external-calendars-settings.scroll">
      {error !== null ? (
        <Text accessibilityRole="alert" style={[settingsListStyles.note, { color: theme.danger }]}>{error}</Text>
      ) : null}
      {busy ? <ActivityIndicator accessibilityLabel="処理中" color={theme.calendarAccent} /> : null}
      <SettingsGroup title="ひろがる" footer={membershipEmulated ? undefined : membership === 'active' ? '会員資格を確認済みです。'
        : membership === 'unknown' ? '会員資格を確認できていません。' : '外部カレンダーを表示するには「ひろがる」への加入が必要です。'}>
        {membershipEmulated ? (
          <Text style={[settingsListStyles.note, { color: theme.textSecondary }]}>開発フラグ有効</Text>
        ) : <>
          {membership !== 'active' ? <MembershipPlanRows busy={busy} purchase={state.purchase} /> : null}
          <SettingsRow title="購入を復元" showChevron={false} disabled={busy} onPress={() => { void state.restore(); }} />
        </>}
      </SettingsGroup>
      {membership === 'active' ? <>
        <GoogleSettings state={state} />
        <AppleCalendarSettings state={state} />
        {state.googleAvailable ? <Text style={[settingsListStyles.note, { color: theme.textSecondary }]}>
          同じ Google カレンダーを両方で選ぶと、同じ予定が2件表示されます。片方の連携を解除するか、端末側でそのカレンダーの表示をオフにできます。
        </Text> : null}
      </> : state.google.kind !== 'disconnected' ? <GoogleSettings state={state} /> : null}
    </SettingsListScroll>
  );
}
