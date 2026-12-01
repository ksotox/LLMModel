// Did a material's shader actually build? Phones (Apple's GPUs above all) can refuse a shader that
// desktops accept, and with error checks off (modelLoader.shaderChecks) three.js then just skips the
// draw: the Sanctuary once lost its whole ground and mountains that way on an iPhone. These read the
// browser's own answer for the program, which works with or without the checks.

/** true / false once the material's current program is built; null before it has been drawn. */
export function programOk(renderer, material) {
  const program = renderer?.properties?.get(material)?.currentProgram?.program;
  if (!program) return null;
  const gl = renderer.getContext();
  return Boolean(gl.getProgramParameter(program, gl.LINK_STATUS));
}

/** The names of every built program that failed (for "?debug" reports). */
export function failedPrograms(renderer) {
  const gl = renderer.getContext();
  return (renderer.info?.programs ?? [])
    .filter((p) => p.program && !gl.getProgramParameter(p.program, gl.LINK_STATUS))
    .map((p) => p.name || String(p.cacheKey).slice(0, 60));
}

/**
 * Watch a material for a few frames after it changes; `onFail()` once if its program didn't build.
 * Returns a cancel function.
 */
export function guardMaterial(renderer, material, onFail, { frames = 180 } = {}) {
  let left = frames;
  let id = 0;
  const tick = () => {
    const ok = programOk(renderer, material);
    if (ok === false) return onFail();
    if (ok === null && left-- > 0) id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}
