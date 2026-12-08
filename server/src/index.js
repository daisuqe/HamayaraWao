// はまやらワォ！ のプレイヤーサーバー（Cloudflare Workers + D1）
//   GET  /api/players              みんなの記録（点数の順。同じ点なら先に届いた人が上。最大100人）
//   POST /api/moves { name, moves }  自分の記録を送る。moves は字ごとのいちばん少ない手数 {"あ":3,...}
// ほかの人のトップ画面（五十音の表）を見られるようにするのが目的。ランキングは添えもの。
// 名前の持ち主は確かめない（Chain Poker と同じ方針）。同じ名前で送ると、字ごとに少ないほうの手数を残す（記録は良くなるだけ）。
// 点数はサーバーが手数から計算する（送られてきた点数は使わない）。手数そのものは確かめない（ユーザーの方針）。

// 目標の手数。ゲームの OPTIMAL と同じ（ゲームで変えたらここも変える）
const OPTIMAL = { あ:3, い:3, う:3, え:4, お:4, か:5, き:5, く:6, け:7, こ:6, さ:7, し:6, す:8, せ:8, そ:9, た:9, ち:12, つ:8, て:11, と:14,
  な:10, に:10, ぬ:12, ね:13, の:11, は:14, ひ:12, ふ:11, へ:11, ほ:11, ま:13, み:15, む:14, め:13, も:13, や:15, ゆ:16, よ:13, わ:16, を:16,
  ら:13, り:15, る:14, れ:15, ろ:14, ん:20 };
const GOJUON = ['あいうえお', 'かきくけこ', 'さしすせそ', 'たちつてと', 'なにぬねの', 'はひふへほ', 'まみむめも', 'やゆよ', 'らりるれろ', 'わをん'];
const ROW_BONUS = 10;
const MAX_PLAYERS = 100;
const MAX_NAME = 5;
const MAX_MOVES = 9999;
const SEND_PER_HOUR = 120;

// ゲームと同じ点数：1字 20 点、目標より 1 手多いごとに 1 点引き（最低 10 点）、少なければ 1 点足す。
// 行の字を全部目標以下で解くと 1 行 10 点
function scoreOf(m) {
  let t = 0;
  for (const ch in m) t += Math.max(10, 20 + OPTIMAL[ch] - m[ch]);
  for (const row of GOJUON) if ([...row].every(ch => ch in m && m[ch] <= OPTIMAL[ch])) t += ROW_BONUS;
  return t;
}

const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const now = () => Date.now();

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allow = (env.ALLOW_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  return allow.includes(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' } : { 'Vary': 'Origin' };
}
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

// ----- 名前：どの言語でもよい。見た目の文字で1〜5文字 -----
const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function cleanName(s) { return String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim(); }
// 使えない文字：制御文字・見えない文字（ゼロ幅など）・< >
const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff<>]/;
/* 使えない名前（下品・悪意のある言葉）。完全ではなく「なるべく」。サーバーとゲームで同じものを使う（Chain Poker と同じ一覧）
   比べる前に：NFKC・小文字・カタカナ→ひらがな・数字や記号の置きかえ（0→o など）・空白と記号を消す */
const BAD_PART=['fuck','fuk','fck','shit','cunt','dick','cock','puss','slut','whor','bitc','nigg','nigr','nazi','hitl','porn','rape','twat','wank','jizz','kike','spic','chink','retard','faggot','dildo','penis','vagin','anus','anal','boob','tits','cum',
  'ちんこ','ちんぽ','ちんちん','まんこ','うんこ','うんち','せっくす','おっぱい','ころす','ころせ','しね','きちがい','きちが','がいじ','ちょん','しなじん','れいぷ','ふぁっく','やりまん','やりちん','ちくび','いんぽ','死ね','氏ね','殺す','殺せ','糞','屑','犯す','強姦','売春','支那','池沼','基地外','害児','肉便器','淫','痴漢',
  '씨발','시발','ㅅㅂ','ㅆㅂ','병신','ㅂㅅ','좆','존나','개새','새끼','지랄','애미','니미','보지','자지','섹스','꺼져','닥쳐','엠창','느금','쪽발','쪽바리','한남충','김치녀','창녀','걸레',
  '傻逼','操你','妈的','他妈','屌','日你','婊子','鸡巴'];
