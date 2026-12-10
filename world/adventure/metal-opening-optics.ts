import {HalfFloatType, ShaderMaterial, Vector2, Vector4, WebGLRenderTarget,
  type Texture, type WebGLRenderer} from 'three';
import {FullScreenQuad, Pass} from 'three/addons/postprocessing/Pass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';

class TitleStreakPass extends Pass {
  private readonly target=new WebGLRenderTarget(1,1,{type:HalfFloatType,depthBuffer:false});
  private readonly material: ShaderMaterial;
  private readonly quad: FullScreenQuad;
  readonly texture=this.target.texture;

  constructor(highlights: Texture,{uTitleRect,uTitleViewport}: {
    uTitleRect:{value:Vector4};uTitleViewport:{value:Vector2};
  }) {
    super();
    this.needsSwap=false;
    this.enabled=false;
    this.texture.name='OpeningHorizontalStreak';
    this.material=new ShaderMaterial({
      uniforms:{tHighlights:{value:highlights},uTitleRect,uTitleViewport},
      depthTest:false,depthWrite:false,toneMapped:false,
      vertexShader:`
        varying vec2 vUv;
        void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
      `,
      fragmentShader:`
        varying vec2 vUv;
        uniform sampler2D tHighlights;
        uniform vec4 uTitleRect;
        uniform vec2 uTitleViewport;
        void main(){
          float light=0.;
          if(vUv.y>uTitleRect.y && vUv.y<uTitleRect.w &&
            vUv.x>uTitleRect.x-.11 && vUv.x<uTitleRect.z+.11){
            vec2 stride=vec2(4.7/uTitleViewport.x,0.);
            for(int i=-12;i<=12;i++){
              float d=float(i);
              vec3 hdr=texture2D(tHighlights,vUv+stride*d).rgb;
              float luma=dot(hdr,vec3(.2126,.7152,.0722));
              light+=min(3.,max(0.,luma-1.47))*exp(-abs(d)*.192);
            }
          }
          gl_FragColor=vec4(light*.116,0.,0.,1.);
        }
      `,
    });
    this.quad=new FullScreenQuad(this.material);
  }

  override setSize(width: number,height: number) {
    this.target.setSize(Math.max(1,Math.ceil(width/8)),Math.max(1,Math.ceil(height/2)));
  }

  override render(renderer: WebGLRenderer) {
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
  }

  override dispose() {
    this.quad.dispose();
    this.material.dispose();
    this.target.dispose();
  }
}

/** The bloom extractor already contains the isolated lights in linear HDR. */
export function createMetalOptics(highlights: Texture,bloom: Texture) {
  const output = new OutputPass();
  const uniforms = {
    uTitleHeat: {value: 0},
    uTitleAge: {value: 0},
    uLensSweep: {value: 0},
    uTitleSweepX: {value: .5},
    uTitleViewport: {value: new Vector2(1,1)},
    uTitleRect: {value: new Vector4()},
  };
  const streak=new TitleStreakPass(highlights,uniforms);
  Object.assign(output.material.uniforms,uniforms,{tTitleStreak:{value:streak.texture},tTitleBloom:{value:bloom}});
  output.material.name='MetalOpeningOptics';
  output.material.fragmentShader=output.material.fragmentShader
    .replace('uniform sampler2D tDiffuse;', `
      uniform sampler2D tDiffuse, tTitleStreak, tTitleBloom;
      uniform float uTitleHeat, uTitleAge, uLensSweep, uTitleSweepX;
      uniform vec2 uTitleViewport;
      uniform vec4 uTitleRect;

      vec2 risingAir(vec2 uv) {
        float top=uTitleRect.w;
        float high=max(.12,uTitleRect.w-uTitleRect.y);
        float y=(uv.y-top)/high;
        float band=smoothstep(-.13,.16,y)*(1.-smoothstep(.33,1.52,y));
        float span=max(.05,uTitleRect.z-uTitleRect.x);
        float x=(uv.x-uTitleRect.x)/span;
        float edges=smoothstep(-.09,.07,x)*(1.-smoothstep(.93,1.09,x));
        if(band*edges<.001)return uv;
        vec2 p=uv*vec2(78.,68.);
        float up=p.y-uTitleAge*9.8;
        float convection=sin(p.x*.92+up*.69+.77*sin(up*.54-p.x*.82));
        convection+=.36*sin(p.x*1.38-up*1.21+uTitleAge*1.7);
        float plume=.58+.42*sin(p.x*.53+sin(p.x*.17)*1.33+up*.21);
        vec2 shift=vec2(convection*2.45,sin(up*.95+p.x*.57)*.88);
        return uv+shift/uTitleViewport*(band*edges*plume*smoothstep(.24,1.,uTitleHeat));
      }

    `)
    .replace('gl_FragColor = texture2D( tDiffuse, vUv );', `
      vec2 uv=uTitleHeat>.24 ? risingAir(vUv) : vUv;
      gl_FragColor=texture2D(tDiffuse,uv);
      gl_FragColor+=texture2D(tTitleBloom,uv);
      if(uLensSweep>.004) {
        float distanceToSweep=(uv.x-uTitleSweepX)*4.6;
        float sweepFocus=exp(-distanceToSweep*distanceToSweep);
        float scenePeak=max(gl_FragColor.r,max(gl_FragColor.g,gl_FragColor.b));
        float highlightRoom=1.-.83*smoothstep(.68,2.05,scenePeak);
        gl_FragColor.rgb+=vec3(.347,.687,1.)*texture2D(tTitleStreak,uv).r
          *(.16+.06*sweepFocus)*uLensSweep*highlightRoom;
      }
    `);
  return {output,uniforms,streak};
}
