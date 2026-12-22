import { GLSL_NOISE, createProgram, maxPointSize } from "./gl.js";
import { probeContext } from "./glContext.js";
import { createLoop } from "./loop.js";

/*
 * The drawing half of HalftoneField, free of any DOM access: it runs in halftone.worker.js on an
 * OffscreenCanvas, or on the page itself in browsers without that.
 *
 * One GL point per grid cell. All the work happens in the vertex shader, once per dot:
 *   1. a domain-warped fbm field (simplex noise warped by more noise) gives slow, smoky
 *      tendrils; it drifts upward over time and parallaxes with scroll;
 *   2. a vignette mask keeps the centre / top-middle calm (content sits there) and lets the
 *      edges and corners get rich;
 *   3. pointer lens + click ripples + rare twinkles are layered on top;
 *   4. the result sets the dot radius (pinprick -> 45% of the cell), colour and alpha.
 * The fragment shader only draws an anti-aliased disc (plus a soft halo / 4-point glint), and
 * since points are only as big as their dot, fragment cost stays tiny even at 4K.
 */

const PARALLAX = 0.25;
const FPS = 40; // while the pointer, a ripple or the scroll parallax is moving
const IDLE_FPS = 20; // the smoke alone drifts a few px/s
const MAX_PIXELS = 3.5e6;
const RIPPLES = 4;
const RIPPLE_LIFE = 2.2; // s
const TIME_OFFSET = 60; // start mid-flow so the very first frame is already developed
const STATIC_TIME = 83.0; // the frame shown with prefers-reduced-motion

