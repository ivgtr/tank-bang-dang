# 自機の塗装

ガレージの「塗装」で選び、3Dモデルを斜め後ろから確認します。「標準」の下に既存の単色4種、「ANIME」の下に装飾塗装3種を表示します。林地迷彩は単独で選べます。枠を切り替えても、各枠で最後に選んだ色やスタイルはガレージ内で保持します。

- **林地迷彩**。低彩度の緑・土色・炭色で、大きな不規則形を組みます。走行中に小さな柄がちらつかないよう、砲塔と車体の面が遠目でも読める縮尺にしています。
- **アキバメイド**。紺・生成り・水色の車体と、左右のフェンダーに沿う全身イラストです。車体基準の左側にはシーツに片腕を預けて目を開けた姿、反対側には目を閉じて手を重ねた姿を置きました。衣装・顔の位置・全長をそろえています。
- **地雷系・ロゼ**。炭黒・ストロベリーピンクの塗り分けに、砲塔の左後方に薄い面取りプレートを取り付け、肖像を載せました。プレートは車種ごとに高さと横位置を変えています。
- **整備班・アカネ**。架空の整備班をイメージした暗い赤、生成り、コーラルの塗り分けです。オリジナルキャラクターのイラストは砲塔の上面に貼り、履帯、ライト、装備の材質から見分けられるようにしています。

