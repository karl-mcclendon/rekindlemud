import { Shapes, tint, pick, rand, resetSeed, TAU } from '../../web/town/geometry.ts'
import { boughs, foliage } from '../../web/town/boughs.ts'

const leafColors=[0x486337,0x6e803d,0x868942,0x374f37,0x4d643b]
const petals=[0xebba56,0xf7ddaa,0xb84127,0xc86421]

function leaf(g,x,y,z,a,length,drop,col) {
  const p=(t,w,h=0)=>[x+length*(t*Math.cos(a)-w*Math.sin(a)),y+drop*t+h*length,z+length*(t*Math.sin(a)+w*Math.cos(a))]
  const base=p(0,0), fold=p(.43,0,.207), tip=p(1,0)
  for(const s of [-1,1]) {
    const edge=p(.417,.237*s,.042)
    g.face([base,fold,edge],col)
    g.face([fold,tip,edge],col)
  }
}

export function windowBox(g) {
  g.box(0,.071,0,1.65,.245,.477,0x744122)
  g.box(0,.21,0,1.741,.07,.534,0x9a5a32)
  for(const s of [-1,1]) {
    g.box(s*.617,.054,.011,.081,.294,.494,0x423538)
    g.beam([s*.617,-.47,-.213],[s*.617,-.057,.182],.105,0x522f21)
  }
  for(let i=0;i<45;i++) {
    const x=rand(-.76,.76)
    leaf(g,x,.221,rand(-.1,.215),rand(0,3.14),rand(.15,.341),rand(-.251,.36),pick(leafColors))
    if(i%3===0) {
      const h=rand(.439,.664)
      g.beam([x,.225,0],[x,h,.154],.018,0x63703d)
      g.rock(x,h,.154,.076,.069,.083,tint(pick(petals)))
    }
  }
}

export function vines(g) {
  for(let j=0;j<5;j++) {
    let x=0
    const top=rand(3.8,6.36)
    const dx=j<3?rand(.54,3.41):rand(-.48,.16)
    let last=[x,0,0]
    for(let i=0;i<28;i++) {
      const t=i/27
      x=dx*Math.pow(t,4)+.13*Math.sin(12*t+j*2)
      const y=t*top+.139
      const z=.098*Math.cos(13*t+j)
      const pos=[x,y,z]
      g.beam(last,pos,.047,0x493722)
      last=pos
      for(let k=0;k<5;k++) leaf(g,x,y,z,rand(-.4,3.7),rand(.136,.341),rand(-.286,.12),pick(leafColors))
    }
  }
}

function clump(mesh,x,y,z,size,flower) {
  const root=[x,y,z]
  for(let j=0;j<12;j++) {
    const a=rand(0,TAU)
    const wind=rand(.02,.33)
    const h=rand(.46,1.13)*size
    const p=(t,w)=>[x+h*(Math.cos(a)*t*t*.676-w*Math.sin(a)-wind*t),y+h*t,z+h*(Math.sin(a)*t*t*.687+w*Math.cos(a)+wind*t*2)]
    const l=p(.472,-.082), r=p(.472,.082)
    mesh.face(root,[root,l,r],pick(leafColors))
    mesh.face(root,[l,r,p(1,0)],tint(pick([0x768444,0x6b873f,0x9a9b50,0xb09b4e,0x758344]),.25))
  }
  if(!flower) return
  const h=size*rand(.89,1.38)
  const head=[x-.067,y+h,z+.131]
  mesh.face(root,[root,[x+.035,y,z],head],0x7b803e)
  for(let i=0;i<5;i++) {
    const p=a=>[head[0]+.064*Math.cos(a),head[1]+rand(0,.048),head[2]+.064*Math.sin(a)]
    mesh.face(root,[head,p(i*TAU/5),p((i+1)*TAU/5)],flower)
  }
}

