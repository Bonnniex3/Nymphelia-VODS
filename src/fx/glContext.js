// Opening a WebGL context, and what it tells about the graphics hardware. No DOM access, so
// it also runs inside the background's worker.
const GL_ATTRS = {
  alpha: true,
  premultipliedAlpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  preserveDrawingBuffer: false,
  powerPreference: "low-power",
};

/** Returns `{ gl, webgl2 }` or null. */
export function getGLContext(canvas, attrs = GL_ATTRS) {
  try {
    let gl = canvas.getContext("webgl2", attrs);
    if (gl) return { gl, webgl2: true };
    gl = canvas.getContext("webgl", attrs);
    if (gl) return { gl, webgl2: false };
  } catch {
    // fall through
  }
  return null;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen/i;

/** True for renderer names of CPU-only WebGL implementations. */
export const isSoftwareRenderer = (name) => SOFTWARE.test(String(name || ""));

function rendererSoftware(gl) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = `${gl.getParameter(gl.RENDERER)} ${info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : ""}`;
  return isSoftwareRenderer(name);
}

/**
 * Open a context and find out whether it is hardware accelerated: `{ info, software }`.
 * A context with failIfMajorPerformanceCaveat is refused when the only WebGL on offer is a
 * software one; no WebGL at all counts too.
 */
export function probeContext(canvas) {
  let info = null;
  let software = true;
  try {
    info = getGLContext(canvas, { ...GL_ATTRS, failIfMajorPerformanceCaveat: true });
    if (info) software = rendererSoftware(info.gl);
    else info = getGLContext(canvas); // software only: still good for the still frame
  } catch {
    // treat as software
  }
  return { info, software };
}
