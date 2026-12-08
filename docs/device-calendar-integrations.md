# 外部カレンダー連携

「ひろがる」の会員が iPhone・iPad の設定「外部カレンダー」から読み取り専用で利用する。

「外部カレンダー」を開くと、会員資格が未確認または未加入の場合に App Store から購入可能なプランを取得する。プランが取得できなかった場合は、同じ画面から再読み込みできる。

- **Google カレンダー（API）**。アプリ内で Google アカウントを認可し、メインカレンダーを直接読み込む。表示中は約1分ごと、起動・復帰時はすぐに差分を確認する。閉じている間は iOS・iPadOS のバックグラウンド実行機会に取得する。バックグラウンドでの実行間隔は OS が決定する。
- **端末のカレンダー**。Apple の「カレンダー」に届く iCloud の予定や、OS のカレンダー設定で追加した Google 等の予定から、表示するカレンダーを選ぶ。予定の同期時刻は OS に従う。フルアクセス許可を取得し、選択した予定を端末で読み取る。

両方を同時に使える。同じ Google カレンダーを両方で有効にすると2件表示されるため、必要に応じて端末カレンダーの選択を外す。予定の表示元はタイムラインや詳細で確認できる。外部予定は端末内の個人予定のバックアップや通知予約に含まれない。

## 開発・配布設定

- App Store Connect で「ひろがる」の自動更新サブスクリプションまたは買い切り商品を用意し、商品 ID をビルド時の `EXPO_PUBLIC_HIROGARU_PRODUCT_IDS` にカンマ区切りで指定する。購入と復元は Apple の StoreKit 2 を使う。
- Google Cloud で Calendar API を有効にし、アプリの bundle ID と一致する **iOS** OAuth クライアントを作って、クライアント ID を `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` に設定する。開発時は同意画面にテストユーザーを登録する。新規配布前に OAuth スコープの検証要否を確認する。アプリ側に Google のクライアントシークレットを置く必要はない。
- 開発時は Expo の development build を使う。Google の iOS 用 OAuth クライアント ID から生成したリダイレクト URL スキーム、カレンダー権限、バックグラウンドモードを反映するため、ネイティブビルドが必要。
- Google 用の予定・差分カーソル・接続情報は端末の SQLite に保存し、認可情報は Google の SDK が管理する。共有用バックアップから外部カレンダーの予定と選択状態を除外する。

### 会員資格をエミュレートしたpreview

ローカルビルドでは、`.env.local` に同じキーがあるとファイルの値が優先される。`EXPO_PUBLIC_ENABLE_HIROGARU_EMULATION` を設定済みの場合は、その値を `true` に変更するか、その行を削除してから次のコマンドを実行する。

```bash
EXPO_PUBLIC_ENABLE_HIROGARU_EMULATION=true ./scripts/build-local.sh preview ios
```

iOS・iPadOSの開発またはpreviewビルドでは、このフラグで「ひろがる」会員として外部カレンダーを確認できる。購入・復元はテスト用の資格では行わず、有効時は画面上端の前面に赤い「開発フラグ有効」バッジを表示する。画面を移動したりシートを開いたりしても表示し続け、提出前に開発フラグの有効化に気づけるようにする。Google API経由の確認には、Google OAuthの設定とユーザーの認可が引き続き必要。

フラグは初期状態では無効。本番ビルドではStoreKitの資格判定を使用する。商品表示・無料体験・購入・復元の確認には、エミュレーションを無効にしたSandbox用ビルドを使う。

## 実機での検証

- 開発フラグ有効時、カレンダー・設定・予定編集シートの上端で赤いバッジを確認でき、下の画面を通常どおり操作できること。
- 購入、復元、資格失効。資格がない端末で外部カレンダーの照会が始まらないこと。
- Google API の認可、追加・変更・削除、端末の復帰、実機でのバックグラウンドタスク起動、解除。
- iCloud と OS に追加した Google カレンダーの選択と解除、iPhone・iPad両方の表示、両経路の同時表示、OSで権限を取り消した時の表示。
- 初回のカレンダー権限付与の直後に一覧が出ること。外部予定の詳細を直接開いた場合に、読み込み中と読み込み失敗を表示し、再読み込みで復帰できること。
- タイムゾーン、日跨ぎ、複数日終日、繰り返し予定の変更・削除。

[StoreKit](https://developer.apple.com/documentation/storekit/in-app-purchase) · [Google の iOS 向け OAuth](https://developers.google.com/identity/sign-in/ios/api-access) · [Expo SDK 58 のバックグラウンド実行](https://docs.expo.dev/versions/v58.0.0/sdk/background-task/) · [EventKit のアクセス権限](https://developer.apple.com/documentation/eventkit/accessing-the-event-store)
