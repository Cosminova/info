import { BackSide, Mesh, ShaderMaterial, SphereGeometry, TextureLoader, Vector3 } from 'three';

/**
 * The cosmic microwave background: the light let go when the universe was
 * 380,000 years old, on the sphere it has come from. Behind every galaxy there
 * is. No eye could see it, being microwaves, so it is a map to be looked at and
 * not part of any sky: drawn only for someone who has chosen it to look at. The
 * map is NASA's own (WMAP, nine years), in its usual false colour.
 */

const MPC_KM = 3.0856775814913673e19;
/** Where that light started from is now this far off. */
export const OLDEST_LIGHT_KM = 14_165 * MPC_KM;
const BEGINS_KM = 2_500 * MPC_KM;
const FULL_KM = 9_500 * MPC_KM;

const VERTEX = /* glsl */ `
  varying vec3 vWay;
  uniform vec3 uCamera;       // in sphere radii
  void main() {
    // Drawn round the camera, and looked up where the line of sight meets the
    // sphere, so nothing here is ever fourteen billion parsecs away.
    vWay = position;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = vec4(clip.xy, clip.w * 0.9999, clip.w);
  }
`;
const FRAGMENT = /* glsl */ `
  varying vec3 vWay;
  uniform vec3 uCamera;
  uniform sampler2D uMap;
  uniform float uShow;
  void main() {
    vec3 d = normalize(vWay);
    float b = dot(uCamera, d);
    float inside = b * b + 1.0 - dot(uCamera, uCamera);
    if (inside < 0.0) discard;
    vec3 at = uCamera + d * (sqrt(inside) - b);
    vec2 uv = vec2(fract(atan(-at.z, at.x) / 6.28318530718), acos(clamp(at.y, -1.0, 1.0)) / 3.14159265359);
    vec3 c = texture2D(uMap, vec2(uv.x, 1.0 - uv.y)).rgb;
    gl_FragColor = vec4(c * c * uShow, 1.0);
  }
`;

export class OldestLight {
  constructor(url = 'textures/cmb.jpg') {
    this.url = url;
    this.material = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: BackSide, depthWrite: false, depthTest: false,
      uniforms: { uCamera: { value: new Vector3() }, uMap: { value: null }, uShow: { value: 0 } },
    });
    this.mesh = new Mesh(new SphereGeometry(1, 48, 24), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
    this.mesh.visible = false;
  }

  /** @param {boolean} chosen whether it is what is being looked at */
  update(cameraKm, chosen) {
    const out = cameraKm.length();
    const t = !chosen ? 0 : Math.min(1, Math.max(0, (out - BEGINS_KM) / (FULL_KM - BEGINS_KM)));
    if (t > 0 && !this.asked) {
      // Fetched the first time anyone gets this far.
      this.asked = true;
      new TextureLoader().load(this.url, (map) => {
        map.generateMipmaps = false;
        map.minFilter = map.magFilter;
        this.material.uniforms.uMap.value = map;
      });
    }
    this.mesh.visible = t > 0 && Boolean(this.material.uniforms.uMap.value);
    this.material.uniforms.uShow.value = 0.2 * t * t * (3 - 2 * t);
    this.material.uniforms.uCamera.value.copy(cameraKm).divideScalar(OLDEST_LIGHT_KM);
  }
}
