// Хранит приложение на устройстве, чтобы оно работало без интернета.
// После любой правки файлов поменяй номер версии.
const V='dvoynik-2';
const F=['./','index.html','app.js','rig.js','manifest.json','icon-192.png','icon-512.png','lib/three-bundle.js','lib/vision_bundle.js','lib/vision_wasm_internal.js','lib/vision_wasm_internal.wasm','models/pose_lite.task','models/pose_full.task','models/hand.task','heroes/mutant.glb','heroes/cultist.glb','heroes/demo.json','lib/draco/draco_decoder.js','lib/draco/draco_decoder.wasm','lib/draco/draco_wasm_wrapper.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x.startsWith('dvoynik-')).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;e.respondWith(caches.match(e.request,{ignoreSearch:true})
 .then(r=>r||fetch(e.request).then(n=>{if(n.ok&&n.status===200){const c=n.clone();caches.open(V).then(k=>k.put(e.request,c))}return n})))});
