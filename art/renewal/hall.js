import { ashlar } from '../../web/town/hall-craft.ts'
import { windowBay } from '../../web/town/timber-house.ts'
import { tint, rand, TAU } from '../../web/town/geometry.ts'
import { lantern } from '../../web/town/furnishings.ts'
import { sweep, slates, dormer } from './roof.js'
import { windowBox, vines } from './garden.js'
import { sign } from './harvest.js'
import { birdFinial, carvedPost, foundation, lintel, postBase, strap } from './craft.js'
import { chimney } from '../../web/town/houses.ts'

const oak = 0x5c3826, heartwood = 0x8d502c, stone = 0x958169, iron = 0x292326, bronze = 0xad7844
const sides = [-1,1]
export const hallStandard = {x:-3.34, y:5.12, z:4.42, width:1.82}
export const hall = {w:7, height:6.35, rise:4.32, front:3.47, depth:16}
export const wing = {w:4, height:4.55, rise:3.12, front:1.49, depth:10}

export function hallSteps(g, front) {
  if (front < 3) return
  for(let j=0;j<2;j++) {
    const y=j*.16
    const d=1.911-j*.394
    const width=5.28-j*.379
    for(let i=-2;i<=2;i++) {
      const x=width*i/5
      const wear=Math.abs(i)===2?0:(i===0?.044:.018)
      ashlar(g,x,y,3.415+d/2-wear,width/5-.011,.16-wear*.53,d,0xb9aa91,.064+wear)
    }
  }
}

function door(g) {
  g.box(0,1.89,.164,3.32,3.36,.21,0x181311)
  for (const s of sides) {
    for (let i=0;i<6;i++) {
      g.box(s*(.144+i*.267),1.91,.254,.261,3.22,.117,tint(0x764029,.18))
    }
    for(const y of [.893,2.762]) strap(g,s,y)
    for(const y of [.469,3.36]) g.box(s*.819,y,.344,1.576,.091,.064,iron)
    const x=s*.52
    g.box(x,1.89,.34,.186,.186,.062,iron,0,0,Math.PI/4)
    const at = i => [x+.146*Math.sin(TAU*i/12),1.754+.15*Math.cos(TAU*i/12),.416]
    for(let i=0;i<12;i++) g.beam(at(i),at(i+1),.037,bronze)
    g.box(x,1.895,.382,.082,.075,.112,bronze)
  }
  g.box(0,3.68,.18,3.92,.307,.48,oak)
  g.box(0,3.89,.225,4.12,.112,.602,heartwood)
}

export function sheaf(g, size) {
  const gold=0xc49251
  const point=(x,y)=>[x*size,y*size,0]
  g.beam(point(0,-.55),point(0,.59),size*.071,gold)
  for(const s of sides) {
    for(let i=0;i<3;i++) {
      const y=i*.221-.31
      const reach=.86-.197*i
      const root=point(0,y)
      const joint=point(s*reach*.69,y+.156)
      const tip=point(s*reach,y+.43)
      g.beam(root,joint,.065*size,gold)
      g.beam(joint,tip,.046*size,gold)
      g.face([tip,joint,point(s*reach*.985,y+.234)],0xe4bc74)
      g.beam(joint,point(s*reach*1.24,y+.227),.041*size,gold)
    }
    g.beam(point(0,-.39),point(s*.34,-.56),.055*size,gold)
  }
  g.box(0,.63*size,0,.156*size,.156*size,.06,gold,0,0,Math.PI/4)
}

function rose(g,r) {
  const p=(i,t,z)=>[r*t*Math.cos(TAU*i/32),r*t*Math.sin(TAU*i/32),z]
  for(let i=0;i<32;i++) {
    g.face([[0,0,.035],p(i,1,.035),p(i+1,1,.035)],tint(0xff8a33,.182).multiplyScalar(2.1))
    g.beam(p(i,1,.096),p(i+1,1,.096),.16,oak,.214)
    g.beam(p(i,.845,.108),p(i+1,.845,.108),.045,bronze)
    if(i%4===0) {
      g.beam(p(i,.18,.096),p(i,1,.096),.062,oak)
      for(const s of sides) g.beam(p(i,.386,.112),p(i+s*2,.85,.112),.032,oak)
    }
  }
  g.box(0,0,.118,r*.348,r*.348,.123,oak,0,0,Math.PI/4)
  g.box(0,0,.201,r*.17,r*.17,.084,bronze,0,0,Math.PI/4)
}

