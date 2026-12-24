import { SPAN, type Subject } from "./subject";

/**
 * WebGL2 GPU rendering backend for the living painting.
 *
 * The paint layer runs in two GPU passes per frame with zero per-stroke JS work:
 *   1. MRT fragment shader generates strokes (position, colour with weather/light/glow, reach along
 *      colour boundaries, bristle layout) into four tiny RGBA32F textures (64 strokes per row).
 *   2. A single indexed TRIANGLES draw expands each stroke into 2–7 ragged curved bristles rendered
 *      with a zero-sqrt analytical round-capped parabolic capsule SDF and premultiplied source-over
 *      blending directly onto the persistent canvas buffer.
 *
 * Using MRT + indexed TRIANGLES instead of Transform Feedback + instanced TRIANGLE_STRIP achieves
 * full GPU occupancy and avoids SwiftShader's per-instance dispatch overhead (>15x faster in
 * software rendering while matching or beating hardware GPU throughput).
 *
 * Photo structure-tensor analysis (orientation, grain, detail) is computed on the GPU once per
 * place using a 2x2-downsampled gradient pass plus separable box blur and cached as an RGBA8 map.
 *
 * The air layer (rain, snow, stars, sun/moon, birds) renders in a companion WebGL2 context using
 * single-batch indexed TRIANGLES reading packed RGBA32F instance texels.
 */

export interface GpuViewParams {
  subject: Subject;
  lightCode: number; // 0=day, 1=golden, 2=night
  weatherCode: number; // 0=clear, 1=mist, 2=rain, 3=snow
  zoomX: number;
  zoomY: number;
  left: number;
  top: number;
  sunX: number;
  sunY: number;
}

export interface AirDrawData {
  width: number;
  height: number;
  ratio: number;
  /** Interleaved rain segments: (x0, y0, x1, y1, halfW, alpha, 0, 0) — 8 floats (2 texels) each. */
  lines: Float32Array;
  lineCount: number;
  /** Interleaved discs/gradients: (cx, cy, innerR, outerR, r, g, b, alpha) — 8 floats (2 texels) each. */
  discs: Float32Array;
  discCount: number;
  /** Interleaved quadratic curves (bird wings): (x0,y0, x1,y1, x2,y2, halfW, alpha) — 8 floats (2 texels) each. */
  curves: Float32Array;
  curveCount: number;
}

const STROKE_TEX_WIDTH = 64;
const INITIAL_STROKE_ROWS = 64; // 64 * 64 = 4,096 strokes
const MAX_BRISTLES = 7;
const AIR_TEX_WIDTH = 1024; // Holds up to 512 items * 2 texels per row

// ============================================================================
// Shared GLSL helpers & Subject Analysis Shaders
// ============================================================================

const FULLSCREEN_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const BLIT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUv;
out vec4 fragColor;
void main() {
  fragColor = texture(uTex, vUv);
}
`;

// Pass A: computes full-res structure tensor (across, twist, edges) averaged over each 2x2 block
// into a half-resolution RGBA16F texture.
const TENSOR_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uPhoto;
uniform ivec2 uPhotoSize;
uniform float uScale;
out vec4 fragColor;

float lumAt(ivec2 p) {
  vec3 c = texelFetch(uPhoto, p, 0).rgb;
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
}

vec3 gradTensor(ivec2 p) {
  if (p.x <= 0 || p.x >= uPhotoSize.x - 1 || p.y <= 0 || p.y >= uPhotoSize.y - 1) {
    return vec3(0.0);
  }
  float dx = (lumAt(p + ivec2(1, 0)) - lumAt(p + ivec2(-1, 0))) * uScale;
  float dy = (lumAt(p + ivec2(0, 1)) - lumAt(p + ivec2(0, -1))) * uScale;
  return vec3(dx * dx - dy * dy, 2.0 * dx * dy, sqrt(dx * dx + dy * dy));
}

void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 2;
  vec3 sum =
    gradTensor(base) +
    gradTensor(base + ivec2(1, 0)) +
    gradTensor(base + ivec2(0, 1)) +
    gradTensor(base + ivec2(1, 1));
  fragColor = vec4(sum * 0.25, 0.0);
}
`;

const BLUR_H_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform int uWidth;
uniform int uReach;
out vec4 fragColor;

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  int x0 = max(0, p.x - uReach);
  int x1 = min(uWidth - 1, p.x + uReach);
  for (int x = x0; x <= x1; x++) {
    sum += texelFetch(uSrc, ivec2(x, p.y), 0).rgb;
  }
  fragColor = vec4(sum, 0.0);
}
`;

const BLUR_V_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform int uHeight;
uniform int uReach;
out vec4 fragColor;

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  int y0 = max(0, p.y - uReach);
  int y1 = min(uHeight - 1, p.y + uReach);
  for (int y = y0; y <= y1; y++) {
    sum += texelFetch(uSrc, ivec2(p.x, y), 0).rgb;
  }
  float side = float(2 * uReach + 1);
  vec3 avg = sum / (side * side);
  float a = avg.x;
  float b = avg.y;
  float ang = (a == 0.0 && b == 0.0) ? 1.57079632679 : (atan(b, a) * 0.5 + 1.57079632679);
  float grain = min(1.0, sqrt(a * a + b * b) * 900.0);
  float detailScaled = clamp(avg.z * 13.0, 0.0, 1.0);
  fragColor = vec4(ang * 0.31830988618, grain, detailScaled, 1.0);
}
`;

// ============================================================================
// Paint Pass 1: MRT Stroke Compute Fragment Shader (1 pixel = 1 stroke)
// ============================================================================

const STROKE_GEN_FRAG = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uPhoto;
uniform sampler2D uMaps;
uniform sampler2D uLines;

uniform ivec2 uPhotoSize;
uniform ivec2 uMapSize;
uniform float uScale;
uniform float uPlaceHeight;
uniform float uHorizon;
uniform int uHasWater;
uniform int uHasTower;
uniform vec2 uTower;
uniform ivec2 uTowerPx;

uniform int uLight;   // 0=day, 1=golden, 2=night
uniform int uWeather; // 0=clear, 1=mist, 2=rain, 3=snow
uniform vec2 uZoom;
uniform vec2 uOrigin; // (left, top)
uniform vec2 uSun;

uniform vec2 uSize;   // CSS canvas (width, height)
uniform float uUnit;
uniform float uTime;

uniform int uTotalStrokes;
uniform int uSweepCount;
uniform int uFillCount;
uniform float uFront;
uniform float uCovered;
uniform float uFillMinX;
uniform float uFillMaxX;
uniform uint uFrameSeed;

layout(location = 0) out vec4 outPosDir;     // (x, y, cosA, sinA)
layout(location = 1) out vec4 outColorAlpha; // (r, g, b, baseAlpha)
layout(location = 2) out vec4 outGeom;       // (size, behind, ahead, bow)
layout(location = 3) out vec4 outStyle;      // (bristles, tone, warmth, unused)

const float SPAN_F = 420.0;
const float PI = 3.14159265359;

