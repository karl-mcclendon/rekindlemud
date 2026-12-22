fn shadeTown(
  scene: texture_2d<f32>, depth: texture_depth_multisampled_2d, pixel: vec2f,
  pitch: vec2f, worldSize: vec2f, distanceScale: f32, unproject: mat4x4f, time: f32
) -> vec4f {
  let coord = vec2i(pixel);
  let size = vec2i(textureDimensions(scene));
  let st = pixel/vec2f(size);
  let z = textureLoad(depth,coord,0);
  let point = (unproject*vec4f(st.x*2.-1.,1.-st.y*2.,z,1.)).xyz;
  let surface = textureLoad(scene,coord,0);
  let water = abs(surface.a-.9)<.012;
  let road = surface.a>=.66 && surface.a<.872;
  let ao = ambientLight(depth,coord,size,pitch,z,distanceScale);
  let uv = point.xz;
  let r = uv-vec2f(95.,95.);
  let shade = mistNoise((uv - vec2f(-.21,.69)*time)*.133);
  let sun = smoothstep(.038,.191,dot(surface.rgb,vec3f(.25,.6,.15)));
  var color = surface.rgb*mix(.18,1.,ao);
  if (road) {
    let coarse = mistNoise(uv*vec2f(1.75,.73));
    let cuts = mistNoise(uv*vec2f(9.1,4.6));
    let grit = mistNoise(uv*vec2f(34.,29.));
    let groove = abs(abs(r.x-.8+.092*coarse+.053*cuts)-.72);
    let rut = (1.-smoothstep(.036,.18,groove))*.69;
    let damp = .48*coarse+.21*cuts+.18*grit+.39*rut;
    let pool = smoothstep(.417,.521,damp);
    color *= vec3f(.729,.625,.558)*(.965+.062*grit+.066*cuts-.19*rut-.29*damp);
    let sheen = smoothstep(.4,.78,mistNoise(uv*vec2f(2.8,5.1))+.31*cuts);
    let light = mix(vec3f(.091,.109,.146),vec3f(.433,.325,.237)+sheen*vec3f(.74,.46,.21),sun);
    color=mix(color,light*ao,.58*pool);
    color*=1.-.14*smoothstep(.67,.72,surface.a);
    color+=vec3f(.59,.23,.04)*exp(-2.25*distance(uv,vec2f(98.,93.)))*(.85+.15*sin(time*8.1));
  }
  if (water) {
    color *= vec3f(.76,1.125,1.255);
  } else {
    let brush = point.xz + point.y*vec2f(.614,-.83);
    let blot = mistNoise(brush*1.33);
    let stroke = mistNoise(vec2f(brush.x*3.6, 12.*brush.y + 4.4*brush.x + blot*1.4));
    let paint = floor(4.5*(.53*blot+.34*stroke+.13*mistNoise(brush*18.))+.5)/4.5;
    color*=vec3f(1.)+paint*vec3f(.255,.226,.171);
    let warm = vec3f(1.47,1.145,.825);
    let cold = vec3f(.718,.862,1.273);
    let band = smoothstep(-.43,.35,shade+.56*sun+.22*sin(1.36*r.y+.69*r.x-.21*time));
    color*=mix(cold,warm,.14+.46*band+.4*sun);
    color*=.858+.21*band;
    let edgeLight = smoothstep(.03,.2,color.g-color.r*.86);
    color+=edgeLight*vec3f(.015,.03,.014);
    let cool = (1.-smoothstep(.036,.197,dot(color,vec3f(.24,.61,.15))))*ao;
    color+=vec3f(.004,.007,.019)*cool*mix(.57,1.13,band);
    let left = textureLoad(depth,max(coord-vec2i(1,0),vec2i(0)),0);
    let up = textureLoad(depth,max(coord-vec2i(0,1),vec2i(0)),0);
    let right = textureLoad(depth,min(coord+vec2i(1,0),size-1),0);
    let bottom = textureLoad(depth,min(coord+vec2i(0,1),size-1),0);
    let edges = (vec4f(left,up,right,bottom)-z)*distanceScale;
    let limit = .04+1.7*pitch.x;
    let rim = smoothstep(limit,.23+limit,max(edges.y,edges.z));
    let joint = smoothstep(limit,.29+limit,-min(min(edges.x,edges.y),min(edges.z,edges.w)));
    color = color*(1.-.35*joint)+rim*vec3f(.071,.047,.023)*(.36+sun);
  }
  let path = .79*r.x+.421*r.y-.014*point.y;
  let veil = mistNoise(vec2f(path*.347,time*.041))+.18*mistNoise(vec2f(path*1.5,.079*time));
  let rays = smoothstep(.09,.66,veil+.23)*(.7+.3*shade);
  let air = (.61+.39*st.x)*(1.06-.84*st.y);
  color = mix(color,vec3f(.016,.019,.029),.141);
  color += vec3f(.044,.027,.009)*rays*air*(.27+.73*ao);
  color += vec3f(.029,.018,.008)*pow(air,3.);
  color *= 1.+sun*(.22*rays-.077);
  color += max(color-.15,vec3f(0.))*.12;
  let vignette = 1.04-.37*dot(st-.5,st-.5);
  return vec4f(max(color*vignette,vec3f(.001)),1.);
}
