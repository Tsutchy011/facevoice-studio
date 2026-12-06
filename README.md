# FaceVoice Studio

声と口の形を見ながら、発声を練習するためのウェブアプリです。

https://tsutchy011.github.io/facevoice-studio/

- カメラとマイクの処理は、すべてブラウザの中で行います。録音や映像をインターネットに送ることはありません。
- 練習の記録は、使っているブラウザの中にだけ保存されます。

## 使っているもの

- [MediaPipe](https://github.com/google-ai-edge/mediapipe)（顔の推定。Apache License 2.0）: jsDelivr から読み込みます
- [kuromoji.js](https://github.com/takuyaa/kuromoji.js)（漢字の読み。Apache License 2.0）: プログラムは jsDelivr から、辞書は `assets/dict/` にあります（[NOTICE](assets/dict/NOTICE.md)）
- [BudouX](https://github.com/google/budoux)（日本語の改行の位置。Apache License 2.0）: Safari・Firefox のときだけ jsDelivr から読み込みます
- [ITA コーパス](https://github.com/mmorise/ita-corpus)（読む文章の一部。パブリックドメイン）