uint pcgHash(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

float rand(inout uint state) {
  state = state * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return float((word >> 22u) ^ word) * (1.0 / 4294967296.0);
}

float hash2(float x, float y) {
  return fract(sin(x * 127.1 + y * 311.7) * 43758.5453);
}

float noise2(float x, float y) {
  float i = floor(x);
  float j = floor(y);
  float fx = x - i;
  float fy = y - j;
  float u = fx * fx * (3.0 - 2.0 * fx);
  float v = fy * fy * (3.0 - 2.0 * fy);
  return mix(
    mix(hash2(i, j), hash2(i + 1.0, j), u),
    mix(hash2(i, j + 1.0), hash2(i + 1.0, j + 1.0), u),
    v
  );
}

float safeSmooth(float fromV, float toV, float val) {
  float t = clamp((val - fromV) / (toV - fromV), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

vec2 linesAt(float u) {
  int idx = clamp(int(floor(u + 0.5)), 0, 420);
  return texelFetch(uLines, ivec2(idx, 0), 0).rg;
}

vec3 mapAt(float x, float y) {
  int col = clamp(int((uOrigin.x + x / uZoom.x) * uScale * 0.5), 0, uMapSize.x - 1);
  int row = clamp(int((uOrigin.y + y / uZoom.y) * uScale * 0.5), 0, uMapSize.y - 1);
  return texelFetch(uMaps, ivec2(col, row), 0).rgb;
}

float photoLumAt(float x, float y) {
  int col = clamp(int((uOrigin.x + x / uZoom.x) * uScale), 0, uPhotoSize.x - 1);
  int row = clamp(int((uOrigin.y + y / uZoom.y) * uScale), 0, uPhotoSize.y - 1);
  vec3 c = texelFetch(uPhoto, ivec2(col, row), 0).rgb;
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
}

struct LookResult {
  vec3 rgb;
  int ground; // 0=sky, 1=water, 2=land
};

LookResult see(float x, float y) {
  float u = clamp(uOrigin.x + x / uZoom.x, 0.0, SPAN_F - 1.0);
  float v = clamp(uOrigin.y + y / uZoom.y, 0.0, uPlaceHeight - 1.0);
  float depth = v;
  vec2 lines = linesAt(u);
  float skyEnds = lines.r;
  float cloudsEnd = lines.g;

  bool besideTower = false;
  if (uHasTower != 0 && u > uTower.x && u < uTower.y && v < uHorizon - 2.0) {
    besideTower = photoLumAt(x, y) > 0.33;
  }
  bool sky = (v < skyEnds - 1.0) || besideTower;

  if (sky) {
    u = mod(u + uTime * (uWeather == 2 ? 5.5 : 2.6), 2.0 * SPAN_F);
    if (u >= SPAN_F) u = 2.0 * SPAN_F - 1.0 - u;
    float endC = linesAt(u).g;
    if (v > endC - 3.0) v = max(0.0, endC - 3.0 - (v - endC) * 0.15);
  } else {
    u = clamp(u + sin(uTime * 1.3 + v * 0.09 + u * 0.03) * 1.1, 0.0, SPAN_F - 1.0);
  }

  int col = clamp(int(u * uScale), 0, uPhotoSize.x - 1);
  int row = clamp(int(v * uScale), 0, uPhotoSize.y - 1);
  vec3 rgb;
  if (sky && uHasTower != 0 && col >= uTowerPx.x && col <= uTowerPx.y) {
    vec3 cFrom = texelFetch(uPhoto, ivec2(uTowerPx.x - 2, row), 0).rgb * 255.0;
    vec3 cTo = texelFetch(uPhoto, ivec2(uTowerPx.y + 2, row), 0).rgb * 255.0;
    rgb = mix(cFrom, cTo, float(col - uTowerPx.x) / float(uTowerPx.y - uTowerPx.x));
  } else {
    rgb = texelFetch(uPhoto, ivec2(col, row), 0).rgb * 255.0;
  }

  float blue = rgb.b - rgb.r;
  bool water = !sky && (uHasWater != 0) && (
    (depth > uHorizon && blue > 12.0) ||
    (depth < skyEnds + 9.0 && depth > uHorizon - 3.0 && blue > 0.0)
  );
  int ground = sky ? 0 : (water ? 1 : 2);
  if (water) {
    rgb *= 0.9 + 0.24 * noise2(u * 0.06 + uTime * 0.25, depth * 0.35 - uTime * 0.35);
  }

  float h = clamp((cloudsEnd - depth) / (cloudsEnd - uOrigin.y + 1.0), 0.0, 1.0);
  float far = sky ? 1.0 : 1.0 - safeSmooth(skyEnds, skyEnds + (uPlaceHeight - skyEnds) * 0.75, depth);

  // addWeather
  float bright = (rgb.r * 0.3 + rgb.g * 0.59 + rgb.b * 0.11) / 255.0;
  if (uWeather == 2) {
    vec3 tint = vec3(bright * 205.0 + 18.0, bright * 222.0 + 22.0, bright * 240.0 + 30.0);
    rgb = mix(rgb, tint, ground == 0 ? 0.72 : 0.5);
    rgb *= (ground == 0) ? (0.72 + 0.3 * noise2(u * 0.018 + uTime * 0.03, depth * 0.03)) : 0.76;
    rgb = mix(rgb, vec3(120.0, 134.0, 152.0), far * 0.34);
  } else if (uWeather == 3) {
    if (ground == 0) {
      float cloud = noise2(u * 0.02, depth * 0.03 + uTime * 0.02);
      rgb = mix(rgb, vec3(176.0 + 34.0 * cloud, 190.0 + 30.0 * cloud, 212.0 + 24.0 * cloud), 0.84);
    } else if (ground == 1) {
      rgb = mix(rgb, vec3(120.0, 146.0, 178.0), 0.45);
    } else {
      float lies = safeSmooth(0.1, 0.42, bright + 0.32 * noise2(u * 0.09, depth * 0.13) - 0.06);
      rgb = mix(rgb, vec3(226.0, 234.0, 246.0), lies * 0.74);
      rgb = mix(rgb, vec3(168.0, 184.0, 210.0), far * 0.34);
    }
  } else if (uWeather == 1) {
    float bank = noise2(u * 0.012 + uTime * 0.05, depth * 0.03);
    float amount = (ground == 0) ? (0.82 - 0.2 * h) : clamp(0.2 + far * 0.8 + 0.3 * (bank - 0.5), 0.0, 1.0);
    rgb = mix(rgb, vec3(214.0, 221.0, 228.0), amount * 0.92);
  }

  // addLight
  bright = (rgb.r * 0.3 + rgb.g * 0.59 + rgb.b * 0.11) / 255.0;
  float low = 1.0 - h;
  if (uLight == 1) {
    if (ground == 0) {
      vec3 skyTint = vec3(mix(120.0, 255.0, low), mix(132.0, 176.0, low), mix(182.0, 104.0, low));
      rgb = mix(rgb, skyTint, 0.34 + 0.4 * low);
      rgb = mix(rgb, vec3(255.0, 214.0, 168.0), safeSmooth(0.62, 0.95, bright) * 0.35);
    } else {
      float lit = 0.74 + 0.42 * bright;
      rgb = vec3(min(255.0, (rgb.r * 1.16 + 30.0) * lit), (rgb.g * 0.98 + 12.0) * lit, (rgb.b * 0.76 + 8.0) * lit);
      if (ground == 1) rgb = mix(rgb, vec3(255.0, 184.0, 120.0), 0.24);
    }
  } else if (uLight == 2) {
    if (ground == 0) {
      float cloud = safeSmooth(0.45, 0.95, bright);
      rgb = vec3(mix(15.0, 38.0, low) + cloud * 32.0, mix(24.0, 58.0, low) + cloud * 42.0, mix(56.0, 102.0, low) + cloud * 56.0);
    } else {
      float moonlit = pow(max(0.0, bright), 1.25);
      rgb = vec3(
        mix(moonlit * 88.0 + 8.0, rgb.r * 0.34, 0.24),
        mix(moonlit * 118.0 + 17.0, rgb.g * 0.38, 0.24),
        mix(moonlit * 172.0 + 36.0, rgb.b * 0.5, 0.24)
      );
    }
  }

  // addGlow
  if (uLight != 0 && uWeather == 0) {
    bool night = (uLight == 2);
    if (ground == 0) {
      float dist = length(vec2(x - uSun.x, y - uSun.y));
      float spread = min(uSize.x, 900.0) * (night ? 0.07 : 0.16);
      float glow = exp(-dist / spread);
      rgb = mix(rgb, night ? vec3(176.0, 196.0, 232.0) : vec3(255.0, 226.0, 168.0), glow * (night ? 0.55 : 0.85));
    } else if (ground == 1) {
      float below = y - (uHorizon - uOrigin.y) * uZoom.y;
      float spread = (8.0 + below * 0.24) * uUnit;
      float ratioX = (x - uSun.x) / spread;
      float shimmer = safeSmooth(0.38, 0.7, noise2((x * 0.035) / uUnit + uTime * 0.4, (y * 0.22) / uUnit - uTime * 0.9));
      float path = exp(-(ratioX * ratioX)) * shimmer;
      rgb = mix(rgb, night ? vec3(214.0, 226.0, 246.0) : vec3(255.0, 236.0, 186.0), path * (night ? 0.8 : 0.9));
    }
  }

  LookResult res;
  res.rgb = rgb;
  res.ground = ground;
  return res;
}

float reachDir(float x, float y, float dx, float dy, float limit, LookResult origin) {
  float clear = 0.0;
  for (int part = 1; part <= 4; part++) {
    float frac = float(part) * 0.25;
    LookResult lk = see(x + dx * frac, y + dy * frac);
    vec3 diff = abs(lk.rgb - origin.rgb);
    float change = diff.r + diff.g + diff.b;
    if (lk.ground != origin.ground || change > limit) break;
    clear = frac;
  }
  return clear;
}

void emitInactive() {
  outPosDir = vec4(0.0);
  outColorAlpha = vec4(0.0);
  outGeom = vec4(0.0);
  outStyle = vec4(0.0);
}

void main() {
  ivec2 coord = ivec2(gl_FragCoord.xy);
  int id = coord.y * 64 + coord.x;
  if (id >= uTotalStrokes) {
    emitInactive();
    return;
  }

  uint rng = pcgHash(uFrameSeed ^ (uint(id) * 2654435761u));
  float x = 0.0;
  float y = 0.0;
  float broad = 1.0;

  if (id < uSweepCount) {
    float rx = rand(rng);
    x = uFront - pow(rx, 1.6) * uSize.x * 0.3;
    if (x < -10.0 || x > uSize.x + 10.0) {
      emitInactive();
      return;
    }
    broad = mix(1.25, 2.7, clamp(1.0 - (uFront - x) / (uSize.x * 0.24), 0.0, 1.0));
    x = clamp(x, 0.0, uSize.x);
    y = rand(rng) * uSize.y;
  } else if (id < uSweepCount + uFillCount) {
    x = mix(uFillMinX, uFillMaxX, rand(rng));
    y = rand(rng) * uSize.y;
    broad = 1.0;
  } else {
    bool found = false;
    for (int attempt = 0; attempt < 3; attempt++) {
      float sx = rand(rng) * uSize.x;
      float sy = rand(rng) * uSize.y;
      if (sx < uCovered && mapAt(sx, sy).b >= 0.028 * 13.0) {
        x = sx;
        y = sy;
        broad = 0.62;
        found = true;
        break;
      }
    }
    if (!found) {
      emitInactive();
      return;
    }
  }

  vec3 maps = mapAt(x, y);
  LookResult origin = see(x, y);
  float calm = 1.0 - maps.b;
  float u = uOrigin.x + x / uZoom.x;
  float loose = noise2(u * 0.03, (uOrigin.y + y / uZoom.y) * 0.03) - 0.5;

  float sz;
  float len;
  float angle;
  float limit;
  if (origin.ground == 0) {
    sz = mix(5.0, 15.0, calm);
    len = mix(15.0, 46.0, calm);
    angle = -0.1 + loose * 0.9;
    limit = 101.0;
  } else if (origin.ground == 1) {
    sz = mix(2.6, 6.0, calm);
    len = mix(12.0, 34.0, calm);
    angle = loose * 0.12;
    limit = 75.0;
  } else {
    sz = mix(2.3, 8.5, calm);
    len = mix(7.0, 24.0, calm);
    float freeA = loose * 1.6 + (rand(rng) < 0.5 ? 0.0 : 0.5);
    float mapAngle = maps.r * PI;
    float along = atan(sin(mapAngle) * uZoom.y, cos(mapAngle) * uZoom.x);
    angle = mix(freeA, along, maps.g) + sin(uTime * 1.1 + u * 0.05) * 0.14;
    limit = 75.0;
  }
  if (broad > 1.5) limit = 264.0;
  sz *= uUnit * broad;
  len *= uUnit * sqrt(broad);
  angle += (rand(rng) - 0.5) * (origin.ground == 0 ? 0.35 : 0.22);

  float cosA = cos(angle);
  float sinA = sin(angle);
  float halfLen = len * 0.5;
  float ahead = halfLen * reachDir(x, y, cosA * halfLen, sinA * halfLen, limit, origin);
  float behind = halfLen * reachDir(x, y, -cosA * halfLen, -sinA * halfLen, limit, origin);
  if (ahead + behind < len * 0.3) sz *= 0.62;

  float tone = (rand(rng) - 0.5) * (origin.ground == 0 ? 11.0 : 18.0);
  float warmth = (rand(rng) - 0.5) * 7.0;
  float bristles = clamp(floor(sz / 1.7 + 0.5), 2.0, 7.0);
  float bow = (rand(rng) - 0.5) * len * 0.12;
  float baseAlpha = (origin.ground == 0) ? 0.5 : 0.66;

  outPosDir = vec4(x, y, cosA, sinA);
  outColorAlpha = vec4(origin.rgb, baseAlpha);
  outGeom = vec4(sz, behind, ahead, bow);
  outStyle = vec4(bristles, tone, warmth, 0.0);
}
`;

// ============================================================================
// Paint Pass 2: Single-Batch Indexed TRIANGLES Bristle Renderer
// ============================================================================

const BRISTLE_VERT = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uStroke0; // (x, y, cosA, sinA)
uniform sampler2D uStroke1; // (r, g, b, baseAlpha)
uniform sampler2D uStroke2; // (size, behind, ahead, bow)
uniform sampler2D uStroke3; // (bristles, tone, warmth, unused)

uniform vec2 uSize;
uniform float uRatio;
uniform uint uFrameSeed;

out vec2 vLocal;
flat out vec4 vCurve; // (fromX, toX, 2.0 * bow, invSpan)
flat out vec2 vRamp;  // (rOuterSq, invRampSq)
flat out vec4 vColor; // (r, g, b, alpha) in 0..1

uint pcgHash(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

float rand(inout uint state) {
  state = state * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return float((word >> 22u) ^ word) * (1.0 / 4294967296.0);
}

void main() {
  int quadId = gl_VertexID >> 2;
  int corner = gl_VertexID & 3;
  int strokeId = quadId / 7;
  int bristle = quadId - strokeId * 7;
  ivec2 sc = ivec2(strokeId & 63, strokeId >> 6);

  vec4 aStyle = texelFetch(uStroke3, sc, 0);
  float bristles = aStyle.x;
  if (bristles < 1.0 || float(bristle) >= bristles) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    vLocal = vec2(0.0);
    vCurve = vec4(0.0);
    vRamp = vec2(0.0);
    vColor = vec4(0.0);
    return;
  }

  vec4 aPosDir = texelFetch(uStroke0, sc, 0);
  vec4 aColorAlpha = texelFetch(uStroke1, sc, 0);
  vec4 aGeom = texelFetch(uStroke2, sc, 0);

  uint rng = pcgHash(uFrameSeed ^ (uint(quadId) * 2246822519u + 3266489917u));
  float sz = aGeom.x;
  float behind = aGeom.y;
  float ahead = aGeom.z;
  float bow = aGeom.w;
  float tone = aStyle.y;
  float warmth = aStyle.z;

  float offset = ((float(bristle) + 0.5) / bristles - 0.5) * sz;
  float shade = tone + (rand(rng) - 0.5) * 15.0;
  float fromX = -behind * (0.82 + rand(rng) * 0.3) - 1.0;
  float toX = ahead * (0.82 + rand(rng) * 0.3) + 1.0;
  float alpha = aColorAlpha.a + rand(rng) * 0.32;
  float lineWidth = (sz / bristles) * 1.35 * (0.65 + rand(rng) * 0.6);

  float halfW = lineWidth * 0.5;
  float edge = 0.5 / uRatio;
  if (halfW < edge) {
    alpha *= halfW / edge;
    halfW = edge;
  }

  float rOuter = halfW + edge;
  float rInner = max(0.0, halfW - edge);
  float rOuterSq = rOuter * rOuter;
  float invRampSq = 1.0 / max(1e-5, rOuterSq - rInner * rInner);

  vec3 rgb = clamp(floor(aColorAlpha.rgb + vec3(shade + warmth, shade, shade - warmth)) / 255.0, 0.0, 1.0);

  float pad = rOuter + 0.5 / uRatio;
  float minX = fromX - pad;
  float maxX = toX + pad;
  float minY = min(0.0, 0.5 * bow) - pad;
  float maxY = max(0.0, 0.5 * bow) + pad;

  float lx = ((corner & 1) == 0) ? minX : maxX;
  float ly = ((corner & 2) == 0) ? minY : maxY;

  float cosA = aPosDir.z;
  float sinA = aPosDir.w;
  vec2 start = vec2(aPosDir.x - sinA * offset, aPosDir.y + cosA * offset);
  vec2 screen = start + vec2(cosA * lx - sinA * ly, sinA * lx + cosA * ly);

  gl_Position = vec4((screen.x / uSize.x) * 2.0 - 1.0, 1.0 - (screen.y / uSize.y) * 2.0, 0.0, 1.0);
  vLocal = vec2(lx, ly);
  vCurve = vec4(fromX, toX, 2.0 * bow, 1.0 / (toX - fromX));
  vRamp = vec2(rOuterSq, invRampSq);
  vColor = vec4(rgb, clamp(alpha, 0.0, 1.0));
}
`;

// Zero-sqrt, zero-division analytical round-capped parabolic bristle SDF (~8 ALU ops per pixel).
const BRISTLE_FRAG = `#version 300 es
precision highp float;

in vec2 vLocal;
flat in vec4 vCurve; // (fromX, toX, 2.0 * bow, invSpan)
flat in vec2 vRamp;  // (rOuterSq, invRampSq)
flat in vec4 vColor; // (r, g, b, alpha)

out vec4 fragColor;

void main() {
  float cx = clamp(vLocal.x, vCurve.x, vCurve.y);
  float u = (cx - vCurve.x) * vCurve.w;
  float cy = u * (1.0 - u) * vCurve.z;
  vec2 d = vLocal - vec2(cx, cy);
  float cov = clamp((vRamp.x - dot(d, d)) * vRamp.y, 0.0, 1.0);
  if (cov <= 0.0) discard;
  float a = vColor.a * cov;
  fragColor = vec4(vColor.rgb * a, a);
}
`;

// ============================================================================
// Air Layer Shaders (Single-Batch Indexed TRIANGLES reading RGBA32F data tex)
// ============================================================================

const AIR_LINE_VERT = `#version 300 es
precision highp float;

uniform sampler2D uData;
uniform int uBaseTexel;
uniform vec2 uSize;
uniform float uRatio;

out vec2 vPos;
flat out vec4 vPts;
flat out vec2 vRamp;
flat out float vAlpha;

void main() {
  int id = gl_VertexID >> 2;
  int corner = gl_VertexID & 3;
  int base = uBaseTexel + id * 2;
  vec4 aPts = texelFetch(uData, ivec2(base, 0), 0);
  vec4 meta = texelFetch(uData, ivec2(base + 1, 0), 0);

  float halfW = meta.x;
  float alpha = meta.y;
  float edge = 0.5 / uRatio;
  if (halfW < edge) {
    alpha *= halfW / edge;
    halfW = edge;
  }
  float rOuter = halfW + edge;
  float rInner = max(0.0, halfW - edge);
  float rOuterSq = rOuter * rOuter;
  float invRampSq = 1.0 / max(1e-5, rOuterSq - rInner * rInner);

  vec2 p0 = aPts.xy;
  vec2 p1 = aPts.zw;
  vec2 d = p1 - p0;
  float len = max(1e-4, length(d));
  vec2 dir = d / len;
  vec2 perp = vec2(-dir.y, dir.x);
  float pad = rOuter + 0.5 / uRatio;

  float along = ((corner & 1) == 0) ? -pad : (len + pad);
  float side = ((corner & 2) == 0) ? -pad : pad;
  vec2 screen = p0 + dir * along + perp * side;

  gl_Position = vec4((screen.x / uSize.x) * 2.0 - 1.0, 1.0 - (screen.y / uSize.y) * 2.0, 0.0, 1.0);
  vPos = screen;
  vPts = aPts;
  vRamp = vec2(rOuterSq, invRampSq);
  vAlpha = clamp(alpha, 0.0, 1.0);
}
`;

const AIR_LINE_FRAG = `#version 300 es
precision highp float;

in vec2 vPos;
flat in vec4 vPts;
flat in vec2 vRamp;
flat in float vAlpha;

out vec4 fragColor;

void main() {
  vec2 pa = vPos - vPts.xy;
  vec2 ba = vPts.zw - vPts.xy;
  float h = clamp(dot(pa, ba) / max(1e-6, dot(ba, ba)), 0.0, 1.0);
  vec2 d = pa - ba * h;
  float cov = clamp((vRamp.x - dot(d, d)) * vRamp.y, 0.0, 1.0);
  if (cov <= 0.0) discard;
  float a = vAlpha * cov;
  vec3 rainColor = vec3(214.0 / 255.0, 226.0 / 255.0, 240.0 / 255.0);
  fragColor = vec4(rainColor * a, a);
}
`;

const AIR_DISC_VERT = `#version 300 es
precision highp float;

uniform sampler2D uData;
uniform int uBaseTexel;
uniform vec2 uSize;
uniform float uRatio;

out vec2 vOffset;
flat out vec2 vRadii;
flat out vec4 vColor;

void main() {
  int id = gl_VertexID >> 2;
  int corner = gl_VertexID & 3;
  int base = uBaseTexel + id * 2;
  vec4 geom = texelFetch(uData, ivec2(base, 0), 0);
  vec4 color = texelFetch(uData, ivec2(base + 1, 0), 0);

  float outerR = geom.w;
  float pad = outerR + 1.25 / uRatio;
  vec2 off = vec2(((corner & 1) == 0) ? -pad : pad, ((corner & 2) == 0) ? -pad : pad);
  vec2 screen = geom.xy + off;
  gl_Position = vec4((screen.x / uSize.x) * 2.0 - 1.0, 1.0 - (screen.y / uSize.y) * 2.0, 0.0, 1.0);
  vOffset = off;
  vRadii = geom.zw;
  vColor = color;
}
`;

const AIR_DISC_FRAG = `#version 300 es
precision highp float;

uniform float uRatio;

in vec2 vOffset;
flat in vec2 vRadii;
flat in vec4 vColor;

out vec4 fragColor;

void main() {
  float dist = length(vOffset);
  float cov;
  if (vRadii.x < vRadii.y - 1e-4) {
    cov = clamp((vRadii.y - dist) / (vRadii.y - vRadii.x), 0.0, 1.0);
  } else {
    float edge = 0.5 / uRatio;
    cov = clamp((vRadii.y + edge - dist) / (2.0 * edge), 0.0, 1.0);
  }
  if (cov <= 0.0) discard;
  float a = vColor.a * cov;
  fragColor = vec4(vColor.rgb * a, a);
}
`;

const AIR_CURVE_VERT = `#version 300 es
precision highp float;

uniform sampler2D uData;
uniform int uBaseTexel;
uniform vec2 uSize;
uniform float uRatio;

out vec2 vPos;
flat out vec2 vP0;
flat out vec2 vP1;
flat out vec2 vP2;
flat out vec2 vWA;

void main() {
  int id = gl_VertexID >> 2;
  int corner = gl_VertexID & 3;
  int base = uBaseTexel + id * 2;
  vec4 p01 = texelFetch(uData, ivec2(base, 0), 0);
  vec4 p2wa = texelFetch(uData, ivec2(base + 1, 0), 0);

  vec2 p0 = p01.xy;
  vec2 p1 = p01.zw;
  vec2 p2 = p2wa.xy;
  float halfW = p2wa.z;
  float alpha = p2wa.w;
  float minHalf = 0.5 / uRatio;
  if (halfW < minHalf) {
    alpha *= halfW / minHalf;
    halfW = minHalf;
  }

  float pad = halfW + 1.25 / uRatio;
  vec2 lo = min(p0, min(p1, p2)) - vec2(pad);
  vec2 hi = max(p0, max(p1, p2)) + vec2(pad);
  vec2 screen = vec2(((corner & 1) == 0) ? lo.x : hi.x, ((corner & 2) == 0) ? lo.y : hi.y);
  gl_Position = vec4((screen.x / uSize.x) * 2.0 - 1.0, 1.0 - (screen.y / uSize.y) * 2.0, 0.0, 1.0);
  vPos = screen;
  vP0 = p0;
  vP1 = p1;
  vP2 = p2;
  vWA = vec2(halfW, clamp(alpha, 0.0, 1.0));
}
`;

const AIR_CURVE_FRAG = `#version 300 es
precision highp float;

uniform float uRatio;

in vec2 vPos;
flat in vec2 vP0;
flat in vec2 vP1;
flat in vec2 vP2;
flat in vec2 vWA;

out vec4 fragColor;

void main() {
  vec2 chord = vP2 - vP0;
  float t = clamp(dot(vPos - vP0, chord) / max(1e-5, dot(chord, chord)), 0.0, 1.0);
  vec2 a = vP0 - 2.0 * vP1 + vP2;
  vec2 b = 2.0 * (vP1 - vP0);
  for (int iter = 0; iter < 3; iter++) {
    float omt = 1.0 - t;
    vec2 bp = omt * omt * vP0 + 2.0 * omt * t * vP1 + t * t * vP2;
    vec2 bt = b + 2.0 * a * t;
    vec2 diff = bp - vPos;
    float denom = dot(bt, bt) + dot(diff, 2.0 * a);
    if (denom > 1e-4) t = clamp(t - dot(diff, bt) / denom, 0.0, 1.0);
  }
  float omt = 1.0 - t;
  vec2 bp = omt * omt * vP0 + 2.0 * omt * t * vP1 + t * t * vP2;
  float dist = length(vPos - bp);
  float edge = 0.5 / uRatio;
  float cov = clamp((vWA.x + edge - dist) / (2.0 * edge), 0.0, 1.0);
  if (cov <= 0.0) discard;
  float alpha = vWA.y * cov;
  vec3 birdColor = vec3(38.0 / 255.0, 46.0 / 255.0, 62.0 / 255.0);
  fragColor = vec4(birdColor * alpha, alpha);
}
`;

// ============================================================================
// WebGL helpers & capability probe
// ============================================================================

/** Names browsers give to graphics that are really the processor. */
const EMULATED = /swiftshader|llvmpipe|softpipe|software|basic render/i;

let cachedSupport: boolean | null = null;

/**
 * Probes once on a throwaway canvas so we never lock the real canvases into a failed context.
 *
 * Only a real graphics card counts. Emulated on the processor, this engine finishes frames sooner but
 * keeps every core busy, about three times the work of the Canvas 2D one.
 */
export function supportsWebGL2Painting(): boolean {
  if (cachedSupport !== null) return cachedSupport;
  if (!("document" in globalThis)) return false;
  try {
    const probe = document.createElement("canvas");
    probe.width = 2;
    probe.height = 2;
    const gl = probe.getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    if (!gl) {
      cachedSupport = false;
      return false;
    }
    const names = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    const ok = !EMULATED.test(renderer) && gl.getExtension("EXT_color_buffer_float") !== null;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    cachedSupport = ok;
    return ok;
  } catch {
    cachedSupport = false;
    return false;
  }
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Failed to create WebGL shader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "unknown shader error";
    gl.deleteShader(shader);
    throw new Error(`WebGL shader compile error: ${log}`);
  }
  return shader;
}

function linkProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error("Failed to create WebGL program.");
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? "unknown link error";
    gl.deleteProgram(program);
    throw new Error(`WebGL program link error: ${log}`);
  }
  return program;
}

