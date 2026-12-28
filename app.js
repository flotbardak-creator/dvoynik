import * as T from './lib/three-bundle.js';
import {Rig,mapBones,missing,bakeRest} from './rig.js';
const $=i=>document.getElementById(i),show=(i,v)=>{$(i).hidden=!v};
const FPS=30,clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
let toastT;function toast(t,ms=3500){$('toast').textContent=t;show('toast',true);clearTimeout(toastT);toastT=setTimeout(()=>show('toast',false),ms)}
const opt={leg:1.05,model:'lite',hero:'mutant'};try{Object.assign(opt,JSON.parse(localStorage.getItem('dv-opt')||'{}'))}catch(e){}
const saveOpt=()=>{try{localStorage.setItem('dv-opt',JSON.stringify(opt))}catch(e){}};

// ---------- хранилище ----------
const mem={moves:new Map(),heroes:new Map()};let DB=null;
const dbReady=new Promise(r=>{try{const q=indexedDB.open('dvoynik',1);q.onupgradeneeded=()=>{q.result.createObjectStore('moves',{keyPath:'id'});q.result.createObjectStore('heroes',{keyPath:'id'})};q.onsuccess=()=>{DB=q.result;r()};q.onerror=q.onblocked=()=>r()}catch(e){r()}});
const tx=(s,m,f)=>new Promise((ok,no)=>{const t=DB.transaction(s,m),q=f(t.objectStore(s));t.oncomplete=()=>ok(q.result);t.onerror=t.onabort=()=>no(t.error)});
const db={all:async s=>{await dbReady;return DB?tx(s,'readonly',o=>o.getAll()):[...mem[s].values()]},put:async(s,v)=>{await dbReady;return DB?tx(s,'readwrite',o=>o.put(v)):mem[s].set(v.id,v)},del:async(s,id)=>{await dbReady;return DB?tx(s,'readwrite',o=>o.delete(id)):mem[s].delete(id)}};

// ---------- сцена ----------
const R=new T.WebGLRenderer({canvas:$('cv'),antialias:true});R.setPixelRatio(Math.min(2,devicePixelRatio||1));R.shadowMap.enabled=true;R.toneMapping=T.ACESFilmicToneMapping;
const S=new T.Scene();S.background=new T.Color(0x24504a);S.fog=new T.Fog(0x24504a,8,17);
const cam=new T.PerspectiveCamera(32,1,.05,60),orb=new T.OrbitControls(cam,$('cv'));cam.position.set(0,1.35,5.4);orb.target.set(0,.95,0);orb.enablePan=false;orb.minDistance=2;orb.maxDistance=11;orb.maxPolarAngle=1.62;orb.enableDamping=true;
S.add(new T.HemisphereLight(0xfff4dc,0x31524b,1.7));const sun=new T.DirectionalLight(0xffe6b8,3.2);sun.position.set(2.5,5,3.5);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-2.5,right:2.5,top:3,bottom:-2.5});sun.shadow.normalBias=.03;S.add(sun,sun.target);const rim=new T.DirectionalLight(0x9fe8d2,1.8);rim.position.set(-3,3,-4);S.add(rim);
{const f=new T.Mesh(new T.CircleGeometry(16,48),new T.MeshStandardMaterial({color:0x2f5f55,roughness:.95}));f.rotation.x=-Math.PI/2;f.receiveShadow=true;S.add(f);
 const brass=new T.MeshStandardMaterial({color:0xb98a35,metalness:.5,roughness:.45}),g=new T.Group();
 for(const [r,w] of [[1.55,.03],[1.25,.014]]){const m=new T.Mesh(new T.RingGeometry(r,r+w,72),brass);m.rotation.x=-Math.PI/2;m.position.y=.004;g.add(m)}
 for(let i=0;i<24;i++){const m=new T.Mesh(new T.PlaneGeometry(.1,.12),brass);const a=i/24*Math.PI*2;m.rotation.set(-Math.PI/2,0,-a);m.position.set(Math.sin(a)*1.63,.004,Math.cos(a)*1.63);g.add(m)}
 S.add(g)}
function size(){const b=$('stage').getBoundingClientRect();if(!b.width||!b.height)return;R.setSize(b.width,b.height,false);cam.aspect=b.width/b.height;cam.fov=cam.aspect<.75?40:32;cam.updateProjectionMatrix()}
new ResizeObserver(size).observe($('stage'));size();

// ---------- бойцы ----------
const BUILT=[{id:'mutant',name:'Мутант',sub:'Архитекторы Плоти',url:'heroes/mutant.glb'},{id:'cultist',name:'Окультист',sub:'Окультисты Пустоты',url:'heroes/cultist.glb'}];
let rig=null,hero=null;
const gl=new T.GLTFLoader();gl.setMeshoptDecoder(T.MeshoptDecoder);gl.setDRACOLoader(new T.DRACOLoader().setDecoderPath('./lib/draco/'));
async function parseModel(buf,name){
  if(/\.fbx$/i.test(name))return {root:new T.FBXLoader().parse(buf,''),vrm:null};
  const g=await gl.parseAsync(buf,''),x=g.parser.json.extensions||{};let vrm=null;
  const hb=x.VRM?x.VRM.humanoid.humanBones.map(b=>[b.bone,b.node]):x.VRMC_vrm?Object.entries(x.VRMC_vrm.humanoid.humanBones).map(([k,b])=>[k,b.node]):null;
  if(hb){vrm={};for(const [k,n] of hb)vrm[k]=await g.parser.getDependency('node',n)}
  return {root:g.scene,vrm}}
