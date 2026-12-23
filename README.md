# VRM Actor

[![a11v lab](https://a11v.dev/badge.svg)](https://a11v.dev/vrm-actor)

VRM Actor は、Web カメラとマイクを使って VRM アバターを動かす Windows 版 OBS Studio の入力ソースです。顔の向き、まばたき、表情をカメラから読み取り、マイクの音量に合わせて口を動かします。

カメラ映像とマイク音声を PC 内で処理し、透過背景のアバターだけを出力します。VRM Actor はカメラ映像、マイク音声、顔の推定結果、設定を外部サービスに送信しません。API キーも不要です。描画ページのコンテンツセキュリティポリシーで、MediaPipe による Google への利用統計の送信を遮断します。

共有フォルダーのモデルを選ぶと、Windows が指定先のファイルサーバーへ接続し、ファイルのパスを指定してモデルを読み取ります。ローカルに保存したモデルを使うと、この接続は発生しません。

![VRM Actor の動作例](.soko-kun/image.gif)

[配信プラグイン倉庫くん](https://soko-kun.a11v.dev/plugins/allegromoltov/vrm-actor) にも掲載しています。

## 動作環境

- Windows x64、OBS Studio 33.0.3 で動作確認済み
- OBS 標準のブラウザソース、映像キャプチャデバイス、音声入力キャプチャ
- テクスチャを内蔵した VRM 0.x モデル。モデルは各自で用意してください。

## インストール

1. OBS Studio を終了し、[GitHub Releases](https://github.com/AllegroMoltoV/vrm-actor/releases/latest) から Windows x64 用の ZIP をダウンロードします。
2. ZIP を展開し、中の `vrm-actor` フォルダーを `C:\ProgramData\obs-studio\plugins` に配置します。ポータブル版では OBS 本体の `plugins` フォルダーに配置します。
3. `plugins\vrm-actor\vrm-actor.dll` と `plugins\vrm-actor\data` が並んでいることを確認し、OBS を起動します。

削除するときは OBS を終了し、配置した `vrm-actor` フォルダーだけを削除します。

## 使い方

1. OBS の「ソース」で「＋」を押し、「VRM Actor」を選択します。
2. VRM ファイルとカメラを選択します。カメラの初期値は「オフ」です。
3. 普段の姿勢で画面を見ながら「今の向きを正面にする」を押します。顔を検出できないときは直前の基準を維持します。正面の設定は再起動で解除されます。
4. マイクを選択します。「既定」では Windows の通常の既定入力を使います。口を動かさない場合は「オフ」を選択します。
5. 「通常時の表情」を選びます。初期値の Neutral ではモデルの通常表情を使い、Default では表情の変形を加えません。
6. 「立ち姿」を選びます。ソースごとに設定でき、切り替えた後も顔の正面を合わせ直す必要はありません。

| 立ち姿 | ポーズ |
| --- | --- |
| Default | 肘を軽く曲げて腕を下ろす |
| Elegant | 体の前で両手をそろえる |
| Confident | 片手を腰に添える |
| Bold | 両手を腰に添える |
| Cute | 手を後ろに回して少し前傾する |
| Focused | 机に両手を置く |
| Playful | ゲームコントローラーを両手で握る |

v0.1.6 以前のシーンを開くと、立ち姿に Default を適用します。以前より肘を曲げ、腕を体に近づけた姿勢です。机やコントローラーは表示しません。モデルの体格や衣装によって手の位置や重なり方が変わります。

VRM Actor の入力は追跡専用です。配信に声を載せるには OBS 側で音声を設定してください。ほかのソースやアプリがカメラを使用中の場合、映像を取得できないことがあります。

## 制約

- 表情の見え方はモデルの定義によって変わります。笑顔の判定中はまばたきの追加を抑えます。
- 共有フォルダーのモデルを読み込むと、Windows の一時フォルダーにコピーを作成します。ソースの破棄時に削除しますが、OBS の強制終了時に残る場合があります。

## ビルドと検証

Visual Studio 2022 の C++ 開発環境、CMake 3.28 以降、Node.js 24 を使用します。依存関係の取得、ビルド、検証の手順は [Windows CI](.github/workflows/windows.yml) にあります。CI で使う VRM はテスト用に生成します。

## ライセンスと素材

VRM Actor のコードは [GPL-2.0-or-later](LICENSE) で公開しています。有料機能や有料サービスへの登録はありません。

| 項目 | 提供元 | ライセンス・用途 |
| --- | --- | --- |
| プラグインのビルド設定 | [OBS Project](https://github.com/obsproject/obs-plugintemplate) | GPL-2.0-or-later |
| Three.js | [three.js](https://github.com/mrdoob/three.js) | MIT |
| three-vrm | [pixiv](https://github.com/pixiv/three-vrm) | MIT |
| MediaPipe Tasks Vision | [Google](https://github.com/google-ai-edge/mediapipe) | Apache-2.0。ビルド時に LICENSE と NOTICE を収録 |
| Face Landmarker | [Google のモデル配布元](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) | [Apache-2.0](https://github.com/google-ai-edge/mediapipe/issues/6355#issuecomment-5997480830)。ビルド時に float16 版 v1 を取得し、SHA-256 を検証して同梱 |
| 立ち姿 | VRM Actor プロジェクト | GPL-2.0-or-later。関節の角度を独自に設定し、外部のポーズ素材やモーションデータを使っていません。 |
| ロゴと動作例 | VRM Actor プロジェクト | 掲載用画像。プラグインには同梱しません。 |

---

<img src="https://raw.githubusercontent.com/AllegroMoltoV/a11v-dev/main/site/assets/logo-on-light.svg#gh-light-mode-only" alt="a11v lab" width="120"><img src="https://raw.githubusercontent.com/AllegroMoltoV/a11v-dev/main/site/assets/logo-on-dark.svg#gh-dark-mode-only" alt="a11v lab" width="120">

by [a11v lab](https://a11v.dev/vrm-actor).

a11v lab のロゴは、このリポジトリのライセンスの対象外です。 / The a11v lab logo is not covered by this repository's license.
