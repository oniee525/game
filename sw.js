// 서비스 워커: 앱 파일을 저장해두고 인터넷 없이도 열리게 한다.
// 인터넷이 되면 항상 최신 파일을 먼저 받아오고(받으면서 저장도 갱신),
// 인터넷이 안 되면 저장해둔 파일을 보여준다.
// 파일 목록이 바뀌면 아래 버전 숫자를 올려줘.
var CACHE = 'slitherlink-v6';
var FILES = [
  './',
  'index.html',
  'css/style.css',
  'js/slither.js',
  'js/app.js',
  'js/worker.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) { return cache.addAll(FILES); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // 대결 링크(?d=...&n=...)처럼 주소 뒤가 달라도 같은 화면이라, 저장할 때는 주소 뒷부분을 뗀다
  var key = req.mode === 'navigate' ? new URL('./', self.registration.scope).href : req.url.split('?')[0];
  event.respondWith(
    // no-cache: 브라우저 임시 저장을 그냥 쓰지 말고 서버에 바뀌었는지 꼭 물어보기
    fetch(req, { cache: 'no-cache' }).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(key, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(key).then(function (hit) {
        return hit || caches.match(req, { ignoreSearch: true });
      });
    })
  );
});