function dispose(o){o.traverse(m=>{if(m.isMesh){m.geometry.dispose();(Array.isArray(m.material)?m.material:[m.material]).forEach(x=>{if(x.map)x.map.dispose();x.dispose()})}})}
async function makeRig(buf,name,leg){
  const {root,vrm}=await parseModel(buf,name);
  const map=mapBones(root,vrm),miss=missing(map);
  let skinned=false;root.traverse(o=>{if(o.isSkinnedMesh)skinned=true});
  if(!skinned)throw Error('В этой модели нет скелета. Прогони её через Mixamo и скачай FBX «With Skin».');
  if(miss.length)throw Error('Не нашёл кости: '+miss.slice(0,4).join(', ')+(miss.length>4?' и другие':'')+'. Нужен человекоподобный скелет, например с Mixamo.');
  root.traverse(o=>{if(!o.isMesh)return;o.frustumCulled=false;o.castShadow=true;
    const cv=m=>m.isMeshStandardMaterial||m.isMeshBasicMaterial?m:new T.MeshStandardMaterial({name:m.name,color:m.color,map:m.map||null,normalMap:m.normalMap||null,transparent:m.transparent,opacity:m.opacity,alphaTest:m.alphaTest,side:m.side,vertexColors:m.vertexColors,roughness:.75,metalness:.05});
    o.material=Array.isArray(o.material)?o.material.map(cv):cv(o.material)});
  const holder=new T.Group();holder.add(root);holder.updateMatrixWorld(true);
  if(leg>1.001)bakeRest(root,map,leg);
  holder.updateMatrixWorld(true);const b=new T.Box3().setFromObject(root,true),h=b.max.y-b.min.y,k=1.85/h;
  holder.scale.setScalar(k);holder.position.y=-b.min.y*k;holder.updateMatrixWorld(true);
  const r=new Rig(holder,root,map);
  // смотрим вперёд, на камеру
  const f=new T.Vector3(0,0,1).applyQuaternion(r.B0);r.yaw=Math.atan2(f.x,f.z);r.scale0=k;r.hero=name;return r}
async function heroes(){return [...BUILT,...(await db.all('heroes'))]}
let heroTok=0;
async function setHero(id){
  const list=await heroes(),h=list.find(x=>x.id===id)||BUILT[0],tok=++heroTok;
  const buf=h.url?await (await fetch(h.url)).arrayBuffer():await h.file.arrayBuffer();
  const r=await makeRig(buf,h.url||h.name0,h.url?1:opt.leg);if(tok!==heroTok){dispose(r.holder);return}
  if(rig){S.remove(rig.holder);dispose(rig.holder)}rig=r;hero=h;S.add(r.holder);$('heroName').textContent=h.name;opt.hero=h.id;saveOpt();if(take)bake();idleT=0}
async function drawHeroes(){const L=$('heroList');L.replaceChildren();
  for(const h of await heroes()){const c=document.createElement('div');c.className='card'+(hero&&hero.id===h.id?' on':'');const t=document.createElement('div');t.className='t';const b=document.createElement('b');b.textContent=h.name;const s=document.createElement('span');s.className='mut';s.textContent=h.sub||'своя модель';t.append(b,s);
    const u=btn('Выбрать',async()=>{try{await setHero(h.id);$('dHero').close()}catch(e){toast(e.message,6000)}},'pri');c.append(t,u);
    if(!h.url)c.append(twice('Удалить',async()=>{await db.del('heroes',h.id);if(hero.id===h.id)await setHero('mutant');drawHeroes()}));L.append(c)}}
function btn(t,f,c=''){const b=document.createElement('button');b.textContent=t;b.className=c;b.onclick=f;return b}
function twice(t,f){const b=btn(t,()=>{if(b.dataset.y){f()}else{b.dataset.y=1;b.textContent='Точно удалить?';setTimeout(()=>{delete b.dataset.y;b.textContent=t},3000)}});return b}
$('fHero').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;toast('Загружаю модель…',60000);
  try{const buf=await f.arrayBuffer();const r=await makeRig(buf,f.name,opt.leg);dispose(r.holder);
    const h={id:'h'+Date.now(),name:f.name.replace(/\.\w+$/,''),name0:f.name,file:new Blob([buf])};let kept=true;
    try{await db.put('heroes',h)}catch(x){mem.heroes.set(h.id,h);kept=false}
    if(!kept)BUILT.push({...h,url:URL.createObjectURL(h.file)+'#'+f.name});
    await setHero(h.id);$('dHero').close();toast('Боец готов: '+h.name)}
  catch(x){console.warn(x);toast(/кости|скелет/i.test(x.message)?x.message:'Не получилось открыть файл. Нужен GLB, FBX или VRM одним файлом.',7000)}};

