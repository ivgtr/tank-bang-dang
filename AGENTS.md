# 開発時の検証

```sh
npm ci
npm run typecheck
npm test
npm run build
```

画面や操作の変更は `npm run dev` で確認します。変更箇所に応じて次の出撃経路を使います。

- 本編で移動・照準・射撃とポーズからの再開、勝利後の進行、敗北後のリトライを確認します。
- 単面出撃で固定配置と抽選配置を選び、同じシードで再出撃できるか確認します。
- [自作面](docs/stage-data.md#見本を編集して出撃する) の有効なJSONと無効なJSONを読み込み、プレビュー、出撃、診断を確認します。

## マップ制作時の通路と射撃口

- 肩越し視点で走行できそうに見える開口部は、重戦車の当たり判定に対して余裕を取り、接近・曲がり角・退出まで通れるようにします。外周と壁の間、斜めに入る箇所、壁の土台や張り出しも確認します。
- 射撃専用の隙間は、胸壁越しの射撃口や壁のスリットなど、接近前に用途が伝わる形にします。床の車路や誘導線は、車体が通れる開口へつなぎます。
- 新規・改修マップでは、普段の肩越し視点で通路と射撃口を見分けられるか確認します。車路は重戦車で走り、射撃口は車体を止めつつ想定した射線が通ることを確認します。

## UI の設計

- 画面を改修する前に [UI 設計](docs/ui-direction.md) の判断基準を確認します。その場でプレイヤーが判断する対象を主役にし、実物と操作の変化で伝えられる情報は画面に重ねすぎないようにします。通常幅・狭幅とキーボードで確認します。

## 操作感の調整

- `src/config.ts` の `config.camera` で距離 `distance`、高さ `height`、肩越しの横オフセット `shoulderOffset`、縦視野角 `fov`、追従速度 `followSpeed`、マウス感度 `yawSensitivity`・`pitchSensitivity` を調整できます。端での旋回は `edgeTurnWidth` と `edgeTurnSpeed` で調整できます。
- `src/vehicles.ts` の `vehicles` で車両ごとの前進・後退速度、旋回速度、車体・砲塔・砲身の寸法を調整できます。塗装色は `paints` で定義しています。
- 弾の最大反射回数は `config.shell.maxReflections` で調整できます。初期値は1回です。
- 自車と敵に共通する反動量は `config.shell.recoilDistance` で初期値は0.34です。自車の装填時間 `config.shell.reloadTime` は0.9秒で、敵の発射間隔は各ミッションの `shotInterval` で調整します。巡回型の跳弾に使う距離は `pursuit.bankRange`、跳弾の予告時間は `config.enemy.bankWarningTime` です。
- 安定脚の反動倍率、前面装甲の有効角度、マイン、煙幕の性能は `config.equipment` にあります。
