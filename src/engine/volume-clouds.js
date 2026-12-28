import { ECLIPSE_GLSL } from './shadow-glsl.js';
import { BackSide, Mesh, ShaderMaterial, SphereGeometry } from 'three';

/**
 * The same weather the volume draws, cut to its first few octaves, for the
 * shadow it lays on the ground. A shadow's edge is blurred by the sun's width,
 * so the fine tearing left out here would not show.
 */
export const CLOUD_SHADOW_GLSL = /* glsl */ `
  float cwHash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
  float cwNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
    return mix(mix(mix(cwHash(i),cwHash(i+vec3(1,0,0)),f.x),mix(cwHash(i+vec3(0,1,0)),cwHash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(cwHash(i+vec3(0,0,1)),cwHash(i+vec3(1,0,1)),f.x),mix(cwHash(i+vec3(0,1,1)),cwHash(i+1.0),f.x),f.y),f.z);}
  float cloudShade(vec3 d,float cover,float cells,float seed){
    vec3 q=d*cells+seed;
    q+=(vec3(cwNoise(q*.65),cwNoise(q*.65+17.1),cwNoise(q*.65-9.3))-.5)*1.4;
    float systems=cwNoise(q*.9)*.62+cwNoise(q*2.1+5.3)*.38;
    float t=mix(.74,.26,cover);
    // Clear of any cloud whatever the octaves below add.
    if(systems*.58+.42<t-.06)return 0.0;
    q*=3.5;
    float sum=0.0,amp=.55,total=0.0;
    mat3 rot=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);
    for(int i=0;i<4;i++){sum+=amp*cwNoise(q);total+=amp;q=rot*q*2.07+11.7;amp*=.58;}
    sum+=amp*1.2*.5;total+=amp*1.2;
    return smoothstep(t-.06,t+.08,mix(systems,sum/total,.42));
  }
`;