// ---------- распознавание ----------
let PL=null,plKind='',ts=0,MP=null;
async function getBuf(url,cb){const r=await fetch(url);if(!r.ok)throw Error('нет файла '+url);const n=+r.headers.get('content-length')||0,rd=r.body.getReader(),a=[];let g=0;for(;;){const {done,value}=await rd.read();if(done)break;a.push(value);g+=value.length;cb&&cb(g,n)}const u=new Uint8Array(g);let o=0;for(const c of a){u.set(c,o);o+=c.length}return u}
const MB=x=>(x/1048576).toFixed(1).replace('.',',')+' МБ';
async function loadPose(kind){
  if(PL&&plKind===kind)return;busy('Готовлю распознавание тела…',null);
  if(!MP)MP=await import('./lib/vision_bundle.js');
  const model=await getBuf(`models/pose_${kind}.task`,(g,n)=>busy('Загружаю модель тела: '+MB(g),n?g/n:null));busy('Запускаю распознавание…',null);
  const fs=await MP.FilesetResolver.forVisionTasks(new URL('lib',location.href.replace(/#.*/,'')).href);
  const mk=d=>MP.PoseLandmarker.createFromOptions(fs,{baseOptions:{modelAssetBuffer:model.slice(),delegate:d},runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5});
  if(PL){PL.close();PL=null}
  if(location.hash==='#cpu')PL=await mk('CPU');else try{PL=await mk('GPU')}catch(e){console.warn(e);PL=await mk('CPU')}
  plKind=kind}
function detect(src,W,H,t){ts=Math.max(ts+1,Math.round(t));const r=PL.detectForVideo(src,ts);const a=r.landmarks[0],w=r.worldLandmarks[0];if(!a||!w){r.close&&r.close();return null}
  const f={i:new Float32Array(99),w:new Float32Array(99)};for(let k=0;k<33;k++){f.i[k*3]=a[k].x;f.i[k*3+1]=a[k].y;f.i[k*3+2]=a[k].visibility??1;f.w[k*3]=w[k].x;f.w[k*3+1]=w[k].y;f.w[k*3+2]=w[k].z}r.close&&r.close();return f}
const PAIR=[[1,4],[2,5],[3,6],[7,8],[9,10],[11,12],[13,14],[15,16],[17,18],[19,20],[21,22],[23,24],[25,26],[27,28],[29,30],[31,32]],SW=[...Array(33).keys()];for(const [a,b] of PAIR){SW[a]=b;SW[b]=a}
const PV=Array.from({length:33},()=>new T.Vector3()),VIS=new Float32Array(33);
function feed(w,i,mir){for(let k=0;k<33;k++){const s=mir?SW[k]:k;PV[k].set((mir?-1:1)*w[s*3],-w[s*3+1],-w[s*3+2]);VIS[k]=i[s*3+2]}}
const LEGS=[[23,25],[25,27],[24,26],[26,28]],BODY=[[11,23],[12,24],...LEGS];
// сколько метров тела в одной высоте кадра
function scaleOf(i,w,asp){let a=0,b=0;for(const [p,q] of BODY){if(i[p*3+2]<.4||i[q*3+2]<.4)continue;a+=Math.hypot((i[p*3]-i[q*3])*asp,i[p*3+1]-i[q*3+1]);b+=Math.hypot(w[p*3]-w[q*3],w[p*3+1]-w[q*3+1])}return a>.05?b/a:0}
const footY=i=>{let m=0;for(const k of [27,28,29,30,31,32])if(i[k*3+2]>.3)m=Math.max(m,i[k*3+1]);return m};

// ---------- камера вживую ----------
const vid=document.createElement('video');vid.playsInline=true;vid.muted=true;
let stream=null,facing='user',live=false,euro=null,recd=null,floorL=0,mL=0,lastSeen=0,wake=null,loopTok=0;
class Euro{constructor(){this.x=null}step(x,dt,minc,beta){if(!this.x){this.x=Float32Array.from(x);this.d=new Float32Array(x.length);return this.x}const a=c=>{const r=6.2832*c*dt;return r/(r+1)},ad=a(1);for(let k=0;k<x.length;k++){const d=(x[k]-this.x[k])/dt;this.d[k]+=ad*(d-this.d[k]);this.x[k]+=a(minc+beta*Math.abs(this.d[k]))*(x[k]-this.x[k])}return this.x}}
function mode(m){for(const s of ['Home','Live','Busy','Edit'])show('s'+s,s===m);size()}
function busy(t,p){mode('Busy');$('busyT').textContent=t;const e=$('busyP');if(p==null)e.removeAttribute('value');else e.value=p}
async function camOn(){
  if(!navigator.mediaDevices?.getUserMedia){toast('Здесь камера недоступна. Открой приложение в Chrome или возьми готовое видео.',7000);return}
  const my=++loopTok;closeTake();
  try{busy('Включаю камеру: разреши доступ…',null);stopStream();const s=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:facing,width:{ideal:640},height:{ideal:480},frameRate:{ideal:30}}});
    if(my!==loopTok){s.getTracks().forEach(t=>t.stop());return}stream=s;vid.srcObject=s;vid.src='';vid.srcObject=s;await vid.play();
    await loadPose(opt.model);if(my!==loopTok)return;
    live=true;euro={w:new Euro(),i:new Euro()};floorL=mL=0;rig.reset();mode('Live');show('pip',true);show('hint',true);try{wake=await navigator.wakeLock.request('screen')}catch(e){}
    pump(my)}
  catch(e){console.warn(e);if(my!==loopTok)return;stopStream();mode('Home');toast(e.name==='NotAllowedError'?'Доступ к камере не дан. Разреши камеру в настройках сайта или возьми готовое видео. В приложении Claude камера не работает, открой страницу в Chrome.':e.name==='NotFoundError'?'Камера не найдена. Можно взять готовое видео.':'Не получилось запустить: '+e.message,9000)}}
