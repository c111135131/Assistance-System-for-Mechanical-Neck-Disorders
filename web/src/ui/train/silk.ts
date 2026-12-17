import type {GameId} from '../../games/types';
import {fibres} from '../fibres';

const {sin,cos,PI}=Math;
const tau=PI*2;
type Point=[number,number];

export function mountCover(canvas:HTMLCanvasElement,game:GameId,light:boolean,reduce:boolean){
 const ctx=canvas.getContext('2d')!;
 const root=canvas.closest<HTMLElement>('.level-cover,.game-intro-art')!;
 const strands=game==='chinTuck'?fibres(true).filter(l=>!l.gear):[];
 const ink=light?'#172332':'#eef5ff';
 let frame=0,active=false,visible=true,progress=0,time=0,last=0,touchTimer=0;
 function stroke(alpha:number,width=1){
  ctx.globalAlpha=alpha;ctx.lineWidth=width;ctx.stroke();
 }
 function curve(n:number,point:(u:number)=>Point,opacity:number,width=1){
  ctx.beginPath();
  for(let i=0;i<=n;i++)ctx.lineTo(...point(i/n));
  stroke(opacity,width);
 }
 function flare(x:number,y:number,r:number){
  ctx.beginPath();
  for(let i=0;i<4;i++){
   const a=i*PI/2,b=a+PI/2;
   ctx.lineTo(x+r*cos(a),y+r*sin(a));
   ctx.quadraticCurveTo(x+r*.07*(cos(a)+cos(b)),y+r*.07*(sin(a)+sin(b)),x+r*cos(b),y+r*sin(b));
  }
  ctx.globalAlpha=.93;ctx.fill();
 }
 function trail(){
  for(let i=0;i<27;i++){
   const f=i/26;
   curve(110,u=>[-790+u*798,65-145*sin(u*PI)+68*sin(u*tau+f*1.6+time*.55)*(1-u)+80*f*(1-u)-42*u],.13+.28*f,.95);
  }
 }
 function star(){
  trail();
  ctx.rotate(-.13+sin(time)*.05);
  for(let j=0;j<68;j++){
   const f=j/68;
   curve(200,u=>{
    const a=tau*u-PI/2+f*.24;
    const spoke=1-Math.abs((u*5%1)-.5)*2;
    const r=(242-180*f)*(.43+.57*(1-spoke)**2.15);
    return [cos(a)*r,sin(a)*r];
   },.18+.45*(.5+.5*sin(j*.29-time*3)),1.35);
  }
  for(const [x,y,r] of [[-263,-137,19],[234,-142,27],[202,136,13],[-132,221,10],[-325,20,11],[0,0,39]]){
   flare(x,y,r*(1+progress*.46*sin(time*5+x)));
  }
 }
 function jewel(){
  for(let i=0;i<15;i++){
   const f=(i/15+time*.18)%1;
   ctx.beginPath();ctx.ellipse(0,189,39+f*290,7+f*57,0,0,tau);
   stroke((1-f)*.65,1.5);
  }
  ctx.save();ctx.translate(0,-24+sin(time*1.9)*8);
  const ring=(i:number,r:number,y:number):Point=>{
   const a=i*tau/10+.14+time*.47;
   return [r*cos(a),y+r*sin(a)*.23];
  };
  for(let i=0;i<10;i++){
   const a=ring(i,131,-164),b=ring(i+1,131,-164);
   const c=ring(i-.5,228,-43),d=ring(i+.5,228,-43);
   const bottom:Point=[0,195];
   ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.lineTo(...d);ctx.lineTo(...c);ctx.closePath();stroke(.78,2.1);
   for(const [p,q,v] of [[a,b,d],[c,d,a],[c,d,bottom]]){
    for(let j=0;j<13;j++){
     const f=j/13;
     ctx.beginPath();ctx.moveTo(...v);ctx.lineTo(p[0]+(q[0]-p[0])*f,p[1]+(q[1]-p[1])*f);
     stroke(j===0?.86:.23+.13*sin(i*3+time),j===0?2:1.1);
    }
   }
  }
  flare(...ring(3,131,-164),22);flare(...ring(.5,228,-43),14);ctx.restore();
 }
 function butterfly(){
  trail();
  ctx.rotate(.16);ctx.translate(0,-18+sin(time*2)*9);
  for(const side of [-1,1]){
   ctx.save();ctx.scale(side*(1-progress*.27*(1-cos(time*4))),1);
   for(let j=0;j<53;j++){
    const f=j/53;
    ctx.beginPath();ctx.moveTo(0,0);
    ctx.bezierCurveTo(55,-148+f*136,331-180*f,-297+f*249,257-f*120,-135+f*117);
    ctx.bezierCurveTo(225-f*101,-15+f*72,116-f*64,21+f*46,0,0);
    ctx.moveTo(0,8);
    ctx.bezierCurveTo(82+f*116,7+f*17,238-f*62,1+f*120,145-f*59,149-f*82);
    ctx.bezierCurveTo(73-f*11,243-f*136,40-f*27,111-f*74,0,8);
    stroke(.19+.34*(.5+.5*cos(f*17+time)),1.3);
   }
   ctx.beginPath();ctx.moveTo(0,-35);ctx.quadraticCurveTo(4,-93,54,-115);stroke(.86,2);
   flare(54,-115,6);ctx.restore();
  }
  ctx.beginPath();ctx.ellipse(0,7,7,65,0,0,tau);ctx.globalAlpha=.84;ctx.fill();
 }
 function head(){
  const tuck=progress*(.86+.14*cos(time*2));
  for(const {points,light:opacity} of strands){
   ctx.beginPath();
   for(const p of points){
    const neck=Math.max(0,Math.min(1,(p.y+1.56)/1.22));
    const weight=neck*neck*(3-2*neck);
    ctx.lineTo(132*(.37*p.x-.93*p.z+.25*tuck*weight),-131*p.y-9+5*tuck*weight*p.z);
   }
   stroke(opacity*.64,1.12);
  }
 }
 const paint={romCatch:star,relocation:jewel,butterfly,chinTuck:head}[game];
 function draw(){
  const w=canvas.width,h=canvas.height;
  ctx.resetTransform();ctx.clearRect(0,0,w,h);
  const scale=Math.min(w/1080,h/640);
  ctx.setTransform(scale,0,0,scale,w*.66,h*.47);
  ctx.strokeStyle=ctx.fillStyle=ink;paint();
 }
 function tick(now:number){
  frame=0;
  if(!visible||reduce)return;
  const dt=Math.min(.045,(now-last)/1000);last=now;
  progress=Math.min(1,Math.max(0,progress+(active?1:-1)*dt*2));
  time+=dt*progress;draw();
  if(active||progress>0)frame=requestAnimationFrame(tick);
 }
 function activate(next:boolean){
  active=next;
  if(!reduce&&visible&&!frame){last=performance.now();frame=requestAnimationFrame(tick)}
 }
 const events=new AbortController(),options={signal:events.signal};
 root.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')activate(true)},options);
 root.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')activate(false)},options);
 function play(){activate(true);clearTimeout(touchTimer);touchTimer=window.setTimeout(()=>activate(false),2100)}
 root.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse')play()},options);
 root.addEventListener('focus',()=>activate(true),options);
 root.addEventListener('blur',()=>activate(false),options);
 root.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();play()}},options);
 const resize=new ResizeObserver(()=>{
  const d=Math.min(2,devicePixelRatio);
  canvas.width=Math.round(canvas.clientWidth*d);canvas.height=Math.round(canvas.clientHeight*d);draw();
 });
 resize.observe(canvas);
 const io=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible&&active)activate(true)});
 io.observe(canvas);
 return ()=>{resize.disconnect();io.disconnect();clearTimeout(touchTimer);events.abort();cancelAnimationFrame(frame)};
}