const VERTEX = /* glsl */ `
ATTR vec2 a_cell;

uniform vec2 u_view;       // viewport, CSS px
uniform vec2 u_origin;     // grid offset, CSS px
uniform float u_cell;      // grid pitch, CSS px
uniform float u_dpr;
uniform float u_time;      // s
uniform float u_scroll;    // scrollY * parallax, CSS px
uniform vec3 u_pointer;    // eased x, y (CSS px), strength 0-1
uniform vec4 u_ripples[${RIPPLES}]; // x, y, age (s), strength
uniform float u_intensity;
uniform float u_maxPoint;

VARYING vec4 v_color; // straight rgb + alpha
VARYING vec4 v_shape; // x: disc radius (device px), y: sprite size (device px), z: glint, w: halo

const vec3 ROSE  = vec3(0.761, 0.333, 0.533);
const vec3 PETAL = vec3(0.969, 0.561, 0.769);
const vec3 BLUSH = vec3(0.984, 0.812, 0.910);
const vec3 NEON  = vec3(1.000, 0.435, 0.710);
const vec3 SKY   = vec3(0.765, 0.651, 1.000);
const vec3 LILAC = vec3(0.561, 0.478, 0.902);
const vec3 CREAM = vec3(1.000, 0.969, 0.980);

${GLSL_NOISE}

float fbm4(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * snoise(p);
    p = vec3(p.xy * 2.03 + vec2(13.7, -7.3), p.z * 1.4);
    a *= 0.5;
  }
  return s;
}

float fbm2(vec3 p) {
  return 0.65 * snoise(p) + 0.3 * snoise(vec3(p.xy * 2.07 + vec2(4.1, 9.7), p.z * 1.5));
}

// Expanding rings from clicks/taps. Each ring decelerates, widens and fades.
float ripples(vec2 p) {
  float acc = 0.0;
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = u_ripples[i];
    if (r.w > 0.0) {
      float age = r.z;
      float radius = age * (560.0 - 130.0 * age);
      float width = 20.0 + age * 46.0;
      float d = (length(p - r.xy) - radius) / width;
      float fade = 1.0 - smoothstep(0.05, ${RIPPLE_LIFE.toFixed(1)} - 0.2, age);
      acc += exp(-d * d) * fade * r.w;
    }
  }
  return acc;
}

// Each cell re-rolls (per its own period) whether it sparkles this cycle; when it does, a
// short sin^2 envelope makes a brief cream glint. ~0.3% of cells are lit at any moment.
float twinkle(vec2 cell, float t, float rich) {
  float period = 4.0 + 7.0 * hash12(cell + 19.19);
  float x = t / period + hash12(cell);
  float cycle = floor(x);
  float ph = fract(x);
  float pick = hash12(cell + cycle * 7.31 + 3.7);
  float on = step(0.958 - 0.03 * rich, pick);
  float k = clamp(ph / 0.06, 0.0, 1.0);
  float env = sin(3.14159265 * k);
  return on * step(ph, 0.06) * env * env;
}

void main() {
  vec2 p = u_origin + (a_cell + 0.5) * u_cell; // dot centre, CSS px, y down
  float t = u_time;

  // Calm zone: an ellipse centred slightly above the middle, where headings/content live.
  vec2 uv = p / u_view;
  vec2 c = (uv - vec2(0.5, 0.36)) * vec2(2.0, 2.25);
  float rich = smoothstep(0.3, 1.45, length(c));

  // Smoke: fbm sampled through a slowly evolving warp, drifting upward, parallaxed by scroll.
  vec2 q = vec2(p.x, p.y + u_scroll) / 660.0;
  vec3 w = vec3(q * 0.85, t * 0.032);
  vec2 warp = vec2(fbm2(w), fbm2(w + vec3(5.2, 1.3, 7.1)));
  float n = fbm4(vec3(q * 1.55 + warp * 1.35 + vec2(0.0, t * 0.016), t * 0.045 + 3.0));
  n = n * 0.8 + 0.5;
  float field = n + (rich - 0.6) * 0.6;
  float s = smoothstep(0.46, 1.04, field);

  vec2 dp = p - u_pointer.xy;
  float lens = exp(-dot(dp, dp) * (1.0 / (2.0 * 88.0 * 88.0))) * u_pointer.z;
  float rip = ripples(p);
  float tw = twinkle(a_cell, t, rich);

  float grow = s + lens * 0.75 + rip * 0.7;
  float g = clamp(grow, 0.0, 1.0);
  float rFrac = mix(0.05, 0.45, g * g * (1.6 - 0.6 * g)) + max(grow - 1.0, 0.0) * 0.1;
  float r = max(rFrac * u_cell, 0.65);
  r = mix(r, max(r, u_cell * 0.2), tw);

  // Magnifier: dots under the lens are nudged outward a touch.
  p += dp * lens * 0.07;

  // Pinpricks stay faintly visible everywhere (the "dot matrix" texture); big dots top out
  // well below opaque so the field never competes with content.
  float alpha = mix(0.12, 0.42, s) * mix(0.72, 1.0, rich);
  alpha += lens * 0.38 + rip * 0.42;

  // Colour: rose -> petal with dot size; a slow low-frequency field drifts whole regions toward
  // lilac / sky for the holographic shimmer; lens and ripples heat toward blush/cream.
  float h = snoise(vec3(q * 0.36 + vec2(-t * 0.006, t * 0.004), t * 0.018 + 17.0)) * 0.5 + 0.5;
  float holo = smoothstep(0.6, 0.86, h); // distinct cool islands, not a pink-lilac (mauve) blend
  vec3 cool = mix(LILAC, SKY, smoothstep(0.68, 0.92, h));
  // (Low alpha over near-black desaturates fast, so the ramp leans on saturated petal/neon.)
  vec3 col = mix(mix(ROSE, NEON, 0.35), mix(PETAL, NEON, 0.4), smoothstep(0.0, 0.85, s));
  col = mix(col, cool, holo * 0.85);
  col = mix(col, NEON, clamp(lens * 0.45 + rip * 0.5, 0.0, 1.0));
  col = mix(col, BLUSH, clamp(lens * 0.4 + rip * 0.2, 0.0, 1.0));
  col = mix(col, CREAM, tw);
  alpha = mix(alpha, 0.95, tw);

  float rPx = r * u_dpr;
  float halo = clamp(lens * 0.55 + rip * 0.6, 0.0, 0.9);
  float size = 2.0 * rPx * (1.0 + halo * 1.5) + 2.0;
  size = max(size, tw * u_cell * 2.6 * u_dpr);
  size = min(size, u_maxPoint);

  gl_PointSize = size;
  v_shape = vec4(rPx, size, tw, halo);
  v_color = vec4(col, clamp(alpha * u_intensity, 0.0, 1.0));
  vec2 clip = p / u_view * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
VARYING vec4 v_color;
VARYING vec4 v_shape;

void main() {
  vec2 pc = (gl_PointCoord - 0.5) * v_shape.y; // device px from the dot centre
  float d = length(pc);
  float r = v_shape.x;
  float disc = clamp(r + 0.5 - d, 0.0, 1.0); // analytic 1px anti-aliasing
  float halo = v_shape.w * exp(-d * d / (r * r * 2.4 + 1.0)) * 0.5;
  float a = max(disc, halo) * v_color.a;
  vec3 col = v_color.rgb;
  if (v_shape.z > 0.001) {
    // Four-point glint: sqrt|x| + sqrt|y| < 1 is a concave sparkle (the shape of ✦).
    vec2 sq = sqrt(abs(pc) / (v_shape.y * 0.5));
    float star = (1.0 - smoothstep(0.6, 1.0, sq.x + sq.y)) * v_shape.z;
    a = max(a, star);
    col = mix(col, vec3(1.000, 0.969, 0.980), star);
  }
  if (a < 0.004) discard;
  FRAG_COLOR = vec4(col * a, a); // premultiplied
}
`;

