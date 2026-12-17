import * as T from 'three';
import { fibres } from './fibres';
import { poseHub } from '../core/pose/PoseHub';
import type { GameId } from '../games/types';
export type Mode='home'|'device'|'intro'|GameId;
export function mount(canvas:HTMLCanvasElement,mode:Mode,reduce:boolean,light:boolean,focus:boolean,live:boolean){
 delete canvas.dataset.invalid;
 const small=innerWidth<800||navigator.hardwareConcurrency<=4;

 const gl=canvas.getContext('webgl2',{alpha:true,antialias:true});
 const lines=fibres(small||!gl);
 const renderer=gl?new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true}):null;
 const ctx=renderer?null:canvas.getContext('2d');
 const scene=new T.Scene(),cam=new T.OrthographicCamera(-2,2,2,-2,.01,50);
 cam.position.z=8;
 // Adjacent segments share their endpoints. Avoid allocating an array per vertex.
 const geo=new T.BufferGeometry();
 if(renderer){
  const count=lines.reduce((n,line)=>n+line.points.length,0);
  const pos=new Float32Array(count*3),props=new Float32Array(count*3);
  const indices=new Uint32Array((count-lines.length)*2);
  let vertex=0,index=0;
  for(const {points,light:lum,gear} of lines){
   for(let j=0;j<points.length;j++,vertex++){
    points[j].toArray(pos,vertex*3);
    props[vertex*3]=lum;
    props[vertex*3+1]=+gear;
    props[vertex*3+2]=j/(points.length-1);
    if(j){indices[index++]=vertex-1;indices[index++]=vertex}
   }
  }
  geo.setAttribute('position',new T.BufferAttribute(pos,3));
  geo.setAttribute('filament',new T.BufferAttribute(props,3));
  geo.setIndex(new T.BufferAttribute(indices,1));
 }
 const uniforms={time:{value:0},gear:{value:0},live:{value:+live},dark:{value:+!light}};
 const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms,
 vertexShader:`attribute vec3 filament;uniform float time,gear,live;varying float intensity;
 void main(){
 vec3 p=position;
 float tail=smoothstep(.65,1.,filament.z)*(1.-filament.y);
 p.x+=tail*.14*sin(3.*p.y+time*.63);
 vec4 v=modelViewMatrix*vec4(p,1.);
 float glow=.5+.5*sin(5.*p.y+3.*p.x+time*.73);
 float depth=smoothstep(-.86,.84,v.z+8.);
 float a=(.085+.78*depth)*(.54+.46*glow);
 intensity=filament.x*mix(a*(1.-gear*.65),gear*(.74+.26*glow),filament.y);
 intensity+=live*.18*pow(glow,6.);
 gl_Position=projectionMatrix*v;}`,
 fragmentShader:`uniform float dark;varying float intensity;
 void main(){gl_FragColor=vec4(mix(vec3(.055,.075,.1),vec3(.93,.955,1.),dark),intensity);}`});
 const mesh=new T.LineSegments(geo,mat);scene.add(mesh);
 let w=0,h=0,frame=0,visible=true,last=0;
 const interactive=mode==='home'||mode==='device';
 let yaw=mode==='home'||(mode==='intro'&&!reduce)?-1.04:mode==='device'?-2.45:0;
 let target=mode==='intro'?0:focus?-2.54:yaw,tilt=0,zoom=1,scale=1,drag=false,start=0,origin=0,shift=0;
 let hoverTilt=0;
 const events=new AbortController(),opts={signal:events.signal};
 const size=new ResizeObserver(()=>{
   w=canvas.clientWidth;h=canvas.clientHeight;
   const d=Math.min(devicePixelRatio,small?1.3:1.75);
   canvas.width=w*d;canvas.height=h*d;renderer?.setSize(canvas.width,canvas.height,false);
   dirty=true;cam.left=-2*w/h;cam.right=2*w/h;
 });
 size.observe(canvas);
 const observe=new IntersectionObserver(([e])=>{visible=e.isIntersecting});observe.observe(canvas);
 let pointerOver=false;
 canvas.addEventListener('pointerenter',e=>{pointerOver=e.pointerType==='mouse'},opts);
 canvas.addEventListener('pointerleave',()=>{pointerOver=false},opts);
 if(interactive&&!live){
   canvas.addEventListener('pointerdown',e=>{canvas.dataset.moved='no';drag=true;start=e.clientX;origin=target;canvas.setPointerCapture(e.pointerId)},opts);
   canvas.addEventListener('pointermove',e=>{
    if(drag){if(Math.abs(e.clientX-start)>4)canvas.dataset.moved='yes';target=origin+(e.clientX-start)*.013;}
    else if(!reduce&&e.pointerType==='mouse'){shift=(e.offsetX/w-.5)*.32;hoverTilt=(e.offsetY/h-.5)*.19}
   },opts);
   canvas.addEventListener('lostpointercapture',()=>drag=false,opts);
   canvas.addEventListener('pointerleave',()=>{shift=hoverTilt=0},opts);
   canvas.addEventListener('keydown',e=>{
     if(['ArrowLeft','ArrowRight','+','-','Home'].includes(e.key)){
       e.preventDefault();
       if(e.key==='Home'){target=0;zoom=1}
       else if(e.key.startsWith('Arrow'))target+=e.key==='ArrowRight'?.3:-.3;
       else zoom=T.MathUtils.clamp(zoom+(e.key==='+'?.12:-.12),.75,1.45)
     }
   },opts);
   canvas.addEventListener('wheel',e=>{
    if(e.ctrlKey||(!focus&&document.documentElement.scrollHeight>innerHeight+5&&document.activeElement!==canvas))return;
    const next=T.MathUtils.clamp(zoom-e.deltaY*.001,.75,1.45);
    if(next!==zoom){e.preventDefault();zoom=next}
   },{...opts,passive:false});
 }
 // Warm up once under the opening, then keep the first frame until it leaves.
 const opening=mode==='home'&&!live?document.querySelector('.opening'):null;
 let dirty=true;
 const v=new T.Vector3();
 function draw(ms:number){
   frame=requestAnimationFrame(draw);
   if(!visible||document.hidden||!w||!h||ms-last<(ctx?50:small?30:14))return;
   if(opening?.isConnected&&!dirty)return;
   last=ms;
   if(reduce&&!live&&!dirty&&yaw===target&&zoom*(focus?1.17:1)===scale)return;
   dirty=false;
   const t=reduce||live?0:ms*.001,k=reduce?1:.095;
   const pointing=pointerOver&&mode==='home'&&!reduce;
   yaw+=(target+shift-yaw)*k;tilt+=(hoverTilt-tilt)*k;
   scale+=((focus?1.17:1)*zoom-scale)*k;
   cam.zoom=scale;cam.updateProjectionMatrix();
   uniforms.time.value=t;uniforms.gear.value+=((focus||mode==='device'||live?1:pointing?.29:0)-uniforms.gear.value)*k;
   const m=mesh.rotation;
   m.set(tilt,yaw+.032*sin(t*.45),0,'YXZ');
   mesh.position.set(0,focus?-.26:.017*sin(t),0);
   if(!interactive&&mode!=='intro'){
    const wave=sin(t*1.7);
    m.y=mode==='chinTuck'?-1.33:wave*.44;
    m.x=mode==='butterfly'?.16*sin(t*2):mode==='romCatch'?.19*sin(t*1.1):0;
    if(mode==='romCatch')m.z=.13*sin(t*.83);
    if(mode==='relocation')m.y=.54*Math.max(0,wave);
    mesh.position.x=mode==='chinTuck'?.14*wave:0;
   }
   if(live){
    const a=poseHub.latest(),d=Math.PI/180;
    if(a&&poseHub.isLive()&&a.quality>0&&[a.flexion,a.rotation,a.lateral].every(Number.isFinite)){
      if(canvas.dataset.invalid)delete canvas.dataset.invalid;
      // 正面鏡像：左轉為正，鼻尖 (+Z) 應往畫面左側；右側彎為正，頭頂 (+Y) 應往右。
      m.set(a.flexion*d,-a.rotation*d,-a.lateral*d,'YXZ');
    }else{
      if(!canvas.dataset.invalid)canvas.dataset.invalid='true';
      return;
    }
   }
   if(renderer)renderer.render(scene,cam);
   else if(ctx){
    const f=canvas.height*scale/4;
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.strokeStyle=light?'#111':'#fff';
    for(const line of lines){
      if(line.gear&&!uniforms.gear.value)continue;
      ctx.globalAlpha=line.light*(line.gear?uniforms.gear.value:.36);
      ctx.beginPath();
      for(const p of line.points){v.copy(p).applyEuler(m).add(mesh.position);ctx.lineTo(canvas.width/2+v.x*f,canvas.height/2-v.y*f)}
      ctx.stroke()
    }
   }
 }

 const {sin}=Math;frame=requestAnimationFrame(draw);
 return ()=>{cancelAnimationFrame(frame);events.abort();size.disconnect();observe.disconnect();geo.dispose();mat.dispose();renderer?.dispose()};
}