function stopStream(){live=false;if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;vid.srcObject=null;try{wake&&wake.release()}catch(e){}wake=null}
function camOff(){loopTok++;cancelRec();stopStream();show('pip',false);show('hint',false);mode('Home');rig.ly=null}
let lastT=0;
function pump(my){
  if(my!==loopTok||!live)return;
  const step=()=>{if(my!==loopTok||!live)return;const now=performance.now();
    if(vid.readyState>=2&&vid.videoWidth){let f=null;try{f=detect(vid,vid.videoWidth,vid.videoHeight,now)}catch(e){console.warn(e)}onLive(f,now)}
    vid.requestVideoFrameCallback?vid.requestVideoFrameCallback(step):requestAnimationFrame(step)};step()}
function onLive(f,now){const asp=vid.videoWidth/vid.videoHeight,mir=facing==='user',dt=clamp((now-lastT)/1000,.01,.2);lastT=now;
  if(recd&&recd.on)recd.f.push({t:(now-recd.t0)/1000,f});
  drawPip(vid,f&&f.i,mir,vid.videoWidth,vid.videoHeight);
  if(f){lastSeen=now;const w=euro.w.step(f.w,dt,1.6,3.5),i=euro.i.step(f.i,dt,2,6);feed(w,i,mir);rig.solve(PV,VIS);
    const m=scaleOf(i,w,asp);if(m)mL=mL?mL+(m-mL)*.06:m;const fy=footY(i);floorL=!floorL||fy>floorL?fy:floorL+(fy-floorL)*Math.min(1,dt*2);
    const j=(floorL-fy)*mL-.07;rig.jump=j>0&&j<1.2?j:0;rig.fresh=true;
    const legs=[27,28].every(k=>f.i[k*3+2]>.5&&f.i[k*3+1]<1),head=f.i[1]>0&&f.i[2]>.5;
    hint(legs&&head?'Вижу всё тело, можно записывать':!legs?'Отойди дальше: не видно ступней':'Опусти телефон или отойди: не видно головы',legs&&head?'ok':'bad')}
  else if(now-lastSeen>600)hint('Не вижу человека в кадре','bad')}
function hint(t,c){const h=$('hint');if(h.textContent!==t)h.textContent=t;h.className=c}
const LINES=[[11,12],[11,23],[12,24],[23,24],[11,13],[13,15],[15,19],[12,14],[14,16],[16,20],[23,25],[25,27],[27,31],[24,26],[26,28],[28,32]];
function drawPip(src,i,mir,W,H){const c=$('pc'),w=320,h=Math.round(320*H/W);if(c.height!==h){c.width=w;c.height=h;$('pip').style.width=H>W?'min(24vw,140px)':''}const g=c.getContext('2d');g.save();if(mir){g.translate(w,0);g.scale(-1,1)}g.drawImage(src,0,0,w,h);
  if(i){g.lineWidth=4;g.lineCap='round';for(const [a,b] of LINES){const v=Math.min(i[a*3+2],i[b*3+2]);if(v<.3)continue;g.strokeStyle=v>.6?'#e3b04b':'#e5483b';g.beginPath();g.moveTo(i[a*3]*w,i[a*3+1]*h);g.lineTo(i[b*3]*w,i[b*3+1]*h);g.stroke()}}g.restore()}

// ---------- запись ----------
let ac=null;function beep(f,d=.12){try{ac=ac||new (window.AudioContext||webkitAudioContext)();ac.resume();const o=ac.createOscillator(),g=ac.createGain();o.frequency.value=f;g.gain.value=.25;o.connect(g).connect(ac.destination);o.start();o.stop(ac.currentTime+d)}catch(e){}}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function cancelRec(){if(recd)recd.dead=true;recd=null;show('count',false);show('rec',false);$('bRec').textContent='Записать движение'}
$('bRec').onclick=async()=>{
  if(recd){if(recd.on)recd.stop=true;else cancelRec();return}
  const r=recd={f:[],on:false};$('bRec').textContent='Отмена';beep(1,.01);
  for(let n=+$('oDelay').value;n>0;n--){$('count').textContent=n;show('count',true);beep(660);await wait(1000);if(r.dead)return}
  show('count',false);beep(1050,.35);const len=+$('oLen').value;r.on=true;r.t0=performance.now();$('bRec').textContent='Стоп';show('rec',true);
  while(!r.stop&&!r.dead){const t=(performance.now()-r.t0)/1000;$('rec').textContent='● '+t.toFixed(1).replace('.',',')+' с'+(len<60?' из '+len:'');if(t>=len)break;await wait(50)}
  if(r.dead)return;r.on=false;beep(520,.35);const asp=vid.videoWidth/vid.videoHeight,mir=facing==='user';camOff();
  if(r.f.filter(x=>x.f).length<8){toast('В записи почти не видно человека. Отойди, чтобы тело попало в кадр целиком.',6000);return}
  openTake({id:'m'+Date.now(),name:'',asp,mir,raw:r.f})};

