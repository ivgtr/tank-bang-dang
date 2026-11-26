# ステージデータと出撃設定

## 見本を編集して出撃する

1. タイトルの「自作面テスト」で「見本を読む」を押し、出撃します。
2. タイトルへ戻り、「見本を保存」でJSONを手元に保存します。[JSONの見本](../public/stages/workshop.json)
3. `walls` の `east-plate.x` を `7` から `8` へ、`deployments` の `watch` の `spawn.x` を `-3` から `-4` へ変更して保存します。
4. 「ステージJSON」で編集済みのファイルを選び、再出撃します。保存した値で始まり、リトライでも同じ壁と敵に戻ります。

JSONの読み込み時に、たとえば `workshop.navigation.links[0].to / 移動地点 missing がありません` と表示されたら、`to` を `navigation.points` にあるIDに直します。敵を鋼板の中に置くと `出撃位置 watch が壁または境界と重なる` と表示されます。

## JSONの構成

| 項目 | 内容 |
| --- | --- |
| `version`、`id` | 現行版は `1`。ステージIDは本編の面番号から独立します。 |
| `name`、`instruction`、`width`、`depth` | 面名、試遊中の案内と盤面の全幅・全奥行きです。座標原点は盤面中央です。 |
| `walls`、`floorAreas`、`markings` | 壁・舗装区画・床の線です。壁材は `reflective` と `breakable`。破壊壁の外見は `form` の `barrier` または `shutter` で変更できます。床材は `concrete` と `service` です。 |
| `player` | `x`、`z`、`heading`。角度の単位はラジアンです。 |
| `navigation` | `points` はIDと座標、`links` は両端のIDと任意の中継座標 `via` です。 |
| `rosters` | 編成IDと、各敵のID・機種。機種は `sentry`、`patrol`、`rush`、`marksman`、`ricochet`、`layer`。必要な場合だけ `shotInterval` などを上書きできます。 |
| `deployments` | 配置IDと、敵IDごとの出現座標・向き。移動型は `route.stops` と `route.start` に巡回点のIDを、必要なら `route.tactics.openings` に射点のIDを指定します。 |
| `fixed`、`candidates` | 正規の編成・配置の参照と、抽選を許可する組み合わせのリストです。 |
| `validation` | 任意。重戦車で届く必要がある `destinations`、破壊壁のIDと両側を指定する `breach` を置けます。 `tacticalReview` を有効にすると、出撃地点の遮蔽、前進する余地、全敵を狙える位置を検査し、`lessons` の射線・跳弾と `clearLinks` の通路も照合します。 |

読み込みでは、型・寸法・ID参照、スポーンと壁の衝突、巡回の接続、重戦車の経路を検査します。公式面ではこの後、環状路の連絡や仕切り破壊後の射線など、各面の検査も行います。戦闘中に変わるHP・マイン・弾・AIの記憶・破壊壁の状態は、確定した出撃データから毎戦作ります。

## キャンペーン側の設定

`src/stages/campaign.json` の配列順が進行順です。各行に面番号、設計意図 `decision`、初期巡回に使う `aiSeed`、正規の組み合わせ `fixed`、候補盤面のID `stages`、必要なら `conceptId` を置きます。本編の正規配置は [ステージ定義](../src/stages/authored-arenas.json) にあります。

各軸は `fixed` または `random` を指定できます。下表の3項目は順に `stage`、`roster`、`deployment` です。

| 用途 | 三軸の指定 |
| --- | --- |
| 全固定 | `{ "stage": "fixed", "roster": "fixed", "deployment": "fixed" }` |
| 盤面を固定し、編成・配置を抽選 | `{ "stage": "fixed", "roster": "random", "deployment": "random" }` |
| 候補盤面と編成・配置を抽選 | `{ "stage": "random", "roster": "random", "deployment": "random" }` |

`draw` はランダム単面出撃に使います。`campaignDraw` を指定した面だけ、本編でも抽選します。例えば後半に盤面も抽選する面を追加する場合は、上表の最後の値を `campaignDraw` に設定し、`unlockedOnly: true` と合わせて使います。先にクリアした面が解放するIDは既定で各面の正規盤面です。候補盤面も解放するなら、その面の `unlocks` にIDを列挙します。

抽選は登録済みの組み合わせを、出撃シードから決まる順番で最大4件検査します。通らなければ、その面の `fixed` を再検証して使います。盤面の候補を複数にして編成や配置を固定するときは、対応するIDと内容を候補盤面で揃えます。先に解放された盤面だけを使う設定では、予備配置の盤面も解放済みである必要があります。開発者コンソールの「本編出撃」「単面出撃」で、選択ID、却下理由、予備配置の使用を確認できます。

### 同じ盤面で編成を変える例

17面「反響回廊・左右の鋼板」の正規編成には跳弾型が3台います。左右の2台は中継区画を両側から狙い、東奥にも跳弾型を置き、進入後も反射弾を警戒する編成です。単面出撃の抽選候補では東奥の1台を高速直射型に替え、中央に退いた後に警戒する射線が変わります。両編成は同じ初期配置を使い、ランダム出撃ではシード37で正規編成、42で高速直射型入りを再現できます。