function createTexture2D(
  gl: WebGL2RenderingContext,
  filter: number,
  internalFormat?: number,
  width?: number,
  height?: number,
  format?: number,
  type?: number,
): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error("Failed to create WebGL texture.");
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (
    internalFormat !== undefined &&
    width !== undefined &&
    height !== undefined &&
    format !== undefined &&
    type !== undefined
  ) {
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, null);
  }
  return tex;
}

function buildQuadIndices(quadCount: number): Uint32Array {
  const idx = new Uint32Array(quadCount * 6);
  for (let i = 0; i < quadCount; i++) {
    const v = i * 4;
    const o = i * 6;
    idx[o] = v;
    idx[o + 1] = v + 1;
    idx[o + 2] = v + 2;
    idx[o + 3] = v + 2;
    idx[o + 4] = v + 1;
    idx[o + 5] = v + 3;
  }
  return idx;
}

interface GpuSubject {
  photoTex: WebGLTexture;
  mapsTex: WebGLTexture;
  linesTex: WebGLTexture;
  width: number;
  height: number;
  mapW: number;
  mapH: number;
}

interface StrokeGenUniforms {
  uPhoto: WebGLUniformLocation | null;
  uMaps: WebGLUniformLocation | null;
  uLines: WebGLUniformLocation | null;
  uPhotoSize: WebGLUniformLocation | null;
  uMapSize: WebGLUniformLocation | null;
  uScale: WebGLUniformLocation | null;
  uPlaceHeight: WebGLUniformLocation | null;
  uHorizon: WebGLUniformLocation | null;
  uHasWater: WebGLUniformLocation | null;
  uHasTower: WebGLUniformLocation | null;
  uTower: WebGLUniformLocation | null;
  uTowerPx: WebGLUniformLocation | null;
  uLight: WebGLUniformLocation | null;
  uWeather: WebGLUniformLocation | null;
  uZoom: WebGLUniformLocation | null;
  uOrigin: WebGLUniformLocation | null;
  uSun: WebGLUniformLocation | null;
  uSize: WebGLUniformLocation | null;
  uUnit: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uTotalStrokes: WebGLUniformLocation | null;
  uSweepCount: WebGLUniformLocation | null;
  uFillCount: WebGLUniformLocation | null;
  uFront: WebGLUniformLocation | null;
  uCovered: WebGLUniformLocation | null;
  uFillMinX: WebGLUniformLocation | null;
  uFillMaxX: WebGLUniformLocation | null;
  uFrameSeed: WebGLUniformLocation | null;
}

