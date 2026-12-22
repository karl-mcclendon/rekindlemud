fn streamColor(world: vec3f, clock: f32, field: texture_2d<f32>, fieldSampler: sampler, bounds: vec4f, flow: vec2f) -> vec3f {
  let speed = min(1.,length(flow));
  let across = vec2f(flow.y,-flow.x);
  let scale = 1. / bounds.zw;
  let uv = (world.xz - bounds.xy) * scale;
  let bed = textureSampleLevel(field,fieldSampler,uv,0.);
  let distance = 2.*bed.r;
  let deep = smoothstep(.03,1.83,distance);
  let p = world.xz + across*(2.*bed.g-1.);
  let swell = surfaceNoise(p,flow*.53,vec2f(.71,.44),clock,.31,speed);
  let bend = surfaceNoise(p+vec2f(.21*swell,0.),flow*1.37,vec2f(1.53,.82),clock,.47,speed);
  let q = p+vec2f(.13*swell+.08*bend,.12*bend+.12*swell);
  let run = surfaceNoise(q,flow*1.72,vec2f(3.21,1.27),clock,.56,speed);
  let ripples = surfaceNoise(q+vec2f(.12*run,0.),flow*1.54,vec2f(2.43,4.35),clock,.74,speed);
  let chop = surfaceNoise(q+vec2f(.095*bend,0.),flow*1.69,vec2f(6.3,10.4),clock,.87,speed);
  let tooth = surfaceNoise(q+vec2f(.027*run,0.),flow*1.69,vec2f(15.4,19.3),clock,1.1,speed);
  let drift = surfaceNoise(q+vec2f(.034*ripples,0.),flow*1.9,vec2f(9.2,2.8),clock,.68,speed);
  let slope = .45*ripples+.28*chop+.19*drift+.08*tooth;
  let broken = .27*run+.14*bend+slope;
  let displacement = vec2f(.38*run+.25*bend+.22*chop,broken);
  let wave = (1.-speed)*displacement*.43 + across*displacement.x + flow*displacement.y;
  let mirror = uv+scale*wave*(.27+.49*deep);
  let shadow = .6*textureSampleLevel(field,fieldSampler,mirror,0.).b
    +.23*textureSampleLevel(field,fieldSampler,mirror+scale*vec2f(.16,.1),0.).b
    +.17*textureSampleLevel(field,fieldSampler,mirror-scale*vec2f(.08,.17),0.).b;
  let light = smoothstep(.1,.19,broken)*.039+smoothstep(.38,.44,broken)*.079;
  var color = mix(vec3f(.142,.222,.283),vec3f(.168,.298,.379),deep);
  color += vec3f(.053*swell+.029*bend+.034*run+.079*slope+light*mix(.53,1.,speed));
  color = mix(color,vec3f(.054,.108,.169)+.053*slope,.89*shadow);
  color *= .58+.42*smoothstep(.01,.31,distance);
  let sheen = smoothstep(.625,.75,broken+.1*tooth)*(.81-.47*shadow);
  color = mix(color,vec3f(.692,.735,.78),sheen);
  let crest = 1.-smoothstep(.02,.24,distance+.074*run+.046*chop);
  let eddy = textureSampleLevel(field,fieldSampler,uv+scale*wave*.36,0.).a;
  let froth = .22*run+.34*drift+.19*chop+.15*ripples+.27*tooth;
  let energy = speed*(.82*eddy+.24*crest+froth+.09*bend);
  color = mix(color,vec3f(.38,.533,.614)+.085*run,.62*smoothstep(.14,.97,energy)*max(eddy,crest));
  let foam = smoothstep(.83,1.03,energy)*smoothstep(.18,.6,eddy+crest);
  color = mix(color,vec3f(.772,.82,.842)+.098*tooth,foam);
  return color*color*.65;
}

fn surfaceNoise(p: vec2f, velocity: vec2f, scale: vec2f, clock: f32, frequency: f32, speed: f32) -> f32 {
  var still = 0.;
  if (speed < .999) {
    let time = clock*frequency;
    let ripple = vec2f(.37*(p.x-p.y),1.12*(p.x+p.y))*scale;
    still = .61*(riverNoise(ripple,0u)*cos(time)+riverNoise(ripple,1u)*sin(time));
  }
  if (speed == 0.) { return still; }
  let phase = vec2f(clock*.5 + frequency) + vec2f(0.,.5);
  let offset = (fract(phase)-.5)*2.;
  let seed = 2u*vec2u(floor(phase));
  let a = riverNoise((p-velocity*offset.x)*scale,seed.x);
  let b = riverNoise((p-velocity*offset.y)*scale,seed.y+1u);
  let weights = normalize(1.-abs(offset));
  return mix(still, dot(weights,vec2f(a,b)),speed);
}

fn riverNoise(p: vec2f, seed: u32) -> f32 {
  let axis = vec2u(0xa3a70099u,0x358ba44fu);
  let k = dot(vec2u(vec2i(floor(p))),axis)+seed*0x9e3779b9u;
  var a = k+vec4u(0u,axis.x,axis.y,axis.x+axis.y);
  a = (a^(a>>vec4u(16u)))*0x7feb352du;
  a = (a^(a>>vec4u(15u)))*0x846ca68bu;
  let f = fract(p);
  let t = f*f*(3.-2.*f);
  let h = vec4f(a)*(2./4294967296.)-1.;
  return mix(mix(h.x,h.y,t.x),mix(h.z,h.w,t.x),t.y);
}
