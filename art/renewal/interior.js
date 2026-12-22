import { carvedPost, emblem, postBase, storyPanel } from './craft.js'
import { bushels } from './harvest.js'
import { hall, hallSteps, wing } from './hall.js'
import { tint, rand, TAU } from '../../web/town/geometry.ts'
import { barrel, goods, lantern, brass, iron, cedar, timber, linen, fire } from '../../web/town/furnishings.ts'
import { windowBay } from '../../web/town/timber-house.ts'
import { shelf, chest } from '../../web/town/interiors.ts'

const sides = [-1,1]
const {w,depth,front} = hall
const rear = front-depth
const mid = front-depth/2
const moss=0x364f3b, oak=0x795033, stone=0x786b5c

function wall(g, length, high) {
  const h=high?3.84:.33
  g.box(0,h/2,0,length,h,.32,timber)
  const boards=Math.round(length/.32)
  for(let i=0;i<boards;i++) {
    const x=length*((i+.5)/boards-.5)
    g.box(x,h/2,.161,length/boards-.012,h,.063,tint(0x4f3423,.22))
  }
  g.box(0,h,0,length+.12,.14,.47,cedar)
  g.box(0,.078,0,length,.16,.45,stone)
  const bays=Math.ceil(length/4)
  for(let i=0;i<=bays;i++) {
    const x=length*(i/bays-.5)
    g.box(x,h/2,.177,.31,h+.16,.374,cedar)
    if (!high) continue
    const freestanding=i>0 && i<bays && (x!==0 || length===depth)
    if(freestanding) {
      postBase(g,x,.21,.574)
      carvedPost(g,x,.244,1.063,h-.203,.424)
    }
    for(const s of sides) {
      if ((i===0 && s<0) || (i===bays && s>0)) continue
      g.beam([x,h-1,.213],[x+s*.9,h,.213],.171,oak)
    }
    if (freestanding) {
      g.box(x,2.61,.441,.081,.082,.453,iron)
      lantern(g,x,2.35,.61)
    }
  }
}

function trestle(g, length, benches) {
  g.shade(0,0,0,2.89,length+.57)
  for(const i of [-1,0,1]) g.box(i*.34,.798,0,.335,.104,length,tint(0x94643b,.19))
  for(const s of sides) {
    const z=s*(length/2-.34)
    for(const d of sides) g.beam([d*.42,0,z],[d*.21,.76,z],.125,cedar)
    g.box(0,.691,z,1.04,.11,.158,timber)
    if(benches) {
      g.box(s*.937,.459,0,.382,.089,length-.12,tint(oak))
      for(const t of sides) g.box(s*.937,.211,t*z,.307,.427,.131,cedar)
    }
  }
  g.box(0,.308,0,.103,.141,length-.34,cedar)
  g.box(0,.857,0,.365,.016,length+.018,moss)
  for (const s of sides) {
    g.box(s*.142,.87,0,.022,.014,length,brass)
    for (let i=0;i<4;i++) {
      const z=(i-1.5)*length/4 + rand(-.074,.074)
      g.rock(s*.34,.868,z,.166,.031,.17,tint(0xc9ad85,.22))
      g.rock(s*.35,.921,z+.26,.061,.093,.062,0x895431)
    }
  }
  g.local(0,.88,0,Math.PI/2,()=>goods(g,benches))
  for(const s of sides) {
    const z=s*length*.317
    g.box(0,.895,z,.173,.068,.173,brass)
    g.box(0,1.022,z,.074,.244,.074,linen)
    g.rock(0,1.19,z,.037,.081,.037,fire)
  }
}

function garland(g,span) {
  const at=t=>[(t-.5)*span,3.812-.393*Math.sin(t*Math.PI),.384+.047*Math.sin(4.71*t)]
  for(let i=0;i<18;i++) {
    const [x,y,z]=at(i/18)
    g.beam([x,y,z],at((i+1)/18),.028,0x60412b)
    for(let j=0;j<5;j++) {
      const a=TAU*j/5+.235*i
      const hue=j%2?0x6d793b:0x475d37
      g.face([[x,y,z],[x+.085,y-.134,z+.082],[x+.245,y+Math.cos(a)*.181,z+.183*Math.sin(a)]],tint(hue,.344))
    }
    if(i%3===0) g.rock(x,y-.083,z+.069,.093,.099,.091,0xb85422)
  }
}

