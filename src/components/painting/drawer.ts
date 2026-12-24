import {
  AIR_STRIDE,
  BRISTLE_STRIDE,
  LookEngine,
  SETTLED_FRAME_MS,
  type AirFrame,
  type Framing,
  type Scene,
} from "./painter";

/**
 * Thin shape-filling backends and shared frame runner for `LookEngine`.
 *
 * Neither backend decides anything about the look (no colours, no weather/light math, no brush
 * sizes, no jitter). Both fill the exact bristle capsules and air shapes emitted by `painter.ts`:
 *   - `WebGLDrawer` (on a real GPU): single WebGL2 context (`preserveDrawingBuffer: false`),
 *     persistent `paintTex` FBO blitted via `gl.blitFramebuffer`, and pre-allocated streaming VBOs.
 *   - `CpuDrawer` (without a real GPU): scanline-OBB-clipped rounded fixed-point bristle
 *     rasterizer into a persistent `ImageData` with 16x10 dirty-tile uploads + 2D air overlay.
 */

export type RenderCanvas = OffscreenCanvas | HTMLCanvasElement;
export type DrawerBackend = "webgl2" | "cpu";

export interface CanvasDrawer {
  readonly backend: DrawerBackend;
  resize(width: number, height: number, ratio: number): void;
  drawFrame(
    bristles: Float32Array,
    bristlesU32: Uint32Array,
    bristleCount: number,
    air: AirFrame,
  ): void;
  dispose(): void;
}

/** Names browsers give to graphics that are really emulated on the processor. */
const EMULATED = /swiftshader|llvmpipe|softpipe|software|basic render/i;
let cachedRealGpu: boolean | null = null;

/** Probes once on a throwaway 2x2 canvas so we never taint the real canvas on software renderers. */
export function detectRealGpu(): boolean {
  if (cachedRealGpu !== null) return cachedRealGpu;
  try {
    const probe =
      "OffscreenCanvas" in globalThis
        ? new OffscreenCanvas(2, 2)
        : "document" in globalThis
          ? document.createElement("canvas")
          : null;
    if (!probe) return (cachedRealGpu = false);
    probe.width = 2;
    probe.height = 2;
    const gl = probe.getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    if (!gl) return (cachedRealGpu = false);
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    const ok = !EMULATED.test(renderer);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return (cachedRealGpu = ok);
  } catch {
    return (cachedRealGpu = false);
  }
}

/**
 * Thrown if WebGL2 initialization fails AFTER acquiring a `webgl2` context on the real canvas.
 * The caller must replace the tainted canvas element with a fresh one before falling back to CPU.
 */
export class TaintedCanvasError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TaintedCanvasError";
  }
}

/** Creates the appropriate thin drawer for `canvas`. */
export function createDrawer(
  canvas: RenderCanvas,
  width: number,
  height: number,
  ratio: number,
  forceCpu: boolean,
  onRestore: () => void,
): CanvasDrawer {
  if (!forceCpu && detectRealGpu()) {
    return new WebGLDrawer(canvas, width, height, ratio, onRestore);
  }
  return new CpuDrawer(canvas, width, height, ratio);
}

// ============================================================================
// WebGL2 Thin Drawer (Real GPU — streaming VBO instancing, zero look constants)
// ============================================================================

const BRISTLE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aPosSpan; // (startX, startY, fromX, toX)
layout(location = 1) in vec3 aGeom;    // (angle, bow, halfW)
layout(location = 2) in vec4 aColor;   // normalized RGBA8
uniform vec2 uSize;
uniform float uRatio;
out vec2 vLocal;
flat out vec4 vCurve; // (fromX, toX, 2*bow, invSpan)
flat out vec2 vRamp;  // (rOutSq, invRampSq)
flat out vec4 vColor;
void main() {
  float fromX = aPosSpan.z, toX = aPosSpan.w, angle = aGeom.x, bow = aGeom.y, halfW = aGeom.z;
  float edge = 0.5 / uRatio;
  float rOut = halfW + edge, rIn = max(0.0, halfW - edge);
  float rOutSq = rOut * rOut;
  float pad = rOut + edge;
  float lx = ((gl_VertexID & 1) == 0) ? (fromX - pad) : (toX + pad);
  float ly = ((gl_VertexID & 2) == 0) ? (min(0.0, 0.5 * bow) - pad) : (max(0.0, 0.5 * bow) + pad);
  float c = cos(angle), s = sin(angle);
  vec2 sc = aPosSpan.xy + vec2(c * lx - s * ly, s * lx + c * ly);
  gl_Position = vec4((sc.x / uSize.x) * 2.0 - 1.0, 1.0 - (sc.y / uSize.y) * 2.0, 0.0, 1.0);
  vLocal = vec2(lx, ly);
  vCurve = vec4(fromX, toX, 2.0 * bow, 1.0 / (toX - fromX));
  vRamp = vec2(rOutSq, 1.0 / max(1e-5, rOutSq - rIn * rIn));
  vColor = aColor;
}
`;

const BRISTLE_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in vec4 vCurve;
flat in vec2 vRamp;
flat in vec4 vColor;
out vec4 fragColor;
void main() {
  float cx = clamp(vLocal.x, vCurve.x, vCurve.y);
  float u = (cx - vCurve.x) * vCurve.w;
  vec2 d = vLocal - vec2(cx, u * (1.0 - u) * vCurve.z);
  float cov = clamp((vRamp.x - dot(d, d)) * vRamp.y, 0.0, 1.0);
  if (cov <= 0.0) discard;
  float a = vColor.a * cov;
  fragColor = vec4(vColor.rgb * a, a);
}
`;