function crest(g, size) {
  for(const s of sides) {
    const p=(x,y)=>[s*x*size,y*size,0]
    g.beam(p(-.59,-.34),p(.58,.44),.184*size,heartwood,.25)
    g.local(s*.62*size,.377*size,0,s===1?0:Math.PI,()=>birdFinial(g,size*.911))
  }
}

function porch(g) {
  g.box(0,1.936,.482,3.385,3.248,.963,0x35211b)
  g.local(0,0,.847,0,()=>door(g))
  for(const s of sides) {
    const x=s*2.047
    g.box(s*1.789,2.102,.759,.253,3.618,1.14,oak)
    postBase(g,x,1.286,.76)
    carvedPost(g,x,1.286,1.074,3.711,.601)
    g.box(x,4.052,.77,.614,.421,1.85,oak)
    g.beam([x,2.858,1.411],[s*1.011,3.908,1.411],.253,heartwood)
    g.beam([x,3.151,1.408],[s*1.544,3.987,1.408],.242,oak)
    g.box(x,3.09,1.776,.089,.099,.528,iron)
    g.box(x,2.932,2.014,.041,.314,.046,iron)
    lantern(g,x,2.584,2.014)
  }
  g.box(0,4.159,1.279,4.69,.31,.342,oak)
  for(let i=-10;i<=10;i++) {
    const h=sweep(Math.abs(i)*.217/2.56,1.746)
    g.box(i*.217,4.26+h/2,1.674,.209,h,.19,tint(0x255753,.21))
  }
  lintel(g)
  g.local(0,4.934,1.836,0,()=>sheaf(g,.81))
  g.local(0,4.213,.842,0,()=>slates(g,2.56,1.746,1.88))
  g.local(0,5.968,1.873,0,()=>crest(g,.68))
}

