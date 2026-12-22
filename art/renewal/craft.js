import { ashlar } from '../../web/town/hall-craft.ts'
import { TAU, tint } from '../../web/town/geometry.ts'

const sides=[-1,1]
const dark=0x39251e, oak=0x714126, cut=0xab7042, iron=0x302b2c
const chalk=0xb1a18a, stone=0x8f8474, bronze=0xae7c43

export function kestrel(draw) {
  for (const s of sides) {
    const feather=(tone,...pts)=>draw(tone,pts.map(([x,y])=>[s*x,y]))
    feather(1,[.065,.136],[.433,.396],[1,.597],[.701,.273],[.43,.218],[.117,-.013])
    feather(0,[.125,-.061],[.432,.163],[.836,.237],[.641,.036],[.372,-.005],[.16,-.194])
    feather(1,[.16,-.244],[.359,-.065],[.642,-.023],[.48,-.191],[.277,-.247],[.131,-.367])
    feather(0,[0,-.421],[.052,-.38],[.244,-.669],[.073,-.631])
  }
  draw(1,[[0,-.375],[-.135,-.151],[-.092,.126],[.077,.126],[.13,-.178]])
  draw(1,[[-.092,.126],[-.103,.31],[-.012,.394],[.128,.372],[.137,.229],[.062,.109]])
  draw(0,[[.099,.341],[.249,.268],[.247,.19],[.137,.23]])
  draw(0,[[.015,.312],[.104,.311],[.043,.266]])
  draw(1,[[0,-.414],[.058,-.629],[0,-.781],[-.058,-.629]])
}

export function emblem(g,size,palette=[bronze,0xe5bb75]) {
  kestrel((i,pts)=>{
    const mid=pts.reduce(([u,v],[x,y])=>[u+x/pts.length,v+y/pts.length],[0,0])
    for(let j=0;j<pts.length;j++) {
      const p=([x,y],h)=>[x*size,y*size,h*size]
      g.face([p(pts[j],.01),p(pts[(j+1)%pts.length],.01),p(mid,.058)],tint(palette[i],.066))
    }
  })
}

function leaf(g,a,b,w,colors) {
  const [x,y,z]=a
  const dx=b[0]-x,dy=b[1]-y
  const f=w/Math.hypot(dx,dy)
  const rib=[x+.41*dx,y+.41*dy,z+w*.533]
  for(const s of sides) {
    const edge=[x+.42*dx-s*dy*f,y+.42*dy+s*dx*f,z]
    g.face([a,edge,rib],colors[0])
    g.face([rib,edge,b],colors[s<0?0:1])
  }
}

export function carvedPost(g,x,z,base,top,size) {
  const h=top-base
  const mid=base+h/2
  g.box(x,mid,z,size,h,size,oak)
  for (const side of [-1,0,1]) {
    g.local(x,mid,z,side*Math.PI/2,()=>{
      g.box(0,0,size*.501,size*.679,h-.48,.021,dark)
      for(const s of sides) {
        g.box(s*size*.419,0,size*.509,.052,h-.396,.061,cut)
        for(let i=0;i<4;i++) {
          const u=(i/4-.5)*(h-.578)
          const rise=(h-.578)/4
          const p=(a,b)=>[a*s*size,u+rise*b,size*.543]
          leaf(g,p(.019,.031),p(.301,.847),size*.092,[oak,0xc3864e])
          g.beam(p(0,0),p(0,1),.033,cut)
        }
      }
    })
  }
  for(const y of [base+.098,top-.114]) {
    g.box(x,y,z,size+.127,.208,size+.127,oak)
    g.box(x,y,z,size+.133,.091,size+.135,iron)
    g.box(x,y,z+size*.5+.069,.093,.093,.036,bronze,0,0,Math.PI/4)
  }
  g.box(x,top+.057,z,size+.295,.151,size+.274,cut)
  g.box(x,top+.19,z,size+.464,.147,size+.323,oak)
}

export function postBase(g,x,z,size) {
  ashlar(g,x,-.15,z,size+.175,.545,size+.185,stone,.091,.046)
  ashlar(g,x,.395,z,size+.018,.515,size+.006,chalk,.048,.074)
  ashlar(g,x,.91,z,size+.133,.174,size+.11,stone,.048)
  for (const d of [-1,0,1]) {
    g.local(x,.653,z,d*Math.PI/2,()=>{
      g.box(0,0,size*.5-.015,size*.59,.376,.026,0x746657)
      g.box(0,0,size*.5+.004,.237,.237,.061,chalk,0,0,Math.PI/4)
      g.box(0,0,size*.5+.04,.087,.087,.02,stone,0,0,Math.PI/4)
    })
  }
}

export function lintel(g) {
  g.box(0,4.039,1.614,4.967,.522,.51,dark)
  for(const s of sides) {
    g.box(0,4.039+s*.249,1.644,5.015,.079,.546,cut)
    for (let i=0;i<3;i++) {
      const p=(u,v)=>[s*(.531+.581*i+u),4.035+v,1.88]
      g.beam(p(-.05,0),p(.548,0),.056,oak)
      for(const t of sides) leaf(g,p(0,0),p(.52,t*.194),.085,[0x905022,0xd39855])
    }
    g.box(s*2.34,4.04,1.889,.188,.188,.057,bronze,0,0,Math.PI/4)
  }
  g.box(0,4.034,1.89,.673,.673,.133,oak,0,0,Math.PI/4)
  g.box(0,4.034,1.967,.539,.539,.044,0x253d39,0,0,Math.PI/4)
  g.local(0,4.066,2.01,0,()=>emblem(g,.409))
}

