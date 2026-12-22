import { Group, Vector3 } from 'three/webgpu'
import { Shapes, tint, resetSeed, rand } from '../../web/town/geometry.ts'
import { ashlar } from '../../web/town/hall-craft.ts'
import { canopy, bushels } from './harvest.js'
import { goods, woodpile, barrel, timber, iron, brass } from '../../web/town/furnishings.ts'

const sides = [-1,1]

function market(g) {
  g.shade(0,0,0,4.2,3.8)
  canopy(g)
  for(const s of sides) {
    g.box(1.4*s,1.62,-1.63,.093,3.24,.098,timber)
    g.box(1.4*s,1.324,-.11,.093,2.648,.098,timber)
    g.beam([1.4*s,3.18,-1.63],[1.4*s,2.59,-.11],.087,timber)
    g.box(1.4*s,.45,.961,.159,.9,.151,timber)
    g.box(1.4*s,.45,.36,.159,.9,.151,timber)
    g.box(0,s<0?2.61:3.18,s<0?-.11:-1.63,3.08,.086,.083,timber)
  }
  for(let i=0;i<3;i++) {
    g.box(0,.918,.38+i*.27,3.03,.093,.26,tint(0x825a38))
    g.box(0,.327+i*.221,.978,2.812,.214,.085,tint(0x583922))
  }
  for(const s of sides) g.local(s*.9,.962,.68,0,()=>goods(g,s>0))
  g.local(-.1,.962,.68,0,()=>goods(g,true))
  g.local(-.99,0,-.43,0,()=>barrel(g))
  g.beam([.841,2.61,-.11],[.841,2.61,.92],.047,timber)
  g.box(.841,2.15,.92,.027,.92,.027,iron)
  g.box(.841,1.689,.92,.62,.021,.023,brass)
  for (const s of sides) {
    const x=.841+.27*s
    for(const k of sides) g.beam([x,1.69,.92],[x+k*.118,1.404,.92],.011,brass)
    g.rock(x,1.385,.92,.163,.033,.128,brass)
  }
}

function bench(g) {
  for(const s of sides) {
    for(const k of sides) g.beam([s*.712,.012,k*.322],[s*.712,.801,k*.15],.104,timber)
    g.box(s*.712,.72,0,.136,.127,.618,0x64472f)
  }
  g.box(0,.332,0,1.663,.119,.11,timber)
  for(const s of sides) g.box(0,.809,s*.164,2.067,.107,.319,tint(0x8a5f39))
  g.box(.113,.908,0,1.672,.096,.252,0xb38350)
  g.shade(0,0,0,2.631,1.5)
  for(let i=0;i<23;i++) g.box(rand(-1,1),.013,rand(.27,.69),rand(.03,.119),.014,.022,tint(0xc3965f),rand(0,3))
}

export function square(town) {
  const g = new Shapes()
  resetSeed(95,95)
  const place=(x,z,fn)=>g.local(x,town.height(x,z),z,Math.PI/2,()=>fn(g))
  place(94.02,88.16,market)
  place(94.481,90.183,bushels)
  place(93.054,103.417,bushels)
  place(94.26,100.35,bench)
  place(92.43,100.94,woodpile)
  place(92.43,99.95,woodpile)
  for(let i=0;i<18;i++) {
    const z=90.52+i*.8
    const x=99.45
    const y=town.height(x,z)
    g.local(x,y,z,Math.PI/2,()=>ashlar(g,0,-.079,0,.794,.237,.362,0x786e63,.041))
  }
  g.finish(town.scene)
}

export function carpenter(town, figure) {
  const body=figure.root.children.find(m=>m.isSkinnedMesh)
  const arms=body.skeleton.bones.filter(b=>Math.abs(b.position.y-.444)<.001 && Math.abs(b.position.x)>.22)
  const chest=arms[0].parent
  const plane = new Shapes()
  plane.box(0,0,0,.34,.093,.147,0x563725)
  plane.box(0,-.046,0,.346,.018,.152,iron)
  plane.box(.109,.072,0,.074,.113,.096,0x3c2920)
  plane.box(-.031,.075,0,.04,.115,.095,iron,0,0,-.41)
  const tool=new Group()
  plane.finish(tool)
  town.scene.add(tool)
  const down=new Vector3(0,-1,0)
  const target=new Vector3(), bend=new Vector3(), upper=new Vector3()
  const level=town.height(94.26,100.35)+1.012
  tool.rotation.y=Math.PI/2
  return t=>{
    const phase=3.62*t+.19*Math.sin(t*3.62)
    const stroke=.5-.5*Math.cos(phase)
    tool.position.set(94.26,level+.021*Math.max(0,-Math.sin(phase)),100.547-.394*stroke)
    chest.rotation.x=.46+.08*stroke
    chest.rotation.z=.32*(.5-stroke)
    chest.updateWorldMatrix(true,false)
    for (const arm of arms) {
      const side=Math.sign(arm.position.x)
      const elbow=arm.children[0]
      tool.localToWorld(target.set(side*.102,.096,0))
      chest.worldToLocal(target).sub(arm.position)
      const reach=target.length()
      const length=elbow.position.length()
      const along=(reach*reach+length*length-.297*.297)/(2*reach)
      bend.set(side*.55,-.68,-1)
      bend.addScaledVector(target,-bend.dot(target)/(reach*reach)).normalize()
      upper.copy(target).multiplyScalar(along/reach).addScaledVector(bend,Math.sqrt(Math.max(0,length*length-along*along)))
      target.sub(upper)
      arm.quaternion.setFromUnitVectors(down,upper.normalize())
      elbow.quaternion.copy(arm.quaternion).invert()
      target.applyQuaternion(elbow.quaternion)
      elbow.quaternion.setFromUnitVectors(down,target.normalize())
    }
  }
}