function structure(g, plan) {
  const main=plan===hall
  const {w,height,rise,front,depth}=plan
  const run=w+.45
  const center=front-depth/2
  g.shade(0,0,center,3*w,1.5*depth)
  g.box(0,(height-.64)/2,center,2*w-.12,height+.64,depth-.14,0x211c1a)
  function face(width, entry, gable) {
    const count = Math.ceil(width/.275)
    for(let i=0;i<count;i++) {
      const x=width*((i+.5)/count-.5)
      const h=height+(gable?sweep(Math.abs(x)/run,rise):0)
      g.box(x,h/2,0,width/count-.009,h,.16,tint(0x73442b,.18))
    }
    if(gable) {
      for(const s of sides) {
        for(let i=0;i<12;i++) {
          const a=i*w/12, b=(i+1)*w/12
          g.face([[s*a,height,.087],[s*b,height,.087],[s*b,height+sweep(b/run,rise),.087],[s*a,height+sweep(a/run,rise),.087]],0xcdab78)
        }
      }
    }
    foundation(g,width,entry?(main?1.65:.581):0,entry)
    g.box(0,height-.118,.114,width+.19,.32,.32,oak)
    if (!main && entry) {
      g.box(0,2.531,.179,1.436,.178,.323,oak)
      for(const s of sides) g.box(s*.578,1.383,.161,.161,2.252,.277,oak)
      for(let i=0;i<2;i++) ashlar(g,0,i*.16,.469-.094*i,1.56-.1*i,.16,.67-.2*i,stone,.036)
    }
    for(const s of sides) {
      const x=s*(width/2-.123)
      g.box(x,height/2+.26,.113,.297,height-.46,.354,oak)
      postBase(g,x,.147,.568)
      g.beam([x,height-1.09,.16],[x-s*1.04,height-.133,.16],.196,oak)
    }
    const bays=entry ? (main ? [3.42,5.86] : [2.12]) : (width>=13 ? [1.82,5.27] : [width*.249])
    for(const s of sides) {
      for (const bay of bays) {
        if (entry && main && bay<4 && s<0) continue
        const tall=main?1.89:1.43
        for(const d of sides) g.local(s*bay+d*.344,main?2.77:2.29,.091,0,()=>windowBay(g,.46,tall))
        const sill=main?1.75:1.5
        g.box(s*bay,sill,.209,1.47,.141,.397,heartwood)
        if (entry) {
          for(const d of sides) {
            const u=s*bay+d*.882
            g.local(u,sill+tall/2+.089,.136,-d*.28,()=>{
              for(const t of sides) g.box(t*.087,0,0,.166,tall,.096,tint(0x365b54,.24))
              for(const t of sides) g.box(0,t*tall*.363,.067,.372,.08,.063,0x26403e)
            })
          }
          if(bay>4 || !main) g.local(s*bay,sill-.204,.39,0,()=>windowBox(g))
        }
      }
      const posts=entry ? (main?[1.864,4.79]:[.84]) : (width>=13?[3.6]:[])
      for(const post of posts) {
        const x=s*post
        postBase(g,x,.219,.618)
        if(entry && main) carvedPost(g,x,.233,1.05,height-.315,.477)
        else g.box(x,(height+.98)/2,.206,.36,height-.85,.407,oak)
        for(const d of sides) g.beam([x,height-1.39,.211],[x+d*1.16,height-.139,.211],.222,heartwood)
        for(const y of [1.088,height-1.36,height-.117]) g.box(x,y,.412,.083,.083,.053,bronze,0,0,Math.PI/4)
      }
    }
    if(entry && main) porch(g)
    if (gable) {
      for(const s of sides) {
        g.beam([0,height+rise*.774,.159],[s*w*.672,height,.159],.211,oak)
        for(const f of [.428,.695]) g.box(s*w*f,height+sweep(w*f/run,rise)/2,.15,.166,sweep(w*f/run,rise),.226,oak)
        if(main) g.local(s*2.084,height+.758,.171,0,()=>windowBay(g,.48,.921))
      }
      const radius=main?1.092:.74
      g.local(0,height+radius+.36,.241,0,()=>rose(g,radius))
    }
  }
  g.local(0,0,front,0,()=>face(2*w,true,true))
  g.local(0,0,2*center-front,Math.PI,()=>face(2*w,false,true))
  for(const s of sides) g.local(s*w,0,center,s*Math.PI/2,()=>face(depth,false,false))
  g.local(0,height,center,0,()=>slates(g,run,rise,depth+1.06))
  g.local(0,height+rise,front+.658,0,()=>crest(g,main?1.27:.849))
}

export function greatHall(g) {
  structure(g,hall)
  g.local(-5.923,6.885,.86,-Math.PI/2,()=>dormer(g))
  g.local(-6.771,0,hall.front+.351,0,()=>vines(g))
  const {x,y,z,width}=hallStandard
  g.box(x,y,z,width+.26,.081,.091,oak)
  for(const s of sides) {
    g.beam([x+s*.689,y+.26,3.61],[x+s*.689,y,z],.055,iron)
    g.box(x+s*(width/2+.149),y,z,.108,.108,.108,bronze)
  }
}

export function hallWing(g) {
  structure(g,wing)
  g.local(3.83,3.86,wing.front+.182,0,()=>sign(g))
  const {x,z,y}=chimney('hall')
  for(let i=0;i<10;i++) ashlar(g,x,y-3.77+i*.346,z,.94,.35,.977,i%3===0?0x825242:0x977361,.049)
  for(const k of [0,1]) g.box(x,y-.348-.32*k,z,1.162-.106*k,.185,1.173-.106*k,0x664d44)
  for(const s of sides) {
    g.box(x+s*.39,y-.149,z,.179,.29,.94,stone)
    g.box(x,y-.149,z+s*.397,.61,.29,.188,stone)
  }
}
