import { heightAt } from '../../web/elevation.ts'
import { Shapes, TAU, tint, pick, rand, resetSeed } from '../../web/town/geometry.ts'
import { kestrel } from './craft.js'

const paving=[0x7c7060,0x92826b,0x7f7166,0x756757,0x918064,0x847366]
const chalk=0xb7a78b, red=0x975438, blue=0x515958

function slab(g,points,h,tone,bevel) {
  const [cx,cz]=points.reduce(([u,v],[x,z])=>[u+x/points.length,v+z/points.length],[0,0])
  const rim=points.map(([x,z])=>[x,h-bevel,z])
  const top=points.map(([x,z])=>[x+(cx-x)*bevel*3,h,z+(cz-z)*bevel*3])
  const wall=tone.clone().multiplyScalar(.52)
  const edge=tone.clone().multiplyScalar(1.083)
  for(let i=0;i<rim.length;i++) {
    const j=(i+1)%rim.length
    const a=rim[i],b=rim[j]
    g.face([a,b,[b[0],-.055,b[2]],[a[0],-.055,a[2]]],wall)
    g.face([a,top[i],top[j],b],edge)
    g.face([top[i],[cx,h,cz],top[j]],tone)
  }
}

function flag(g,u,v,w,d,height) {
  const a=u-w/2,b=u+w/2,c=v-d/2,e=v+d/2
  const chip=()=>rand(.029,.162)*Math.min(w,d)
  slab(g,[[a,c+chip()],[a+chip(),c],[b-chip(),c],[b,c+chip()],[b,e-chip()],[b-chip(),e],[a+chip(),e],[a,e-chip()]],
    height,tint(pick(paving),.125),.016)
}

function ring(g,start,end,count,tones,age) {
  const p=(a,r)=>[Math.cos(a*TAU/count)*r,Math.sin(a*TAU/count)*r]
  for(let i=0;i<count;i++) {
    const lo=i+.014,hi=i+.981
    const wear=age*Math.max(0,Math.sin(i*TAU/count+.16))
    if(wear>.47 && rand(0,1)<wear*.22) continue
    const r=end-rand(0,.031+wear*.082)
    const h=rand(.043,.057)-wear*rand(.016,.051)
    slab(g,[p(lo,start),p(lo,r-.019),p(lo+.081,r),p(hi-.1,r),p(hi,r-.023),p(hi,start)],
      h,tint(tones[i%tones.length],.192),.009)
  }
}

function contains(points,x,v) {
  let inside=false
  for(let i=0,j=points.length-1;i<points.length;j=i++) {
    const [a,b]=points[i], [c,d]=points[j]
    if ((b>v)!==(d>v) && x < a+(c-a)*(v-b)/(d-b)) inside=!inside
  }
  return inside
}

function mosaic(g) {
  const tiles=[]
  kestrel((shade,points)=>tiles.push({shade,points}))
  const n=29,step=1.315/n
  for(let i=-n;i<=n;i++) for(let j=-n;j<=n;j++) {
    const x=i*step, z=j*step
    const r=Math.hypot(x,z)
    if(r>1.315) continue
    const wear=Math.max(0,Math.sin(4*x+3*z)+Math.cos(5*z-2*x)-.793)
    const tile=tiles.find(t=>contains(t.points,x/1.133,(-z-.055)/1.453))
    const material = tile ? (tile.shade?0xe0c18c:0xcb9d69) : blue
    const worn=rand(0,1)<.019+.192*wear
    const col=tint(worn?pick(paving):material,.237)
    const h=.039-.025*wear
    const a=step*.486
    g.face([[x-a,h,z-a],[x+a,h,z-a],[x+a,h,z+a],[x-a,h,z+a]],col)
  }
  ring(g,1.313,1.398,52,[chalk],0)
  ring(g,1.394,1.568,44,[red,red,0xa46849,red],.182)
  ring(g,1.561,1.68,48,[chalk,0xa38c71],.28)
  ring(g,1.675,2.061,32,paving,1)
}

function apron(g) {
  g.local(0,0,0,-Math.PI/4,()=>mosaic(g))
  for(const s of [-1,1]) {
    for(let i=0;i<4;i++) {
      const a=i*.514, b=a+.505
      const d=2.151-Math.sqrt(2.06**2-a*a)
      if(d>.174) {
        for(const t of [-1,1]) {
          const end=Math.sqrt(2.06**2-b*b)
          slab(g,[[s*a,t*(2.16-d)],[s*b,t*(end+.04)],[s*b,t*2.148],[s*a,t*2.148]],rand(.031,.055),tint(pick(paving)),.018)
        }
      }
    }
    let along=2.065
    for(let j=0;j<13;j++) {
      const width=rand(.47,.869)
      let across=-2.116
      const loss=Math.min(1,j*.201)
      while(across<2.11) {
        const edge=Math.min(2.115,across+rand(.626,1.544))
        const depth=edge-across
        if(depth>.198 && rand(0,1)>.024+loss*.688) {
          flag(g,s*(along+width/2),across+depth/2,width-.015,depth-.016,rand(.028,.047)-loss*rand(.024,.057))
        }
        across=edge
      }
      along+=width
    }
    for(let j=-6;j<9;j++) {
      const distance=Math.abs(j+.5)
      if(distance>2.5 && rand(0,1)<.531) continue
      flag(g,(j+.5)*.724,s*2.325,.714,.346,rand(.026,.05)-distance*.005)
    }
  }
}

export function causeway(town,map) {
  const g=new Shapes((x,z)=>heightAt(map,x,z))
  resetSeed(95,96,17)
  g.local(95.322,0,96,Math.PI/2,()=>apron(g))
  for(const end of [-1,1]) {
    g.local(end<0?99.45:109.55,0,75,0,()=>{
      for(let i=0;i<6;i++){
        for(let j=0;j<4;j++){
          const x=end*(i*.512+.26)
          if(i>1 && rand(0,1)<i*.144) continue
          flag(g,x,(j-1.5)*.856,.506,.844,.064-i*.009)
        }
      }
    })
  }
  g.finish(town.scene)
}
