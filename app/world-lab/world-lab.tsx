"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createRenderer, type Scene } from "@/world/core/renderer";
import messages from "@/messages/world-lab.json";
import { particleScene, type LabWorld, type ParticleLab } from "./particle-scene";

declare global {
  interface Window { __world?: LabWorld }
}

const VERTEX = `#version 300 es
precision highp float;
uniform vec2 resolution;
uniform float time;
out vec3 light;
void main() {
  int corner = gl_VertexID % 6;
  float edge = (corner == 1 || corner == 2 || corner == 4) ? 1.0 : 0.0;
  float end = (corner == 2 || corner == 4 || corner == 5) ? 1.0 : 0.0;
  float angle = (float(gl_VertexID / 6) + end) * 6.28318530718 / 256.0;
  float ring = float(gl_InstanceID);
  float radius = 0.48 + ring * 0.13 + edge * 0.003;
  vec2 p = vec2(cos(angle), sin(angle)) * radius;
  p.y *= 0.58 + ring * 0.13;
  float rotation = time * (0.10 + ring * 0.035) + ring * 0.9;
  p = mat2(cos(rotation), sin(rotation), -sin(rotation), cos(rotation)) * p;
  p *= min(resolution.x, resolution.y) / resolution;
  gl_Position = vec4(p, 0.0, 1.0);
  float glint = pow(max(0.0, cos(angle - time * 0.4 - ring)), 24.0);
  vec3 base = gl_InstanceID == 1 ? vec3(0.83, 0.65, 0.38) : vec3(0.61, 0.72, 0.86);
  light = base * (0.65 + 3.0 * glint);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 light;
out vec4 colour;
void main() { colour = vec4(light, 1.0); }`;

function testScene(gl: WebGL2RenderingContext, counter: { frame: number }): Scene & { dispose(): void } {
  let program: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let resolution: WebGLUniformLocation | null = null;
  let clock: WebGLUniformLocation | null = null;
  let elapsed = 0;
  const dispose = () => {
    if (program && gl.isProgram(program)) gl.deleteProgram(program);
    if (vao && gl.isVertexArray(vao)) gl.deleteVertexArray(vao);
    program = null;
    vao = null;
  };
  const rebuild = () => {
    dispose();
    program = gl.createProgram();
    vao = gl.createVertexArray();
    if (!program || !vao) throw new Error("Unable to allocate the lab scene");
    const shaders: WebGLShader[] = [];
    try {
      for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
        const shader = gl.createShader(kind);
        if (!shader) throw new Error("Unable to allocate a lab shader");
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || "Lab shader failed");
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "Lab program failed");
      resolution = gl.getUniformLocation(program, "resolution");
      clock = gl.getUniformLocation(program, "time");
    } finally {
      shaders.forEach((shader) => gl.deleteShader(shader));
    }
  };
  return {
    resize(w, h) {
      // Restoration invalidates all GPU objects, but not the logical clock.
      if (!program || !gl.isProgram(program)) rebuild();
      gl.useProgram(program);
      gl.uniform2f(resolution, w, h);
    },
    update(_dt, time) { elapsed = time; },
    draw() {
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform1f(clock, elapsed);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 256 * 6, 3);
      counter.frame++;
    },
    dispose,
  };
}

export default function WorldLab({ particles = false }: { particles?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particleLab = useRef<ParticleLab | null>(null);
  const [fatal, setFatal] = useState(false);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const counter: LabWorld = { frame: 0 };
    window.__world = counter;
    let renderer: ReturnType<typeof createRenderer> | undefined;
    let scene: ReturnType<typeof testScene> | undefined;
    const onFatal = () => {
      scene?.dispose();
      setFatal(true);
    };
    try {
      renderer = createRenderer(canvas, { onFatal });
      scene = particles ? particleScene(renderer.gl, counter) : testScene(renderer.gl, counter);
      particleLab.current = counter.particles ?? null;
      renderer.setScene(scene);
      renderer.start();
    } catch {
      // createRenderer reports a missing context via onFatal before throwing.
      renderer?.stop();
      onFatal();
    }
    return () => {
      renderer?.stop();
      scene?.dispose();
      particleLab.current = null;
      if (window.__world === counter) delete window.__world;
    };
  }, [particles]);

  const pointerForce = (event: React.PointerEvent<HTMLCanvasElement>, impulse = 0) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width * 2 - 1) * bounds.width / bounds.height;
    const y = 1 - (event.clientY - bounds.top) / bounds.height * 2;
    particleLab.current?.setForce({ pos: [x, y, 0], attract: impulse ? 0 : 0.35, swirl: event.buttons ? 1.5 : 0, impulse });
  };

  return (
    <main style={{ position: "relative", width: "100%", height: "100dvh", overflow: "hidden" }}>
      <canvas ref={canvasRef} aria-label={particles ? messages.particles.canvasLabel : messages.canvasLabel}
        onPointerMove={particles ? (event) => pointerForce(event) : undefined}
        onPointerDown={particles ? (event) => { event.currentTarget.setPointerCapture(event.pointerId); pointerForce(event); } : undefined}
        onPointerUp={particles ? (event) => pointerForce(event, 0.8) : undefined}
        onPointerCancel={() => particleLab.current?.setForce({ pos: [0, 0, 0], attract: 0, swirl: 0, impulse: 0 })}
        onPointerLeave={() => particleLab.current?.setForce({ pos: [0, 0, 0], attract: 0, swirl: 0, impulse: 0 })}
        style={{ display: fatal ? "none" : "block", width: "100%", height: "100%", touchAction: particles ? "none" : "auto" }} />
      <header style={{ position: "absolute", top: 28, left: 28, right: 28, pointerEvents: "none" }}>
        <h1 style={{ fontSize: 16, fontWeight: 400, letterSpacing: "0.12em" }}>{messages.title}</h1>
        <p style={{ fontSize: 12, color: "#a9a69b", letterSpacing: "0.08em" }}>{particles ? messages.particles.description : messages.description}</p>
      </header>
      {particles && !fatal && (
        <nav aria-label={messages.particles.controls} style={{ position: "absolute", bottom: 28, left: 28, right: 28, display: "flex", flexWrap: "wrap", gap: 12 }}>
          {(["name", "terrain", "impulse"] as const).map((action) => (
            <button key={action} type="button" data-testid={`morph-${action}`}
              onClick={() => {
                particleLab.current?.setForce({ pos: [0, 0, 0], attract: 0, swirl: 0, impulse: action === "impulse" ? 3 : 0 });
                if (action !== "impulse") particleLab.current?.morph(action, 2);
              }}
              style={{ padding: "10px 16px", border: "1px solid #736951", borderRadius: 3, background: "#0a0b10", color: "#d5bd8f", cursor: "pointer" }}>
              {messages.particles[action]}
            </button>
          ))}
        </nav>
      )}
      {fatal && (
        <section data-testid="static-world" role="status"
          style={{ position: "absolute", inset: 0, display: "grid", placeContent: "center", padding: 28, textAlign: "center" }}>
          <p>{messages.fallback}</p>
          <Link href="/en" prefetch={false} style={{ color: "#d5bd8f" }}>{messages.home}</Link>
        </section>
      )}
    </main>
  );
}
