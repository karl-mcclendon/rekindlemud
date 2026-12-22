import { rand, tint, pick } from '../../web/town/geometry.ts'
import { windowBay } from '../../web/town/timber-house.ts'

const oak=0x603824, cedar=0x965730
const sides=[-1,1]
const slate=[0x465e70,0x475c6b,0x4d6c73,0x576779,0x42566b,0x4d5c65]

export function sweep(t,rise) {
  return rise*(1-t)*(1-.51*t)+.128*t**6
}

export function slates(g,run,rise,depth) {
  const rows=Math.ceil(Math.hypot(run,rise)/.484)
  const cols=Math.ceil(depth/.413)
  for (const s of sides) {
    for(let i=0;i<rows;i++) {
      const at = (u,z,h=0)=>[s*run*(i+u)/rows,sweep((i+u)/rows,rise)+h,z]
      const a=at(0,0), b=at(1,0)
      const slope=Math.atan2(b[1]-a[1],Math.abs(b[0]-a[0]))
      const length=Math.hypot(b[0]-a[0],b[1]-a[1])
      const x=(a[0]+b[0])/2, y=(a[1]+b[1])/2
      g.box(x,y,0,length+.031,.18,depth,0x302328,0,0,s*slope)
      for(const k of sides) {
        g.box(x,y,k*depth/2,length+.055,.314,.176,oak,0,0,s*slope)
        g.box(x,y+.14,k*depth/2,length+.053,.094,.209,cedar,0,0,s*slope)
      }
      let start=-depth/2
      for(let j=i%2?.5:1;start<depth/2;j++) {
        const end=Math.min(depth/2,(j/cols-.5)*depth+rand(-.041,.041)*(j<cols-1?1:0))
        const tip=rand(1,1.14)
        const lift=rand(.192,.221)
        const width=end-start
        const color=tint(pick(slate),.18)
        const lip=[at(tip-.174,start,lift),at(tip,start+width*.22,lift),at(tip-.022,end-width*.167,lift),at(tip-.205,end-.009,lift)]
        g.face([at(-.035,start,.141),...lip,at(-.035,end-.009,.141)],color)
        for(let k=0;k<3;k++){
          const lower=([x,y,z])=>[x,y-.059,z]
          g.face([lip[k],lip[k+1],lower(lip[k+1]),lower(lip[k])],0x262d39)
        }
        start=end
      }
    }
    g.box(s*run,.06,0,.171,.251,depth,oak)
    for(const k of sides){
      const p=(x,h)=>[s*(run+x),h,k*depth/2]
      g.beam(p(-.05,.096),p(.29,.185),.184,cedar,.208)
      g.beam(p(.229,.17),p(.394,.341),.145,cedar,.209)
    }
  }
  g.box(0,rise+.145,0,.263,.281,depth+.26,0x333b41,0,0,Math.PI/4)
}

export function dormer(g) {
  g.box(0,.92,-1.88,2.31,1.93,3.872,oak)
  for(let i=-6;i<=6;i++){
    const h=1.845+sweep(Math.abs(i)*.18/1.38,1.25)
    g.box(i*.18,h/2,.069,.176,h,.158,tint(0x926442,.21))
  }
  g.local(0,1.831,-1.685,0,()=>slates(g,1.38,1.25,4.29))
  for(const s of sides) {
    g.box(s*1.113,.963,.137,.181,1.935,.235,oak)
    g.local(s*.352,1.188,.143,0,()=>windowBay(g,.47,1.052))
    g.beam([s*.97,1.87,.15],[0,2.77,.15],.102,oak)
    g.beam([s*.74,.131,.109],[s*.74,.527,.596],.134,oak)
  }
  g.box(0,1.91,.159,2.64,.191,.224,oak)
  g.box(0,.544,.39,2.32,.148,.684,cedar)
  g.box(0,2.297,.246,.27,.27,.072,0x48584f,0,0,Math.PI/4)
}