迷彩の面構成は『Modern Warfare III』の Woodland 系統、キャラクターを焦点にした塗装は『Black Ops 6』の「Helm」の考え方を参照しました。 [CoDの迷彩ガイド](https://www.callofduty.com/blog/2023/11/call-of-duty-modern-warfare-III-launch-comms-challenges-weapon-camos) · [Black Ops 6のシーズン1紹介](https://www.callofduty.com/blog/blackops6/season-01)

## メイドの左右一組

縦長に体を収め、頭側の余白を詰めすぎず、両面で同じキャラクターを保つという考え方を採用しました。フェンダーでは上端を砲身側とし、縁から余白を取って左右の頭の位置をそろえます。両面の違いはポーズと表情で出します。 [抱き枕カバー イラスト ガイドライン](https://github.com/veigr/Dakimakura-Illust-Guidelines#21-上部余白は広すぎてはいけない)

一般向け商品の比較では、タイトーの約85cmのロングクッションと、サンリオの表裏でデザインが異なるロングクッションを確認しました。本作では同じキャラクターの絵を細長い二面に配置するところに応用しています。 [タイトーの作例](https://www.taito.co.jp/taito-prize/0451509700) · [サンリオの両面デザイン例](https://www.sanrio.co.jp/news/goods/mx-eikoh-shirotan-20240516/)

採用素材は左右とも244×768pxのPNGです。生成りの枕と、肩や脚に沿ってしわが寄るシーツを左右に描き込み、目を開けた面は淡い水色、目を閉じた面は青紫で区別しています。絵の縦横比を保ったままフェンダーに収め、生成り色の細い縁で布地の輪郭を出しています。ガレージでは後方上から両面を見られます。

開眼面は半横向きで、下側の前腕をシーツに、上側の手を薄い掛け布団の縁に預けています。手足の高さをずらし、肩・肘・膝の周りに布の影をまとめています。顔の位置と人物の縮尺は最初の絵に合わせました。カーテン魂の『ゆるキャン△』では、志摩リンの作例の膝と足先のずれ、犬山あおいの作例の体の傾きと布の大きな明暗を参照しています。 [志摩リンのカバー](https://www.curtain-damashii.com/item/longpillow_yurucamp4/) · [犬山あおいのカバー](https://www.curtain-damashii.com/item/longpillow_yurucamp6/)

## 素材

塗り分けの画像は幾何パターンから作成しました。キャラクターのイラストは built-in ImageGen で生成し、車体に合わせた大きさのPNGに縮小しました。下記は採用素材と原案の生成プロンプトです。

~~~text
Create one ORIGINAL 2D anime-style vinyl decal character illustration asset for the turret of an original low-poly tank arcade game. Transparent background, clean alpha edges, isolated graphic centered with generous clear margin on all four sides. A fictional adult woman range mechanic shown from the shoulders up, front-facing with a slightly turned head, short deep plum hair with two windblown locks, chunky cream and plum radio headset, folded pilot jacket collar, confident friendly smile. Shape reads very clearly as a tiny sticker in a 3D game. Bold ink outline, strong cel shading, retro motorsport pit-crew illustration, cream highlights, dusty coral jacket, wine-plum shadows. Palette matches warm ivory #f4e7d0, dusty vermilion #ca5260, black plum #302331. Graphic silhouette with compact shoulder crop, cohesive decoration with one understated small coral five-point spark near each side of the head if needed. Crisp flat graphic. No weapons, lettering, numbers, border rectangle, logos, watermark, use of real people or existing characters. Square image.
~~~

### アキバメイドの原案

~~~text
Create an original transparent-background FULL BODY character decal for printing along the long armor deck of a low-poly arcade tank. Portrait orientation, entire figure visible head to shoes with modest clear margins. One adult Akihabara cafe maid, expressive cheerful classic moe anime designed as an arcade-game vinyl decal. Both feet together and one knee slightly bent, one hand holding up a silver serving cloche at waist height, other hand small wave near shoulder, friendly bright smile. Classic black / deep indigo knee-length Victorian maid dress, high white ruffle collar, white side pleated apron, black tights, white apron bow, dark espresso bob with simple teardrop bangs, cyan ribbons and tiny stars. Strong bold lineart, limited clean flat colors, 2000s arcade anime graphic, cream and ice blue and deep black-indigo. Distinct silhouette readable at small size, with head and eyes still generously sized. Isolated on fully transparent alpha, no background illustration, no cast shadow, no lettering, no logo, no weapons, no bounding box. No known characters.
~~~

### 地雷系・ロゼ

~~~text
Design an ORIGINAL 2D illustration for a transparent vinyl side decal on a stylized low-poly arcade tank. A single adult woman in Japanese jirai-kei moe fashion, chest-up portrait in a horizontally compact diamond-shaped composition whose silhouette stays fully inside the canvas with room on all sides. She has jet black twin ponytails with pointed jagged ribbon bows, dark pink eye accents, shy mischievous half-smile, one hand lightly pinching a dangling pink ribbon, covered black high-neck blouse with deep rose lace cuffs and cream piping, tiny pink broken-heart hairclip. A few hard-edged dusty-pink shard shapes right by her shoulders. Bold dark graphite outlines, flat cel-shading, high clarity at tiny size, limited palette of black carbon, warm pale cream, bright strawberry pink and deep magenta. The image is dense and graphic like original Japanese game pin art. One single character only, no existing characters, no text, no logos, no weapon or physical mine, no background panel or opaque rectangle. Portrait faces out toward the viewer, with body at a slight angle. Fully transparent background, clean alpha.
~~~

### アキバメイド・左面の下絵

~~~text
Edit the reference into a NEW full-length illustration of the SAME adult Akihabara cafe maid. The reference is for exact character design and cel-shading only: retain her espresso bob, icy blue eyes, white ruffled headpiece, star hairclips, aqua ribbons and black-indigo classic maid dress with ivory apron, opaque black tights and blue-bow shoes. Uses the long composition of a Japanese body-pillow cover as a layout reference: direct overhead view of a fully dressed character relaxing on her back, depicted simply as a flat full-length graphic. New pose: bright welcoming smile with open eyes; one hand beside her cheek in a small greeting with elbow tucked against her waist, the other hand rests over the apron, ankles close and slightly crossed. Keep shoulders, skirt, elbows, hands and both shoes inside ONE extremely slender centered vertical column occupying only the middle 40% of the canvas width; make the figure reach from 4% to 96% of canvas height. Natural narrow silhouette, no foreshortening or stretching, face reads crisply. This will be printed lengthwise on a narrow raised vehicle fender. Transparent blank space on both sides, no background, pillow, prop, lettering, panel, cast shadow, border, watermark or extra person. Retro arcade anime ink and flat cel shading. Show her headpiece through toes completely.
~~~

### アキバメイド・右面の下絵

~~~text
Edit this full-body transparent decal into the matching second pose of the SAME adult maid for the other side of a vehicle. Match the original very tall and narrow canvas and the original occupied width of the figure exactly, the same scale and framing with same frill-to-shoe extent. Keep all the outside contours of the outfit from shoulders down, the same skirt width, the same crossed ankles, the same white ruffled headpiece, cyan bows, hair, star clips and dress. Specific changes only: eyes gently closed, resting small smile instead of open mouth, and both hands loosely folded over the front apron with elbows tucked and left arm lowered within the original silhouette. Draw like the same arcade anime portrait seen straight down, in the same crisp cel shading and colors. Entire head through shoes, transparent background, no shadow, no glow, no pillow, no prop, no added marks or text. Absolutely maintain the original figure width and narrow portrait proportions, as these two figures must fit identical long narrow fenders and appear the same height.
~~~

### アキバメイド・左面の寝具仕上げ

~~~text
Edit the FIRST image of the same original fully dressed adult maid, preserving her existing unmistakeable sideways sleeping silhouette, recognizable adult anime face and soft open blue eyes, espresso bob, bows and star clips, pillow, outfit, rendered scale and 244:768 vertical frame. The second is the matching sleeping face only for consistent design. The scene is a quiet top-down bed illustration, an all-ages Japanese cushion cover aesthetic. Remain fully reclined ON HER SIDE with the shoulders nearly stacked and deeply sunk into the bed exactly like reference 1. Her far shoulder mostly hidden by the near shoulder, hips also sideways, body and shoulders visually in side profile underneath the face. Preserve the head position, scarf bow, dark covered maid dress with ivory apron, black opaque tights. Change the arm choreography completely: remove the long separate bolster at her chest, replace that area with a continuation of pale ice-aqua sheet. Make it clearly readable that the elbow nearest the bed is placed firmly on the sheet in front of her ribs, its forearm lies sideways on the sheet in the art plane, and its relaxed hand lies on the sheet just in front of her chest BELOW her shoulder, inside the frame; the visible palm-side or back side and thumb must be consistent with its arm. Her other arm comes forward from the near shoulder, bends softly, and rests on a small loose turn of quilt edge at the waist, with its hand visibly supported by the broad quilt fold, no gesture near head, no reaching outward or toward camera. Both hands relaxed softly, not pinching tightly, anatomically plausible. This is a flat folded corner of a thin white/light aqua quilt, occupying only the sheet beside her and slightly overlapping the side of her apron at waist, NOT a pillow in arms. Put one knee a little forward and the other slightly extended, feet narrowed but separately visible and uncrossed. Keep the full extent and face size of the original, both shoes visible, waist/mid-thigh silhouette inside the frame. For bedding, big soft white and pale aqua shapes with restrained blue shadows gathered right at the cheek, elbow, waist and knee. Plenty of nearly flat color between grouped folds; not a busy decorative pattern. Clean bold anime artwork, the illustration itself to all four edges, no lettering, no panels, no other characters.
~~~

### アキバメイド・右面の寝具仕上げ

~~~text
Edit the supplied original adult anime cafe maid artwork into a finished, all-ages dakimakura-cover-style ILLUSTRATION printed flat on a very long and narrow game-vehicle strip. Preserve exactly her distinctive espresso bob, double star clips, cream frilled headpiece, turquoise ribbons, navy maid uniform, full opaque tights, dark shoes, and her specific hand pose and expression. Show her reclining naturally on her back from a perfectly perpendicular overhead view with head resting visibly on a plump off-white pillow. Make the contact believable with slight cotton compression around the head, cloth folds beside her shoulders and skirt, soft cel-shaded fabric shadow, and a small folded sheet edge across the BOTTOM area entirely beyond the soles. Both shoes and headpiece must be fully visible. The background must be an opaque illustration of light blue-gray cotton sheets to every edge, no cutout, with broad, legible gentle folds (not photorealism) and slender cool piping on the pillow. This is the printed graphic itself, no product mockup, no outside surface, no bed frame, no visible text, logo or lettering. Match the anime inking and stylized cel shading from the reference. Canvas width to height around 1:3.15, very tall and narrow. Keep important details inside a safe area 6% left and right, 6% top and bottom. Keep the same character size and pillow scale across the pair, head in the top 18%, soles above the bottom 7%. Fill the whole canvas with bedding and show the FULL adult figure with natural proportions. For this side preserve her closed eyes and hands loosely folded over her apron. Quiet blue-lavender bedding, off-white pillow and a soft blue binding at the foot; maintain the same brightness and graphic contrast as the other side.
~~~