// ---------- видео из телефона ----------
$('fVid').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;const my=++loopTok;closeTake();const url=URL.createObjectURL(f);
  const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';
  const ev=(n,ms=15000)=>new Promise((ok,no)=>{const t=setTimeout(()=>no(Error('timeout')),ms);v.addEventListener(n,()=>{clearTimeout(t);ok()},{once:true});v.addEventListener('error',()=>{clearTimeout(t);no(Error('codec'))},{once:true})});
  try{await loadPose('full');const p=ev('loadeddata');v.src=url;v.load();await p;
    if(!isFinite(v.duration)){const q=ev('durationchange');v.currentTime=1e7;await q.catch(()=>{});}
    const D=Math.min(v.duration,60);if(v.duration>60)toast('Видео длинное, беру первую минуту');const n=Math.max(1,Math.floor(D*FPS)),raw=[],c=document.createElement('canvas'),k=Math.min(1,960/Math.max(v.videoWidth,v.videoHeight));c.width=Math.round(v.videoWidth*k);c.height=Math.round(v.videoHeight*k);const g=c.getContext('2d',{willReadFrequently:false}),base=ts+1000;show('pip',true);const st=performance.now();
    for(let i=0;i<n;i++){if(my!==loopTok)return;const t=i/FPS+.001;const s=ev('seeked');v.currentTime=Math.min(t,v.duration-.001);await s;g.drawImage(v,0,0,c.width,c.height);const fr=detect(c,c.width,c.height,base+i*1000/FPS);raw.push({t:i/FPS,f:fr});drawPip(c,fr&&fr.i,false,c.width,c.height);
      const left=(performance.now()-st)/(i+1)*(n-i-1)/1000;busy(`Разбираю видео: кадр ${i+1} из ${n}`+(i>8?`, осталось около ${Math.max(1,Math.round(left))} с`:''),(i+1)/n);if(i%4===0)await wait(0)}
    show('pip',false);if(raw.filter(x=>x.f).length<8){mode('Home');toast('Не нашёл человека в видео. Нужен один человек, видный целиком.',6000);return}
    openTake({id:'m'+Date.now(),name:f.name.replace(/\.\w+$/,'').slice(0,40),asp:c.width/c.height,mir:false,raw})}
  catch(x){console.warn(x);if(my!==loopTok)return;show('pip',false);mode('Home');toast(x.message==='codec'?'Браузер не открывает это видео. Сохрани его в MP4 (H.264).':'Не получилось разобрать видео: '+x.message,7000)}
  finally{v.removeAttribute('src');URL.revokeObjectURL(url)}};
$('bCancel').onclick=()=>{loopTok++;stopStream();show('pip',false);mode('Home')};

// ---------- обработка записи ----------
let take=null,B=null,play=true,ct=0;
function openTake(t){t={sm:2,walk:true,loop:false,a:0,b:1,...t};take=t;resample(t);play=true;ct=0;
  $('eSm').value=t.sm;$('eWalk').checked=t.walk;$('eLoop').checked=t.loop;$('eMir').checked=t.mir;$('eSpd').value='1';mode('Edit');bake();ct=t.a*dur();drawTL()}
function closeTake(){take=null;B=null;if(rig){rig.rest();rig.ly=null}}
const dur=()=>(take.n-1)/FPS;
// ровные 30 кадров/с, дыры закрыты
function resample(t){if(t.n)return;const g=t.raw.filter(x=>x.f),t0=g[0].t,t1=g[g.length-1].t,n=Math.max(2,Math.round((t1-t0)*FPS)+1);t.i=new Float32Array(n*99);t.w=new Float32Array(n*99);t.n=n;let j=0;
  for(let q=0;q<n;q++){const x=t0+q/FPS;while(j<g.length-2&&g[j+1].t<=x)j++;const A=g[j],Z=g[Math.min(j+1,g.length-1)],u=Z.t>A.t?clamp((x-A.t)/(Z.t-A.t),0,1):0;for(let k=0;k<99;k++){t.i[q*99+k]=A.f.i[k]*(1-u)+Z.f.i[k]*u;t.w[q*99+k]=A.f.w[k]*(1-u)+Z.f.w[k]*u}}delete t.raw}
// сглаживание по Гауссу; плохо видимые точки весят меньше соседних хороших
function gauss(src,i,n,sg,isI){const o=new Float32Array(src.length),r=Math.ceil(sg*3);const K=[];for(let q=0;q<=r;q++)K.push(sg?Math.exp(-q*q/(2*sg*sg)):1);
  for(let k=0;k<33;k++)for(let f=0;f<n;f++){let s=0,x=0,y=0,z=0;for(let q=-r;q<=r;q++){const g=f+q;if(g<0||g>=n)continue;const v=i[g*99+k*3+2],w=K[Math.abs(q)]*(v*v+.02);s+=w;x+=w*src[g*99+k*3];y+=w*src[g*99+k*3+1];z+=w*src[g*99+k*3+2]}const p=f*99+k*3;o[p]=x/s;o[p+1]=y/s;o[p+2]=isI?i[p+2]:z/s}return o}
