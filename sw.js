// はまやらワォ！ オフライン対応（Service Worker）
// ・ゲームに要るファイルを端末に保存しておき、電波がないときは保存したもので開く
// ・index.html は、電波があればいつも新しいものを取りに行く（更新がすぐ届くように）。取れないときだけ保存したものを使う
// ・フォントやアイコンは保存したものをすぐ使い、裏で新しいものに取りかえておく
// ・ほかのサイト（フレンズのサーバなど）への通信には手を出さない
const CACHE = 'hamayara-wao-v1';
const FILES = ['./', 'index.html', 'manifest.json', 'yodaka.woff', 'yodaka.ttf', 'apple-touch-icon.png', 'favicon-16.png', 'favicon-32.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // 名前の違う古い保存は消す
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const isPage = req.mode === 'navigate' || new URL(req.url).pathname.endsWith('/index.html');
  if (isPage) {
    // ページ：まず新しいものを取りに行く。取れたら保存しなおす。取れなければ保存したもの
    e.respondWith(fetch(req, { cache: 'no-cache' })
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put('index.html', copy)); }
        return res;
      })
      .catch(() => caches.match('index.html')));
    return;
  }
  // そのほか（フォント・アイコンなど）：保存したものをすぐ返し、裏で新しいものに取りかえる
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => {
    const net = fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => hit);
    return hit || net;
  }));
});
