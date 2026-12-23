fn resolveFoliage(
  scene: texture_2d<f32>, wind: texture_2d<f32>, history: texture_2d<f32>, historySampler: sampler,
  pixel: vec2f, pitch: vec2f, distanceScale: f32, reprojection: vec4f, motionScale: f32
) -> vec4f {
  let coord = vec2i(pixel);
  let current = textureLoad(scene,coord,0);
  if (current.a == 0.) { return current; }

  let size = vec2i(textureDimensions(scene));
  var low = current.rgb;
  var high = current.rgb;
  var nearest = coord;
  var z = select(1.,current.a,current.a > 0.);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let pos = clamp(coord+vec2i(x,y),vec2i(0),size-1);
      let tap = textureLoad(scene,pos,0);
      low = min(low,tap.rgb);
      high = max(high,tap.rgb);
      if (tap.a > 0. && tap.a < z) {
        z = tap.a;
        nearest = pos;
      }
    }
  }
  if (z == 1. || (current.a < 0. && (-current.a - z) * distanceScale < -.05)) {
    return vec4f(current.rgb,0.);
  }
  let fresh = vec4f(current.rgb,z);
  if (reprojection.w == 0.) { return fresh; }

  let motion = textureLoad(wind,nearest,0);
  let coverage = round(4. * (1. - motion.a)) * .25;
  if (coverage == 0.) { return fresh; }
  let delta = (motion.rgb / coverage - 128. / 255.) / motionScale;
  let prev = pixel + reprojection.xy + delta.xy * vec2f(1., -1.) / pitch;
  if (any(prev < vec2f(0.)) || any(prev >= vec2f(size))) { return fresh; }
  let last = textureLoad(history,vec2i(prev),0);
  let gap = abs((last.a - z - reprojection.z) * distanceScale + delta.z);
  if (last.a == 0. || gap >= 1.4) { return fresh; }

  let previous = sampleHistory(history,historySampler,prev,vec2f(size));
  let weight = reprojection.w * (1. - smoothstep(.35,1.4,gap));
  return vec4f(mix(current.rgb,clamp(previous,low,high),weight),z);
}

fn sampleHistory(image: texture_2d<f32>, imageSampler: sampler, p: vec2f, size: vec2f) -> vec3f {
  let base = floor(p - .5) + .5;
  let f = p - base;
  let w0 = -.5*f*(1.-f)*(1.-f);
  let w3 = -.5*f*f*(1.-f);
  let w12 = 1.-w0-w3;
  let w2 = f*(.5+f*(2.-1.5*f));
  let center = base + w2 / w12;
  let c = textureSampleLevel(image,imageSampler,center/size,0.).rgb * w12.x*w12.y;
  let l = textureSampleLevel(image,imageSampler,vec2f(base.x-1.,center.y)/size,0.).rgb * w0.x*w12.y;
  let r = textureSampleLevel(image,imageSampler,vec2f(base.x+2.,center.y)/size,0.).rgb * w3.x*w12.y;
  let t = textureSampleLevel(image,imageSampler,vec2f(center.x,base.y-1.)/size,0.).rgb * w12.x*w0.y;
  let b = textureSampleLevel(image,imageSampler,vec2f(center.x,base.y+2.)/size,0.).rgb * w12.x*w3.y;
  return (c+l+r+t+b) / (w12.x+w12.y-w12.x*w12.y);
}