function bake(){B=bakeFor(rig,take)}
function bakeFor(rig,t){const n=t.n,I=gauss(t.i,t.i,n,t.sm,true),W=gauss(t.w,t.i,n,t.sm,false);
  const m=[],fy=new Float32Array(n);for(let f=0;f<n;f++){const i=I.subarray(f*99,f*99+99);const s=scaleOf(i,W.subarray(f*99,f*99+99),t.asp);if(s)m.push(s);fy[f]=footY(i)}m.sort((a,b)=>a-b);const M=m[m.length>>1]||1.8;
  const names=rig.order,q=new Float32Array(n*names.length*4),p=new Float32Array(n*3),sg=t.mir?-1:1,rk=rig.leg/.82;
  rig.rest();rig.reset();rig.prev=null;rig.ly=null;let px=null;
  for(let f=0;f<n;f++){let l=0,r=0;for(let g=Math.max(0,f-16);g<=f;g++)l=Math.max(l,fy[g]);for(let g=f;g<=Math.min(n-1,f+16);g++)r=Math.max(r,fy[g]);const fl=Math.min(l,r);let j=(fl-fy[f])*M-.07;j=j>0&&j<1.3?j:0;
    const i=I.subarray(f*99,f*99+99);feed(W.subarray(f*99,f*99+99),i,t.mir);const x=(i[69]+i[72])/2*t.asp*M*sg;rig.solve(PV,VIS);rig.apply(1,j*rk,t.walk,px==null?0:(x-px)*rk);px=x;
    names.forEach((k,b)=>rig.map[k].quaternion.toArray(q,(f*names.length+b)*4));rig.map.Hips.position.toArray(p,f*3)}
  for(let b=0;b<names.length;b++)for(let f=1;f<n;f++){const a=(f*names.length+b)*4,c=a-names.length*4;if(q[a]*q[c]+q[a+1]*q[c+1]+q[a+2]*q[c+2]+q[a+3]*q[c+3]<0)for(let e=0;e<4;e++)q[a+e]*=-1}
  return {rig,names,q,p,n}}
// выбранный отрезок с учётом петли
function cut(b,t){const f0=Math.round(t.a*(t.n-1)),f1=Math.max(f0+1,Math.round(t.b*(t.n-1))),n=f1-f0+1,m=b.names.length;const q=b.q.slice(f0*m*4,(f1+1)*m*4),p=b.p.slice(f0*3,f1*3+3);
  if(t.loop&&n>8){const X=Math.min(Math.round(n*.35),12),A=new T.Quaternion(),Z=new T.Quaternion(),dx=t.walk?0:1;for(let k=0;k<X;k++){const f=n-X+k,u0=(k+1)/X,u=u0*u0*(3-2*u0);for(let j=0;j<m;j++){A.fromArray(q,(f*m+j)*4);Z.fromArray(q,j*4);A.slerp(Z,u).toArray(q,(f*m+j)*4)}for(let e=0;e<3;e++)p[f*3+e]+=(p[e]-p[f*3+e])*u}}
  return {names:b.names,q,p,n}}
let CC=null,ccKey='';
function current(){const k=[take.id,take.a,take.b,take.loop,B.n].join();if(ccKey!==k||CC.B!==B){CC=cut(B,take);CC.B=B;ccKey=k}return CC}
const QA=new T.Quaternion(),QB=new T.Quaternion();
function pose(c,x){const f=Math.min(c.n-1,Math.floor(x)),g=Math.min(c.n-1,f+1),u=x-f,m=c.names.length;for(let j=0;j<m;j++){QA.fromArray(c.q,(f*m+j)*4);QB.fromArray(c.q,(g*m+j)*4);rig.map[c.names[j]].quaternion.copy(QA.slerp(QB,u))}const h=rig.map.Hips.position;h.set(c.p[f*3]+(c.p[g*3]-c.p[f*3])*u,c.p[f*3+1]+(c.p[g*3+1]-c.p[f*3+1])*u,c.p[f*3+2]+(c.p[g*3+2]-c.p[f*3+2])*u)}
function drawTL(){if(!take)return;const L=$('tl'),[s,a,b,p]=L.children;s.style.left=a.style.left=take.a*100+'%';s.style.right=(1-take.b)*100+'%';b.style.left=take.b*100+'%';p.style.left=clamp(ct/dur(),0,1)*100+'%';const f=x=>x.toFixed(1).replace('.',',');$('tlT').textContent=`Отрезок ${f((take.b-take.a)*dur())} с из ${f(dur())}`;$('bPlay').textContent=play?'Пауза':'Пуск'}
{const L=$('tl');let h=null;const at=e=>{const r=L.getBoundingClientRect();return clamp((e.clientX-r.left)/r.width,0,1)};
 L.onpointerdown=e=>{if(!take)return;L.setPointerCapture(e.pointerId);const x=at(e),w=26/L.clientWidth,da=Math.abs(x-take.a),dq=Math.abs(x-take.b);h=Math.min(da,dq)<w?(da<dq?'a':'b'):'p';L.onpointermove(e)};
 L.onpointermove=e=>{if(!h||!take)return;const x=at(e),mn=Math.min(1,.25/dur());if(h==='a')take.a=Math.min(x,take.b-mn);else if(h==='b')take.b=Math.max(x,take.a+mn);take.a=Math.max(0,take.a);take.b=Math.min(1,take.b);play=false;ct=(h==='b'?take.b:h==='a'?take.a:clamp(x,take.a,take.b))*dur();drawTL()};
 L.onpointerup=L.onpointercancel=()=>{if(h&&h!=='p'){play=true;ct=take.a*dur()}h=null;drawTL()}}
$('bPlay').onclick=()=>{play=!play;drawTL()};$('bClose').onclick=()=>{closeTake();mode('Home')};$('bMore').onclick=()=>{show('more',$('more').hidden);size()};
$('eSm').onchange=e=>{take.sm=+e.target.value;bake()};$('eWalk').onchange=e=>{take.walk=e.target.checked;bake()};$('eMir').onchange=e=>{take.mir=e.target.checked;bake()};$('eLoop').onchange=e=>{take.loop=e.target.checked};

