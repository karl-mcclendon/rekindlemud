fn shadeTown(
  scene: texture_2d<f32>, wind: texture_2d<f32>, windSampler: sampler, depth: texture_depth_multisampled_2d, pixel: vec2f,
  pitch: vec2f, worldSize: vec2f, distanceScale: f32, unproject: mat4x4f, time: f32, cloudSun: vec3f
) -> vec4f {
  let coord = vec2i(pixel);
  let size = vec2i(textureDimensions(scene));
  let st = pixel/vec2f(size);
  var z = textureLoad(depth,coord,0);
  let surface = textureLoad(scene,coord,0);
  let halfPixel = .5 / vec2f(size);
  let adjacent = min(textureGather(3,wind,windSampler,st-halfPixel),textureGather(3,wind,windSampler,st+halfPixel));
  let foliage = any(adjacent < vec4f(1.));
  let water = !foliage && abs(surface.a-.9)<.012;
  let road = !foliage && surface.a>=.66 && surface.a<.872;
  let grass = surface.a >= .49 && surface.a < .65;
  if (foliage) {
    z = min(min(z,textureLoad(depth,coord,1)),min(textureLoad(depth,coord,2),textureLoad(depth,coord,3)));
  }
  let point = (unproject*vec4f(st.x*2.-1.,1.-st.y*2.,z,1.)).xyz;
  let uv = point.xz;
  let cover = cloudCover(point, cloudSun, time);
  let sun = smoothstep(.038,.191,dot(surface.rgb,vec3f(.25,.6,.15)));
  var ao = mix(.76,.95,sun);
  if (!foliage) {
    ao = ambientLight(depth,coord,size,pitch,z,distanceScale);
  }
  let glow = smoothstep(.69,.92,surface.r);
  let shadow = cover*(1.-glow);
  var color = surface.rgb*mix(.18,1.,ao);
  if (road) {
    let coarse = mistNoise(uv*vec2f(1.75,.73));
    let cuts = mistNoise(uv*vec2f(9.1,4.6));
    let grit = mistNoise(uv*vec2f(34.,29.));
    let damp = .48*coarse+.21*cuts+.18*grit;
    let pool = smoothstep(.417,.521,damp);
    color *= vec3f(.729,.625,.558)*(.965+.062*grit+.066*cuts-.29*damp);
    let sheen = smoothstep(.4,.78,mistNoise(uv*vec2f(2.8,5.1))+.31*cuts);
    let light = mix(vec3f(.091,.109,.146),vec3f(.433,.325,.237)+sheen*vec3f(.74,.46,.21),sun);
    color=mix(color,light*ao,.58*pool);
    color*=1.-.14*smoothstep(.67,.72,surface.a);
  }
  if (water) {
    color *= vec3f(.76,1.125,1.255);
  } else {
    if (!foliage) {
      let brush = point.xz + point.y*vec2f(.614,-.83);
      let blot = mistNoise(brush*1.33);
      let stroke = mistNoise(vec2f(brush.x*3.6, 12.*brush.y + 4.4*brush.x + blot*1.4));
      let paint = floor(4.5*(.53*blot+.34*stroke+.13*mistNoise(brush*18.))+.5)/4.5;
      color*=vec3f(1.)+paint*vec3f(.255,.226,.171);
    }
    let warm = vec3f(1.47,1.145,.825);
    let cold = vec3f(.718,.862,1.273);
    let band = smoothstep(-.43,.35,.56*sun-.38*shadow);
    color*=mix(cold,warm,.14+.46*band+.4*sun);
    color*=.858+.21*band;
    let cool = (1.-smoothstep(.036,.197,dot(color,vec3f(.24,.61,.15))))*ao;
    color+=vec3f(.004,.007,.019)*cool*mix(.57,1.13,band);
    if (!foliage) {
      let left = textureLoad(depth,max(coord-vec2i(1,0),vec2i(0)),0);
      let up = textureLoad(depth,max(coord-vec2i(0,1),vec2i(0)),0);
      let right = textureLoad(depth,min(coord+vec2i(1,0),size-1),0);
      let bottom = textureLoad(depth,min(coord+vec2i(0,1),size-1),0);
      let edges = (vec4f(left,up,right,bottom)-z)*distanceScale;
      let limit = .04+1.7*pitch.x;
      let rim = smoothstep(limit,.23+limit,max(edges.y,edges.z));
      let joint = smoothstep(limit,.29+limit,-min(min(edges.x,edges.y),min(edges.z,edges.w)));
      let edge = select(1., .15, grass);
      color = color*(1.-.35*joint*edge)+edge*rim*vec3f(.071,.047,.023)*(.36+sun);
    }
  }
  color *= mix(vec3f(1.),vec3f(.47,.62,.81),shadow*(.22+.78*sun));
  let path = .79*uv.x+.421*uv.y-.014*point.y;
  let veil = mistNoise(vec2f(path*.347,time*.041))+.18*mistNoise(vec2f(path*1.5,.079*time));
  let rays = smoothstep(.09,.66,veil+.23)*.78*(1.-shadow);
  let air = (.61+.39*st.x)*(1.06-.84*st.y);
  color = mix(color,vec3f(.016,.019,.029),.141);
  color += vec3f(.044,.027,.009)*rays*air*(.27+.73*ao);
  color += vec3f(.029,.018,.008)*pow(air,3.);
  color *= 1.+sun*(.22*rays-.077);
  color += max(color-.15,vec3f(0.))*.12;
  let vignette = 1.04-.37*dot(st-.5,st-.5);
  let ground = point.xz - point.y * unproject[2].xz / unproject[2].y;
  color = haze(max(color*vignette,vec3f(.001)),point,ground,worldSize);
  return vec4f(color,select(0.,select(-z,z,textureLoad(wind,coord,0).a < 1.),foliage));
}