const BAD_EXACT=['ass','fag','sex','kkk','tit','dik','wtf','stfu','gay','hoe','ho','die','kill','jap','うざい','かす','ばか','あほ','ごみ','くず','ぶす','でぶ','はげ','미친','바보','멍청'];
function badKey(t){
  let s=String(t||'').normalize('NFKC').toLowerCase();
  s=s.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60));   // カタカナ→ひらがな
  s=s.replace(/[0134578@$!|]/g,c=>({'0':'o','1':'i','3':'e','4':'a','5':'s','7':'t','8':'b','@':'a','$':'s','!':'i','|':'i'})[c]);
  return s.replace(/[\s\-_.・ー〜~*+=#^'"`,:;()\[\]{}<>\/\\?]/g,'');
}
function badName(t){const k=badKey(t);if(!k)return false;return BAD_EXACT.includes(k)||BAD_PART.some(w=>k.includes(w))}

function nameError(name) {
  if (!name) return 'empty';
  if (BAD_CHARS.test(name)) return 'bad-char';
  if ([...seg.segment(name)].length > MAX_NAME) return 'too-long';
  if (badName(name)) return 'bad-word';
  return null;
}
const nameKey = name => name.normalize('NFKC').toLowerCase();   // 大文字小文字・全角半角の違いは同じ名前とみなす

// 送られてきた手数：知っている字だけ、1〜9999 の整数
function cleanMoves(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const out = {};
  for (const [ch, n] of Object.entries(m)) {
    if (!(ch in OPTIMAL)) return null;
    if (!Number.isInteger(n) || n < 1 || n > MAX_MOVES) return null;
    out[ch] = n;
  }
  return out;
}

async function rateLimit(env, key, limit, windowSec) {
  const t = now();
  const row = await env.DB.prepare('SELECT n, reset_at FROM ratelimit WHERE k=?1').bind(key).first();
  if (!row || row.reset_at < t) {
    await env.DB.prepare('INSERT OR REPLACE INTO ratelimit (k, n, reset_at) VALUES (?1, 1, ?2)').bind(key, t + windowSec * 1000).run();
    return true;
  }
  if (row.n >= limit) return false;
  await env.DB.prepare('UPDATE ratelimit SET n = n + 1 WHERE k=?1').bind(key).run();
  return true;
}
const ipKey = async (request, kind) => kind + ':' + await sha256(request.headers.get('CF-Connecting-IP') || 'unknown');

async function players(env) {
  const { results } = await env.DB.prepare('SELECT name, moves, score, score_at FROM players ORDER BY score DESC, score_at ASC LIMIT ?1').bind(MAX_PLAYERS).all();
  return results.map(r => ({ name: r.name, moves: JSON.parse(r.moves), score: r.score, at: r.score_at }));
}

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  let body = {};
  if (request.method === 'POST') { try { body = await request.json(); } catch (e) { return json({ error: 'bad-json' }, 400); } }

  if (path === '/api/players' && request.method === 'GET') return json({ players: await players(env) });

  if (path === '/api/moves' && request.method === 'POST') {
    const name = cleanName(body.name);
    const nerr = nameError(name);
    if (nerr) return json({ ok: false, error: nerr });
    const sent = cleanMoves(body.moves);
    if (!sent) return json({ ok: false, error: 'bad-moves' }, 400);
    if (!await rateLimit(env, await ipKey(request, 'moves'), SEND_PER_HOUR, 3600)) return json({ ok: false, error: 'rate' }, 429);
    const key = nameKey(name), t = now();
    const old = await env.DB.prepare('SELECT name, moves, score, score_at FROM players WHERE name_key=?1').bind(key).first();
    if (old) {
      // 字ごとに少ないほうの手数を残す。点数が上がったときだけ「届いた時刻」を新しくする
      const m = JSON.parse(old.moves);
      for (const [ch, n] of Object.entries(sent)) if (!(m[ch] <= n)) m[ch] = n;
      const score = scoreOf(m);
      await env.DB.prepare('UPDATE players SET moves=?1, score=?2, score_at=?3, updated_at=?4 WHERE name_key=?5')
        .bind(JSON.stringify(m), score, score > old.score ? t : old.score_at, t, key).run();
      return json({ ok: true, name: old.name, score });
    }
    // 新しい人：100人いっぱいなら、いちばん下の人より点数が上のときだけ入れ替える（同じ点なら先にいた人が残る）
    const score = scoreOf(sent);
    const cnt = await env.DB.prepare('SELECT COUNT(*) AS n FROM players').first();
    if (cnt.n >= MAX_PLAYERS) {
      const low = await env.DB.prepare('SELECT name_key, score FROM players ORDER BY score ASC, score_at DESC LIMIT 1').first();
      if (score <= low.score) return json({ ok: false, error: 'full' });
      await env.DB.prepare('DELETE FROM players WHERE name_key=?1').bind(low.name_key).run();
    }
    await env.DB.prepare('INSERT INTO players (name, name_key, moves, score, score_at, updated_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?5)')
      .bind(name, key, JSON.stringify(sent), score, t).run();
    return json({ ok: true, name, score });
  }

  return json({ error: 'not-found' }, 404);
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try { res = await handle(request, env); } catch (e) { res = json({ error: 'server-error' }, 500); }
    const h = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    return new Response(res.body, { status: res.status, headers: h });
  },
};