// A bounded spherical cloud volume. Rays integrate the near weather layer;
// hollow space and the planet itself are skipped analytically. This gives the
// deck thickness, parallax and self-shadowing from above, below and inside.
// With photographed, the weather is the world's own cloud picture, torn finer
// than its texels go, and fade brings the volume in as the flat layer goes.
export function createVolumeClouds(surface, radius, baseKm, thicknessKm, { flattening = 0, photographed = false } = {}) {
  const uniforms = {};
  for (const key of ['uCameraLocal','uRadius','uCloudCover','uCloudFreq','uCloudSeed','uCloudTint','uSunDir','uSunColour','uSunIntensity','uPixelsPerRadian','uOcculter','uOcculter2','uSunAngular']) uniforms[key] = surface.uniforms[key];
  uniforms.uCloudBase = {value:radius+baseKm};
  uniforms.uCloudTop = {value:radius+baseKm+thicknessKm};
  uniforms.uFade = {value:1};
  uniforms.uStretch = {value:1/Math.max(1-flattening,.5)};
  if (photographed) uniforms.uCloudMap = surface.uniforms.uCloudMap;
  const material = new ShaderMaterial({uniforms,defines:photographed?{PHOTOGRAPHED:1,BILLOW_LOW:'.44'}:{BILLOW_LOW:'.33'},side:BackSide,transparent:true,depthWrite:false,
    vertexShader:/*glsl*/`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vLocal; varying vec3 vViewRay;
      void main(){vLocal=position;vec4 p=modelViewMatrix*vec4(position,1.0);vViewRay=p.xyz;gl_Position=projectionMatrix*p;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader:/*glsl*/`
      precision highp float;
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 vLocal; varying vec3 vViewRay;
      uniform vec3 uCameraLocal,uSunDir,uCloudTint,uSunColour;
      ${ECLIPSE_GLSL}
      uniform float uRadius,uCloudBase,uCloudTop,uCloudCover,uCloudFreq,uCloudSeed,uSunIntensity,uPixelsPerRadian,uFade,uStretch;
      #ifdef PHOTOGRAPHED
      uniform sampler2D uCloudMap;
      #endif
      float hash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
      float noise3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
        return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
          mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+1.0),f.x),f.y),f.z);}
      vec2 span(vec3 o,vec3 d,float r){float b=dot(o,d),h=b*b-dot(o,o)+r*r;if(h<0.0)return vec2(-1.0);h=sqrt(h);return vec2(-b-h,-b+h);}
      #ifdef PHOTOGRAPHED
      float cloudWeather(vec3 d,float footprint){
        vec2 uv=vec2(.5+atan(d.z,-d.x)/6.2831853,.5+asin(clamp(d.y,-1.0,1.0))/3.14159265);
        float map=smoothstep(.04,.6,textureLod(uCloudMap,uv,0.0).r);
        // One texel of the picture is ten kilometres. Below that come fields of
        // single clouds, which under a clear sky are a few fair-weather heaps.
        vec3 q=d*620.0;
        q+=(vec3(noise3(q*.5),noise3(q*.5+17.1),noise3(q*.5-9.3))-.5)*1.3;
        float sum=0.0,amp=.55,freq=620.0,total=0.0;
        mat3 rot=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);
        for(int i=0;i<5;i++){
          float resolved=1.0-smoothstep(.25,.75,footprint*freq);
          float band=.5;if(resolved>.001)band=noise3(q);
          sum+=amp*mix(.5,band,resolved);total+=amp;
          q=rot*q*2.07+11.7;freq*=2.07;amp*=.55;
        }
        float regions=noise3(d*70.0+4.0);
        return smoothstep(.1,.34,map*.85+(sum/total-.5)*1.15+(regions-.5)*.22);
      }
      #else
      float cloudWeather(vec3 d,float footprint){
        vec3 q=d*uCloudFreq+uCloudSeed;
        vec3 warp=vec3(noise3(q*.65),noise3(q*.65+17.1),noise3(q*.65-9.3))-.5;
        q+=warp*1.4;
        // Weather systems at the planet's own cloud scale decide where cloud
        // is; the octaves below only tear its edges. Without the broad term
        // every world came out in the same small scattered puffs.
        float systems=noise3(q*.9)*.62+noise3(q*2.1+5.3)*.38;
        q*=3.5;
        float sum=0.0,amp=.55,freq=3.5,total=0.0;
        mat3 rot=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);
        for(int i=0;i<6;i++){
          float resolved=1.0-smoothstep(.25,.75,footprint*uCloudFreq*freq);
          float band=.5;if(resolved>.001)band=noise3(q);
          sum+=amp*mix(.5,band,resolved);total+=amp;
          q=rot*q*2.07+11.7;freq*=2.07;amp*=.58;
        }
        // Broad fronts with fine torn edges, not a binary opaque mask. The
        // threshold spans the whole range, from a few clouds to a closed deck.
        float v=mix(systems,sum/total,.42);
        float t=mix(.74,.26,uCloudCover);
        return smoothstep(t-.06,t+.08,v);
      }
      #endif
      // Heaped up where the weather is thick and flat underneath, where the
      // rising air reaches the height at which its water condenses.
      float density(vec3 p,float weather,bool fine){
        float h=(length(p)-uCloudBase)/(uCloudTop-uCloudBase);
        if(h<=0.0||h>=1.0||weather<.002)return 0.0;
        float footprint=length(p-uCameraLocal)/max(uPixelsPerRadian,1.0);
        float billow=.55;
        #ifdef PHOTOGRAPHED
        if(footprint<1.0){
          // Heaps a couple of kilometres across, each made of smaller ones.
          float heaps=noise3(p*.42+uCloudSeed)*.44+noise3(p*1.13+19.0)*.3;
          float curls=.13;
          if(footprint<.3){
            float n=noise3(p*2.9-7.0)*.17;
            if(fine)n+=noise3(p*7.7+3.0)*.09;else n+=.045;
            curls=mix(n,.13,smoothstep(.08,.3,footprint));
          }
          billow=mix(heaps+curls,.5,smoothstep(.2,1.0,footprint));
        }
        #else
        if(footprint<2.0){
          float heaps=noise3(p*.23+uCloudSeed)*.6+noise3(p*.61+19.0)*.28;
          float curls=.06;
          if(fine&&footprint<.35)curls=mix(noise3(p*1.9-7.0)*.12,.06,smoothstep(.08,.35,footprint));
          billow=mix(heaps+curls,.55,smoothstep(.2,2.0,footprint));
        }
        #endif
        float top=mix(.32,1.0,smoothstep(.1,.95,weather));
        float shape=smoothstep(0.0,.07,h)*(1.0-smoothstep(top*.55,top,h));
        return weather*shape*smoothstep(BILLOW_LOW,.6,billow+(weather-.6)*.3-h*.08)*(.45+.55*weather);
      }
      float lobe(float mu,float g){return (1.0-g*g)/pow(1.0+g*g-2.0*g*mu,1.5);}
      void main(){
        // A flattened world's air is flattened with it.
        vec3 stretch=vec3(1.0,uStretch,1.0);
        vec3 eye=uCameraLocal*stretch,ray=normalize((vLocal-uCameraLocal)*stretch);
        vec2 outer=span(eye,ray,uCloudTop);if(outer.y<=0.0)discard;
        float start=max(0.0,outer.x),end=outer.y;
        vec2 inner=span(eye,ray,uCloudBase);
        if(length(eye)<uCloudBase)start=max(start,inner.y);
        else if(inner.x>start)end=min(end,inner.x);
        vec2 ground=span(eye,ray,uRadius);
        if(ground.x>0.0)end=min(end,ground.x);
        if(end<=start)discard;
        // Cap grazing distance; no long march through the hollow globe.
        end=min(end,start+180.0);
        float footprint=(start+end)*.5/max(uPixelsPerRadian,1.0);
        // Weather is broad, so along the ray it is worked out in three places and
        // eased between; one place for all of it drew a deck as a flat smear.
        // Once the vertical structure is below a pixel one place is enough.
        bool close=footprint<4.0;
        float w1=cloudWeather(normalize(eye+ray*((start+end)*.5)),footprint/uRadius),w0=w1,w2=w1;
        if(close){
          w0=cloudWeather(normalize(eye+ray*mix(start,end,.08)),footprint/uRadius);
          w2=cloudWeather(normalize(eye+ray*mix(start,end,.92)),footprint/uRadius);
        }
        if(max(w0,max(w1,w2))<.002)discard;
        #ifdef PHOTOGRAPHED
        // As many as the slant is long: straight down it is soon through.
        float steps=close?clamp((end-start)/.36,9.0,24.0):4.0;
        #else
        float steps=close?14.0:4.0;
        #endif
        // Each pixel starts a different part of a step in, or the steps show as shells.
        float offset=close?fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))):.5;
        float stepKm=(end-start)/steps,trans=1.0,first=end;
        float mu=dot(ray,uSunDir);
        // Droplets throw light forward: the bright rim of a cloud before the sun.
        float phase=mix(1.0,.55*lobe(mu,.62)+.45*lobe(mu,-.18),.42);
        phase=min(phase,2.4);
        // One reading for the whole ray: a shadow is far wider than the deck is deep.
        float shaded=mix(.02,1.0,sunLeft(eye+ray*mix(start,end,.5)));
        vec3 sum=vec3(0.0);
        for(int i=0;i<24;i++){
          if(float(i)>=steps)break;
          float f=(float(i)+offset)/steps,t=mix(start,end,f);vec3 p=eye+ray*t;
          float weather=f<.5?mix(w0,w1,f*2.0):mix(w1,w2,f*2.0-1.0);
          float den=density(p,weather,true);if(den<.002)continue;
          first=min(first,t);
          float deep=density(p+uSunDir*.35,weather,false)*.5+density(p+uSunDir*1.1,weather,false)*1.1;
          if(close)deep+=density(p+uSunDir*2.4,weather,false)*1.5;
          // Straight through, and what has been handed on from drop to drop,
          // which goes much further in.
          float shadow=max(exp(-deep*2.6),.42*exp(-deep*.55));
          float h=clamp((length(p)-uCloudBase)/(uCloudTop-uCloudBase),0.0,1.0);
          float sun=smoothstep(-.06,.06,dot(normalize(p),uSunDir));
          vec3 lit=uCloudTint*uSunColour*uSunIntensity*shaded*(.02+sun*(shadow*.68*phase+mix(.07,.2,h)));
          float a=1.0-exp(-den*stepKm*1.9);sum+=trans*a*lit;trans*=1.0-a;
          if(trans<.015)break;
        }
        if(trans>.998)discard;
        #if defined(USE_LOGARITHMIC_DEPTH_BUFFER)
          gl_FragDepth=log2(1.0+first*max(-normalize(vViewRay).z,.0001))*logDepthBufFC*.5;
        #endif
        gl_FragColor=vec4(sum/max(1.0-trans,.001),(1.0-trans)*uFade);
      }
    `});
  const mesh=new Mesh(new SphereGeometry(radius+baseKm+thicknessKm,64,32),material);
  mesh.frustumCulled=false;mesh.renderOrder=4;mesh.name='volumetric-clouds';
  return mesh;
}