const UNIFORMS = [
  "u_view",
  "u_origin",
  "u_cell",
  "u_dpr",
  "u_time",
  "u_scroll",
  "u_pointer",
  "u_ripples",
  "u_intensity",
  "u_maxPoint",
];

/**
 * Draw on `canvas` (an HTMLCanvasElement or OffscreenCanvas). `report` hears, in order:
 * `software` (true/false, once a context was tried), then `ready` (first frame drawn) or
 * `failed` (no WebGL here). Returns the handlers for what happens on the page.
 */
export function createHalftone(canvas, { pitch, intensity, still, report }) {
  const t0 = performance.now();
  const rippleData = new Float32Array(RIPPLES * 4);
  const rippleStart = new Float64Array(RIPPLES).fill(-1);
  let rippleNext = 0;
  let gl = null;
  let webgl2 = false;
  let prog = null;
  let cancelBuild = null;
  let buffer = null;
  let maxPoint = 64;
  let count = 0;
  let gridCols = 0;
  let gridRows = 0;
  let originX = 0;
  let W = 0;
  let H = 0;
  let dpr = 1;
  let ready = false;
  let active = false;
  const pointer = { x: 0, y: 0, active: false };
  let stirred = 0; // time of the last pointer move
  let px = -1e4;
  let py = -1e4;
  let pStrength = 0;
  let scroll = 0;
  let scrollTarget = 0;

  function build() {
    cancelBuild = createProgram(gl, webgl2, VERTEX, FRAGMENT, UNIFORMS, ["a_cell"], (built) => {
      prog = built;
      buffer = gl.createBuffer();
      maxPoint = maxPointSize(gl);
      gridCols = gridRows = 0;
      scroll = scrollTarget;
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      repaint();
      if (!ready) report("ready");
      ready = true;
      resume();
    });
  }

  function layout() {
    const scale = W * H * dpr * dpr > MAX_PIXELS ? 1 : dpr;
    const bw = Math.max(1, Math.round(W * scale));
    const bh = Math.max(1, Math.round(H * scale));
    if (canvas.width !== bw) canvas.width = bw; // assigning clears the canvas
    if (canvas.height !== bh) canvas.height = bh;

    // Grid is centred horizontally but anchored to the top, so mobile URL-bar resizes only
    // add/remove rows at the bottom instead of shifting every dot.
    const cols = Math.ceil(W / pitch) + 1;
    const rows = Math.ceil(H / pitch) + 1;
    originX = (W - cols * pitch) / 2;
    if (cols === gridCols && rows === gridRows) return scale;
    gridCols = cols;
    gridRows = rows;
    count = cols * rows;
    const cells = new Float32Array(count * 2);
    for (let y = 0, i = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++, i += 2) {
        cells[i] = x;
        cells[i + 1] = y;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, cells, gl.STATIC_DRAW);
    return scale;
  }

  let scale = 1;

  function render(now) {
    if (!prog) return;
    const t = still ? STATIC_TIME : (now - t0) / 1000 + TIME_OFFSET;
    const u = prog.uniforms;
    const aCell = prog.attribs.a_cell;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(aCell);
    gl.vertexAttribPointer(aCell, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(u.u_view, W, H);
    gl.uniform2f(u.u_origin, originX, 0);
    gl.uniform1f(u.u_cell, pitch);
    gl.uniform1f(u.u_dpr, scale);
    gl.uniform1f(u.u_time, t);
    gl.uniform1f(u.u_scroll, still ? 0 : scroll);
    gl.uniform3f(u.u_pointer, px, py, still ? 0 : pStrength);
    gl.uniform4fv(u.u_ripples, rippleData);
    gl.uniform1f(u.u_intensity, intensity);
    gl.uniform1f(u.u_maxPoint, maxPoint);
    gl.drawArrays(gl.POINTS, 0, count);
  }

  function repaint() {
    if (!prog || !W) return;
    scale = layout();
    render(performance.now()); // resizing clears the canvas: repaint before the browser does
  }

  function frame(now, dt) {
    if (!prog) return false;
    const target = pointer.active ? 1 : 0;
    if (target && pStrength < 0.02) {
      px = pointer.x; // re-entering: snap, don't fly the lens across the screen
      py = pointer.y;
    }
    const follow = 1 - Math.exp(-dt * 9);
    px += (pointer.x - px) * follow;
    py += (pointer.y - py) * follow;
    pStrength += (target - pStrength) * (1 - Math.exp(-dt * (target ? 5 : 2.2)));
    scroll += (scrollTarget - scroll) * (1 - Math.exp(-dt * 12));

    let rippling = false;
    for (let i = 0; i < RIPPLES; i++) {
      const start = rippleStart[i];
      const age = (now - start) / 1000;
      if (start < 0 || age > RIPPLE_LIFE) {
        rippleStart[i] = -1;
        rippleData[i * 4 + 3] = 0;
      } else {
        rippleData[i * 4 + 2] = Math.max(0, age);
        rippling = true;
      }
    }
    render(now);
    const busy =
      rippling ||
      now - stirred < 600 ||
      Math.abs(target - pStrength) > 0.02 ||
      Math.abs(scrollTarget - scroll) > 0.5;
    loop.setFps(busy ? FPS : IDLE_FPS);
    return true;
  }

  const loop = createLoop(frame, IDLE_FPS);

  function resume() {
    if (active && prog && !still) loop.start();
    else loop.stop();
  }

  const onLost = (e) => {
    e.preventDefault(); // tell the browser we want a restore
    prog = null;
    cancelBuild?.();
    loop.stop();
  };

  const { info, software } = probeContext(canvas);
  report("software", software);
  if (info) {
    ({ gl, webgl2 } = info);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", build);
    if (!gl.isContextLost()) build();
  } else report("failed");

  return {
    size(w, h, ratio) {
      W = w;
      H = h;
      dpr = ratio;
      repaint();
    },
    active(on) {
      active = on;
      resume();
    },
    scroll(y) {
      scrollTarget = y * PARALLAX;
      loop.setFps(FPS);
    },
    pointer(x, y, on) {
      pointer.x = x;
      pointer.y = y;
      pointer.active = on;
      if (!on) return;
      stirred = performance.now();
      loop.setFps(FPS);
    },
    tap(x, y) {
      const i = rippleNext++ % RIPPLES;
      rippleStart[i] = performance.now();
      rippleData.set([x, y, 0, 1], i * 4);
      loop.setFps(FPS);
    },
    dispose() {
      loop.stop();
      cancelBuild?.();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", build);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
