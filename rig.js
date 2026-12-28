// Перенос 33 точек тела (MediaPipe Pose) на скелет любого человекоподобного персонажа.
import * as T from './lib/three-bundle.js';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),Q=()=>new T.Quaternion();
const smooth=(a,b,x)=>{x=Math.min(1,Math.max(0,(x-a)/(b-a)));return x*x*(3-2*x)};

// ---------- узнаём кости по именам ----------
const NEED=['Hips','LeftArm','LeftForeArm','LeftHand','RightArm','RightForeArm','RightHand','LeftUpLeg','LeftLeg','LeftFoot','RightUpLeg','RightLeg','RightFoot'];
const RU={Hips:'таз',Arm:'плечо',ForeArm:'предплечье',Hand:'кисть',UpLeg:'бедро',Leg:'голень',Foot:'стопа'};
const VRM={hips:'Hips',spine:'Spine',chest:'Spine1',upperChest:'Spine2',neck:'Neck',head:'Head',leftShoulder:'LeftShoulder',leftUpperArm:'LeftArm',leftLowerArm:'LeftForeArm',leftHand:'LeftHand',leftUpperLeg:'LeftUpLeg',leftLowerLeg:'LeftLeg',leftFoot:'LeftFoot',leftToes:'LeftToeBase',rightShoulder:'RightShoulder',rightUpperArm:'RightArm',rightLowerArm:'RightForeArm',rightHand:'RightHand',rightUpperLeg:'RightUpLeg',rightLowerLeg:'RightLeg',rightFoot:'RightFoot',rightToes:'RightToeBase'};
const PART=[[/^(hips?|pelvis)$/,'Hips'],[/^(shoulder|clavicle|collar(bone)?)$/,'Shoulder'],[/^(arm|upperarm|uparm)$/,'Arm'],[/^(forearm|lowerarm|lowarm|elbow)$/,'ForeArm'],[/^(hand|wrist|palm)$/,'Hand'],[/^(upleg|upperleg|thigh)$/,'UpLeg'],[/^(leg|lowerleg|lowleg|calf|shin|knee)$/,'Leg'],[/^(foot|ankle)$/,'Foot'],[/^(toebase|toes?|ball)$/,'ToeBase'],[/^neck$/,'Neck'],[/^head$/,'Head'],[/^(spine|chest|upperchest|torso)$/,'Spine']];
export function boneKey(raw){
  let s=raw.replace(/^.*mixamorig\d*[:_]?/i,'').replace(/^(bip0*\d*|character\d*|armature|valvebiped|def|org|rig|cc_base|j_bip|jbip)[\s:_.|-]+/i,'').replace(/^(bip0*\d*)[\s:_.|-]+/i,'');
  s=s.replace(/[\s_.-]*\d+$/,'');
  let side='';
  const take=(re)=>{const m=s.match(re);if(m&&!side){side=/^l/i.test(m[1])?'Left':'Right';s=s.replace(re,' ')}};
  take(/^(left|right)(?=[A-Z_\s.-]|[a-z])/i);take(/(?:^|[\s_.-])(left|right|l|r)(?=$|[\s_.-])/i);take(/(?<=[a-z])(Left|Right|_L|_R|L|R)$/);
  s=s.replace(/^[cC][\s_.-]/,'').replace(/[\s_.-]+/g,'');
  s=s.replace(/\d+$/,'').toLowerCase();
  for(const [re,n] of PART)if(re.test(s)){
    if(n==='Hips'&&side)return side+'UpLeg';
    if(/^(Hips|Neck|Head|Spine)$/.test(n)){return side?null:(n==='Spine'?'Spine#':n)}
    return side?side+n:null}
  return null}
