import { uniform } from 'three/tsl'
import { boughs, foliage } from '../../web/town/boughs.ts'
import { Shapes } from '../../web/town/geometry.ts'
import { rocks as riverbank } from '../../web/town/river-bank.ts'
import { gardens, rowan } from './garden.js'

function fir(g, needles, x, y, z, height) {
  let seed = Math.round(x*45876+z*9678)
  const rand = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const lean = height*(.049+rand()*.073)
  const trunk = u => [x-u*u*lean,y+height*u,z+u*u*lean*.66]
  for(let i=0;i<9;i++) g.beam(trunk(i/9),trunk((i+1)/9),height*(.027-.00294*i),0x312820)
  const shadow=[0x192f31,0x203e37,0x1e3135,0x2a4036]
  const light=[0x4b6541,0x435d46,0x627442,0x3b6053]
  const levels = Math.floor(7+height*.67)
  for(let j=0;j<levels;j++) {
    const u = j/levels
    const root = trunk(.984-.684*u+rand()*.024)
    const count = 5+Math.floor(rand()*3)
    for(let i=0;i<count;i++) {
      if(rand()<.102+u*.093) continue
      const a=2*Math.PI*i/count+j*2.4+rand()*.49
      const length=height*(.031+.214*Math.pow(u,.81))*(.78+.54*rand())
      const drop=length*(.334+rand()*.37)+height*.018
      const dx=Math.cos(a), dz=Math.sin(a)
      const point=(t,w=0,h=0) => [
        root[0]+length*(dx*t-dz*w-.136*t),
        root[1]-drop*(.76*t+.24*Math.sin(t*2.61)+h),
        root[2]+length*(dz*t+dx*w+.186*t)]
      const face=(a,b,c,col)=>needles.face(root,[a,b,c],col)
      const extent=.205+rand()*.099
      const pine=shadow[Math.floor(rand()*4)]
      const tip=light[Math.floor(rand()*4)]
      for(const s of [-1,1]) {
        const ridge=point(.54,0,-.08)
        const wing=point(.48,s*extent,.108)
        face(root,ridge,wing,pine)
        face(ridge,point(1),wing,pine)
        for(let k=0;k<5;k++) {
          const t=k*.167+.053
          const w=s*extent*(1.08-t)*(.65+rand()*.66)
          const end=point(t+.274,w,.24+rand()*.227)
          const fold=point(t+.14,w*.52,.05)
          face(point(t),fold,end,pine)
          face(fold,point(t+.32),end,k>2?tip:pine)
          face(point(t),point(t+.32),fold,tip)
        }
      }
    }
  }
}

export function rocks(g,field,current) {
  const bank = riverbank(g,field,current)
  const needles = boughs()
  return {...bank,
    fir(x,z,level) {
      if (x<105 && z>84 && z<110) return
      fir(g,needles,x,level,z,4.5+Math.sin(x+z)*1.45)
    },
    finish(group,material) {
      bank.finish(group,material)
      needles.finish(group,material)
    }
  }
}

export function riverFirs(town) {
  const clock = uniform(0)
  const g = new Shapes()
  const needles = boughs()
  for (const [x,z,h] of [[100.388,88.753,7.469],[100.01,85.56,4.67],[100.1,98.85,3.43],
      [99.62,104.4,4.94],[98,106,4.07],[96.8,111,6.1],[93.14,79.58,6.1]]) {
    fir(g,needles,x,town.height(x,z)-.15,z,h)
    g.shade(x,town.height(x,z),z,1.14)
  }
  for(const [x,z,h] of [[111,80,4.15],[99.43,101.38,3.92],[99.52,82.32,4.16]]) {
    rowan(g,needles,x,town.height(x,z)-.05,z,h)
  }
  g.finish(town.scene)
  needles.finish(town.scene,foliage(clock))
  gardens(town,clock)
  return time => clock.value=time
}
