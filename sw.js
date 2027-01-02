// Opens instantly and works offline. New versions download in the background, and the app is told when one is ready.
const CACHE = 'riffbook-shell';
const FILES = ['./', 'app.js', 'audio.js', 'db.js', 'music.js', 'tape.js', 'logo.js', 'chart.js', 'tuner.js', 'keys.js', 'trade.js', 'backup.js', 'lyrics.js', 'rhymes.js', 'rhymes.txt', 'follow.js', 'transcribe.js', 'drums.js', 'grooves.js', 'ears.js', 'chord-worker.js', 'transcribe-worker.js', 'chords.js', 'harmony.js', 'edit.js', 'studio.js', 'mp3-worker.js', 'vendor/lamejs.js', 'capture-worklet.js', 'listen-worker.js', 'effects.js', 'effects-worker.js', 'live.js', 'rounds.js', 'live-worklet.js', 'rack.js', 'lineup.js', 'chirp.js', 'master.js', 'finish.js', 'video.js', 'style.css', 'fonts/jost.woff2', 'fonts/yellowtail.woff2', 'fonts/kalam.woff2', 'manifest.webmanifest', 'art/face-cream.webp', 'art/reels-cream.webp', 'art/plate-cream.webp', 'art/face-black.webp', 'art/reels-black.webp', 'art/plate-black.webp', 'art/face-silver.webp', 'art/reels-silver.webp', 'art/plate-silver.webp', 'art/tuner-cream.webp', 'art/lamps-cream.webp', 'art/tuner-black.webp', 'art/lamps-black.webp', 'art/tuner-silver.webp', 'art/lamps-silver.webp', 'art/label.webp', 'art/fader.webp', 'art/fader-master.webp', 'art/pan.webp', 'art/send.webp', 'art/flip.webp', 'art/flip-mute.webp', 'art/flip-solo.webp', 'art/ivory.webp', 'art/ebony.webp', 'art/walnut.webp', 'art/tolex.webp', 'art/rail.webp', 'art/sparkle.webp', 'art/mic.webp', 'art/threekeys.webp', 'art/pack.webp', 'art/rotor.webp', 'art/key-cream.webp', 'art/key-dark.webp', 'art/wood.webp', 'art/knob.webp', 'art/lens.webp', 'art/drum.webp', 'art/stick.webp', 'art/metronome.webp', 'art/pendulum.webp', 'icon-180.png', 'privacy.html', 'support.html', 'icon-512.png'];

// The whole set is fetched together, so old and new files are never mixed.
const CODE = FILES.filter(f => /\.(js|css)$/.test(f)), texts = cache => Promise.all(CODE.map(async f => (await cache.match(f))?.text()));
const refresh = async () => {
  const cache = await caches.open(CACHE), before = await texts(cache);
  await cache.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })));
  const after = await texts(cache);
  if (before.some((was, i) => was !== undefined && was !== after[i])) for (const page of await clients.matchAll({ type: 'window', includeUncontrolled: true })) page.postMessage('newer');
};

// The keyboard's recordings are large and never change, so each is kept once it has been played.
const keepSound = async request => { const answer = await fetch(request); if (answer.ok) (await caches.open('riffbook-sounds')).put(request, answer.clone()).catch(() => {}); return answer; };

addEventListener('install', event => event.waitUntil(refresh().then(() => skipWaiting())));
addEventListener('activate', event => event.waitUntil(clients.claim()));
addEventListener('message', event => { if (event.data === 'look') event.waitUntil(refresh().catch(() => {})); });
addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(registration.scope)) return;
  event.respondWith(caches.match(event.request, { ignoreSearch: true }).then(hit => hit || (/\/(sounds|vendor\/(whisper|chords)-\d+)\//.test(event.request.url) ? keepSound(event.request) : fetch(event.request))));
  if (event.request.mode === 'navigate') event.waitUntil(new Promise(r => setTimeout(r, 3000)).then(refresh).catch(() => {}));
});