export function gardens(town,clock) {
  const mesh=boughs()
  const g=new Shapes()
  resetSeed(86,97)
  const plots=[
    [99.47,82.29,.75,1.42,.38],[99.85,86,1.1,2.77,.51],[99.84,89.2,.746,1.72,.39],
    [99.96,93.17,.48,3.54,.29],[99.99,99.04,.73,3.29,.48],[99.51,103.08,1.02,2.68,.47],
    [97.81,106.22,1.29,2.33,.55],[93.23,79.3,1.21,2.12,.49],
    [91.82,103.39,1.11,1.94,.48],[91.38,106.27,.67,1.16,.33],
    [92.18,91.57,.359,1.74,.284],[92.191,98.55,.315,.81,.239],
    [98.37,71.74,1.39,1.85,.483],[98.51,78.51,1.46,1.55,.454],
    [111.08,70.79,1.37,2.26,.476],[111.637,80.59,1.44,2.78,.573],
    [109.68,78.25,.43,.93,.396],[100.32,72.46,.511,.847,.28]
  ]
  for(const [cx,cz,w,d,h] of plots) {
    for(let i=0;i<16+w*d*20;i++) {
      const a=rand(0,TAU), r=Math.sqrt(rand(0,1))
      const x=cx+Math.cos(a)*w*r, z=cz+Math.sin(a)*d*r
      const y=town.height(x,z)
      if (Math.abs(y-town.height(cx,cz))>.48) continue
      const size=h*rand(.65,1.34)*(1-.61*r*r)
      clump(mesh,x,y-.044,z,size,i%4===1?pick(petals):null)
      if(i%3===0) {
        g.shade(x,y,z,.697)
        g.rock(x,y-.024,z,size*.68,size*.23,size*.931,tint(pick(leafColors),.277))
      }
    }
  }
  for (const [x,z] of [[99,95.4],[97.89,97.37],[93.11,102.7],[96.07,85.71],[99.17,91.03],[97.2,73.11],[111,76.4]]) {
    for(let i=0;i<42;i++){
      const u=x+rand(-1.47,1.15), v=z+rand(-1.43,1.46)
      const y=town.height(u,v)
      leaf(g,u,y+.028,v,rand(0,TAU),rand(.068,.196),.007,pick([0xaf5f28,0xe19932,0xd78421,0x94632e]))
    }
  }
  g.finish(town.scene)
  mesh.finish(town.scene,foliage(clock))
}

export function rowan(g,mesh,x,y,z,height) {
  resetSeed(Math.round(x),Math.round(z),142)
  const trunk=t=>[x+height*(.043*Math.sin(t*6)-.126*t*t),y+t*height,z+height*(.171*t*t-.047*Math.sin(t*6))]
  const bark=0x463029
  for(let i=0;i<8;i++) g.beam(trunk(i/8),trunk((i+1)/8),height*(.062-i*.0076),bark)
  for(let i=0;i<15;i++) {
    const f=i/15
    const a=i*2.399
    const length=height*(.375-.274*f)*rand(.634,1.15)
    const from=trunk(.334+.625*f)
    const p=(t,k,h)=>[from[0]+length*(t*Math.cos(a)-k*Math.sin(a)-.17*t),from[1]+length*h,from[2]+length*(t*Math.sin(a)+k*Math.cos(a)+.34*t)]
    const elbow=p(.53,.13,rand(.114,.466))
    const end=p(1,0,rand(.476,.891))
    g.beam(from,elbow,.029*height*(1-.74*f),bark)
    g.beam(elbow,end,.015*height*(1-.67*f),bark)
    for(let j=0;j<4;j++) {
      const angle=j*2.4+a
      const span=height*rand(.081,.149)*(1-.17*f)
      const cx=end[0]+span*Math.cos(angle),cy=end[1]+rand(-.31,.76)*span,cz=end[2]+span*Math.sin(angle)
      const root=[cx,cy,cz]
      g.beam(end,root,span*.064,bark)
      const tone=pick([0xbe6320,0xcb8223,0xb2611c,0xa65321,0x973c1f])
      const edge=pick([0xcc8832,0xe2a13c,0xcc7d27,0xc8681f])
      const pos=(a,r,h)=>[cx+span*(Math.sin(a)*r-h*.29),cy+h*span,cz+span*(Math.cos(a)*r+h*.42)]
      for(let k=0;k<10;k++) {
        const t=k*TAU/10
        const l=pos(t,1,0),r=pos(t+TAU/10,1,0)
        mesh.face(root,[l,r,pos(0,0,.535)],tint(tone,.25))
        mesh.face(root,[l,r,pos(0,0,-.49)],tint(0x77371a,.334))
      }
      for(let k=0;k<75;k++) {
        const t=rand(0,TAU)
        const u=rand(-.5,.722)
        const r=rand(.752,1.31)*Math.sqrt(1-1.5*u*u)
        const v=rand(.16,.49)
        const tip=pos(t+.086,r+rand(.173,.458),u+rand(-.25,.08))
        const hue=u>.27?edge:u>-.22?tone:0x853d1b
        mesh.face(root,[pos(t-v,r*.738,u),pos(t+v,r*.721,u+.066),tip],tint(hue,.312))
      }
    }
  }
  g.shade(x,y,z,height*.49)
}