interface BristleUniforms {
  uStroke0: WebGLUniformLocation | null;
  uStroke1: WebGLUniformLocation | null;
  uStroke2: WebGLUniformLocation | null;
  uStroke3: WebGLUniformLocation | null;
  uSize: WebGLUniformLocation | null;
  uRatio: WebGLUniformLocation | null;
  uFrameSeed: WebGLUniformLocation | null;
}

interface AnalysisUniforms {
  tensorPhoto: WebGLUniformLocation | null;
  tensorPhotoSize: WebGLUniformLocation | null;
  tensorScale: WebGLUniformLocation | null;
  blurHSrc: WebGLUniformLocation | null;
  blurHWidth: WebGLUniformLocation | null;
  blurHReach: WebGLUniformLocation | null;
  blurVSrc: WebGLUniformLocation | null;
  blurVHeight: WebGLUniformLocation | null;
  blurVReach: WebGLUniformLocation | null;
}

// ============================================================================
// Paint + Air WebGL2 Renderer
// ============================================================================

export class WebGLPaintingRenderer {
  private readonly paintCanvas: HTMLCanvasElement;
  private readonly airCanvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly airGl: WebGL2RenderingContext;
  private readonly onRestore: () => void;

  private lostPaint = false;
  private lostAir = false;
  private disposed = false;

