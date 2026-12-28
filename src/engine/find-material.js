import {
  AlwaysStencilFunc, CustomBlending, DoubleSide, EqualStencilFunc, InvertStencilOp, OneFactor, OneMinusSrcAlphaFactor,
  ReplaceStencilOp, ShaderMaterial, SrcAlphaFactor, SrcColorFactor, Vector2, ZeroFactor,
} from 'three';

/** Set on whatever stands on the ground, over the number that says whose ground it is. */
export const STANDING_BIT = 0x80;

const MOVE = /* glsl */ `
  attribute vec3 colour;
  attribute vec3 glow;
  // Step phase, swing of a leg, nod of the head (a wing below -1), sway.
  attribute vec4 motion;
  // Where in its stride, how hard it is walking, how far its head is down, and a number of its own.
  attribute vec4 instanceLife;
  uniform float uTime;
  uniform float uReach;
  uniform float uUnit;
  uniform vec2 uFlap;
  vec3 moved() {
    vec3 p = position;
    float step = (instanceLife.x + motion.x) * 6.2831853;
    p.z += sin(step) * motion.y * uReach * instanceLife.y;
    p.y += max(cos(step), 0.0) * motion.y * uReach * 0.42 * instanceLife.y;
    p.y += (1.0 - motion.y) * sin(step * 2.0) * uUnit * 0.012 * instanceLife.y;
    if (motion.z < -0.5) {
      float along = -1.0 - motion.z;
      float beat = sin(uTime * uFlap.y + instanceLife.w * 40.0) * (0.55 + 0.45 * sin(uTime * 0.31 + instanceLife.w * 9.0));
      p.y += beat * pow(along, 1.4) * uFlap.x;
    } else {
      p.y -= motion.z * motion.z * instanceLife.z * uUnit * 0.62;
      p.z += motion.z * instanceLife.z * uUnit * 0.1;
      p.y += motion.z * sin(uTime * 1.1 + instanceLife.w * 20.0) * uUnit * 0.012;
    }
    float swing = max(motion.w, 0.0);
    p.x += sin(uTime * 1.25 + instanceLife.w * 30.0 + motion.x * 6.28 + p.y * 0.6) * swing;
    p.z += sin(uTime * 0.93 + instanceLife.w * 17.0 + motion.x * 9.0 + p.y * 0.5) * swing * 0.6;
    return p;
  }
`;

/** The planet's own light, shared with its surface so the two never disagree. */
function shared(planet) {
  const u = planet.material.uniforms;
  return { uSunDir: u.uSunDir, uSunColour: u.uSunColour, uSunIntensity: u.uSunIntensity, uHaze: u.uHazeK };
}

export function standingMaterial(planet, clock, { gloss = 0, thin = 0, far = 1.4 } = {}) {
  return new ShaderMaterial({
    side: DoubleSide,
    stencilWrite: true,
    stencilRef: planet.stencilRef | STANDING_BIT,
    stencilFunc: AlwaysStencilFunc,
    stencilZPass: ReplaceStencilOp,
    uniforms: {
      ...shared(planet), ...clock,
      uReach: { value: 0 }, uUnit: { value: 1 }, uFlap: { value: new Vector2() },
      uGloss: { value: gloss }, uThin: { value: thin }, uFar: { value: far },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      ${MOVE}
      varying vec3 vNormal;
      varying vec3 vColour;
      varying vec3 vGlow;
      varying vec3 vToEye;
      varying vec3 vUp;
      varying float vKm;
      varying vec3 vPlace;
      uniform vec3 uEye;
      void main() {
        vec3 p = moved();
        vec4 local = instanceMatrix * vec4(p, 1.0);
        mat3 turn = mat3(instanceMatrix);
        vec3 size = vec3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2]));
        vNormal = normalize(turn * (normal / max(size, vec3(1e-12))));
        vUp = normalize(turn[1]);
        vColour = colour;
        vGlow = glow * (motion.w < -0.5 ? step(0.72, fract(uTime * 0.7)) : 1.0);
        vToEye = uEye - local.xyz;
        vPlace = position;
        vec4 view = modelViewMatrix * local;
        vKm = length(view.xyz);
        gl_Position = projectionMatrix * view;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 vNormal;
      varying vec3 vColour;
      varying vec3 vGlow;
      varying vec3 vToEye;
      varying vec3 vUp;
      varying float vKm;
      varying vec3 vPlace;
      uniform vec3 uSunDir;
      uniform vec3 uSunColour;
      uniform float uSunIntensity;
      uniform float uHaze;
      uniform float uDay;
      uniform float uGloss;
      uniform float uThin;
      uniform float uFar;
      float grain(vec3 p) { return fract(sin(dot(floor(p), vec3(12.99, 78.23, 37.72))) * 43758.55); }
      void main() {
        #include <logdepthbuf_fragment>
        // Dithered in at the far edge, so nothing pops into being.
        float dither = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        if (dither >= 1.0 - smoothstep(uFar * 0.75, uFar, vKm)) discard;
        vec3 n = normalize(vNormal);
        if (!gl_FrontFacing) n = -n;
        vec3 toEye = normalize(vToEye);
        float lift = dot(n, vUp);
        float facing = dot(n, uSunDir);
        // Sky above, light thrown back up by the ground below.
        float around = 0.2 + 0.1 * lift;
        float lit = max(facing, 0.0) * 0.95 + around;
        // Leaves and thin membranes pass light through.
        lit += uThin * max(-facing, 0.0) * 0.5;
        vec3 colour = vColour * (0.94 + 0.12 * grain(vPlace * 60.0));
        vec3 light = uSunColour * uSunIntensity * uDay;
        vec3 shown = colour * light * lit;
        vec3 between = normalize(toEye + uSunDir);
        float edge = pow(1.0 - max(dot(n, toEye), 0.0), 4.0);
        shown += light * uGloss * (pow(max(dot(n, between), 0.0), 60.0) * step(0.0, facing) * 1.6 + edge * 0.22);
        // A lamp from where you stand, for caves and for the night.
        float lamp = max(dot(n, toEye), 0.0) / (1.0 + pow(vKm / 0.011, 2.0));
        shown += colour * lamp * 0.32 * (1.0 - 0.85 * uDay);
        shown += vGlow * (0.42 + 0.4 * (1.0 - uDay));
        gl_FragColor = vec4(shown, uHaze > 0.0 ? 1.0 - exp(-uHaze * vKm) : 1.0);
      }`,
  });
}

/**
 * The shadow of anything standing: the same shape again, laid flat on the
 * ground away from the sun. The stencil keeps it from darkening one spot twice
 * and from falling on the thing that throws it.
 */
export function shadowMaterial(planet, clock) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendSrc: ZeroFactor,
    blendDst: SrcColorFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    stencilWrite: true,
    // Only bare ground, and once taken it is marked as something standing.
    stencilRef: planet.stencilRef,
    stencilFuncMask: 0xff,
    stencilWriteMask: STANDING_BIT,
    stencilFunc: EqualStencilFunc,
    stencilZPass: InvertStencilOp,
    uniforms: { ...shared(planet), ...clock, uReach: { value: 0 }, uUnit: { value: 1 }, uFlap: { value: new Vector2() } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      ${MOVE}
      attribute float instanceFloor;
      uniform vec3 uSunDir;
      varying float vKm;
      varying float vSoft;
      void main() {
        vec3 p = moved();
        p.y = max(p.y, 0.0);
        vec4 local = instanceMatrix * vec4(p, 1.0);
        vec3 up = normalize(instanceMatrix[1].xyz);
        float high = dot(local.xyz - instanceMatrix[3].xyz, up) + instanceFloor;
        float sun = max(dot(uSunDir, up), 0.12);
        local.xyz -= uSunDir * (high / sun);
        vec4 view = modelViewMatrix * local;
        vKm = length(view.xyz);
        // Drawn a little nearer than it is, since the ground is not quite flat.
        view.xyz *= 1.0 - min(0.035, 0.0009 / max(vKm, 1e-5) + 0.006);
        vSoft = 1.0 / (1.0 + high * 60.0);
        gl_Position = projectionMatrix * view;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uShade;
      varying float vKm;
      varying float vSoft;
      void main() {
        #include <logdepthbuf_fragment>
        float dark = uShade * vSoft * (1.0 - smoothstep(0.3, 0.7, vKm));
        if (dark < 0.01) discard;
        gl_FragColor = vec4(vec3(1.0 - dark), 1.0);
      }`,
  });
}

