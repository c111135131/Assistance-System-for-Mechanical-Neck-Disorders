// Loft sections: height, half width, chin/forehead, nape. Front is +Z.
import { CatmullRomCurve3, Vector3 } from 'three';
export type Strand = { points: Vector3[]; light: number; gear: boolean };
const { sin, cos, PI } = Math;
const tau = PI*2;
export function fibres(compact: boolean) {
  const rows = [
    [1.86,.01,.01,-.01],[1.82,.31,.31,-.38],[1.7,.56,.58,-.68],
    [1.48,.76,.78,-.91],[1.19,.85,.89,-1.03],[.85,.86,.94,-1.08],
    [.52,.82,.95,-1.02],[.27,.77,.96,-.91],[.05,.69,.99,-.79],
    [-.14,.61,1,-.73],[-.32,.49,.96,-.7],[-.43,.425,.85,-.69],
    [-.49,.412,.65,-.68],[-.58,.415,.43,-.68],[-.8,.43,.3,-.7],
    [-1.15,.48,.29,-.77],[-1.55,.63,.35,-.95],[-2.1,1.13,.53,-1.16],[-2.8,2.5,.94,-1.44]
  ];
  const profile = (cols:number[]) => new CatmullRomCurve3(rows.map(r=>new Vector3(...cols.map(i=>r[i]))),false,'catmullrom',.5);
  const face=profile([0,1,2]),back=profile([0,1,3]);
  const strands: Strand[]=[];
  function add(points:Vector3[],light:number,gear=false){strands.push({points,light,gear})}
  const count=compact?220:410;
  const steps=compact?82:144;
  const slices=Array.from({length:steps+1},(_,i)=>{
    const u=i/steps;
    return {u,f:face.getPoint(u),b:back.getPoint(u).z};
  });
  for(let j=0;j<count;j++){
    const a=tau*j/count, phase=sin(7*a)+.35*cos(17*a);
    const points=slices.map(({u,f,b})=>{
      const t=a+1.65*u+.52*sin(6*u)+.11*phase*sin(5*u)+.08*sin(3*a+8*u);
      const sweep=Math.max(0,u-.69)**2;
      const r=1+.009*cos(31*a+7*u)+.012*sin(11*a-u*10);
      const z=(f.z+b)/2+cos(t)*(f.z-b)*.5*r;
      return new Vector3(f.y*sin(t)*r+17*sweep*sin(a*2+.7)+.12*sweep*phase,
        f.x+.15*sin(t+.3)*sin(PI*u)**2+.78*sweep*phase,z);
    });
    add(points,.14+.5*(.5+.5*sin(a*11+phase))**2+.22*(.5+.5*sin(j*52)));
  }
  // Transverse contour threads.
  for(let j=1;j<(compact?40:82);j++){
    const points=[];
    for(let i=0;i<=100;i++){
      const t=tau*i/100,u=j/(compact?42:84);
      const v=u+.045*sin(t*2+u*7)*sin(PI*u),f=face.getPoint(v),b=back.getPoint(v).z;
      points.push(new Vector3(f.y*sin(t),f.x+.15*sin(t+.3)*sin(PI*v)**2,(f.z+b)/2+cos(t)*(f.z-b)*.5));
    }
    add(points,.12);
  }
  function wire(...v:number[][]){add(v.map(([x,y,z])=>new Vector3(x,y,z)),.93,true)}
  function box(x:number,y:number,z:number,w:number,h:number,d:number){
    for(const k of [z-d,z+d])wire([x-w,y-h,k],[x+w,y-h,k],[x+w,y+h,k],[x-w,y+h,k],[x-w,y-h,k]);
    for(const i of [-w,w])for(const j of [-h,h])wire([x+i,y+j,z-d],[x+i,y+j,z+d]);
  }
  for(let j=0;j<15;j++)add(Array.from({length:121},(_,i)=>{
    const t=tau*i/120;
    return new Vector3(.89*sin(t),.64+.019*j+.06*cos(t),1.055*cos(t)-.065);
  }),j%7?.43:1,true);
  box(0,.72,-1.18,.405,.31,.115);
  for(const x of [-.45,.45])for(const y of [.53,.9])box(x,y,-1.17,.045,.06,.025);
  wire([0,.55,-1.30],[0,.9,-1.30],[-.095,.79,-1.30],[.095,.79,-1.30],[0,.9,-1.30]);
  box(.416,.72,-1.19,.015,.076,.04);
  box(.873,.8,.18,.042,.094,.131);
  wire([.91,.8,.19],[.89,1,.16],[.78,1.07,-.49],[.44,.8,-1.14],[.5,.38,-1.29],[.46,.15,-1.37]);
  return strands;
}