  // Paint GL resources
  private blitProg!: WebGLProgram;
  private blitTexLoc: WebGLUniformLocation | null = null;
  private tensorProg!: WebGLProgram;
  private blurHProg!: WebGLProgram;
  private blurVProg!: WebGLProgram;
  private analysisU!: AnalysisUniforms;
  private strokeGenProg!: WebGLProgram;
  private strokeGenU!: StrokeGenUniforms;
  private bristleProg!: WebGLProgram;
  private bristleU!: BristleUniforms;

  private emptyVao!: WebGLVertexArrayObject;
  private bristleVao!: WebGLVertexArrayObject;
  private bristleIbo!: WebGLBuffer;
  private bristleQuadCap = 0;

  private strokeFbo!: WebGLFramebuffer;
  private strokeTex: WebGLTexture[] = [];
  private strokeRows = 0;

  private analysisFbo!: WebGLFramebuffer;
  private scratchTensorTex: WebGLTexture | null = null;
  private scratchBlurHTex: WebGLTexture | null = null;
  private scratchW = 0;
  private scratchH = 0;

  private readonly subjects = new Map<string, GpuSubject>();
  private hasPainted = false;

  // Air GL resources
  private airLineProg!: WebGLProgram;
  private airLineDataLoc: WebGLUniformLocation | null = null;
  private airLineBaseLoc: WebGLUniformLocation | null = null;
  private airLineSizeLoc: WebGLUniformLocation | null = null;
  private airLineRatioLoc: WebGLUniformLocation | null = null;

  private airDiscProg!: WebGLProgram;
  private airDiscDataLoc: WebGLUniformLocation | null = null;
  private airDiscBaseLoc: WebGLUniformLocation | null = null;
  private airDiscSizeLoc: WebGLUniformLocation | null = null;
  private airDiscRatioLoc: WebGLUniformLocation | null = null;

  private airCurveProg!: WebGLProgram;
  private airCurveDataLoc: WebGLUniformLocation | null = null;
  private airCurveBaseLoc: WebGLUniformLocation | null = null;
  private airCurveSizeLoc: WebGLUniformLocation | null = null;
  private airCurveRatioLoc: WebGLUniformLocation | null = null;

  private airVao!: WebGLVertexArrayObject;
  private airIbo!: WebGLBuffer;
  private airDataTex!: WebGLTexture;
  private readonly airUploadBuf = new Float32Array(AIR_TEX_WIDTH * 4);

  private airDirty = true;
  /** Dirty bounding boxes (in backing px) from the last sparse air frame for scissor clearing. */
  private airSparseBoxes: [number, number, number, number][] | null = null;

  private readonly handlePaintLost = (event: Event) => {
    event.preventDefault();
    this.lostPaint = true;
  };
  private readonly handlePaintRestored = () => {
    this.lostPaint = false;
    if (this.disposed) return;
    this.initPaintGl();
    this.hasPainted = false;
    this.onRestore();
  };
  private readonly handleAirLost = (event: Event) => {
    event.preventDefault();
    this.lostAir = true;
  };
  private readonly handleAirRestored = () => {
    this.lostAir = false;
    if (this.disposed) return;
    this.initAirGl();
    this.airDirty = true;
    this.airSparseBoxes = null;
  };

  constructor(paintCanvas: HTMLCanvasElement, airCanvas: HTMLCanvasElement, onRestore: () => void) {
    this.paintCanvas = paintCanvas;
    this.airCanvas = airCanvas;
    this.onRestore = onRestore;

    const attrs: WebGLContextAttributes = {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    };

    const gl = paintCanvas.getContext("webgl2", attrs);
    const airGl = airCanvas.getContext("webgl2", attrs);
    if (!gl || !airGl || gl.isContextLost() || airGl.isContextLost()) {
      if (gl && !paintCanvas.isConnected) gl.getExtension("WEBGL_lose_context")?.loseContext();
      if (airGl && !airCanvas.isConnected) airGl.getExtension("WEBGL_lose_context")?.loseContext();
      throw new Error("WebGL2 context unavailable.");
    }
    this.gl = gl;
    this.airGl = airGl;

    try {
      this.initPaintGl();
      this.initAirGl();
    } catch (error) {
      this.dispose();
      throw error;
    }

    paintCanvas.addEventListener("webglcontextlost", this.handlePaintLost);
    paintCanvas.addEventListener("webglcontextrestored", this.handlePaintRestored);
    airCanvas.addEventListener("webglcontextlost", this.handleAirLost);
    airCanvas.addEventListener("webglcontextrestored", this.handleAirRestored);
  }

