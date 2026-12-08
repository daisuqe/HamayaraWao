# はまやらワォ！ プレイヤーサーバー（Cloudflare Workers + D1）

ほかの人のトップ画面（五十音の表と点数）を見られるようにするためのサーバーです。
ゲーム側（`../index.html` の `PLAYERS_API`）が空の間は、オンラインの機能（左上のボタン）は出ません。
作りは Chain Poker の `server/` と同じです。

## 用意の手順（最初の1回）

```
cd server
npx wrangler d1 create hamayara-wao-players         # 出てきた database_id を wrangler.toml の database_id に書く
npx wrangler d1 execute hamayara-wao-players --remote --file=schema.sql
npx wrangler deploy                                 # 出てきた URL（https://hamayara-wao-players.<アカウント>.workers.dev）を控える
```

`npm install` していなければ、`npx wrangler` の代わりに `../../TokiShogi/server/node_modules/.bin/wrangler` を使えます。

そのあと、`../index.html` の `const PLAYERS_API = ''` にその URL を入れて、公開します。
`wrangler.toml` の `ALLOW_ORIGINS` にあるページ（`https://daisuqe.github.io` と `http://localhost:8773`）からだけ呼べます。

## 手元で試す

```
cd server
npx wrangler d1 execute hamayara-wao-players --local --file=schema.sql
npx wrangler dev --local --port 8788
```

`PLAYERS_API` を `http://localhost:8788` にして、`http://localhost:8773` でゲームを開きます。

## API

| | |
|---|---|
| `GET /api/players` | みんなの記録（名前・字ごとの手数・点数・その点数に届いた時刻）。点数の順、同じ点なら先に届いた人が上 |
| `POST /api/moves` `{ name, moves }` | 自分の記録を送る。`moves` は字ごとのいちばん少ない手数 `{"あ":3,...}` |

## 決まり

- 保存するのは、名前と字ごとのいちばん少ない手数だけ。点数はサーバーが手数から計算する（ゲームと同じ計算。`OPTIMAL` を変えたら `src/index.js` も変える）
- 最大100人。いっぱいのとき新しい人は、いちばん下の人より点数が上なら入れ替わる（同じ点なら先にいた人が残る）
- 名前はどの言語でもよく、見た目の文字で1〜5文字。あとから変えられない（ゲーム側）。下品・悪意のある言葉ははじく（Chain Poker と同じ一覧）
- 名前の持ち主は確かめない。同じ名前で送ると、字ごとに少ないほうの手数を残す（記録は良くなるだけ）
- 手数そのものは確かめない（ユーザーの方針）。送れるのは同じ接続元から1時間に120回まで