export function mapBones(root,vrmMap){
  const m={},spine=[],all=[];
  root.traverse(o=>{all.push(o)});
  if(vrmMap){for(const k in vrmMap)if(VRM[k]&&vrmMap[k])m[VRM[k]]=vrmMap[k]}
  else{
    const inSkin=new Set();root.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.bones.forEach(b=>inSkin.add(b))});
    for(const o of all){if(!(o.isBone||inSkin.has(o)))continue;const k=boneKey(o.name);if(!k)continue;if(k==='Spine#')spine.push(o);else if(!m[k])m[k]=o}
    if(m.Hips&&m.LeftUpLeg&&!isUnder(m.LeftUpLeg,m.Hips)){let p=m.LeftUpLeg.parent;while(p&&!isUnder(m.RightUpLeg,p))p=p.parent;if(p&&p.isBone)m.Hips=p}
    if(!m.Hips&&m.LeftUpLeg&&m.RightUpLeg){let p=m.LeftUpLeg.parent;while(p&&!isUnder(m.RightUpLeg,p))p=p.parent;if(p)m.Hips=p}
    const top=m.Neck||m.Head||m.LeftArm;const chain=spine.filter(b=>!top||isUnder(top,b));chain.forEach((b,i)=>m['Spine'+(i||'')]=b)
  }
  return m}
function isUnder(o,a){while(o){if(o===a)return true;o=o.parent}return false}
export function missing(m){return NEED.filter(k=>!m[k]).map(k=>{const s=k.replace(/^(Left|Right)/,'');return (RU[s]||s)+(/^Left/.test(k)?' (левая сторона)':/^Right/.test(k)?' (правая сторона)':'')})}

// ---------- поза покоя и удлинение ног ----------
// Запекает вершины в мир в позе покоя. legK удлиняет всё, что ниже таза.
export function bakeRest(root,map,legK){
  root.updateMatrixWorld(true);
  const bones=new Set();root.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.bones.forEach(b=>bones.add(b))});
  const wp=o=>o.getWorldPosition(V());
  const hy=(wp(map.LeftUpLeg).y+wp(map.RightUpLeg).y)/2;
  const box=new T.Box3().setFromObject(root,true),floor=box.min.y,add=(legK-1)*(hy-floor);
  const f=y=>y>=hy?y+add:hy+add-(hy-y)*legK;
  const jobs=[],m4=new T.Matrix4(),acc=new T.Matrix4(),v=V(),n=V(),nm=new T.Matrix3();let morph=false;
  root.traverse(o=>{if(o.isSkinnedMesh&&Object.keys(o.geometry.morphAttributes).length)morph=true});
  if(morph)return false;
  const seen=new Map();
  root.traverse(o=>{if(!o.isSkinnedMesh)return;
    const g=o.geometry.clone(),P=g.attributes.position,N=g.attributes.normal,I=g.attributes.skinIndex,W=g.attributes.skinWeight;
    const pos=new Float32Array(P.count*3),nor=N?new Float32Array(P.count*3):null;
    const mats=o.skeleton.bones.map((b,i)=>new T.Matrix4().multiplyMatrices(b.matrixWorld,o.skeleton.boneInverses[i]).multiply(o.bindMatrix));
    for(let i=0;i<P.count;i++){const e=acc.elements;e.fill(0);let s=0;
      for(let k=0;k<4;k++){const w=W.getComponent(i,k);if(!w)continue;const M=mats[I.getComponent(i,k)];if(!M)continue;s+=w;for(let q=0;q<16;q++)e[q]+=M.elements[q]*w}
      if(s)for(let q=0;q<16;q++)e[q]/=s;else acc.copy(o.matrixWorld);
      v.fromBufferAttribute(P,i).applyMatrix4(acc);pos[i*3]=v.x;pos[i*3+1]=f(v.y);pos[i*3+2]=v.z;
      if(nor){n.fromBufferAttribute(N,i).applyMatrix3(nm.setFromMatrix4(acc)).normalize();nor[i*3]=n.x;nor[i*3+1]=n.y;nor[i*3+2]=n.z}}
    g.setAttribute('position',new T.BufferAttribute(pos,3));if(nor)g.setAttribute('normal',new T.BufferAttribute(nor,3));if(g.attributes.tangent)g.deleteAttribute('tangent');
    jobs.push([o,g])});
  // кости: новые места по той же формуле, сверху вниз
  const order=[];root.traverse(o=>{if(bones.has(o))order.push([o,wp(o)])});
  for(const [b,p] of order){p.y=f(p.y);b.parent.updateWorldMatrix(true,false);b.position.copy(b.parent.worldToLocal(p));b.updateMatrixWorld(true)}
  root.updateMatrixWorld(true);
  for(const [o,g] of jobs){o.geometry=g;g.computeBoundingBox();g.computeBoundingSphere();
    let sk=seen.get(o.skeleton);if(!sk){sk=new T.Skeleton(o.skeleton.bones);seen.set(o.skeleton,sk)}
    o.bind(sk,new T.Matrix4())}
  return true}

