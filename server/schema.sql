-- はまやらワォ！ のプレイヤー（Cloudflare D1）。作り方は server/README.md
-- 1人1行。字ごとのいちばん少ない手数を持つ。最大100人
CREATE TABLE IF NOT EXISTS players (
  name       TEXT PRIMARY KEY,          -- 表示する名前（どの言語でも、見た目で1〜5文字）
  name_key   TEXT NOT NULL UNIQUE,      -- 同じ名前かどうかを調べる用（NFKC・小文字）
  moves      TEXT NOT NULL,             -- 字ごとのいちばん少ない手数（JSON。{"あ":3,"い":4,...}、クリアしていない字は無し）
  score      INTEGER NOT NULL,          -- moves からサーバーが計算した点数（並べる順・100人を超えたときに使う）
  score_at   INTEGER NOT NULL,          -- 今の点数に届いた時刻（同じ点なら先に届いた人が上）
  updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_players_score ON players (score DESC, score_at ASC);

CREATE TABLE IF NOT EXISTS ratelimit (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL);
