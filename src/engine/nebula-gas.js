import { BackSide, CustomBlending, LinearFilter, LinearMipmapLinearFilter, Matrix3, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, SRGBColorSpace, Texture, TextureLoader, Vector3 } from 'three';

/**
 * Nebulae sculpted from photographs.
 *
 * A photograph fixes what a cloud looks like from the Earth; what it cannot
 * say is how deep each part lies. So every ray through the cloud looks the
 * light up in the picture and a model of the object spreads it in depth: a
 * crumpled front of gas for a star-forming cloud, a hollow ball for a blast
 * wave, a body of revolution for what a dying star throws off along its axis.
 * From the Earth's side it adds back up to the photograph, from anywhere else
 * it is a solid thing, and it costs a handful of texture reads a step where
 * making the same detail out of noise took twenty.
 */

const MODES = { sheet: 0, shell: 1, axis: 2 };

const VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  precision highp sampler3D;
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform sampler3D uNoise;
  uniform sampler2D uPhoto;
  uniform mat3 uFrame;
  uniform vec3 uCamera;
  uniform vec3 uSeed;
  uniform vec3 uTint;
  uniform vec2 uTurn;
  uniform float uWarp;
  uniform float uMode;
  uniform float uBright;
  uniform float uSky;
  uniform float uSteps;
  uniform float uClose;
  varying vec3 vLocal;

  const float RPI = 1.7724539;
  float grey(vec3 c) { return dot(c, vec3(0.3, 0.5, 0.2)); }

  // Set once a pixel: which way across the axis the camera sees, and how
  // nearly it looks along the axis.
  vec3 gAxis;
  vec3 gAcross;
  float gPole;
  // How far off the picture is taken from: the camera's own distance, so the
  // lines it is drawn out along are the lines of sight and never smear.
  float gFar;
  vec3 gView;
  vec3 gUp;
  vec3 gFace;
  vec3 gSign;

  vec4 sheetAlong(vec3 p) {
    // The same two folds all the way through, so the gas lies on surfaces.
    vec4 fold = texture(uNoise, vec3(p.xy * (gFar / (gFar - p.z)) * 0.21, 0.37) + uSeed);
    vec4 fine = texture(uNoise, p * 0.9 + uSeed.zxy);
    vec2 uv = p.xy * (gFar / (gFar - p.z)) * 0.5 + 0.5 + (fine.gb - 0.5) * uWarp;
    vec3 lit = texture(uPhoto, uv).rgb;
    float around = grey(textureLod(uPhoto, uv, 5.0).rgb);
    // Bright gas is the back wall of a hollow the stars have blown, dark gas
    // the cold dust that still stands in front of it.
    float h = (fold.r - 0.5) * 0.85 + 0.12 - around * 0.6 + (fine.r - 0.5) * 0.22;
    float w = 0.07 + 0.17 * fold.g;
    float d = (p.z - h) / w;
    float front = exp(-d * d) / (w * RPI);
    float d2 = (p.z - h * 0.3 + 0.12) / 0.34;
    float haze = exp(-d2 * d2) / (0.34 * RPI) * (0.4 + 1.2 * fine.a);
    float k = front * 0.72 + haze * 0.28;
    float shade = max(around * 0.9 - grey(lit), 0.0);
    return vec4(lit * k, shade * front * 5.0 + grey(lit) * k * 0.5);
  }

  // A front seen edge on is a smear, so a cloud has three, one across each way
  // of looking at it, and the one that faces the camera is the one drawn. From
  // the Earth's side that is the photograph.
  vec4 sheet(vec3 p) {
    vec4 sum = vec4(0.0);
    if (gFace.z > 0.01) sum += sheetAlong(p) * gFace.z;
    if (gFace.x > 0.01) sum += sheetAlong(vec3(-p.z, p.y, p.x) * gSign.x) * gFace.x;
    if (gFace.y > 0.01) sum += sheetAlong(vec3(p.z, p.x, p.y) * gSign.y) * gFace.y;
    return sum;
  }

  vec4 shell(vec3 p) {
    vec4 fine = texture(uNoise, p * 0.8 + uSeed);
    float side = dot(p, gView);
    float draw = gFar / (gFar - side);
    float s = dot(p, gAcross) * draw, a = dot(p, gUp) * draw;
    vec3 lit = texture(uPhoto, vec2(s, a) * 0.5 + 0.5).rgb;
    float r = length(p) + (fine.r - 0.5) * 0.12;
    const float R = 0.8;
    const float w = 0.075;
    float d = (r - R) / w;
    float wall = exp(-d * d);
    // How much shell a line of sight crosses here, taken back out so that it
    // adds up to the picture.
    float b2 = s * s + a * a;
    float through = 2.0 * RPI * w * R / sqrt(max(R * R - b2, 0.0) + 1.3 * w * R);
    // Each filament is on the near side or the far side, not on both.
    float which = smoothstep(0.4, 0.6, texture(uNoise, vec3(s, a, 0.0) * 0.6 + uSeed.yzx).g);
    float k = wall / through * 2.0 * mix(1.0 - which, which, smoothstep(-0.2, 0.2, side));
    float fill = smoothstep(R, 0.2, r) * 0.12;
    return vec4(lit * (k * 0.9 + fill), grey(lit) * k * 0.25);
  }

  vec4 axis(vec3 p) {
    float a = dot(p, gAxis);
    float draw = gFar / (gFar - dot(p, gView));
    float s = dot(p, gAcross);
    float rho = length(p - gAxis * a);
    vec4 fine = texture(uNoise, p * 1.1 + uSeed);
    // Both sides of the picture meet over a margin: from inside, a hard change
    // between them was a line across the whole sky.
    float right = smoothstep(-0.45, 0.45, s / max(rho, 0.05));
    // Spun about the axis, softly: how much gas there is at this distance
    // from it, against how much of it the line of sight goes through.
    vec2 here = vec2(s, mix(a, dot(p, gUp), gPole)) * draw, spun = vec2(rho, a), other = vec2(-rho, a);
    mat2 m = mat2(uTurn.x, uTurn.y, -uTurn.y, uTurn.x);
    vec2 uvHere = m * here * 0.5 + 0.5, uvSpun = m * spun * 0.5 + 0.5, uvOther = m * other * 0.5 + 0.5;
    vec3 lit = texture(uPhoto, uvHere).rgb;
    vec3 round_ = mix(texture(uPhoto, uvOther).rgb, texture(uPhoto, uvSpun).rgb, right);
    float soft = grey(mix(textureLod(uPhoto, uvOther, 4.0).rgb, textureLod(uPhoto, uvSpun, 4.0).rgb, right));
    float softHere = grey(textureLod(uPhoto, uvHere, 5.0).rgb);
    float ratio = min(soft / (softHere + 0.012), 3.5);
    float deep = 2.0 * sqrt(max(0.62 - s * s * 0.6, 0.05));
    float k = ratio / deep * (0.55 + 0.9 * fine.r);
    vec3 light = mix(lit, round_ * 0.75, max(gPole, 0.18)) * k * 1.55;
    return vec4(light, grey(light) * 0.35);
  }

  vec4 cloud(vec3 p) {
    vec4 c = uMode < 0.5 ? sheet(p) : (uMode < 1.5 ? shell(p) : axis(p));
    // Close to, the picture runs out of detail, so the gas grows its own.
    if (uClose > 0.02) {
      float n = texture(uNoise, p * 3.7 + uSeed).r * 0.65 + texture(uNoise, p * 9.1 - uSeed).g * 0.35;
      float strand = 1.0 - abs(n * 2.0 - 1.0);
      c *= mix(1.0, 0.25 + 1.35 * strand * strand * strand, uClose);
    }
    return c * smoothstep(1.0, 0.86, length(p));
  }

  void main() {
    vec3 cam = uFrame * uCamera;
    vec3 rd = normalize(uFrame * (vLocal - uCamera));
    float b = dot(cam, rd);
    float h = b * b - dot(cam, cam) + 1.0;
    if (h <= 0.0) discard;
    h = sqrt(h);
    float t0 = max(-b - h, 0.0), t1 = -b + h;
    if (t1 <= t0) discard;

    // The picture's own upright for a shell; the object's axis for the rest.
    gAxis = uMode > 1.5 ? vec3(-uTurn.y, uTurn.x, 0.0) : vec3(0.0, 1.0, 0.0);
    // One direction for the whole picture, or it would swirl about the middle.
    vec3 from = normalize(cam + vec3(0.0, 0.0, 0.35));
    float along = dot(from, gAxis);
    gPole = smoothstep(0.6, 0.97, abs(along));
    vec3 across = cross(gAxis, from);
    gAcross = across / max(length(across), 1e-3);
    gView = from;
    gUp = cross(from, gAcross);
    vec3 face = pow(abs(normalize(cam)), vec3(5.0));
    face = max(face / (face.x + face.y + face.z) - 0.04, 0.0);
    gFace = face / (face.x + face.y + face.z);
    gSign = vec3(cam.x < 0.0 ? -1.0 : 1.0, cam.y < 0.0 ? -1.0 : 1.0, 1.0);
    gFar = max(length(cam), 1.7);

    float dt = (t1 - t0) / uSteps;
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec3 colour = vec3(0.0);
    float transmit = 1.0;
    for (int i = 0; i < 72; i++) {
      if (float(i) >= uSteps) break;
      vec4 s = cloud(cam + rd * (t0 + (float(i) + jitter) * dt));
      colour += transmit * s.rgb * dt;
      transmit *= exp(-s.a * dt * 1.6);
      if (transmit < 0.02) break;
    }
    colour *= uTint * uBright * 1.5;
    float peak = max(max(colour.r, colour.g), colour.b);
    colour *= 1.3 / (1.0 + 0.55 * peak);
    float cover = clamp(uBright * 2.0, 0.03, 1.0);
    gl_FragColor = vec4(colour * uSky, (1.0 - transmit) * cover * uSky);
    #include <logdepthbuf_fragment>
  }