fn cloudCover(point: vec3f, sun: vec3f, time: f32) -> f32 {
  if (sun.y <= 0.) { return 0.; }
  let ground = point.xz - point.y * sun.xz / sun.y;
  let drift = ground - time * vec2f(-.39, 2.48);
  let sky = mat2x2f(.062, -.105, .102, .047) * drift;
  let clouds = mistNoise(sky + 2.7) + .36 * mistNoise(2.38 * sky + 8.3) + .1 * mistNoise(4.76 * sky);
  return smoothstep(-.12, .72, clouds);
}

fn mistNoise(p: vec2f) -> f32 {
  let stride = vec2u(0x9e3779b1u, 0x85ebca77u);
  let cell = dot(vec2u(vec2i(floor(p))), stride);
  var bits = cell + vec4u(0u, stride.x, stride.y, stride.x + stride.y);
  bits = (bits ^ (bits >> vec4u(16u))) * 0x7feb352du;
  bits = (bits ^ (bits >> vec4u(15u))) * 0x846ca68bu;
  let values = vec4f(bits) * (2.0 / 4294967296.0) - 1.0;
  let t = smoothstep(vec2f(0.0), vec2f(1.0), fract(p));
  let rows = mix(values.xz, values.yw, vec2f(t.x));
  return mix(rows.x, rows.y, t.y);
}

fn mistDensity(ground: vec2f) -> f32 {
  let p = mat2x2f(0.13, 0.15, -0.10, 0.21) * ground;
  let drift = vec2f(mistNoise(p * 0.77), mistNoise(p * 0.77 + 31.4));
  let turn = mat2x2f(1.63, 1.34, -1.34, 1.63);
  let q = p + drift * 0.48;
  let r = turn * q + 7.3;
  let s = turn * r + 17.9;
  return 0.45 * mistNoise(q) + 0.30 * mistNoise(r) + 0.17 * mistNoise(s) + 0.08 * mistNoise(turn * s);
}

fn haze(color: vec3f, point: vec3f, ground: vec2f, worldSize: vec2f) -> vec3f {
  let margin = min(point.xz + 1.0, worldSize - point.xz) + clamp(point.y, 0., 1.5);
  let scale = min(1.0, min(worldSize.x, worldSize.y) / 32.0);
  if (all(margin >= vec2f(9.5 * scale))) { return color; }
  let outside = length(ground - clamp(ground, vec2f(-1.0), worldSize));
  let slate = vec3f(0.020, 0.032, 0.046);
  if (outside >= 16.0) { return slate; }
  let mist = mistDensity(ground);
  let bank = scale * (5.5 + 4.0 * mist);
  let clear = smoothstep(vec2f(0.0), vec2f(bank), margin);
  let veil = 1.0 - smoothstep(0.0, 16.0, outside);
  let air = slate + vec3f(0.074, 0.100, 0.118) * veil * (1.0 + 0.86 * mist);
  return mix(air, color, clear.x * clear.y);
}

fn slope(a: f32, b: f32) -> f32 {
  return select(-b, a, abs(a) < abs(b));
}

fn ambientLight(
  depth: texture_depth_multisampled_2d, coord: vec2i, size: vec2i,
  pitch: vec2f, z: f32, distanceScale: f32
) -> f32 {
  let last = size - vec2i(1);
  let right = textureLoad(depth, min(coord + vec2i(1, 0), last), 0);
  let left = textureLoad(depth, max(coord - vec2i(1, 0), vec2i(0)), 0);
  let up = textureLoad(depth, max(coord - vec2i(0, 1), vec2i(0)), 0);
  let down = textureLoad(depth, min(coord + vec2i(0, 1), last), 0);
  let gradient = vec2f(slope(right - z, left - z), slope(up - z, down - z));
  let normal = normalize(vec3f(gradient * distanceScale / pitch, 1.0));
  var ao = 0.0;
  var dir = vec2f(0.88, 0.475);
  for (var i = 0; i < 14; i++) {
    let f = (f32(i) + 0.7) / 14.0;
    let delta = round(dir * (0.067 + 1.14 * f * f) / pitch);
    let sampleAt = clamp(coord + vec2i(delta * vec2f(1.0, -1.0)), vec2i(0), last);
    let dz = (z - textureLoad(depth, sampleAt, 0)) * distanceScale;
    let v = vec3f(delta * pitch, dz);
    let len = max(length(v), 0.0001);
    let facing = max(0.0, (dot(normal, v) - 0.009) / len - 0.045);
    ao += facing * (1.0 - smoothstep(0.08, 1.65, len));
    dir = mat2x2f(-0.73737, 0.67549, -0.67549, -0.73737) * dir;
  }
  return max(0.39, 1.0 - ao * 0.181);
}
