# 効果音の試作

戦闘の音は、Lumina-SFXで書き出したモノラルWAVをWeb Audioで再生しています。敵の発射音と着弾音はカメラに対する向きと距離で変化します。履帯音は走行・旋回に合わせて変化します。射撃予告は構えの開始と発射の約0.16秒前に鳴ります。突撃型の連射では2・3発目にも直前の音と砲口光が出ます。相殺は薬莢の打音に、鋼の高い響きを少し遅らせて重ねます。

予告音は敵の方向に寄せて再生します。敵の砲口が画面外や遮蔽物の裏にあるときは、照準の外側に方向が出ます。発射間際とマインの起爆予告では、履帯・遠くの砲撃・着弾の音量を一瞬下げます。マインの起爆予告は設置位置から鳴り、壁が壊れた場合は爆発に続いて開口部から瓦礫音が鳴ります。

装填完了時に、砲尾が閉じる低い打音とロックが掛かる金属音が一度鳴ります。自車をかすめた速い弾には風切り音が付きます。自車へのダメージには車内の低い衝撃を使い、残りHPが1になったときだけ短い異常音を重ねます。

同じ訓練を聴き比べる場合は、`/?practice=bank-window&seed=37&bank=on&hp=4` で出撃します。直射と相殺は `/?practice=intercept`、突撃型の連射は `/?practice=intercept-burst` で確認できます。URL末尾に `audio=classic` を追加すると、構えの開始時に鳴る従来の予告音になります。

## メニューの操作音

選択移動はフェルトを添えた短いクリック、装備交換は3Dプレビューの切り替えに合わせた金属音、確定はスイッチの節度音、戻る操作は留め具の外れる音です。移動音は140ミリ秒間隔で間引きます。ポインターの通過では鳴らさず、操作再開の音は戦車の入力が戻ったときに鳴らします。

メニュー音は [Lumina-SFXのメニュー向けレシピ](https://github.com/LuminaBench/lumina-sfx/blob/6857ab0cf3a7ba92c51291639f416d26b1d3519f/references/menu-design.md) を加工しています。録音は [Normal click](https://freesound.org/people/Breviceps/sounds/448086/)、[SWITCH BUTTON PRESSING](https://freesound.org/people/EricsSoundschmiede/sounds/457411/)、[Light Switch ON / OFF](https://freesound.org/people/FillSoko/sounds/257958/) で、いずれも CC0 1.0 です。

## 素材と書き出し

[Lumina-SFX](https://github.com/LuminaBench/lumina-sfx/tree/6857ab0cf3a7ba92c51291639f416d26b1d3519f) の Remixer を使用しました。[音源ライセンス](https://github.com/LuminaBench/lumina-sfx/blob/6857ab0cf3a7ba92c51291639f416d26b1d3519f/LICENSE) はゲームへの収録を認めています。使用した録音の出典は同リポジトリの [録音一覧](https://github.com/LuminaBench/lumina-sfx/blob/6857ab0cf3a7ba92c51291639f416d26b1d3519f/sources/recordings.json) にあり、選んだレシピの録音はいずれもCC0です。

ゲームリポジトリの絶対パスを `game_dir` に設定し、Lumina-SFXのチェックアウトで次を実行します。最後にゲーム側の `public/audio` へ24 kHz・16 bit PCMで変換します。ゲームの実行時にはLumina-SFXのインストールは不要です。

```sh
render_dir="$(mktemp -d)"
node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/remix.mjs armored-arcade-cannon-low-report-and-hull-ring --id cannon --format wav --dest "$render_dir" --size 0.63 --punch 0.60 --wetness 0.12 --space outdoor_open
node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/remix.mjs armored-arcade-cannon-low-report-and-hull-ring --id distant-cannon --format wav --dest "$render_dir" --distance 0.33 --size 0.58 --wetness 0.21 --space outdoor_open --fit-seconds 0.85
node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/remix.mjs arcade-ricochet-on-hanging-steel-panel --id ricochet --format wav --dest "$render_dir" --pitchShift 2 --speed 1.5 --wetness 0.14 --space outdoor_open
node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/remix.mjs steel-tunnel-liner-hard-impact-and-scatter --id hull-impact --format wav --dest "$render_dir" --size 0.63 --speed 1.75 --wetness 0 --space dry
node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/remix.mjs small-tank-like-arcade-hull-rupture --id blast --format wav --dest "$render_dir" --size 0.66 --fit-seconds 0.88 --wetness 0.14 --space outdoor_open
node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/remix.mjs dirt-mound-eruption --id earth-impact --format wav --dest "$render_dir" --size 0.45 --speed 1.75 --wetness 0 --space dry
node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/remix.mjs armored-crawler-gravel-creep-loop --id tracks --format wav --dest "$render_dir" --params '{"intensity":0.55}' --space dry --wetness 0
node scripts/remix.mjs settings-focus-felt-tick --id menu-focus --params '{"pressure":0.31}' --speed 1.17 --space dry --wetness 0 --isolated --format wav --dest "$render_dir"
node scripts/remix.mjs inventory-magnet-seat --id menu-equip --params '{"pressure":0.54}' --speed 1.75 --space dry --wetness 0 --isolated --format wav --dest "$render_dir"
node scripts/remix.mjs settings-back-suede-release --id menu-back --params '{"pressure":0.36}' --speed 1.32 --space dry --wetness 0 --isolated --format wav --dest "$render_dir"
node scripts/remix.mjs settings-tab-walnut-detent --id menu-confirm --params '{"pressure":0.50}' --speed 1.42 --space dry --wetness 0 --isolated --format wav --dest "$render_dir"
for spec in "$game_dir"/docs/audio-design/*.json; do
  node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/remix.mjs --spec "$spec" --format wav --extremes --dest "$render_dir"
done
```

macOSでは、上の各WAVを `afconvert -f WAVE -d LEI16@24000 -r 127 入力.wav 出力.wav` で変換できます。