export function strap(g,s,y) {
  const p=(x,u,z=.368)=>[s*x,y+u,z]
  g.box(s*.982,y,.352,1.268,.123,.081,iron)
  g.box(s*1.52,y,.376,.182,.352,.136,iron)
  for(const d of sides) {
    g.beam(p(1.267,0),p(.941,.198*d),.071,iron)
    leaf(g,p(.987,.181*d,.39),p(.616,.228*d,.39),.087,[iron,0x5a4940])
  }
  g.box(s*.361,y,.365,.162,.162,.078,iron,0,0,Math.PI/4)
  for(const x of [.358,.73,1.116,1.523]) g.box(s*x,y,x>1.5?.45:.407,.057,.057,.036,bronze,0,0,Math.PI/4)
}

export function foundation(g,width,opening,entry) {
  const span=width/2-opening
  for(const s of sides) {
    for(const [y,h,d,step] of [[-.219,.566,.564,1.96],[.347,.552,.498,2.517],[.899,.156,.627,2.061]]) {
      const n=Math.max(1,Math.round(span/step))
      for(let i=0;i<n;i++) {
        const w=span/n
        const x=s*(opening+(i+.5)*w)
        ashlar(g,x,y,.139,w-.013,h,d,y===.347?chalk:stone,.057,.017)
        if(y!==.347 || !entry || w<1.12) continue
        g.local(x,.625,.387,0,()=>{
          g.box(0,0,0,w-.224,.392,.013,0x827563)
          for(const t of sides) {
            g.box(0,t*.21,0,w-.163,.04,.06,chalk)
            for(let j=0;j<3;j++){
              const p=(u,v)=>[t*(u+j*.115)*w,v,.014]
              leaf(g,p(.046,-.108),p(.169,.122),.077,[0x9c8b74,0xc1b298])
            }
          }
          g.box(0,0,.024,.187,.187,.059,chalk,0,0,Math.PI/4)
        })
      }
    }
  }
}

export function birdFinial(g,scale) {
  const p=(u,v,z=0)=>[scale*u,scale*v,z*scale]
  const profile=[[-.178,-.04],[-.079,.256],[-.194,.52],[-.12,.746],[.017,.813],[.147,.764],[.182,.625],[.072,.51],[.098,.315],[.296,.073],[.264,-.044]]
  for(const s of sides) {
    const mid=p(.016,.539,s*.145)
    for(let i=0;i<profile.length;i++) {
      const a=profile[i], b=profile[(i+1)%profile.length]
      const u=p(...a,s*.092),v=p(...b,s*.092)
      g.face([u,v,mid],i<4?oak:cut)
      g.face([u,v,p(...b,0),p(...a,0)],oak)
    }
    g.box(.048*scale,.704*scale,s*.15*scale,.056*scale,.056*scale,.016,iron,0,0,TAU/8)
    g.face([p(.147,.764,s*.092),p(.415,.624),p(.182,.625,s*.092)],bronze)
    g.face([p(.415,.624),p(.351,.538),p(.182,.625,s*.092)],oak)
  }
}

export function storyPanel(g,harvest) {
  g.box(0,0,0,1.838,1.867,.142,dark)
  g.box(0,0,.073,1.62,1.654,.051,0x493226)
  for(const s of sides) {
    g.box(0,s*.849,.119,1.894,.091,.14,oak)
    g.box(.816*s,0,.119,.084,1.63,.112,cut)
    g.box(0,s*.773,.141,1.611,.046,.089,cut)
    for(const d of sides) g.box(s*.827,d*.842,.201,.099,.099,.042,bronze,0,0,TAU/8)
  }
  const relief=(c,...points)=>g.face(points.map(([x,y])=>[x,y,.115]),c)
  for(const s of sides) {
    relief(0x795138,[s*.768,.172],[s*.494,.629],[s*.09,.153])
    relief(0x91633f,[s*.763,.171],[s*.494,.629],[s*.404,.161])
  }
  if(harvest) {
    for(let i=-2;i<=2;i++) {
      const p=t=>[i*.293*t,-.624+t*(1.16-Math.abs(i)*.196),.158]
      g.beam(p(0),p(1),.047,cut)
      for(const s of sides) {
        for(let j=0;j<3;j++) {
          const t=.463+j*.176
          const [x,y,z]=p(t)
          leaf(g,[x,y,z],[x+s*.124+i*.036,y+.232,z],.048,[cut,0xc69355])
        }
      }
    }
    g.box(0,-.367,.201,.364,.088,.112,oak)
  } else {
    g.beam([-.067,-.243,.134],[-.067,.653,.134],.067,cut)
    g.face([[0,.595,.15],[.446,-.113,.15],[.038,-.091,.201]],0xc2884c)
    g.face([[-.139,.423,.156],[-.454,-.073,.156],[-.156,-.091,.189]],cut)
    g.face([[-.707,-.123,.183],[-.321,-.418,.207],[.371,-.418,.207],[.716,-.097,.183],[0,-.255,.19]],cut)
    for(let i=-1;i<=1;i++) {
      const x=i*.436
      g.beam([x-.213,-.607,.134],[x,-.516,.134],.044,0x9e704b)
      g.beam([x,-.516,.134],[x+.215,-.598,.134],.044,0x9e704b)
    }
  }
}
