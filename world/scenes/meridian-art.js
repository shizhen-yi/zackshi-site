// Geometry, sweep, gimbal motion and damping from the original second direction study.
// Draw into the main world framebuffer so the dial shares the stage MSAA and bloom.
const persp = (fov, a, n, f) => {
  const t = 1 / Math.tan(fov / 2);
  return [
    t / a,
    0,
    0,
    0,
    0,
    t,
    0,
    0,
    0,
    0,
    (f + n) / (n - f),
    -1,
    0,
    0,
    (2 * f * n) / (n - f),
    0,
  ];
};
export function createMeridianArt({
  gl,
  prog,
  mul,
  look,
  viewportAspect,
  M,
  SND,
  variant = "engraved",
}) {
  const v = [];
  const TAU = Math.PI * 2;
  const seg = (r1, t1, r2, t2, z, id, b, o, g = 0) => {
    v.push(r1, t1, z, id, b, o, g, r2, t2, z, id, b, o, g);
  };
  const cart = (x1, y1, x2, y2, z, id, b, o, g = 0) => {
    seg(Math.hypot(x1, y1), Math.atan2(y1, x1), Math.hypot(x2, y2), Math.atan2(y2, x2), z, id, b, o, g);
  };
  const circle = (r, z, id, b, o0 = 0, n = 240, g = 0) => {
    for (let i = 0; i < n; i++)
      seg(
        r,
        (i / n) * TAU,
        r,
        ((i + 1) / n) * TAU,
        z,
        id,
        b,
        o0 + (i / n) * 0.45,
        g,
      );
  };
  const ticks = (r, n, z, id, sign, o0) => {
    for (let i = 0; i < n; i++) {
      const t = (i / n) * TAU,
        l = i % 30 == 0 ? 0.26 : i % 5 == 0 ? 0.13 : 0.06,
        b = i % 30 == 0 ? 1 : i % 5 == 0 ? 0.6 : 0.3;
      seg(r, t, r + sign * l, t, z, id, b, o0 + (i / n) * 0.42);
    }
  };
  circle(3.02, 0.12, 0, 0.8, 0, 300);
  circle(3.42, 0.12, 0, 0.45, 0.03, 300);
  ticks(3.03, 360, 0.12, 0, 1, 0.04);
  circle(2.5, 0, 1, 0.7, 0.1, 300);
  ticks(2.49, 180, 0, 1, -1, 0.12);
  for (let ph = 0; ph < 72; ph++) {
    const P = (ph / 72) * TAU;
    for (let i = 0; i < 300; i++) {
      const a = (i / 300) * TAU,
        b = ((i + 1) / 300) * TAU,
        f = (x) => 1.6 + 0.3 * Math.sin(12 * x + P) * Math.cos(3 * x);
      seg(
        f(a),
        a,
        f(b),
        b,
        -0.1,
        2,
        0.17,
        0.18 + (ph / 72) * 0.32 + (i / 300) * 0.1,
      );
    }
  }
  {
    const n = 60;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU,
        w = TAU / n,
        z = -0.2;
      const r1 = 0.92,
        r2 = 1.0;
      seg(r1, a, r1, a + w * 0.5, z, 3, 0.7, 0.3 + (i / n) * 0.3);
      seg(r1, a + w * 0.5, r2, a + w * 0.5, z, 3, 0.7, 0.3 + (i / n) * 0.3);
      seg(r2, a + w * 0.5, r2, a + w, z, 3, 0.7, 0.3 + (i / n) * 0.3);
      seg(r2, a + w, r1, a + w, z, 3, 0.7, 0.3 + (i / n) * 0.3);
    }
    circle(0.72, -0.2, 3, 0.5, 0.32, 120);
  }
  if (variant !== "vernier") {
    circle(3.86, 0, 4, 0.48, 0.42, 320);
    ticks(3.87, 120, 0, 4, 1, 0.44);
    circle(4.12, 0, 5, 0.32, 0.48, 320);
    ticks(4.13, 72, 0, 5, -1, 0.5);
  }
  circle(0.17, 0.32, 7, 1, 0.62, 60, 1);
  circle(0.09, 0.32, 7, 1, 0.63, 40, 1);
  circle(0.55, 0.05, 7, 0.3, 0.6, 100);
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * TAU;
    seg(0.55, t, 1.28, t, -0.05, 7, 0.16, 0.6);
  }
  // A full turn reveals one quiet outer calibration mark; it shares the
  // instrument line pass and stays invisible until the secret is earned.
  circle(3.62, 0.34, 8, 0.72, 0.9, 72);
  ticks(3.63, 24, 0.34, 8, 1, 0.92);
  const N = [
    [3.3, 0],
    [0.26, 0.42],
    [0.17, Math.PI * 0.5],
    [1.0, Math.PI - 0.05],
    [1.0, Math.PI + 0.05],
    [0.17, -Math.PI * 0.5],
    [0.26, -0.42],
  ];
  for (let i = 0; i < N.length; i++) {
    const a = N[i],
      b = N[(i + 1) % N.length];
    seg(a[0], a[1], b[0], b[1], 0.3, 6, 1.5, 0.72, 1);
  }
  seg(3.3, 0, 0.17, Math.PI * 0.5, 0.3, 6, 0.5, 0.74, 1);
  seg(0.1, 0, 3.1, 0, 0.3, 6, 0.9, 0.74, 1);
  // Candidate geometry keeps the same line/bloom pipeline while changing the
  // instrument's mechanical language. The engraved variant is the original study.
  if (variant === "armillary") {
    for (let ring = 0; ring < 5; ring++) {
      const r = 1.15 + ring * 0.42;
      circle(r, -0.38 + ring * 0.19, 2, 0.34 + ring * 0.07, ring * 0.17, 280);
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU;
        seg(r - 0.04, a, r + 0.04, a, -0.38 + ring * 0.19, 2, i % 6 === 0 ? 0.8 : 0.23, ring * 0.17 + 0.1);
      }
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      seg(0.42, a, 3.35, a, 0.08, 7, 0.2, 0.3 + i * 0.01);
    }
    for (let ring = 0; ring < 4; ring++) {
      circle(2.1 + ring * 0.4, 0, 4 + ring, 0.28, 0.2 + ring * 0.04, 300);
    }
  } else if (variant === "vernier") {
    // A fine sliding carriage, its rack and paired vernier jaws.
    for (let i = 0; i < 42; i++) {
      const x = -2.45 + i * 0.12;
      cart(x, -0.18, x, 0.18, 0.44, 4, i % 5 === 0 ? 0.9 : 0.3, 0.68 + i * 0.005);
    }
    cart(-2.55, 0, 2.55, 0, 0.44, 4, 1.1, 0.7);
    for (let jaw = -1; jaw <= 1; jaw += 2) {
      for (let i = 0; i < 15; i++) {
        const a = jaw * (0.08 + i * 0.055);
        cart(2.78, a, 3.18, a, 0.5, 5, i % 5 === 0 ? 0.9 : 0.28, 0.8 + i * 0.01);
      }
    }
    cart(-2.55, -0.28, -2.55, 0.28, 0.5, 6, 1.1, 0.9);
    cart(2.55, -0.28, 2.55, 0.28, 0.5, 6, 1.1, 0.9);
    cart(-3.25, 0, 3.25, 0, 0.58, 7, 1.2, 0.92);
    cart(-3.25, -0.27, 3.25, -0.27, 0.58, 7, 0.32, 0.94);
    cart(-3.25, 0.27, 3.25, 0.27, 0.58, 7, 0.32, 0.96);
  }
  const data = new Float32Array(v),
    COUNT = data.length / 14,
    vao = gl.createVertexArray(),
    buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.enableVertexAttribArray(1);
  gl.enableVertexAttribArray(2);
  gl.enableVertexAttribArray(3);
  gl.bindVertexArray(null);
  const pr = prog(
  `layout(location=0) in vec3 a0;layout(location=1) in vec4 d0;layout(location=2) in vec3 a1;layout(location=3) in vec4 d1;
 uniform mat4 VP;uniform float A[9],Tl[9];uniform float Nd,PR,PS,Fold,Style,Secret,ScreenScale,Opacity,halfWidth;uniform vec2 renderSize,ScreenOffset;
 out vec3 vC;out float vT;out float edgeDistance;flat out int valid;
 struct Sample{vec4 clip;vec3 color;float tone;};
 Sample samplePoint(vec3 a,vec4 d){int id=int(d.x+.5);float g=a.y+A[id]+Fold*(id%2==0?1.:-1.)*.48;vec3 p=vec3(a.x*cos(g),a.x*sin(g),a.z);float t=Tl[id]+Fold*(id==4?1.1:id==5?-1.1:0.);p=vec3(p.x,p.y*cos(t)-p.z*sin(t),p.y*sin(t)+p.z*cos(t));p*=1.-Fold*.65;Sample s;s.clip=VP*vec4(p,1.);
 float da=atan(sin(g-Nd),cos(g-Nd));float sw=exp(-da*da*5.);float e=(a.x-PR)/.22;float pulse=exp(-e*e)*PS;vec3 silver=vec3(.72,.76,.84),gold=vec3(1.,.74,.42);vec3 c=mix(silver,gold,clamp(d.w+sw*.42+pulse*.6,0.,1.));float b=d.y*(.34+sw*1.7+pulse*3.);if(d.w>.5)b=d.y*1.5;if(Style>.5&&id==2)b*=.13;if(Style>1.5&&id==5)b*=0.;if(Style>1.5&&id==7)b*=1.9;if(id==8)b*=Secret;s.color=c*b*Opacity;s.tone=d.z;s.clip.xy=s.clip.xy*ScreenScale+ScreenOffset*s.clip.w;return s;}
 void main(){Sample sa=samplePoint(a0,d0),sb=samplePoint(a1,d1);valid=(sa.clip.w>0.001&&sb.clip.w>0.001&&sa.clip.z>=-sa.clip.w&&sb.clip.z>=-sb.clip.w)?1:0;if(valid==0){gl_Position=vec4(2.,2.,2.,1.);vC=vec3(0.);vT=2.;edgeDistance=2.;return;}vec2 pa=sa.clip.xy/sa.clip.w,pb=sb.clip.xy/sb.clip.w;vec2 px=(pb-pa)*renderSize*.5;float len=length(px);if(len<=.001){valid=0;gl_Position=vec4(2.,2.,2.,1.);vC=vec3(0.);vT=2.;edgeDistance=2.;return;}vec2 normal=vec2(-px.y,px.x)/len;int corner=gl_VertexID;float t=(corner==0||corner==3||corner==5)?0.:1.;float side=(corner==0||corner==1||corner==3)?-1.:1.;vec4 base=mix(sa.clip,sb.clip,t);base.xy+=normal*((halfWidth+1.)*2./renderSize)*side*base.w;gl_Position=base;vC=mix(sa.color,sb.color,t);vT=mix(sa.tone,sb.tone,t);edgeDistance=side*(halfWidth+1.)*base.w;}`,
    `in vec3 vC;in float vT;in float edgeDistance;flat in int valid;out vec4 o;uniform float R;uniform float halfWidth;void main(){if(valid==0||vT>R)discard;float pixelDistance=abs(edgeDistance*gl_FragCoord.w);float coverage=1.-smoothstep(max(0.,halfWidth-.5),halfWidth+.5,pixelDistance);if(coverage<=0.)discard;float e=smoothstep(R-.05,R,vT);o=vec4(vC*(1.+e*5.)*coverage,1);}`,
  );
  const ang = new Float32Array(9),
    tilt = new Float32Array(9);
  let tgt = [0, 0, 0, 0],
    vl = [0, 0, 0, 0],
    base = [0, 0, 0, 0];
  let nd = Math.PI / 2,
    nv = 0,
    lastTick = 0,
    R = 0.42,
    secretReveal = 0,
    closing = false,
    fold = 0,
    cx = 0,
    cy = 0,
    PR = 0,
    PS = 0,
    VP;
  return {
    enter() {
      R = 0.42;closing=false;fold=0;secretReveal=0;
    },
    leave(){closing=true;},
    down() {
      tgt[0] += Math.PI / 6;
      tgt[1] -= Math.PI / 6;
      tgt[2] += Math.PI / 12;
      tgt[3] -= Math.PI / 4;
      PR = 0;
      PS = 1;
      SND.clunk();
    },
    revealSecret() { secretReveal = 1; SND.tick(); },
    get secretReveal() { return secretReveal; },
    get secretUniform() { return Number(gl.getUniform(pr.p, pr.u("Secret")) ?? 0); },
    update(dt, T) {
      fold=closing?Math.min(.15,fold+dt/.7*.15):0;
      R = closing ? R : Math.min(1.06, R + dt * (1.06-.42)/.9);
      for (let i = 0; i < 4; i++) {
        const k = variant === "armillary" ? 76 : variant === "vernier" ? 170 : 120,
          d = variant === "armillary" ? 8 : variant === "vernier" ? 15 : 11;
        vl[i] += (tgt[i] - base[i]) * k * dt - vl[i] * d * dt;
        base[i] += vl[i] * dt;
      }
      ang[0] = base[0] + T * 0.012;
      ang[1] = base[1] - T * 0.021;
      ang[2] = base[2] + T * 0.008;
      ang[3] = base[3] - T * 0.05;
      ang[4] = variant === "armillary" ? T * 0.045 : T * 0.09;
      ang[5] = variant === "vernier" ? -T * 0.1 : -T * 0.06;
      cx += (M.x - cx) * Math.min(1, dt * 2.2);
      cy += (M.y - cy) * Math.min(1, dt * 2.2);
      tilt[4] = 1.1 + Math.sin(T * 0.13) * 0.09 + cy * 0.25;
      tilt[5] = -1.28 + Math.cos(T * 0.1) * 0.08 - cy * 0.2;
      if (variant === "armillary") {
        tilt[4] = 0.78 + Math.sin(T * 0.17) * 0.06;
        tilt[5] = -1.08 + Math.cos(T * 0.19) * 0.05;
      } else if (variant === "vernier") {
        tilt[4] = 0.1 + Math.sin(T * 0.4) * 0.02;
        tilt[5] = -0.18 + Math.cos(T * 0.32) * 0.03;
      }
      const a = viewportAspect(),
        tn = Math.atan2(M.y, M.x * a);
      let e = Math.atan2(Math.sin(tn - nd), Math.cos(tn - nd));
      nv += e * 70 * dt - nv * 8.5 * dt;
      nd += nv * dt;
      ang[6] = nd;
      const st = variant === "armillary" ? Math.PI / 24 : variant === "vernier" ? Math.PI / 12 : Math.PI / 30;
      if (Math.abs(nd - lastTick) > st) {
        lastTick = Math.round(nd / st) * st;
        SND.tick();
      }
      PR += dt * 5.6;
      PS *= Math.pow(0.2, dt);
      secretReveal = Math.max(0, secretReveal - dt / 6);
      // Keep tilted outer rings inside the narrow frustum, including their
      // perspective bulge toward the viewer and the opening overshoot.
      const horizontalHalfFov = Math.atan(Math.tan(19 * Math.PI / 180) * a);
      // Match the DOM layout: stacked destinations need clear space below
      // the dial, including a short side-panel viewport with the review bar.
      const stackedLabels = matchMedia('(max-aspect-ratio: 6/5)').matches;
      const dist = Math.max(stackedLabels ? 21.5 : 11.5, 5.1 / Math.sin(horizontalHalfFov));
      VP = mul(
        persp((38 * Math.PI) / 180, a, 0.1, 100),
        look([cx * 3.5, cy * 2.8, dist], [0, 0, 0]),
      );
    },
    draw(render = {}) {
      const screenTransform=render.screenTransform||{};
      const screenScale=Number.isFinite(screenTransform.scale)?screenTransform.scale:1;
      const screenX=Number.isFinite(screenTransform.x)?screenTransform.x:0;
      const screenY=Number.isFinite(screenTransform.y)?screenTransform.y:0;
      const opacity=Number.isFinite(screenTransform.opacity)?screenTransform.opacity:1;
      const width=Math.max(1,Number(render.width)||gl.drawingBufferWidth||1),height=Math.max(1,Number(render.height)||gl.drawingBufferHeight||1);
      gl.useProgram(pr.p);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER,buf);
      gl.vertexAttribPointer(0,3,gl.FLOAT,false,56,0);
      gl.vertexAttribDivisor(0,1);
      gl.vertexAttribPointer(1,4,gl.FLOAT,false,56,12);
      gl.vertexAttribDivisor(1,1);
      gl.vertexAttribPointer(2,3,gl.FLOAT,false,56,28);
      gl.vertexAttribDivisor(2,1);
      gl.vertexAttribPointer(3,4,gl.FLOAT,false,56,40);
      gl.vertexAttribDivisor(3,1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.uniformMatrix4fv(pr.u("VP"), false, VP);
      gl.uniform1f(pr.u("Fold"),fold*fold*(3-2*fold));
      gl.uniform1f(pr.u("Style"), variant === "armillary" ? 1 : variant === "vernier" ? 2 : 0);
      gl.uniform1fv(pr.u("A"), ang);
      gl.uniform1fv(pr.u("Tl"), tilt);
      gl.uniform1f(pr.u("Nd"), nd);
      gl.uniform1f(pr.u("PR"), PR);
      gl.uniform1f(pr.u("PS"), PS);
      gl.uniform1f(pr.u("R"), R);
      gl.uniform1f(pr.u("Secret"), secretReveal);
      gl.uniform1f(pr.u("ScreenScale"),screenScale);
      gl.uniform2f(pr.u("ScreenOffset"),screenX,screenY);
      gl.uniform1f(pr.u("Opacity"),opacity);
      gl.uniform2f(pr.u("renderSize"),width,height);
      gl.uniform1f(pr.u("halfWidth"),.55);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, COUNT);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER,null);
    },
    dispose() {
      gl.deleteBuffer(buf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(pr.p);
    },
  };
}
