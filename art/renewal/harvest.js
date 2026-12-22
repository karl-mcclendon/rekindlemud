import { tint, pick, rand, TAU } from '../../web/town/geometry.ts'
import { lantern, timber, iron, brass } from '../../web/town/furnishings.ts'

export function canopy(g) {
  const strips=9
  const w=3.263
  const point=(u,v,h=0)=>[(u/strips-.5)*w,3.31-.584*v-.217*Math.sin(v*3.14)-.153*Math.sin(Math.PI*u/strips)+h,-1.74+1.86*v]
  for(let i=0;i<strips;i++) {
    const color=i%2===0?0x853729:0xc08b62
    for(let j=0;j<8;j++) {
      const a=j/8,b=(j+1)/8
      const dye=tint(color,.056)
      for(const k of [0,.5]) {
        const y=k===0?.042:0
        g.face([point(i+k,a,y),point(i+k+.5,a,.042-y),point(i+k+.5,b,.042-y),point(i+k,b,y)],dye)
      }
    }
    const lip=(u,h)=>point(i+u,1,h+.021)
    g.face([lip(0,0),lip(1,0),lip(1,-.216),lip(.5,-.333),lip(0,-.216)],color)
    g.beam(lip(0,-.193),lip(.5,-.288),.021,0xe1b26c)
    g.beam(lip(1,-.193),lip(.5,-.288),.021,0xe1b26c)
    g.beam(point(i,1,-.013),point(i+1,1,-.013),.073,timber)
  }
  for(const s of [-1,1]){
    g.beam([s*1.407,2.567,-.157],point(s<0?0:strips,1),.073,timber)
    g.beam([s*1.407,3.24,-1.63],point(s<0?0:strips,0),.073,timber)
  }
  for(let i=0;i<3;i++) {
    const x=-1.229+i*.298
    const y=rand(2.155,2.29)
    g.beam([x,y,.059],[x,2.71,.059],.021,0xaa7949)
    for(let j=0;j<13;j++){
      const u=x+rand(-.108,.108), v=rand(-.072,.143)
      const end=rand(.256,.519)
      g.face([[x,y,.063],[u-.079,y-.256,v],[u,y-end,v],[u+.061,y-.211,v+.071]],tint(pick([0x4e5e32,0x77732c,0x687344]),.27))
      if(i%2) g.rock(u,y-end,v,.047,.088,.057,tint(0x983326))
    }
    g.box(x,y-.071,.067,.127,.057,.126,0xb88c51)
  }
}

function squash(g,x,y,z,r,c) {
  for(let i=0;i<7;i++) {
    const a=TAU*i/7
    g.rock(x+r*.542*Math.cos(a),y+r*.716,z+r*.542*Math.sin(a),r*.541,r*.779,r*.527,tint(c,.2))
  }
  g.beam([x,y+r,z],[x+.27*r,y+1.749*r,z],r*.19,0x536431)
}

export function bushels(g) {
  g.shade(0,0,0,1.77,1.66)
  for(let i=0;i<14;i++){
    const a=i*TAU/14
    const p=(h,r)=>[r*Math.cos(a),h,r*Math.sin(a)]
    g.beam(p(0,.337),p(.571,.452),.069,tint(0x985c33,.226),.19)
    for(const h of [.144,.42,.547]){
      const r=.36+.199*h
      g.beam(p(h,r),[r*Math.cos(a+TAU/14),h,r*Math.sin(a+TAU/14)],.047,0x684326)
    }
  }
  g.rock(0,.401,0,.432,.158,.441,0x4a3425)
  for(let i=0;i<21;i++){
    const r=.344*Math.sqrt(i/21), a=i*2.4
    g.rock(r*Math.cos(a),.659-r*.345,r*Math.sin(a),.109,.104,.098,tint(pick([0xb04622,0x97301c,0xce6828]),.161))
  }
  squash(g,.444,0,.486,.302,0xba5823)
  squash(g,-.076,0,.693,.204,0xe79939)
  squash(g,-.591,0,.194,.287,0x778048)
}

export function sign(g) {
  g.box(0,0,.791,.126,.152,1.668,timber)
  g.beam([0,-.776,0],[0,0,.719],.105,timber)
  g.box(0,0,1.631,.194,.221,.171,brass,0,.59)
  for(const z of [.592,1.331]) g.beam([0,0,z],[0,-.427,z],.032,iron)
  g.local(0,-.876,.961,-Math.PI/2,()=>{
    for(let i=-2;i<=2;i++) g.box(0,.179*i,0,1.25-.119*Math.abs(i),.172,.146,tint(0x344b42))
    for(const s of [-1,1]) {
      g.box(0,s*.402,0,1.121,.084,.199,0xa37438)
      g.rock(0,0,s*.088,.45,.217,.046,0xe0ac58)
      for(let i=-1;i<=1;i++) g.beam([i*.161-.072,.123,s*.139],[i*.161+.042,-.041,s*.139],.036,0x95612b)
    }
  })
  g.box(0,-.235,1.583,.047,.431,.041,iron)
  lantern(g,0,-.676,1.583)
}
