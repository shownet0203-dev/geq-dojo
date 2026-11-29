# GEQ道場

ハウリングを聴き分けて、グラフィックイコライザー（GEQ）のフェーダーで止める練習アプリ。
ログイン不要・完全無料・サーバーなしの静的サイトで、スマホと PC の両方に対応しています。

- 要件定義: [docs/requirements.md](docs/requirements.md)
- 画面設計: [docs/screens.md](docs/screens.md)

## 開発

```
npm install
npm run dev      # http://localhost:5173
npm test         # 採点・EQ 計算などのユニットテスト
npm run build    # dist/ に静的ファイルを出力
```

## 公開

https://shownet0203-dev.github.io/geq-dojo/ （`main` にプッシュすると GitHub Actions で自動デプロイ）

`npm run build` で作られた `dist/` を、GitHub Pages や Cloudflare Pages などの無料の静的ホスティングに置くだけで動きます（`base: './'` のため、サブパスでも動作します）。

## 仕組み

- `src/eq.ts` — 各バンドを RBJ ピーキング EQ（定 Q：31 バンドは Q≈4.32、15 バンドは Q≈2.15）として計算し、ハウリング周波数での合計応答を求める
- ハウリングの強さ = `1 + 応答dB / 判定カット量`。応答が判定カット量（初期値 -6dB）に届くとハウリングが止まる
- `src/audio.ts` — Web Audio でハウリング音（サイン波＋ゆらぎ＋小さな 2 倍音）を生成する。マスター音量の上限、リミッター、フェードインで耳を守る
- `src/scoring.ts` — 誤差評価（ぴったり 100／となり 50／2 つ隣 20）、時間ボーナス、ヒントと余計なカットの減点
- 設定と成績は端末の localStorage にのみ保存する

## MVP の範囲

実装済み：15／31 バンドの切り替え、ハウリングのみの音源、フェーダーでの回答、誤差の採点、聴覚保護、設定（判定カット量・問題数・テーマ・出題帯域・制限時間）

今後：ピンクノイズ・音楽・声の音源、練習モード、成績画面（ヒートマップ）、PWA、上級オプション