  private initPaintGl() {
    const gl = this.gl;
    if (!gl.getExtension("EXT_color_buffer_float")) {
      throw new Error("EXT_color_buffer_float unavailable.");
    }

    this.subjects.clear();
    this.scratchTensorTex = null;
    this.scratchBlurHTex = null;
    this.scratchW = 0;
    this.scratchH = 0;

    this.blitProg = linkProgram(gl, FULLSCREEN_VERT, BLIT_FRAG);
    this.blitTexLoc = gl.getUniformLocation(this.blitProg, "uTex");
    this.tensorProg = linkProgram(gl, FULLSCREEN_VERT, TENSOR_FRAG);
    this.blurHProg = linkProgram(gl, FULLSCREEN_VERT, BLUR_H_FRAG);
    this.blurVProg = linkProgram(gl, FULLSCREEN_VERT, BLUR_V_FRAG);

    this.analysisU = {
      tensorPhoto: gl.getUniformLocation(this.tensorProg, "uPhoto"),
      tensorPhotoSize: gl.getUniformLocation(this.tensorProg, "uPhotoSize"),
      tensorScale: gl.getUniformLocation(this.tensorProg, "uScale"),
      blurHSrc: gl.getUniformLocation(this.blurHProg, "uSrc"),
      blurHWidth: gl.getUniformLocation(this.blurHProg, "uWidth"),
      blurHReach: gl.getUniformLocation(this.blurHProg, "uReach"),
      blurVSrc: gl.getUniformLocation(this.blurVProg, "uSrc"),
      blurVHeight: gl.getUniformLocation(this.blurVProg, "uHeight"),
      blurVReach: gl.getUniformLocation(this.blurVProg, "uReach"),
    };

    this.strokeGenProg = linkProgram(gl, FULLSCREEN_VERT, STROKE_GEN_FRAG);
    this.strokeGenU = {
      uPhoto: gl.getUniformLocation(this.strokeGenProg, "uPhoto"),
      uMaps: gl.getUniformLocation(this.strokeGenProg, "uMaps"),
      uLines: gl.getUniformLocation(this.strokeGenProg, "uLines"),
      uPhotoSize: gl.getUniformLocation(this.strokeGenProg, "uPhotoSize"),
      uMapSize: gl.getUniformLocation(this.strokeGenProg, "uMapSize"),
      uScale: gl.getUniformLocation(this.strokeGenProg, "uScale"),
      uPlaceHeight: gl.getUniformLocation(this.strokeGenProg, "uPlaceHeight"),
      uHorizon: gl.getUniformLocation(this.strokeGenProg, "uHorizon"),
      uHasWater: gl.getUniformLocation(this.strokeGenProg, "uHasWater"),
      uHasTower: gl.getUniformLocation(this.strokeGenProg, "uHasTower"),
      uTower: gl.getUniformLocation(this.strokeGenProg, "uTower"),
      uTowerPx: gl.getUniformLocation(this.strokeGenProg, "uTowerPx"),
      uLight: gl.getUniformLocation(this.strokeGenProg, "uLight"),
      uWeather: gl.getUniformLocation(this.strokeGenProg, "uWeather"),
      uZoom: gl.getUniformLocation(this.strokeGenProg, "uZoom"),
      uOrigin: gl.getUniformLocation(this.strokeGenProg, "uOrigin"),
      uSun: gl.getUniformLocation(this.strokeGenProg, "uSun"),
      uSize: gl.getUniformLocation(this.strokeGenProg, "uSize"),
      uUnit: gl.getUniformLocation(this.strokeGenProg, "uUnit"),
      uTime: gl.getUniformLocation(this.strokeGenProg, "uTime"),
      uTotalStrokes: gl.getUniformLocation(this.strokeGenProg, "uTotalStrokes"),
      uSweepCount: gl.getUniformLocation(this.strokeGenProg, "uSweepCount"),
      uFillCount: gl.getUniformLocation(this.strokeGenProg, "uFillCount"),
      uFront: gl.getUniformLocation(this.strokeGenProg, "uFront"),
      uCovered: gl.getUniformLocation(this.strokeGenProg, "uCovered"),
      uFillMinX: gl.getUniformLocation(this.strokeGenProg, "uFillMinX"),
      uFillMaxX: gl.getUniformLocation(this.strokeGenProg, "uFillMaxX"),
      uFrameSeed: gl.getUniformLocation(this.strokeGenProg, "uFrameSeed"),
    };

    gl.useProgram(this.strokeGenProg);
    gl.uniform1i(this.strokeGenU.uPhoto, 0);
    gl.uniform1i(this.strokeGenU.uMaps, 1);
    gl.uniform1i(this.strokeGenU.uLines, 2);

    this.bristleProg = linkProgram(gl, BRISTLE_VERT, BRISTLE_FRAG);
    this.bristleU = {
      uStroke0: gl.getUniformLocation(this.bristleProg, "uStroke0"),
      uStroke1: gl.getUniformLocation(this.bristleProg, "uStroke1"),
      uStroke2: gl.getUniformLocation(this.bristleProg, "uStroke2"),
      uStroke3: gl.getUniformLocation(this.bristleProg, "uStroke3"),
      uSize: gl.getUniformLocation(this.bristleProg, "uSize"),
      uRatio: gl.getUniformLocation(this.bristleProg, "uRatio"),
      uFrameSeed: gl.getUniformLocation(this.bristleProg, "uFrameSeed"),
    };
    gl.useProgram(this.bristleProg);
    gl.uniform1i(this.bristleU.uStroke0, 0);
    gl.uniform1i(this.bristleU.uStroke1, 1);
    gl.uniform1i(this.bristleU.uStroke2, 2);
    gl.uniform1i(this.bristleU.uStroke3, 3);

    const emptyVao = gl.createVertexArray();
    const bristleVao = gl.createVertexArray();
    const bristleIbo = gl.createBuffer();
    const strokeFbo = gl.createFramebuffer();
    const analysisFbo = gl.createFramebuffer();
    if (!emptyVao || !bristleVao || !bristleIbo || !strokeFbo || !analysisFbo) {
      throw new Error("Failed to allocate WebGL2 paint objects.");
    }
    this.emptyVao = emptyVao;
    this.bristleVao = bristleVao;
    this.bristleIbo = bristleIbo;
    this.strokeFbo = strokeFbo;
    this.analysisFbo = analysisFbo;
    this.strokeTex = [];
    this.strokeRows = 0;
    this.bristleQuadCap = 0;

    this.ensureStrokeCapacity(INITIAL_STROKE_ROWS * STROKE_TEX_WIDTH);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 0);
  }

  private ensureStrokeCapacity(strokeCount: number) {
    const gl = this.gl;
    const neededRows = Math.max(INITIAL_STROKE_ROWS, Math.ceil(strokeCount / STROKE_TEX_WIDTH));
    if (neededRows > this.strokeRows) {
      for (const tex of this.strokeTex) gl.deleteTexture(tex);
      this.strokeTex = [];
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.strokeFbo);
      const attachments = [
        gl.COLOR_ATTACHMENT0,
        gl.COLOR_ATTACHMENT1,
        gl.COLOR_ATTACHMENT2,
        gl.COLOR_ATTACHMENT3,
      ];
      for (let i = 0; i < 4; i++) {
        const tex = createTexture2D(
          gl,
          gl.NEAREST,
          gl.RGBA32F,
          STROKE_TEX_WIDTH,
          neededRows,
          gl.RGBA,
          gl.FLOAT,
        );
        gl.framebufferTexture2D(gl.FRAMEBUFFER, attachments[i], gl.TEXTURE_2D, tex, 0);
        this.strokeTex.push(tex);
      }
      gl.drawBuffers(attachments);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.strokeRows = neededRows;
    }

    const neededQuads = strokeCount * MAX_BRISTLES;
    if (neededQuads > this.bristleQuadCap) {
      this.bristleQuadCap = Math.max(neededQuads, this.bristleRowsCap() * MAX_BRISTLES);
      gl.bindVertexArray(this.bristleVao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bristleIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, buildQuadIndices(this.bristleQuadCap), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
    }
  }

  private bristleRowsCap() {
    return this.strokeRows * STROKE_TEX_WIDTH;
  }

  private initAirGl() {
    const gl = this.airGl;

    this.airLineProg = linkProgram(gl, AIR_LINE_VERT, AIR_LINE_FRAG);
    this.airLineDataLoc = gl.getUniformLocation(this.airLineProg, "uData");
    this.airLineBaseLoc = gl.getUniformLocation(this.airLineProg, "uBaseTexel");
    this.airLineSizeLoc = gl.getUniformLocation(this.airLineProg, "uSize");
    this.airLineRatioLoc = gl.getUniformLocation(this.airLineProg, "uRatio");

    this.airDiscProg = linkProgram(gl, AIR_DISC_VERT, AIR_DISC_FRAG);
    this.airDiscDataLoc = gl.getUniformLocation(this.airDiscProg, "uData");
    this.airDiscBaseLoc = gl.getUniformLocation(this.airDiscProg, "uBaseTexel");
    this.airDiscSizeLoc = gl.getUniformLocation(this.airDiscProg, "uSize");
    this.airDiscRatioLoc = gl.getUniformLocation(this.airDiscProg, "uRatio");

    this.airCurveProg = linkProgram(gl, AIR_CURVE_VERT, AIR_CURVE_FRAG);
    this.airCurveDataLoc = gl.getUniformLocation(this.airCurveProg, "uData");
    this.airCurveBaseLoc = gl.getUniformLocation(this.airCurveProg, "uBaseTexel");
    this.airCurveSizeLoc = gl.getUniformLocation(this.airCurveProg, "uSize");
    this.airCurveRatioLoc = gl.getUniformLocation(this.airCurveProg, "uRatio");

    const vao = gl.createVertexArray();
    const ibo = gl.createBuffer();
    if (!vao || !ibo) throw new Error("Failed to allocate WebGL2 air objects.");
    this.airVao = vao;
    this.airIbo = ibo;

    gl.bindVertexArray(this.airVao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.airIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, buildQuadIndices(512), gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    this.airDataTex = createTexture2D(
      gl,
      gl.NEAREST,
      gl.RGBA32F,
      AIR_TEX_WIDTH,
      1,
      gl.RGBA,
      gl.FLOAT,
    );

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  }

  /** Resizes both canvases, stretching the existing painted buffer over until fresh strokes heal it. */
  resize(backingWidth: number, backingHeight: number) {
    if (this.disposed) return;
    const w = Math.max(1, backingWidth);
    const h = Math.max(1, backingHeight);

    if (!this.lostPaint) {
      const gl = this.gl;
      let oldTex: WebGLTexture | null = null;
      if (this.hasPainted && this.paintCanvas.width > 0 && this.paintCanvas.height > 0) {
        oldTex = createTexture2D(gl, gl.LINEAR);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.copyTexImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          0,
          0,
          this.paintCanvas.width,
          this.paintCanvas.height,
          0,
        );
      }

      this.paintCanvas.width = w;
      this.paintCanvas.height = h;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);

      if (oldTex) {
        gl.disable(gl.BLEND);
        gl.useProgram(this.blitProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, oldTex);
        gl.uniform1i(this.blitTexLoc, 0);
        gl.bindVertexArray(this.emptyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
        gl.deleteTexture(oldTex);
      } else {
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    } else {
      this.paintCanvas.width = w;
      this.paintCanvas.height = h;
    }

    this.airCanvas.width = w;
    this.airCanvas.height = h;
    if (!this.lostAir) {
      this.airGl.disable(this.airGl.SCISSOR_TEST);
      this.airGl.viewport(0, 0, w, h);
      this.airGl.clear(this.airGl.COLOR_BUFFER_BIT);
      this.airDirty = false;
      this.airSparseBoxes = null;
    }
  }

  /** Ensures a place's photo, skyline, and structure-tensor maps are uploaded on the GPU. */
  prepareSubject(subject: Subject): void {
    if (this.disposed || this.lostPaint) return;
    this.ensureGpuSubject(subject);
  }

  private ensureGpuSubject(subject: Subject): GpuSubject {
    const cached = this.subjects.get(subject.place.id);
    if (cached) return cached;

    const gl = this.gl;
    const { width, height, scale } = subject;
    const mapW = Math.max(1, width >> 1);
    const mapH = Math.max(1, height >> 1);

    const photoTex = createTexture2D(gl, gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, subject.image);

    const linesData = new Float32Array((SPAN + 1) * 2);
    for (let i = 0; i <= SPAN; i++) {
      linesData[i * 2] = subject.skyline[i];
      linesData[i * 2 + 1] = subject.cloudline[i];
    }
    const linesTex = createTexture2D(gl, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, SPAN + 1, 1, 0, gl.RG, gl.FLOAT, linesData);

    if (this.scratchW !== mapW || this.scratchH !== mapH) {
      if (this.scratchTensorTex) gl.deleteTexture(this.scratchTensorTex);
      if (this.scratchBlurHTex) gl.deleteTexture(this.scratchBlurHTex);
      this.scratchTensorTex = createTexture2D(
        gl,
        gl.NEAREST,
        gl.RGBA16F,
        mapW,
        mapH,
        gl.RGBA,
        gl.HALF_FLOAT,
      );
      this.scratchBlurHTex = createTexture2D(
        gl,
        gl.NEAREST,
        gl.RGBA16F,
        mapW,
        mapH,
        gl.RGBA,
        gl.HALF_FLOAT,
      );
      this.scratchW = mapW;
      this.scratchH = mapH;
    }

    const mapsTex = createTexture2D(
      gl,
      gl.NEAREST,
      gl.RGBA8,
      mapW,
      mapH,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
    );

    const reach = Math.max(1, Math.round(2 * scale));
    const au = this.analysisU;

    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.analysisFbo);
    gl.viewport(0, 0, mapW, mapH);
    gl.bindVertexArray(this.emptyVao);
    gl.activeTexture(gl.TEXTURE0);

    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.scratchTensorTex,
      0,
    );
    gl.useProgram(this.tensorProg);
    gl.bindTexture(gl.TEXTURE_2D, photoTex);
    gl.uniform1i(au.tensorPhoto, 0);
    gl.uniform2i(au.tensorPhotoSize, width, height);
    gl.uniform1f(au.tensorScale, scale);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.scratchBlurHTex,
      0,
    );
    gl.useProgram(this.blurHProg);
    gl.bindTexture(gl.TEXTURE_2D, this.scratchTensorTex);
    gl.uniform1i(au.blurHSrc, 0);
    gl.uniform1i(au.blurHWidth, mapW);
    gl.uniform1i(au.blurHReach, reach);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mapsTex, 0);
    gl.useProgram(this.blurVProg);
    gl.bindTexture(gl.TEXTURE_2D, this.scratchBlurHTex);
    gl.uniform1i(au.blurVSrc, 0);
    gl.uniform1i(au.blurVHeight, mapH);
    gl.uniform1i(au.blurVReach, reach);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.paintCanvas.width, this.paintCanvas.height);

    const gpuSubject: GpuSubject = { photoTex, mapsTex, linesTex, width, height, mapW, mapH };
    this.subjects.set(subject.place.id, gpuSubject);
    return gpuSubject;
  }

  /** Renders one frame's batch of strokes (sweep + fill + sharpen) for a single view. */
  paintStrokes(
    view: GpuViewParams,
    time: number,
    unit: number,
    width: number,
    height: number,
    ratio: number,
    front: number,
    covered: number,
    fillMinX: number,
    fillMaxX: number,
    sweepCount: number,
    fillCount: number,
    sharpenCount: number,
    frameSeed: number,
  ) {
    if (this.disposed || this.lostPaint) return;
    const totalStrokes = sweepCount + fillCount + sharpenCount;
    if (totalStrokes <= 0) return;

    const gl = this.gl;
    const gpuSubject = this.ensureGpuSubject(view.subject);
    const { place, scale } = view.subject;

    this.ensureStrokeCapacity(totalStrokes);
    const activeRows = Math.ceil(totalStrokes / STROKE_TEX_WIDTH);

    // Pass 1: MRT Fragment Shader — generate stroke geometry and colour into strokeTex[0..3]
    const u = this.strokeGenU;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.strokeFbo);
    gl.viewport(0, 0, STROKE_TEX_WIDTH, activeRows);
    gl.disable(gl.BLEND);
    gl.useProgram(this.strokeGenProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gpuSubject.photoTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gpuSubject.mapsTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, gpuSubject.linesTex);

    gl.uniform2i(u.uPhotoSize, gpuSubject.width, gpuSubject.height);
    gl.uniform2i(u.uMapSize, gpuSubject.mapW, gpuSubject.mapH);
    gl.uniform1f(u.uScale, scale);
    gl.uniform1f(u.uPlaceHeight, place.height);
    gl.uniform1f(u.uHorizon, place.horizon);
    gl.uniform1i(u.uHasWater, place.water ? 1 : 0);
    if (place.tower) {
      gl.uniform1i(u.uHasTower, 1);
      gl.uniform2f(u.uTower, place.tower[0], place.tower[1]);
      gl.uniform2i(
        u.uTowerPx,
        Math.round(place.tower[0] * scale),
        Math.round(place.tower[1] * scale),
      );
    } else {
      gl.uniform1i(u.uHasTower, 0);
      gl.uniform2f(u.uTower, 0, 0);
      gl.uniform2i(u.uTowerPx, -1, -1);
    }

    gl.uniform1i(u.uLight, view.lightCode);
    gl.uniform1i(u.uWeather, view.weatherCode);
    gl.uniform2f(u.uZoom, view.zoomX, view.zoomY);
    gl.uniform2f(u.uOrigin, view.left, view.top);
    gl.uniform2f(u.uSun, view.sunX, view.sunY);
    gl.uniform2f(u.uSize, width, height);
    gl.uniform1f(u.uUnit, unit);
    gl.uniform1f(u.uTime, time);

    gl.uniform1i(u.uTotalStrokes, totalStrokes);
    gl.uniform1i(u.uSweepCount, sweepCount);
    gl.uniform1i(u.uFillCount, fillCount);
    gl.uniform1f(u.uFront, front);
    gl.uniform1f(u.uCovered, covered);
    gl.uniform1f(u.uFillMinX, fillMinX);
    gl.uniform1f(u.uFillMaxX, fillMaxX);
    gl.uniform1ui(u.uFrameSeed, frameSeed >>> 0);

    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2: Single-batch indexed TRIANGLES draw — expands all bristles in one call
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.paintCanvas.width, this.paintCanvas.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.bristleProg);
    for (let i = 0; i < 4; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.strokeTex[i]);
    }
    gl.uniform2f(this.bristleU.uSize, width, height);
    gl.uniform1f(this.bristleU.uRatio, ratio);
    gl.uniform1ui(this.bristleU.uFrameSeed, (frameSeed ^ 0x9e3779b9) >>> 0);
    gl.bindVertexArray(this.bristleVao);
    gl.drawElements(gl.TRIANGLES, totalStrokes * MAX_BRISTLES * 6, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);

    this.hasPainted = true;
  }

  /** Renders all ephemeral air elements (rain, snow, stars, sun/moon, birds) in batched draws. */
  renderAir(data: AirDrawData) {
    if (this.disposed || this.lostAir) return;
    const totalItems = data.lineCount + data.discCount + data.curveCount;
    const hasAny = totalItems > 0;
    if (!hasAny && !this.airDirty) return;

    const gl = this.airGl;
    const backingH = this.airCanvas.height;

    if (this.airSparseBoxes && this.airSparseBoxes.length > 0) {
      gl.enable(gl.SCISSOR_TEST);
      for (const [sx, sy, sw, sh] of this.airSparseBoxes) {
        gl.scissor(sx, sy, sw, sh);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.disable(gl.SCISSOR_TEST);
    } else if (this.airDirty) {
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    this.airDirty = hasAny;
    if (!hasAny) {
      this.airSparseBoxes = null;
      return;
    }

    const trackSparse = data.lineCount === 0 && totalItems <= 16;
    const boxes: [number, number, number, number][] | null = trackSparse ? [] : null;
    const addBox = (minX: number, minY: number, maxX: number, maxY: number) => {
      if (!boxes) return;
      const x0 = Math.max(0, Math.floor(minX * data.ratio) - 2);
      const x1 = Math.min(this.airCanvas.width, Math.ceil(maxX * data.ratio) + 2);
      const yTop = Math.max(0, Math.floor(minY * data.ratio) - 2);
      const yBot = Math.min(backingH, Math.ceil(maxY * data.ratio) + 2);
      if (x1 > x0 && yBot > yTop) {
        boxes.push([x0, backingH - yBot, x1 - x0, yBot - yTop]);
      }
    };

    // Pack all active air primitives into one single texture upload to avoid write-after-read stalls.
    const lineBase = 0;
    const discBase = data.lineCount * 2;
    const curveBase = (data.lineCount + data.discCount) * 2;
    const totalTexels = Math.min(AIR_TEX_WIDTH, totalItems * 2);

    if (data.lineCount > 0) {
      this.airUploadBuf.set(data.lines.subarray(0, data.lineCount * 8), lineBase * 4);
    }
    if (data.discCount > 0) {
      this.airUploadBuf.set(data.discs.subarray(0, data.discCount * 8), discBase * 4);
      if (boxes) {
        for (let i = 0; i < data.discCount; i++) {
          const o = i * 8;
          const cx = data.discs[o];
          const cy = data.discs[o + 1];
          const r = data.discs[o + 3] + 2;
          addBox(cx - r, cy - r, cx + r, cy + r);
        }
      }
    }
    if (data.curveCount > 0) {
      this.airUploadBuf.set(data.curves.subarray(0, data.curveCount * 8), curveBase * 4);
      if (boxes) {
        for (let i = 0; i < data.curveCount; i++) {
          const o = i * 8;
          const x0 = data.curves[o];
          const y0 = data.curves[o + 1];
          const x1 = data.curves[o + 2];
          const y1 = data.curves[o + 3];
          const x2 = data.curves[o + 4];
          const y2 = data.curves[o + 5];
          const pad = data.curves[o + 6] + 2;
          addBox(
            Math.min(x0, x1, x2) - pad,
            Math.min(y0, y1, y2) - pad,
            Math.max(x0, x1, x2) + pad,
            Math.max(y0, y1, y2) + pad,
          );
        }
      }
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.airDataTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      totalTexels,
      1,
      0,
      gl.RGBA,
      gl.FLOAT,
      this.airUploadBuf.subarray(0, totalTexels * 4),
    );
    gl.bindVertexArray(this.airVao);

    if (data.lineCount > 0) {
      gl.useProgram(this.airLineProg);
      gl.uniform1i(this.airLineDataLoc, 0);
      gl.uniform1i(this.airLineBaseLoc, lineBase);
      gl.uniform2f(this.airLineSizeLoc, data.width, data.height);
      gl.uniform1f(this.airLineRatioLoc, data.ratio);
      gl.drawElements(gl.TRIANGLES, data.lineCount * 6, gl.UNSIGNED_INT, 0);
    }

    if (data.discCount > 0) {
      gl.useProgram(this.airDiscProg);
      gl.uniform1i(this.airDiscDataLoc, 0);
      gl.uniform1i(this.airDiscBaseLoc, discBase);
      gl.uniform2f(this.airDiscSizeLoc, data.width, data.height);
      gl.uniform1f(this.airDiscRatioLoc, data.ratio);
      gl.drawElements(gl.TRIANGLES, data.discCount * 6, gl.UNSIGNED_INT, 0);
    }

    if (data.curveCount > 0) {
      gl.useProgram(this.airCurveProg);
      gl.uniform1i(this.airCurveDataLoc, 0);
      gl.uniform1i(this.airCurveBaseLoc, curveBase);
      gl.uniform2f(this.airCurveSizeLoc, data.width, data.height);
      gl.uniform1f(this.airCurveRatioLoc, data.ratio);
      gl.drawElements(gl.TRIANGLES, data.curveCount * 6, gl.UNSIGNED_INT, 0);
    }

    gl.bindVertexArray(null);
    this.airSparseBoxes = boxes;
  }

  /** Releases all GPU resources and both WebGL contexts so page transitions never leak contexts. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.paintCanvas.removeEventListener("webglcontextlost", this.handlePaintLost);
    this.paintCanvas.removeEventListener("webglcontextrestored", this.handlePaintRestored);
    this.airCanvas.removeEventListener("webglcontextlost", this.handleAirLost);
    this.airCanvas.removeEventListener("webglcontextrestored", this.handleAirRestored);

    if (!this.lostPaint) {
      const gl = this.gl;
      for (const s of this.subjects.values()) {
        gl.deleteTexture(s.photoTex);
        gl.deleteTexture(s.mapsTex);
        gl.deleteTexture(s.linesTex);
      }
      this.subjects.clear();
      for (const tex of this.strokeTex) gl.deleteTexture(tex);
      this.strokeTex = [];
      if (this.scratchTensorTex) gl.deleteTexture(this.scratchTensorTex);
      if (this.scratchBlurHTex) gl.deleteTexture(this.scratchBlurHTex);
      gl.deleteFramebuffer(this.strokeFbo);
      gl.deleteFramebuffer(this.analysisFbo);
      gl.deleteBuffer(this.bristleIbo);
      gl.deleteVertexArray(this.emptyVao);
      gl.deleteVertexArray(this.bristleVao);
      gl.deleteProgram(this.blitProg);
      gl.deleteProgram(this.tensorProg);
      gl.deleteProgram(this.blurHProg);
      gl.deleteProgram(this.blurVProg);
      gl.deleteProgram(this.strokeGenProg);
      gl.deleteProgram(this.bristleProg);
      // Only force-release the context when the canvas has actually left the DOM;
      // React Strict Mode runs effect cleanup while the same canvas remains mounted.
      if (!this.paintCanvas.isConnected) {
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    }

    if (!this.lostAir) {
      const gl = this.airGl;
      gl.deleteTexture(this.airDataTex);
      gl.deleteBuffer(this.airIbo);
      gl.deleteVertexArray(this.airVao);
      gl.deleteProgram(this.airLineProg);
      gl.deleteProgram(this.airDiscProg);
      gl.deleteProgram(this.airCurveProg);
      if (!this.airCanvas.isConnected) {
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    }
  }
}