// ---------- выгрузка ----------
let DL;async function saveFile(name,blob){if(DL===undefined)DL=window.claude?.use?await window.claude.use('downloads').catch(()=>null):null;
  if(DL){try{await DL.save({filename:name,data:blob});toast('Сохранено: '+name)}catch(e){toast(e&&e.code==='declined'?'Сохранение отменено':'Не удалось сохранить файл')}return}
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000);toast('Файл в загрузках: '+name)}
const safe=s=>(s||'dvizhenie').trim().replace(/[^\p{L}\p{N} ._-]+/gu,'').replace(/\s+/g,'_')||'dvizhenie';
function clipOf(c,name){const t=Float32Array.from({length:c.n},(_,i)=>i/FPS),m=c.names.length,tr=[];c.names.forEach((k,j)=>{const v=new Float32Array(c.n*4);for(let f=0;f<c.n;f++)for(let e=0;e<4;e++)v[f*4+e]=c.q[(f*m+j)*4+e];tr.push(new T.QuaternionKeyframeTrack(rig.map[k].uuid+'.quaternion',t,v))});tr.push(new T.VectorKeyframeTrack(rig.map.Hips.uuid+'.position',t,Float32Array.from(c.p)));return new T.AnimationClip(name,-1,tr)}
async function glb(clips){const h=rig.holder,sc=h.scale.clone(),ps=h.position.clone();rig.rest();h.scale.setScalar(1);h.position.set(0,0,0);h.updateMatrixWorld(true);
  try{return new Blob([await new T.GLTFExporter().parseAsync(rig.model,{binary:true,animations:clips,onlyVisible:false})],{type:'model/gltf-binary'})}finally{h.scale.copy(sc);h.position.copy(ps);h.updateMatrixWorld(true)}}
function jsonOf(t){const f0=Math.round(t.a*(t.n-1)),f1=Math.max(f0+1,Math.round(t.b*(t.n-1))),d=[],w=[],tt=[];for(let f=f0;f<=f1;f++){tt.push(+((f-f0)/FPS).toFixed(3));const a=[],b=[];for(let k=0;k<33;k++){const p=f*99+k*3,q=f*99+(t.mir?SW[k]:k)*3,s=t.mir?-1:1;a.push(Math.round((t.mir?1-t.i[q]:t.i[q])*1e4),Math.round(t.i[q+1]*1e4),Math.round(t.i[q+2]*1e3));b.push(Math.round(s*t.w[q]*1e3),Math.round(t.w[q+1]*1e3),Math.round(t.w[q+2]*1e3))}d.push(a);w.push(b)}
  const id=safe(t.name).toLowerCase();return {id,name:t.name,aspect:+t.asp.toFixed(4),fps:FPS,settings:{sm:t.sm,walk:t.walk,loop:t.loop},clips:{[id]:{t:tt,data:d,w}}}}
function fromJson(j){const out=[];const cl=j.clips||{};for(const k in cl){const c=cl[k];if(!c.w||!c.data)continue;const raw=[];c.data.forEach((r,i)=>{const w=c.w[i];raw.push({t:c.t[i],f:r&&w?{i:Float32Array.from(r,(v,q)=>q%3===2?v/1e3:v/1e4),w:Float32Array.from(w,v=>v/1e3)}:null})});if(raw.filter(x=>x.f).length>1)out.push({id:'m'+Date.now()+out.length,name:(j.name||j.id||k)+(Object.keys(cl).length>1?' '+(out.length+1):''),asp:j.aspect||1.7,mir:false,raw,...(j.settings||{})})}return out}
$('bSave').onclick=()=>{play=false;drawTL();$('sName').value=take.name||'';$('dSave').showModal()};
const nm=()=>{take.name=$('sName').value.trim()||'Движение '+new Date().toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});return take.name};
async function store(t){try{await db.put('moves',t);return true}catch(e){mem.moves.set(t.id,t);return false}}
$('sKeep').onclick=async()=>{nm();const {...t}=take;if(t.demo){t.id='m'+Date.now();delete t.demo;take=t}const ok=await store(t);$('dSave').close();toast(ok?'Сохранено в «Движения»':'Браузер не дал сохранить. Скачай файл GLB или JSON.')};
$('sGlb').onclick=async()=>{nm();$('dSave').close();toast('Собираю файл…',30000);try{const b=await glb([clipOf(cut(B,take),take.name)]);await saveFile(safe(take.name)+'_'+safe(hero.name)+'.glb',b)}catch(e){console.warn(e);toast('Не получилось собрать GLB: '+e.message,6000)}};
$('sJson').onclick=async()=>{nm();$('dSave').close();await saveFile(safe(take.name)+'.json',new Blob([JSON.stringify(jsonOf(take))],{type:'application/json'}))};
async function demo(){const j=await (await fetch('heroes/demo.json')).json();return {...fromJson(j)[0],demo:true}}
async function drawMoves(){const L=$('moveList');L.replaceChildren();const ms=(await db.all('moves')).sort((a,b)=>a.id<b.id?1:-1);await dbReady;show('memNote',!DB);$('bAll').disabled=!ms.length;
  const card=(t,s,open,del)=>{const c=document.createElement('div');c.className='card';const d=document.createElement('div');d.className='t';const b=document.createElement('b');b.textContent=t;const x=document.createElement('span');x.className='mut';x.textContent=s;d.append(b,x);c.append(d,btn('Открыть',async()=>{$('dMoves').close();if(live)camOff();loopTok++;openTake(await open())},'pri'));if(del)c.append(twice('Удалить',del));L.append(c)};
  for(const m of ms)card(m.name,(((m.b-m.a)*(m.n-1))/FPS).toFixed(1).replace('.',',')+' с',async()=>m,async()=>{await db.del('moves',m.id);drawMoves()});
  card('Пример: удар с прыжком','готовая запись, 10,9 с',demo)}