function runner(g) {
  for(const s of sides) {
    for(let i=0;i<4;i++){
      const z=2.06-3.22*i
      for(const d of sides) {
        g.beam([0,.035,z],[d*.461,.035,z+s*.491],.038,0xb37943)
        g.beam([d*.461,.035,z+s*.491],[0,.035,z+s*.945],.038,0xb37943)
      }
      g.box(0,.038,z+s*.447,.129,.012,.129,brass,Math.PI/4)
    }
  }
}

function dais(g) {
  g.box(0,.124,0,8.4,.246,2.92,timber)
  for(let i=-4;i<=4;i++) g.box(0,.25,i*.319,8.32,.069,.314,tint(oak))
  g.box(0,.081,1.634,5.66,.163,.392,cedar)
  g.local(0,.284,.481,Math.PI/2,()=>trestle(g,4.62,false))
  for(const x of [-1.41,0,1.41]) {
    g.box(x,.53,-.55,.677,.51,.549,timber)
    g.box(x,.808,-.55,.71,.094,.575,0x6a3022)
    g.box(x,1.129,-.823,.66,1.24,.09,cedar)
    for(const s of sides) g.box(x+s*.333,1.15,-.821,.084,1.498,.109,oak)
  }
  g.box(0,2.59,-1.184,2.33,2.362,.097,moss)
  g.box(0,3.82,-1.239,2.684,.089,.128,brass)
  for(const s of sides) g.box(s*1.066,2.6,-1.129,.036,2.36,.032,brass)
  g.local(0,2.804,-1.093,0,()=>emblem(g,.959))
}

export function wingCutaway(g) {
  const {w,front,depth}=wing
  const mid=front-depth/2
  g.box(0,-.092,mid,2*w,.962,depth,stone)
  g.box(0,.396,mid,2*w,.062,depth,0x171519)
  for(const s of sides) {
    g.box(s*w,.589,mid,.368,.332,depth+.3,timber)
    g.box(0,.589,mid+s*depth/2,w*2,.332,.368,timber)
    for(const d of sides) g.block(s*w,.46,mid+d*depth/2,.496,.789,.496,stone)
  }
}

export function hallInterior(g) {
  hallSteps(g,3.802)
  g.box(0,-.184,mid,2*w,.92,depth,stone)
  g.local(0,.32,0,0,()=>{
    const count=42
    for(let i=0;i<count;i++) {
      for(let j=0;j<=4;j++) {
        const a=Math.max(0,j-i%2*.5), b=Math.min(4,j+1-i%2*.5)
        if(b<=a) continue
        g.box(w*(2*(i+.5)/count-1),-.026,rear+(a+b)*depth/8,2*w/count-.01,.052,(b-a)*depth/4-.009,tint(0x79553e,.217))
      }
    }
    g.local(0,0,rear,0,()=>wall(g,2*w,true))
    g.local(w,0,mid,-Math.PI/2,()=>wall(g,depth,true))
    g.local(-w,0,mid,Math.PI/2,()=>wall(g,depth,false))
    for(const s of sides) {
      g.local(s*(w+1.67)/2,0,front,Math.PI,()=>wall(g,w-1.67,false))
      g.local(s*2.236,2.217,rear+.272,0,()=>storyPanel(g,s>0))
      g.local(s*1.75,0,rear,0,()=>garland(g,3.5))
      g.local(s*5.25,0,rear,0,()=>garland(g,3.5))
      g.local(s*3.17,0,-3.698,0,()=>trestle(g,6.77,true))
      g.local(s*5.213,0,rear+.22,0,()=>shelf(g,'hall'))
      g.local(s*5.874,0,1.91,0,()=>barrel(g))
      g.local(s*4.78,0,2.473,Math.PI,()=>chest(g))
      g.local(s*5.341,2.793,rear+.2,0,()=>windowBay(g,.72,1.2))
      for(const z of [mid+s*2,mid+s*6]) {
        g.local(w,0,z,-Math.PI/2,()=>garland(g,4))
        for(const d of sides) g.local(w-.2,2.2,z+d*.399,-Math.PI/2,()=>windowBay(g,.56,1.81))
      }
    }
    g.local(5.668,0,.71,-Math.PI/2,()=>bushels(g))
    g.local(0,0,rear+1.59,0,()=>dais(g))
    runner(g)
    g.box(0,.014,-2.874,2.609,.028,12.44,0x692c21)
    for(const s of sides) {
      g.box(s*1.18,.032,-2.874,.066,.013,12.44,brass)
      g.box(s*1.066,.032,-2.874,.029,.013,12.44,0xb2864a)
      for(let i=0;i<15;i++) g.box(s*.935,.032,2.96-i*.827,.108,.013,.108,brass,Math.PI/4)
    }
  })
}
