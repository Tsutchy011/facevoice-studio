# FaceVoice Studio

声と口の形を見ながら、発声を練習するためのウェブアプリです。

https://tsutchy011.github.io/facevoice-studio/

- カメラとマイクの処理は、すべてブラウザの中で行います。録音や映像をインターネットに送ることはありません。
- 練習の記録は、使っているブラウザの中にだけ保存されます。

© 2026 Shinya Tsuji (Arai Lab, Sophia University)

練習の内容と、姿勢・呼吸の説明の一部は、上智大学 荒井研究室の話し方レッスン（講師：アナウンサーの鹿島田千帆さん）をもとにしています。

## 使っているもの

- [MediaPipe](https://github.com/google-ai-edge/mediapipe)（顔の推定。Apache License 2.0）: jsDelivr から読み込みます
- [kuromoji.js](https://github.com/takuyaa/kuromoji.js)（漢字の読み。Apache License 2.0）: プログラムは jsDelivr から、辞書は `assets/dict/` にあります（[NOTICE](assets/dict/NOTICE.md)）
- [BudouX](https://github.com/google/budoux)（日本語の改行の位置。Apache License 2.0）: Safari・Firefox のときだけ jsDelivr から読み込みます
- [html2canvas](https://github.com/niklasvh/html2canvas)（結果を画像にする。MIT License）: 「画像で保存」を押したときだけ jsDelivr から読み込みます。画像は端末の中で作り、どこにも送りません
- [ITA コーパス](https://github.com/mmorise/ita-corpus)（読む文章の一部。パブリックドメイン）