// ---------- сам перенос ----------
const basis=(a,b)=>{ // первая ось a, вторая ~b
  const x=a.clone().normalize(),y=b.clone().addScaledVector(x,-b.dot(x)).normalize(),z=V().crossVectors(x,y);
  return Q().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z))};
const between=(a,b)=>Q().setFromUnitVectors(a.clone().normalize(),b.clone().normalize());
const LIM=(q,ref,max)=>{const a=q.angleTo(ref);return a>max?ref.clone().slerp(q,max/a):q};
const C={Left:{sh:11,el:13,wr:15,pk:17,ix:19,hip:23,kn:25,an:27,he:29,to:31},Right:{sh:12,el:14,wr:16,pk:18,ix:20,hip:24,kn:26,an:28,he:30,to:32}};
export class Rig{
  constructor(holder,model,map){
    Object.assign(this,{holder,model,map});holder.updateMatrixWorld(true);
    this.order=[];model.traverse(o=>{for(const k in map)if(map[k]===o)this.order.push(k)});
    this.W0={};this.P0={};this.L0={};
    for(const k in map){this.W0[k]=map[k].getWorldQuaternion(Q());this.P0[k]=map[k].getWorldPosition(V());this.L0[k]=map[k].quaternion.clone()}
    this.hip0=map.Hips.position.clone();
    const P=this.P0,X=P.LeftArm.clone().sub(P.RightArm),U=(P.Neck||P.Head||P.LeftArm.clone().add(P.RightArm).multiplyScalar(.5)).clone().sub(P.Hips);
    this.B0=basis(X,U);                      // x влево от бойца, y вверх, z вперёд
    const ax=(x,y,z)=>V(x,y,z).applyQuaternion(this.B0);
    this.spines=Object.keys(map).filter(k=>/^Spine\d*$/.test(k)).sort();
    this.r={};
    for(const s of ['Left','Right']){const L=s==='Left'?1:-1,Td=ax(L,0,0),Th=ax(0,-L,0),dn=ax(0,-1,0),hx=ax(1,0,0),fw=ax(0,0,1);
      const ua=P[s+'ForeArm'].clone().sub(P[s+'Arm']),fa=P[s+'Hand'].clone().sub(P[s+'ForeArm']),th=P[s+'Leg'].clone().sub(P[s+'UpLeg']),sh=P[s+'Foot'].clone().sub(P[s+'Leg']);
      const h=Th.clone().applyQuaternion(between(Td,ua)),hf=h.clone().applyQuaternion(between(ua,fa)),kh=hx.clone().applyQuaternion(between(dn,th)),sd=fw.clone().applyQuaternion(between(Td,fa));
      this.r[s]={ua,fa,th,sh,h,kh,iUA:basis(ua,h).invert(),iFA:basis(fa,hf).invert(),iTH:basis(th,kh).invert(),iSH:basis(sh,kh).invert(),iHA:basis(fa,sd).invert(),iFT:basis(fw,hx).invert()}}
    this.leg=P.LeftUpLeg.distanceTo(P.LeftLeg)+P.LeftLeg.distanceTo(P.LeftFoot);
    this.hipH=P.Hips.y;
    this.cont=[];for(const k in map){const y=P[k].y;const r=/Foot|Toe/.test(k)?Math.max(0,y):/Leg$/.test(k)?.07:/Hand|ForeArm/.test(k)?.05:/Head|Hips|Spine|Arm|Shoulder|Neck/.test(k)?.12:null;if(r!=null)this.cont.push([k,r])}
    this.D={};this.reset()}
  reset(){this.sup=null;this.off=V();this.hold={}}
  rest(){for(const k in this.map)this.map[k].quaternion.copy(this.L0[k]);this.map.Hips.position.copy(this.hip0);this.holder.updateMatrixWorld(true)}
  // P: 33 вектора (x вправо по кадру, y вверх, z к камере), vis: видимость
  solve(P,vis){
    const D=this.D,B0i=this.B0.clone().invert(),mid=(a,b)=>P[a].clone().add(P[b]).multiplyScalar(.5),sub=(a,b)=>P[a].clone().sub(P[b]);
    const up=mid(11,12).sub(mid(23,24)).normalize();
    const bod=(x,u)=>basis(x,u).multiply(B0i);
    const pu=up.clone().lerp(V(0,1,0),.35*Math.max(0,up.y)).normalize();
    D.Hips=bod(sub(23,24),pu);const chest=bod(sub(11,12),up);
    const n=this.spines.length;this.spines.forEach((k,i)=>D[k]=D.Hips.clone().slerp(chest,(i+1)/n));
    const ch=n?chest:D.Hips;
    { // голова: уши и нос
      const hx=sub(7,8),hz=P[0].clone().sub(mid(7,8));let hd=ch;
      if(hx.length()>.02&&hz.length()>.02){const x=hx.normalize(),z=hz.addScaledVector(x,-hz.dot(x)).normalize();z.applyAxisAngle(x,-.30);const y=V().crossVectors(z,x);hd=LIM(bod(x,y),ch,1.15)}
      if((vis[0]||0)<.3)hd=ch;D.Neck=ch.clone().slerp(hd,.4);D.Head=LIM(ch.clone().slerp(hd,1.3),ch,1.2)}
    for(const s of ['Left','Right']){const c=C[s],r=this.r[s];
      D[s+'Shoulder']=ch;
      // рука
      const lost=vis[c.el]<.15,lw=vis[c.wr]<.15;
      const ua=sub(c.el,c.sh),fa=sub(c.wr,c.el);
      if(lost)ua.copy(this.hold[s+'ua']||V(s==='Left'?.25:-.25,-1,0).applyQuaternion(ch));else this.hold[s+'ua']=ua.clone();
      if(lw||lost)fa.copy(this.hold[s+'fa']||ua);else this.hold[s+'fa']=fa.clone();
      ua.normalize();fa.normalize();
      const h=this.hinge(ua,fa,r.ua,r.h,ch,.25,.7,false);
      D[s+'Arm']=basis(ua,h).multiply(r.iUA);
      const hf=h.clone().applyQuaternion(between(ua,fa));let F=basis(fa,hf).multiply(r.iFA);
      let H=F;const pd=mid(c.pk,c.ix).sub(P[c.wr]),ps=sub(c.ix,c.pk);
      if(vis[c.ix]>.5&&vis[c.wr]>.5&&pd.length()>.02&&ps.length()>.01){
        H=LIM(basis(pd,ps).multiply(r.iHA),F,1.9);H=F.clone().slerp(H,.75);
        const q=H.clone().multiply(F.clone().invert()),k=q.x*fa.x+q.y*fa.y+q.z*fa.z,t=new T.Quaternion(fa.x*k,fa.y*k,fa.z*k,q.w);
        if(t.length()>1e-4){t.normalize();F=Q().slerp(t,.5).multiply(F)}}
      D[s+'ForeArm']=F;D[s+'Hand']=H;
      // нога
      const th=sub(c.kn,c.hip),sh=sub(c.an,c.kn);const lk=vis[c.kn]<.2,la=vis[c.an]<.2;
      if(lk)th.copy(this.hold[s+'th']||V(0,-1,0));else this.hold[s+'th']=th.clone();
      if(la||lk)sh.copy(this.hold[s+'sh']||V(0,-1,0));else this.hold[s+'sh']=sh.clone();
      th.normalize();sh.normalize();
      const kh=this.hinge(th,sh,r.th,r.kh,D.Hips,.2,.55,true);
      D[s+'UpLeg']=basis(th,kh).multiply(r.iTH);
      const kh2=kh.clone().applyQuaternion(between(th,sh));const S=basis(sh,kh2).multiply(r.iSH);D[s+'Leg']=S;
      const fd=sub(c.to,c.he);let Ft=S;
      if(vis[c.to]>.4&&fd.length()>.03)Ft=LIM(basis(fd,kh2).multiply(r.iFT),S,1.0);
      D[s+'Foot']=S.clone().slerp(Ft,.85);D[s+'ToeBase']=D[s+'Foot']}
    return D}
  hinge(a,b,a0,h0,par,lo,hi,knee){
    const d=a0.clone().applyQuaternion(par),q=between(d,a),hf=h0.clone().applyQuaternion(par).applyQuaternion(q);
    const c=V().crossVectors(a,b),s=c.length();if(s<1e-4)return hf;c.divideScalar(s);
    let w=smooth(lo,hi,s);const dt=c.dot(hf);if(knee)w*=smooth(-.1,.4,dt);else if(dt<-.6)w*=smooth(-1,-.6,dt);
    const h=hf.multiplyScalar(1-w).addScaledVector(c,w);return h.lengthSq()<1e-4?c:h.normalize()}
  // k: доля приближения к цели (1 = сразу); jump: высота прыжка, м; walk: ставить опорную стопу
  apply(k=1,jump=0,walk=false,shiftX=0){
    const wq=new Map([[this.model.parent,this.model.parent.getWorldQuaternion(Q())]]);
    const get=o=>{let q=wq.get(o);if(!q){q=get(o.parent).clone().multiply(o.quaternion);wq.set(o,q)}return q};
    for(const n of this.order){const d=this.D[n];if(!d)continue;const b=this.map[n],loc=get(b.parent).clone().invert().multiply(d).multiply(this.W0[n]);
      if(k<1)b.quaternion.slerp(loc,k);else b.quaternion.copy(loc);wq.delete(b)}
    const hip=this.map.Hips;hip.position.copy(this.hip0);this.holder.updateMatrixWorld(true);
    let lo=1e9;const v=V();for(const [n,r] of this.cont){v.setFromMatrixPosition(this.map[n].matrixWorld);lo=Math.min(lo,v.y-r)}
    if(walk){let best=null,by=1e9;const pos={};
      for(const n of ['LeftFoot','RightFoot','LeftToeBase','RightToeBase']){if(!this.map[n])continue;const p=pos[n]=V().setFromMatrixPosition(this.map[n].matrixWorld);const y=p.y-this.P0[n].y-(n===this.sup?.035:0);if(y<by){by=y;best=n}}
      if(this.prev&&this.sup&&jump<.03){this.off.x+=this.prev[this.sup].x-pos[this.sup].x;this.off.z+=this.prev[this.sup].z-pos[this.sup].z}
      else if(this.prev)this.off.x+=shiftX;
      this.sup=best;this.prev=pos}else{this.prev=null;this.off.set(0,0,0)}
    const w=V().setFromMatrixPosition(hip.matrixWorld);
    w.y+=jump-lo;w.x+=this.off.x;w.z+=this.off.z;
    if(k<1&&this.ly!=null)w.y=this.ly+(w.y-this.ly)*Math.min(1,k*1.3);this.ly=w.y;
    hip.position.copy(hip.parent.worldToLocal(w));hip.updateMatrixWorld(true)}
}