`;

const loader = new TextureLoader();
const kept = new Map();

/** The picture for `file`, loaded once and shared; `ready` is called when it is there. */
export function nebulaPhoto(file, ready) {
  let entry = kept.get(file);
  if (!entry) {
    entry = { map: null, waiting: [] };
    kept.set(file, entry);
    loader.load(`${import.meta.env.BASE_URL}textures/nebulae/${file}.jpg`, (map) => {
      map.colorSpace = SRGBColorSpace;
      map.minFilter = LinearMipmapLinearFilter;
      map.magFilter = LinearFilter;
      map.anisotropy = 1;
      entry.map = map;
      for (const call of entry.waiting.splice(0)) call(map);
    }, undefined, () => {
      // Without it the cloud keeps the look made out of noise.
      console.warn(`No photograph for the nebula ${file}`);
    });
  }
  if (entry.map) ready(entry.map);
  else entry.waiting.push(ready);
}

/**
 * @param {object} o
 * @param {Texture} o.photo
 * @param {'sheet'|'shell'|'axis'} o.mode
 * @param {number} [o.turn] of the axis, degrees anticlockwise from upright
 * @param {Matrix3} o.frame from the world's axes to right, up and towards the Earth
 * @param {number} [o.warp] how far the picture is pulled about, for a cloud that borrows one
 */
export function gasMaterial({ photo, noise, mode, turn = 0, frame, seed, sky, tint = [1, 1, 1], warp = 0 }) {
  const angle = (turn * Math.PI) / 180;
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      uNoise: { value: noise },
      uPhoto: { value: photo },
      uFrame: { value: frame },
      uCamera: { value: new Vector3() },
      uSeed: { value: seed },
      uTint: { value: new Vector3(...tint) },
      uTurn: { value: { x: Math.cos(angle), y: Math.sin(angle) } },
      uWarp: { value: warp },
      uMode: { value: MODES[mode] ?? 0 },
      uBright: { value: 1 },
      uSky: sky,
      uSteps: { value: 48 },
      uClose: { value: 0 },
    },
    side: BackSide,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
}

/** Right, up (north) and towards the Earth, for something at `world` with north at `north`. */
export function skyFrame(world, north) {
  const towards = world.clone().normalize().negate();
  const up = north.clone().addScaledVector(towards, -north.dot(towards)).normalize();
  const right = up.clone().cross(towards);
  return new Matrix3().set(right.x, right.y, right.z, up.x, up.y, up.z, towards.x, towards.y, towards.z);
}