/** A jet of steam or ice, thrown up in bursts and carried off by whatever wind there is. */
export function plumeMaterial(planet, clock, { heightM, fallS, wind, tint, steady }) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: SrcAlphaFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    uniforms: {
      ...shared(planet), ...clock,
      uHigh: { value: heightM / 1000 }, uFall: { value: fallS }, uWind: { value: wind / 1000 }, uTint: { value: tint }, uSteady: { value: steady },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 seed;
      attribute vec3 vent;
      attribute vec3 ventUp;
      attribute vec4 ventLife;
      uniform float uTime;
      uniform float uHigh;
      uniform float uFall;
      uniform float uWind;
      uniform float uSteady;
      varying vec2 vAt;
      varying float vThick;
      varying float vAge;
      void main() {
        float age = fract(uTime / uFall + seed.x);
        float born = uTime - age * uFall;
        // Each vent has its own rhythm: a roar, then a long quiet.
        float beat = fract(born / ventLife.x + ventLife.y);
        float power = uSteady > 0.5 ? 1.0 : smoothstep(0.0, 0.05, beat) * (1.0 - smoothstep(0.24, 0.42, beat));
        float high = uHigh * ventLife.z * power * (0.55 + 0.45 * seed.y);
        float up = high * (uWind > 0.0 ? 1.0 - pow(1.0 - age, 2.6) : 4.0 * age * (1.0 - age));
        vec3 side = normalize(cross(ventUp, vec3(0.13, 0.2, 0.97)));
        vec3 other = cross(ventUp, side);
        float w = seed.z * 6.2831853;
        vec3 out2 = side * cos(w) + other * sin(w);
        vec3 p = vent + ventUp * up + out2 * (0.0002 + high * (0.03 + age * 0.17) * seed.w) + side * uWind * age * age * uFall;
        float size = (0.0004 + high * (0.025 + 0.12 * age)) * (0.7 + seed.w * 0.6);
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        view.xy += position.xy * size;
        vAt = position.xy;
        vAge = age;
        vThick = power * smoothstep(0.0, 0.04, age) * pow(1.0 - age, 1.4);
        gl_Position = vThick > 0.002 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uSunColour;
      uniform float uSunIntensity;
      uniform float uDay;
      uniform vec3 uTint;
      varying vec2 vAt;
      varying float vThick;
      varying float vAge;
      void main() {
        #include <logdepthbuf_fragment>
        float r = dot(vAt, vAt);
        if (r > 1.0) discard;
        float soft = (1.0 - r) * (1.0 - r);
        vec3 lit = uTint * uSunColour * uSunIntensity * uDay * (0.62 + 0.2 * vAt.y) + uTint * 0.012;
        gl_FragColor = vec4(lit, soft * vThick * 0.34);
      }`,
  });
}