$('bAll').onclick=async()=>{const ms=await db.all('moves');$('dMoves').close();toast('Собираю файл…',60000);try{const used={},cl=[];for(const m of ms){const {...t}=m;resample(t);let n=m.name;used[n]=(used[n]||0)+1;if(used[n]>1)n+=' '+used[n];cl.push(clipOf(cut(bakeFor(rig,t),t),n))}await saveFile(safe(hero.name)+'_vse_dvizheniya.glb',await glb(cl))}catch(e){console.warn(e);toast('Не получилось: '+e.message,6000)}if(take)bake()};
$('fJson').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{const a=fromJson(JSON.parse(await f.text()));if(!a.length)throw 0;for(const t of a.slice(1)){Object.assign(t,{sm:2,walk:true,loop:false,a:0,b:1});resample(t);await store(t)}$('dMoves').close();if(live)camOff();openTake(a[0]);if(a.length>1)toast(`Открыто первое, ещё ${a.length-1} лежат в «Движениях»`)}catch(x){toast('В этом файле нет движений в нужном формате',5000)}};

// ---------- прочее ----------
$('bCam').onclick=camOn;$('bOff').onclick=camOff;$('bFlip').onclick=()=>{cancelRec();facing=facing==='user'?'environment':'user';camOn()};
$('bHero').onclick=()=>{drawHeroes();$('dHero').showModal()};$('bMoves').onclick=()=>{drawMoves();$('dMoves').showModal()};
document.querySelectorAll('[data-x]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
const legT=()=>$('legV').textContent='+'+Math.round((opt.leg-1)*100)+'%';$('oLeg').value=opt.leg;legT();$('oLeg').oninput=e=>{opt.leg=+e.target.value;legT()};$('oLeg').onchange=()=>{saveOpt();if(hero&&!hero.url)setHero(hero.id)};
$('oModel').value=opt.model;$('oModel').onchange=e=>{opt.model=e.target.value;saveOpt();if(live)camOn()};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&live)camOff()});
let last=performance.now(),idleT=0,frame=0;const e1=new T.Euler();
function idle(dt){ // дышит и смотрит, пока никто не управляет
  idleT+=dt;const s=Math.sin(idleT*1.7),r=rig,D=r.D,Yq=a=>new T.Quaternion().setFromEuler(a),B0=r.B0,Bi=B0.clone().invert(),loc=(x,y,z)=>B0.clone().multiply(Yq(e1.set(x,y,z))).multiply(Bi);
  const yaw=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),-r.yaw);for(const k of r.order)D[k]=yaw.clone();
  const pre=(k,q)=>{D[k]=yaw.clone().multiply(q)};for(const k of r.spines)pre(k,loc(.03+s*.015,0,0));pre('Head',loc(.04,Math.sin(idleT*.45)*.28,0));
  for(const [n,g] of [['Left',1],['Right',-1]]){pre(n+'Shoulder',loc(0,0,g*s*.02));pre(n+'Arm',loc(.1,0,-g*(1.12+s*.02)));const f=loc(-.45,0,-g*1.05);pre(n+'ForeArm',f);pre(n+'Hand',f);const l=loc(-.1,g*.18,g*.11),w=loc(.12,g*.18,g*.06),t=loc(0,g*.22,0);pre(n+'UpLeg',l);pre(n+'Leg',w);pre(n+'Foot',t);pre(n+'ToeBase',t)}
  r.apply(.25)}
const foc=new T.Vector3(0,.95,0),hv=new T.Vector3();
function tick(now){requestAnimationFrame(tick);const dt=Math.min(.1,(now-last)/1000);last=now;if(!rig||window.__stop)return;
  if(take&&B&&B.rig===rig){if(play){ct+=dt*+$('eSpd').value;if(ct>take.b*dur()||ct<take.a*dur())ct=take.a*dur()}const c=current();pose(c,clamp((ct-take.a*dur())*FPS,0,c.n-1));if(++frame%3===0)drawTL()}
  else if(live&&rig.D.Hips&&now-lastSeen<1500)rig.apply(1-Math.exp(-dt*22),(rig.jump||0)*rig.leg/.82);
  else idle(dt);
  rig.map.Hips.getWorldPosition(hv);const nx=hv.x,nz=hv.z,k=1-Math.exp(-dt*4);const mx=(nx-foc.x)*k,mz=(nz-foc.z)*k;foc.x+=mx;foc.z+=mz;orb.target.x+=mx;orb.target.z+=mz;cam.position.x+=mx;cam.position.z+=mz;
  sun.target.position.set(foc.x,.8,foc.z);sun.position.set(foc.x+2.5,5,foc.z+3.5);orb.update();R.render(S,cam)}
window.__dv={get rig(){return rig},get take(){return take},get B(){return B},openTake,demo,setHero,makeRig,glb,clipOf,cut,jsonOf,fromJson,pose,current,T,R,S,cam,orb,mode,set ct(v){ct=v;play=false}};
mode('Home');setHero(opt.hero).catch(async e=>{console.warn(e);if(opt.hero!=='mutant')await setHero('mutant')}).then(()=>requestAnimationFrame(tick));
if('serviceWorker' in navigator&&!window.claude&&/^https?:$/.test(location.protocol))navigator.serviceWorker.register('sw.js').catch(()=>{});
