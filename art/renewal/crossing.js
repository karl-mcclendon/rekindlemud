import { Shapes, TAU, tint, resetSeed } from '../../web/town/geometry.ts'
import { ashlar } from '../../web/town/hall-craft.ts'
import { railOffset } from '../../web/town/bridges.ts'
import { bridgeTiles } from '../../web/bridges.ts'
import { emblem } from './craft.js'

const sides=[-1,1]
const granite=0x817b6e, weathered=0x988d79, recess=0x534e46

function sentinel(g) {
  const contour=[
    [.075,.018,.168,.154],[.168,.258,.274,.224],
    [.322,.608,.315,.195],[.318,.743,.243,.135],
    [.192,.894,.161,.174],[.217,1.059,.198,.237],
    [.182,1.159,.151,.217],[.104,1.201,.093,.199]
  ]
  const point=(j,i)=>{
    const [w,h,d,z]=contour[j]
    const a=(i+.5)*TAU/8
    return [w*Math.cos(a),h,z+d*Math.sin(a)]
  }
  for(let j=1;j<contour.length;j++) {
    for(let i=0;i<8;i++) {
      g.face([point(j-1,i),point(j-1,i+1),point(j,i+1),point(j,i)],tint(weathered,.066))
    }
  }
  g.face(Array.from({length:8},(_,i)=>point(7,i)),weathered)
  for(const s of sides) {
    const face=(col,...pts)=>g.face(pts.map(([u,v,w])=>[s*u,v,w]),col)
    face(granite,[.219,.578,.353],[.104,.171,-.336],[.135,.134,-.477],[.283,.613,-.043])
    for(let i=0;i<3;i++){
      const y=.303+i*.131, z=-.328+i*.1
      face(0x726c61,[.327,y+.181,z+.351],[.286,y+.26,z+.113],[.14,y-.12,z-.066])
      face(weathered,[.327,y+.181,z+.351],[.14,y-.12,z-.066],[.247,y+.018,z+.219])
    }
    face(weathered,[.271,.793,.204],[.337,.629,.196],[.296,.697,-.073])
    face(granite,[.271,.793,.204],[.296,.697,-.073],[.172,.843,.014])
    face(0x655d50,[0,1.084,.393],[.104,1.017,.372],[0,.934,.588])
    face(recess,[.104,1.017,.372],[0,.875,.49],[0,.934,.588])
    face(0x514936,[.158,1.055,.334],[.204,1.076,.254],[.179,1.01,.286])
    face(weathered,[.205,1.079,.261],[.123,1.134,.351],[.136,1.062,.401])
    g.box(s*.124,.049,.19,.156,.106,.309,granite)
  }
  g.box(0,.164,-.214,.256,.118,.632,granite,0,-.398)
}

function pier(g,high) {
  ashlar(g,0,-.93,0,1.147,1.196,1.092,granite,.134,.081)
  ashlar(g,0,.267,0,1.013,.18,1.019,weathered,.067,.036)
  const h=high?1.336:.762
  ashlar(g,0,.447,0,.931,h,.897,granite,.077,.068)
  for(let i=0;i<4;i++) {
    g.local(0,.447,0,i*TAU/4,()=>{
      g.box(0,h*.509,.432,.604,h-.215,.062,recess)
      g.box(0,h*.513,.467,.526,h-.302,.024,0x716b60)
      g.local(0,h*.605,.482,0,()=>emblem(g,.267,[0x928674,0xb2a38a]))
      if(high) {
        for(const s of sides) {
          g.beam([s*.198,.297,.487],[0,.227,.487],.034,weathered)
          g.beam([s*.198,.408,.487],[0,.335,.487],.034,weathered)
        }
      }
    })
  }
  ashlar(g,0,h+.447,0,.996,.132,.99,0x706a60,.051)
  ashlar(g,0,h+.579,0,1.091,.204,1.091,weathered,.107,.027)
  if(high) {
    ashlar(g,0,h+.782,0,.847,.16,.833,granite,.091,.093)
    g.local(0,h+.94,-.103,0,()=>sentinel(g))
  } else {
    ashlar(g,0,h+.782,0,.775,.167,.794,granite,.064,.161)
  }
}

export function crossing(town,map) {
  const g=new Shapes('water')
  bridgeTiles(map.terrain,(start,across,vertical,length)=>{
    if(vertical || across!==75 || start>105 || start+length<=105) return
    resetSeed(start,across,647)
    for(const end of sides) {
      const x=start+(length-1)/2+end*(length-.636)/2
      for(const side of sides) {
        g.local(x,0,across+side*railOffset,0,()=>pier(g,side<0))
      }
    }
  })
  g.finish(town.scene)
}