const AIR_VS = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 aD0;
layout(location = 1) in vec4 aD1;
uniform int uKind; // 0 = capsule, 1 = disc/gradient, 2 = quadratic curve
uniform vec2 uSize;
uniform float uRatio;
out vec2 vPos;
flat out vec4 vA;
flat out vec4 vB;
flat out vec4 vColor;
vec4 unpackRgba(float bits) {
  uint u = floatBitsToUint(bits);
  return vec4(float(u & 255u), float((u >> 8u) & 255u), float((u >> 16u) & 255u), float((u >> 24u) & 255u)) * (1.0 / 255.0);
}
void main() {
  float edge = 0.5 / uRatio;
  vec2 sc;
  if (uKind == 0) {
    vec4 color = unpackRgba(aD1.y);
    float halfW = aD1.x, alpha = color.a;
    if (halfW < edge) { alpha *= halfW / edge; halfW = edge; }
    float rOut = halfW + edge, rIn = max(0.0, halfW - edge), rOutSq = rOut * rOut;
    vec2 seg = aD0.zw - aD0.xy;
    float len = max(1e-4, length(seg));
    vec2 dir = seg / len, perp = vec2(-dir.y, dir.x);
    float pad = rOut + edge;
    sc = aD0.xy + dir * (((gl_VertexID & 1) == 0) ? -pad : (len + pad)) + perp * (((gl_VertexID & 2) == 0) ? -pad : pad);
    vPos = sc; vA = aD0; vB = vec4(rOutSq, 1.0 / max(1e-5, rOutSq - rIn * rIn), 0.0, 0.0);
    vColor = vec4(color.rgb, alpha);
  } else if (uKind == 1) {
    float pad = aD0.w + 1.25 / uRatio;
    vec2 off = vec2(((gl_VertexID & 1) == 0) ? -pad : pad, ((gl_VertexID & 2) == 0) ? -pad : pad);
    sc = aD0.xy + off;
    vPos = off; vA = aD0; vB = vec4(0.0); vColor = unpackRgba(aD1.x);
  } else {
    vec4 color = unpackRgba(aD1.w);
    float halfW = aD1.z, alpha = color.a;
    if (halfW < edge) { alpha *= halfW / edge; halfW = edge; }
    float pad = halfW + 1.25 / uRatio;
    vec2 lo = min(aD0.xy, min(aD0.zw, aD1.xy)) - vec2(pad);
    vec2 hi = max(aD0.xy, max(aD0.zw, aD1.xy)) + vec2(pad);
    sc = vec2(((gl_VertexID & 1) == 0) ? lo.x : hi.x, ((gl_VertexID & 2) == 0) ? lo.y : hi.y);
    vPos = sc; vA = aD0; vB = vec4(aD1.xy, halfW, 0.0); vColor = vec4(color.rgb, alpha);
  }
  gl_Position = vec4((sc.x / uSize.x) * 2.0 - 1.0, 1.0 - (sc.y / uSize.y) * 2.0, 0.0, 1.0);
}
`;

const AIR_FS = `#version 300 es
precision highp float;
precision highp int;
uniform int uKind;
uniform float uRatio;
in vec2 vPos;
flat in vec4 vA;
flat in vec4 vB;
flat in vec4 vColor;
out vec4 fragColor;
void main() {
  float cov;
  if (uKind == 0) {
    vec2 pa = vPos - vA.xy, ba = vA.zw - vA.xy;
    vec2 d = pa - ba * clamp(dot(pa, ba) / max(1e-6, dot(ba, ba)), 0.0, 1.0);
    cov = clamp((vB.x - dot(d, d)) * vB.y, 0.0, 1.0);
  } else if (uKind == 1) {
    float dist = length(vPos), edge = 0.5 / uRatio;
    cov = vA.z < vA.w - 1e-4
      ? clamp((vA.w - dist) / (vA.w - vA.z), 0.0, 1.0)
      : clamp((vA.w + edge - dist) / (2.0 * edge), 0.0, 1.0);
  } else {
    vec2 p0 = vA.xy, p1 = vA.zw, p2 = vB.xy, chord = p2 - p0;
    float t = clamp(dot(vPos - p0, chord) / max(1e-5, dot(chord, chord)), 0.0, 1.0);
    vec2 qa = p0 - 2.0 * p1 + p2, qb = 2.0 * (p1 - p0);
    for (int iter = 0; iter < 3; iter++) {
      float omt = 1.0 - t;
      vec2 bp = omt * omt * p0 + 2.0 * omt * t * p1 + t * t * p2;
      vec2 bt = qb + 2.0 * qa * t, diff = bp - vPos;
      float denom = dot(bt, bt) + dot(diff, 2.0 * qa);
      if (denom > 1e-4) t = clamp(t - dot(diff, bt) / denom, 0.0, 1.0);
    }
    float omt = 1.0 - t, edge = 0.5 / uRatio;
    vec2 bp = omt * omt * p0 + 2.0 * omt * t * p1 + t * t * p2;
    cov = clamp((vB.z + edge - length(vPos - bp)) / (2.0 * edge), 0.0, 1.0);
  }
  if (cov <= 0.0) discard;
  float a = vColor.a * cov;
  fragColor = vec4(vColor.rgb * a, a);
}
`;

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) throw new Error("Failed to allocate WebGL shader objects.");
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  const ok =
    gl.getShaderParameter(vs, gl.COMPILE_STATUS) &&
    gl.getShaderParameter(fs, gl.COMPILE_STATUS) &&
    gl.getProgramParameter(prog, gl.LINK_STATUS);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!ok) {
    gl.deleteProgram(prog);
    throw new Error("WebGL shader compilation or linking failed.");
  }
  return prog;
}

function createPaintTex(gl: WebGL2RenderingContext, w: number, h: number): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error("Failed to create WebGL texture.");
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  return tex;
}

interface VboSlot {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  bytes: number;
}

function makeInstancedVao(
  gl: WebGL2RenderingContext,
  attribs: [number, number, boolean, number][],
): VboSlot {
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  if (!vao || !vbo) throw new Error("Failed to create WebGL2 VAO/VBO.");
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  for (let i = 0; i < attribs.length; i++) {
    const [size, type, norm, offset] = attribs[i];
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, type, norm, 32, offset);
    gl.vertexAttribDivisor(i, 1);
  }
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  return { vao, vbo, bytes: 0 };
}

class WebGLDrawer implements CanvasDrawer {
  readonly backend: DrawerBackend = "webgl2";
  private readonly canvas: RenderCanvas;
  private readonly gl: WebGL2RenderingContext;
  private readonly onRestore: () => void;
  private backingW = 1;
  private backingH = 1;
  private ratio = 1.25;
  private lost = false;
  private disposed = false;

  private bristleProg!: WebGLProgram;
  private airProg!: WebGLProgram;
  private bristleSizeLoc: WebGLUniformLocation | null = null;
  private bristleRatioLoc: WebGLUniformLocation | null = null;
  private airKindLoc: WebGLUniformLocation | null = null;
  private airSizeLoc: WebGLUniformLocation | null = null;
  private airRatioLoc: WebGLUniformLocation | null = null;

  private bristleSlot!: VboSlot;
  private airSlot!: VboSlot;
  private paintFbo!: WebGLFramebuffer;
  private copyFbo!: WebGLFramebuffer;
  private paintTex: WebGLTexture | null = null;
  private paintW = 0;
  private paintH = 0;

  private readonly onLost = (event: Event) => {
    event.preventDefault();
    this.lost = true;
  };
  private readonly onRestored = () => {
    this.lost = false;
    if (this.disposed) return;
    try {
      this.initGl();
      this.allocatePaintTarget(false);
      this.syncUniforms();
      this.onRestore();
    } catch {
      this.lost = true;
    }
  };

  constructor(
    canvas: RenderCanvas,
    width: number,
    height: number,
    ratio: number,
    onRestore: () => void,
  ) {
    this.canvas = canvas;
    this.onRestore = onRestore;
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
    if (!gl || gl.isContextLost()) throw new TaintedCanvasError("WebGL2 context unavailable.");
    this.gl = gl;

    try {
      this.initGl();
      this.resize(width, height, ratio);
    } catch (error) {
      this.dispose();
      throw new TaintedCanvasError(error instanceof Error ? error.message : "WebGL2 init failed.");
    }

    canvas.addEventListener("webglcontextlost", this.onLost);
    canvas.addEventListener("webglcontextrestored", this.onRestored);
  }

  private initGl() {
    const gl = this.gl;
    this.bristleProg = linkProgram(gl, BRISTLE_VS, BRISTLE_FS);
    this.airProg = linkProgram(gl, AIR_VS, AIR_FS);
    this.bristleSizeLoc = gl.getUniformLocation(this.bristleProg, "uSize");
    this.bristleRatioLoc = gl.getUniformLocation(this.bristleProg, "uRatio");
    this.airKindLoc = gl.getUniformLocation(this.airProg, "uKind");
    this.airSizeLoc = gl.getUniformLocation(this.airProg, "uSize");
    this.airRatioLoc = gl.getUniformLocation(this.airProg, "uRatio");

    const paintFbo = gl.createFramebuffer();
    const copyFbo = gl.createFramebuffer();
    if (!paintFbo || !copyFbo) throw new Error("Failed to create WebGL2 framebuffers.");
    this.paintFbo = paintFbo;
    this.copyFbo = copyFbo;
    this.paintTex = null;
    this.paintW = 0;
    this.paintH = 0;

    this.bristleSlot = makeInstancedVao(gl, [
      [4, gl.FLOAT, false, 0],
      [3, gl.FLOAT, false, 16],
      [4, gl.UNSIGNED_BYTE, true, 28],
    ]);
    this.airSlot = makeInstancedVao(gl, [
      [4, gl.FLOAT, false, 0],
      [4, gl.FLOAT, false, 16],
    ]);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  }

  private blit(
    src: WebGLFramebuffer,
    dst: WebGLFramebuffer | null,
    sw: number,
    sh: number,
    dw: number,
    dh: number,
    filter: number,
  ) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst);
    gl.blitFramebuffer(0, 0, sw, sh, 0, 0, dw, dh, gl.COLOR_BUFFER_BIT, filter);
  }

  private allocatePaintTarget(preserveOld: boolean) {
    const gl = this.gl;
    const oldTex = this.paintTex;
    const nextTex = createPaintTex(gl, this.backingW, this.backingH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.paintFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, nextTex, 0);

    if (preserveOld && oldTex && this.paintW > 0 && this.paintH > 0) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.copyFbo);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, oldTex, 0);
      this.blit(
        this.copyFbo,
        this.paintFbo,
        this.paintW,
        this.paintH,
        this.backingW,
        this.backingH,
        gl.LINEAR,
      );
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    } else {
      gl.viewport(0, 0, this.backingW, this.backingH);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    if (oldTex) gl.deleteTexture(oldTex);
    this.paintTex = nextTex;
    this.paintW = this.backingW;
    this.paintH = this.backingH;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.backingW, this.backingH);
  }

  private syncUniforms() {
    // Match CpuDrawer's exact `screen * ratio` pixel mapping even when `width * ratio` rounds.
    const effW = this.backingW / this.ratio;
    const effH = this.backingH / this.ratio;
    const gl = this.gl;
    gl.useProgram(this.bristleProg);
    gl.uniform2f(this.bristleSizeLoc, effW, effH);
    gl.uniform1f(this.bristleRatioLoc, this.ratio);
    gl.useProgram(this.airProg);
    gl.uniform2f(this.airSizeLoc, effW, effH);
    gl.uniform1f(this.airRatioLoc, this.ratio);
  }

  resize(width: number, height: number, ratio: number) {
    const bw = Math.max(1, Math.round(width * ratio));
    const bh = Math.max(1, Math.round(height * ratio));
    this.backingW = bw;
    this.backingH = bh;
    this.ratio = ratio;
    this.canvas.width = bw;
    this.canvas.height = bh;
    if (this.disposed || this.lost) return;

    this.allocatePaintTarget(this.paintTex !== null);
    if (this.paintTex) {
      this.blit(this.paintFbo, null, bw, bh, bw, bh, this.gl.NEAREST);
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    }
    this.syncUniforms();
  }

  private uploadVbo(slot: VboSlot, data: Float32Array, floats: number, minBytes: number) {
    const gl = this.gl;
    const bytes = floats * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, slot.vbo);
    if (bytes > slot.bytes) {
      slot.bytes = Math.max(bytes, slot.bytes * 2, minBytes);
      gl.bufferData(gl.ARRAY_BUFFER, slot.bytes, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, floats);
  }

  drawFrame(
    bristles: Float32Array,
    _bristlesU32: Uint32Array,
    bristleCount: number,
    air: AirFrame,
  ) {
    if (this.disposed || this.lost || !this.paintTex) return;
    const gl = this.gl;

    if (bristleCount > 0) {
      this.uploadVbo(this.bristleSlot, bristles, bristleCount * BRISTLE_STRIDE, 512 * 1024);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.paintFbo);
      gl.useProgram(this.bristleProg);
      gl.bindVertexArray(this.bristleSlot.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, bristleCount);
    }

    this.blit(
      this.paintFbo,
      null,
      this.backingW,
      this.backingH,
      this.backingW,
      this.backingH,
      gl.NEAREST,
    );

    if (air.lineCount > 0 || air.discCount > 0 || air.curveCount > 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(this.airProg);
      gl.bindVertexArray(this.airSlot.vao);
      const passes: [number, Float32Array, number][] = [
        [0, air.lines, air.lineCount],
        [1, air.discs, air.discCount],
        [2, air.curves, air.curveCount],
      ];
      for (const [kind, data, count] of passes) {
        if (count <= 0) continue;
        this.uploadVbo(this.airSlot, data, count * AIR_STRIDE, 32 * 1024);
        gl.uniform1i(this.airKindLoc, kind);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      }
    }

    gl.bindVertexArray(null);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    if (!this.lost) {
      const gl = this.gl;
      if (this.paintTex) gl.deleteTexture(this.paintTex);
      gl.deleteFramebuffer(this.paintFbo);
      gl.deleteFramebuffer(this.copyFbo);
      if (this.bristleSlot) {
        gl.deleteBuffer(this.bristleSlot.vbo);
        gl.deleteVertexArray(this.bristleSlot.vao);
      }
      if (this.airSlot) {
        gl.deleteBuffer(this.airSlot.vbo);
        gl.deleteVertexArray(this.airSlot.vao);
      }
      gl.deleteProgram(this.bristleProg);
      gl.deleteProgram(this.airProg);
      const connected = "isConnected" in this.canvas && this.canvas.isConnected;
      if (!connected) gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  }
}

// ============================================================================
// CPU Thin Drawer (Software / No-WebGL — exact same parabolic capsule equation)
// ============================================================================

const TILE_COLS = 16;
const TILE_ROWS = 10;

class CpuDrawer implements CanvasDrawer {
  readonly backend: DrawerBackend = "cpu";
  private readonly canvas: RenderCanvas;
  private readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  private ratio = 1.25;
  private bw = 1;
  private bh = 1;
  private tileW = 1;
  private tileH = 1;
  private paintImg: ImageData;
  private readonly dirty = new Uint8Array(TILE_COLS * TILE_ROWS);
  private prevAirDirty: "all" | [number, number, number, number][] | null = null;

  constructor(canvas: RenderCanvas, width: number, height: number, ratio: number) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    this.ctx = ctx;
    this.paintImg = new ImageData(1, 1);
    this.resize(width, height, ratio);
  }

  resize(width: number, height: number, ratio: number) {
    const bw = Math.max(1, Math.round(width * ratio));
    const bh = Math.max(1, Math.round(height * ratio));
    let oldSurface: OffscreenCanvas | HTMLCanvasElement | null = null;
    if (this.bw > 1 && this.bh > 1) {
      oldSurface =
        "OffscreenCanvas" in globalThis
          ? new OffscreenCanvas(this.bw, this.bh)
          : document.createElement("canvas");
      oldSurface.width = this.bw;
      oldSurface.height = this.bh;
      oldSurface.getContext("2d")?.putImageData(this.paintImg, 0, 0);
    }

    this.ratio = ratio;
    this.bw = bw;
    this.bh = bh;
    this.tileW = Math.ceil(bw / TILE_COLS);
    this.tileH = Math.ceil(bh / TILE_ROWS);
    this.canvas.width = bw;
    this.canvas.height = bh;

    if (oldSurface) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.drawImage(oldSurface, 0, 0, bw, bh);
      this.paintImg = this.ctx.getImageData(0, 0, bw, bh);
    } else {
      this.paintImg = new ImageData(bw, bh);
    }

    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.ctx.lineCap = "round";
    this.prevAirDirty = null;
  }

  drawFrame(bristles: Float32Array, bristlesU32: Uint32Array, bristleCount: number, air: AirFrame) {
    const buf = this.paintImg.data;
    const { bw, bh, ratio, tileW, tileH, dirty } = this;
    const invR = 1 / ratio;
    const edge = 0.5 * invR;
    dirty.fill(0);
    let dirtyCount = 0;

    const markRect = (ix0: number, iy0: number, ix1: number, iy1: number) => {
      const tx0 = (ix0 / tileW) | 0;
      const tx1 = (ix1 / tileW) | 0;
      const ty0 = (iy0 / tileH) | 0;
      const ty1 = (iy1 / tileH) | 0;
      for (let ty = ty0; ty <= ty1; ty++) {
        const tb = ty * TILE_COLS;
        for (let tx = tx0; tx <= tx1; tx++) {
          if (!dirty[tb + tx]) {
            dirty[tb + tx] = 1;
            dirtyCount++;
          }
        }
      }
    };

    const forceFullBlit = this.prevAirDirty === "all";
    if (Array.isArray(this.prevAirDirty)) {
      for (const [x0, y0, x1, y1] of this.prevAirDirty) markRect(x0, y0, x1, y1);
    }

    for (let i = 0; i < bristleCount; i++) {
      const o = i * BRISTLE_STRIDE;
      const sx = bristles[o];
      const sy = bristles[o + 1];
      const fromX = bristles[o + 2];
      const toX = bristles[o + 3];
      const angle = bristles[o + 4];
      const bow = bristles[o + 5];
      const halfW = bristles[o + 6];
      const rgba = bristlesU32[o + 7];
      const cr = rgba & 255;
      const cg = (rgba >>> 8) & 255;
      const cb = (rgba >>> 16) & 255;
      const alphaByte = rgba >>> 24;
      if (alphaByte === 0) continue;

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const rOut = halfW + edge;
      const rIn = halfW > edge ? halfW - edge : 0;
      const rOutSq = rOut * rOut;
      const invRampSq = 1 / Math.max(1e-5, rOutSq - rIn * rIn);
      const pad = rOut + edge;
      const loX = fromX - pad;
      const hiX = toX + pad;
      const loY = (bow < 0 ? 0.5 * bow : 0) - pad;
      const hiY = (bow > 0 ? 0.5 * bow : 0) + pad;

      const cxL = (loX + hiX) * 0.5;
      const cyL = (loY + hiY) * 0.5;
      const hx = (hiX - loX) * 0.5;
      const hy = (hiY - loY) * 0.5;
      const wx = sx + cosA * cxL - sinA * cyL;
      const wy = sy + sinA * cxL + cosA * cyL;
      const absCos = Math.abs(cosA);
      const absSin = Math.abs(sinA);
      const ex = absCos * hx + absSin * hy;
      const ey = absSin * hx + absCos * hy;

      const ix0 = Math.max(0, Math.floor((wx - ex) * ratio));
      const ix1 = Math.min(bw - 1, Math.ceil((wx + ex) * ratio));
      const iy0 = Math.max(0, Math.floor((wy - ey) * ratio));
      const iy1 = Math.min(bh - 1, Math.ceil((wy + ey) * ratio));
      if (ix0 > ix1 || iy0 > iy1) continue;

      if (!forceFullBlit) markRect(ix0, iy0, ix1, iy1);

      const bow2 = 2 * bow;
      const dlx = invR * cosA;
      const dly = -invR * sinA;
      const invSpan = 1 / (toX - fromX);
      const invCos = absCos > 1e-4 ? 1 / cosA : 0;
      const invSin = absSin > 1e-4 ? 1 / sinA : 0;
      const alpha256 = alphaByte + (alphaByte >> 7);

      for (let py = iy0; py <= iy1; py++) {
        const dy = (py + 0.5) * invR - sy;
        let dxLo = (ix0 + 0.5) * invR - sx;
        let dxHi = (ix1 + 0.5) * invR - sx;
        if (invCos !== 0) {
          const a = (loX - dy * sinA) * invCos;
          const b = (hiX - dy * sinA) * invCos;
          dxLo = Math.max(dxLo, Math.min(a, b));
          dxHi = Math.min(dxHi, Math.max(a, b));
        } else if (dy * sinA < loX || dy * sinA > hiX) continue;
        if (invSin !== 0) {
          const a = (dy * cosA - hiY) * invSin;
          const b = (dy * cosA - loY) * invSin;
          dxLo = Math.max(dxLo, Math.min(a, b));
          dxHi = Math.min(dxHi, Math.max(a, b));
        } else if (dy * cosA < loY || dy * cosA > hiY) continue;
        if (dxLo > dxHi) continue;

        const px0 = Math.max(ix0, Math.floor((sx + dxLo) * ratio));
        const px1 = Math.min(ix1, Math.ceil((sx + dxHi) * ratio));
        const dxStart = (px0 + 0.5) * invR - sx;
        let lx = dxStart * cosA + dy * sinA;
        let ly = -dxStart * sinA + dy * cosA;
        let pi = (py * bw + px0) << 2;

        for (let px = px0; px <= px1; px++, lx += dlx, ly += dly, pi += 4) {
          const clx = lx < fromX ? fromX : lx > toX ? toX : lx;
          const u = (clx - fromX) * invSpan;
          const ddx = lx - clx;
          const ddy = ly - u * (1 - u) * bow2;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 >= rOutSq) continue;

          const cov = (rOutSq - d2) * invRampSq;
          const a256 = cov >= 1 ? alpha256 : Math.round(alpha256 * cov);
          if (a256 <= 0) continue;

          const da = buf[pi + 3];
          if (da === 255) {
            const ia256 = 256 - a256;
            buf[pi] = (cr * a256 + buf[pi] * ia256 + 128) >> 8;
            buf[pi + 1] = (cg * a256 + buf[pi + 1] * ia256 + 128) >> 8;
            buf[pi + 2] = (cb * a256 + buf[pi + 2] * ia256 + 128) >> 8;
          } else {
            const a = a256 * (1 / 256);
            const ia = 1 - a;
            const daf = da * (1 / 255);
            const oa = a + daf * ia;
            const invOa = 1 / oa;
            buf[pi] = Math.round((cr * a + buf[pi] * daf * ia) * invOa);
            buf[pi + 1] = Math.round((cg * a + buf[pi + 1] * daf * ia) * invOa);
            buf[pi + 2] = Math.round((cb * a + buf[pi + 2] * daf * ia) * invOa);
            buf[pi + 3] = Math.round(oa * 255);
          }
        }
      }
    }

    if (forceFullBlit || dirtyCount > 110) {
      this.ctx.putImageData(this.paintImg, 0, 0);
    } else if (dirtyCount > 0) {
      for (let ty = 0; ty < TILE_ROWS; ty++) {
        const tb = ty * TILE_COLS;
        const y0 = ty * tileH;
        const h = Math.min(tileH, bh - y0);
        for (let tx = 0; tx < TILE_COLS;) {
          if (!dirty[tb + tx]) {
            tx++;
            continue;
          }
          const startTx = tx;
          while (tx < TILE_COLS && dirty[tb + tx]) tx++;
          const x0 = startTx * tileW;
          this.ctx.putImageData(this.paintImg, 0, 0, x0, y0, Math.min(tx * tileW, bw) - x0, h);
        }
      }
    }

    this.drawAirOverlay(air);
  }

  private drawAirOverlay(air: AirFrame) {
    const total = air.lineCount + air.discCount + air.curveCount;
    if (total === 0) {
      this.prevAirDirty = null;
      return;
    }

    const { ctx, bw, bh, ratio } = this;
    const boxes: [number, number, number, number][] | null =
      air.lineCount === 0 && total <= 16 ? [] : null;
    const addBox = (minX: number, minY: number, maxX: number, maxY: number) => {
      if (!boxes) return;
      const x0 = Math.max(0, Math.floor(minX * ratio) - 2);
      const y0 = Math.max(0, Math.floor(minY * ratio) - 2);
      const x1 = Math.min(bw - 1, Math.ceil(maxX * ratio) + 2);
      const y1 = Math.min(bh - 1, Math.ceil(maxY * ratio) + 2);
      if (x1 >= x0 && y1 >= y0) boxes.push([x0, y0, x1, y1]);
    };

    const rgb = (rgba: number) => `rgb(${rgba & 255},${(rgba >>> 8) & 255},${(rgba >>> 16) & 255})`;

    for (let i = 0; i < air.lineCount; i++) {
      const o = i * AIR_STRIDE;
      const rgba = air.linesU32[o + 5];
      ctx.strokeStyle = rgb(rgba);
      ctx.globalAlpha = (rgba >>> 24) / 255;
      ctx.lineWidth = air.lines[o + 4] * 2;
      ctx.beginPath();
      ctx.moveTo(air.lines[o], air.lines[o + 1]);
      ctx.lineTo(air.lines[o + 2], air.lines[o + 3]);
      ctx.stroke();
    }

    for (let i = 0; i < air.discCount; i++) {
      const o = i * AIR_STRIDE;
      const cx = air.discs[o];
      const cy = air.discs[o + 1];
      const innerR = air.discs[o + 2];
      const outerR = air.discs[o + 3];
      const rgba = air.discsU32[o + 4];
      ctx.globalAlpha = (rgba >>> 24) / 255;
      if (innerR < outerR - 1e-4) {
        const r = rgba & 255;
        const g = (rgba >>> 8) & 255;
        const b = (rgba >>> 16) & 255;
        const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
        grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
        grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = rgb(rgba);
      }
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fill();
      addBox(cx - outerR - 1, cy - outerR - 1, cx + outerR + 1, cy + outerR + 1);
    }

    for (let i = 0; i < air.curveCount; i++) {
      const o = i * AIR_STRIDE;
      const x0 = air.curves[o];
      const y0 = air.curves[o + 1];
      const x1 = air.curves[o + 2];
      const y1 = air.curves[o + 3];
      const x2 = air.curves[o + 4];
      const y2 = air.curves[o + 5];
      const halfW = air.curves[o + 6];
      const rgba = air.curvesU32[o + 7];
      ctx.strokeStyle = rgb(rgba);
      ctx.globalAlpha = (rgba >>> 24) / 255;
      ctx.lineWidth = halfW * 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(x1, y1, x2, y2);
      ctx.stroke();
      const pad = halfW + 2;
      addBox(
        Math.min(x0, x1, x2) - pad,
        Math.min(y0, y1, y2) - pad,
        Math.max(x0, x1, x2) + pad,
        Math.max(y0, y1, y2) + pad,
      );
    }

    ctx.globalAlpha = 1;
    this.prevAirDirty = boxes ?? "all";
  }

  dispose() {
    this.prevAirDirty = null;
  }
}

// ============================================================================
// Shared Frame Runner (used by both the Web Worker and main-thread fallback)
// ============================================================================

export interface RunnerCallbacks {
  onReady: (backend: DrawerBackend) => void;
  onFallback: () => void;
  /** A still picture is done. Says which request it was for, as another may have been made since. */
  onFinished: (request: number) => void;
}

/** Owns one painting's `LookEngine`, lazy `CanvasDrawer`, and animated / reduced-motion loops. */
export class PaintingRunner {
  readonly engine: LookEngine;
  private canvas: RenderCanvas | null;
  private forceCpu: boolean;
  private readonly callbacks: RunnerCallbacks;
  private drawer: CanvasDrawer | null = null;
  private hasScene = false;
  private wantRunning = false;
  private running = false;
  private still = false;
  private request = 0;
  private lastFrame = 0;
  private rafId = 0;
  private timerId: ReturnType<typeof setTimeout> | 0 = 0;

  constructor(
    canvas: RenderCanvas,
    width: number,
    height: number,
    dpr: number,
    framing: Framing,
    forceCpu: boolean,
    callbacks: RunnerCallbacks,
  ) {
    this.canvas = canvas;
    this.forceCpu = forceCpu;
    this.callbacks = callbacks;
    this.engine = new LookEngine(framing);
    if (width > 0 && height > 0) this.engine.resize(width, height, dpr, framing);
  }

  resize(width: number, height: number, dpr: number, framing: Framing) {
    if (this.engine.resize(width, height, dpr, framing) && this.drawer && width > 0 && height > 0) {
      this.drawer.resize(width, height, this.engine.ratio);
    }
    if (this.wantRunning) {
      if (this.still && this.running) this.stopLoop();
      this.tryStart();
    }
  }

  show(scene: Scene, still: boolean, request: number) {
    this.still = still;
    this.request = request;
    this.hasScene = true;
    this.engine.show(scene);
    if (this.wantRunning) {
      this.stopLoop();
      this.tryStart();
    }
  }

  start(still: boolean) {
    this.still = still;
    this.wantRunning = true;
    this.tryStart();
  }

  stop() {
    this.wantRunning = false;
    this.stopLoop();
  }

  dispose() {
    this.wantRunning = false;
    this.stopLoop();
    this.drawer?.dispose();
    this.drawer = null;
    this.canvas = null;
  }

  private stopLoop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.timerId) {
      clearTimeout(this.timerId);
      this.timerId = 0;
    }
  }

  private ensureDrawer(): CanvasDrawer | null {
    if (this.drawer) return this.drawer;
    if (!this.canvas || !this.engine.width || !this.engine.height) return null;
    try {
      const drawer = createDrawer(
        this.canvas,
        this.engine.width,
        this.engine.height,
        this.engine.ratio,
        this.forceCpu,
        () => {
          this.engine.resetAfterRestore();
          this.tryStart();
        },
      );
      this.drawer = drawer;
      this.callbacks.onReady(drawer.backend);
      return drawer;
    } catch (error) {
      if (error instanceof TaintedCanvasError && !this.forceCpu) {
        this.canvas = null;
        this.forceCpu = true;
        this.stopLoop();
        this.callbacks.onFallback();
      }
      return null;
    }
  }

  private tryStart() {
    if (
      !this.wantRunning ||
      this.running ||
      !this.canvas ||
      !this.hasScene ||
      !this.engine.width ||
      !this.engine.height
    ) {
      return;
    }
    this.running = true;
    this.lastFrame = 0;
    if (this.still) this.scheduleStill();
    else this.scheduleAnimated();
  }

  private flush(drawer: CanvasDrawer, bristleCount = this.engine.bristleCount) {
    drawer.drawFrame(this.engine.bristles, this.engine.bristlesU32, bristleCount, this.engine.air);
  }

  private scheduleAnimated() {
    const tick = (now: number) => {
      this.rafId = 0;
      if (!this.running) return;
      const drawer = this.ensureDrawer();
      if (!drawer) return;

      const elapsed = this.lastFrame ? now - this.lastFrame : 16;
      this.lastFrame = now;
      this.engine.updateEffort(elapsed);
      const step = Math.min(40, elapsed);
      this.engine.step(step * this.engine.effort);
      this.engine.stepAir(step * 0.001);
      this.flush(drawer);

      if (this.engine.finished) {
        this.timerId = setTimeout(() => {
          this.timerId = 0;
          if (this.running) tick(performance.now());
        }, SETTLED_FRAME_MS);
      } else {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private scheduleStill() {
    const stepSlice = () => {
      this.timerId = 0;
      if (!this.running) return;
      const drawer = this.ensureDrawer();
      if (!drawer) return;

      const until = performance.now() + 8;
      for (let steps = 0; performance.now() < until && !this.engine.finished && steps < 32;) {
        this.engine.step(8);
        steps++;
        this.flush(drawer);
      }
      if (this.engine.finished) {
        this.engine.stepAir(0);
        this.flush(drawer, 0);
        this.running = false;
        this.callbacks.onFinished(this.request);
      } else {
        this.timerId = setTimeout(stepSlice, 0);
      }
    };
    this.timerId = setTimeout(stepSlice, 0);
  }
}
