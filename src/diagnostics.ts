// Startup timings and what draws the page, written to mantel.log. Without them a slow start
// can't be told apart from a slow screen: the log only knew how long the scans took.
import { api } from "./api";

const ms = (n: number) => `${Math.round(n)} ms`;

/** Logs how long each step of a sequence takes, from the previous step. A step that never ends
 *  shows as the last line before the gap. */
export function stopwatch(what: string) {
  let last = performance.now();
  return (step: string) => {
    const now = performance.now();
    api.log("info", `${what}: ${step} in ${ms(now - last)}`);
    last = now;
  };
}

/** The GPU's name as WebGL gives it, or "" when there's no WebGL to ask. */
export function webglRenderer(): string {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return "";
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return name;
  } catch {
    return "";
  }
}

/** Logs when the page first drew anything, counted from the WebView loading it. */
export function logFirstPaint() {
  try {
    new PerformanceObserver((list, observer) => {
      const paint = list.getEntries().find((e) => e.name === "first-contentful-paint");
      if (!paint) return;
      api.log("info", `page: first paint at ${ms(paint.startTime)}`);
      observer.disconnect();
    }).observe({ type: "paint", buffered: true });
  } catch {
    // An engine without paint timing: nothing to log.
  }
}

/** Once the library is on screen: when that was, what draws it, and how smoothly it runs for the
 *  next few seconds, as that's what a player sees as lag. */
export function logOnScreen() {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      api.log("info", `page: library on screen at ${ms(performance.now())}`);
      void api.reportRenderer(webglRenderer()).catch(() => {});
      sampleFrames(5000);
    }),
  );
}

function sampleFrames(span: number) {
  const start = performance.now();
  let last = start;
  let frames = 0;
  let worst = 0;
  const tick = (now: number) => {
    frames++;
    worst = Math.max(worst, now - last);
    last = now;
    if (now - start < span) return void requestAnimationFrame(tick);
    const fps = (frames * 1000) / (now - start);
    const hidden = document.visibilityState === "visible" ? "" : " (page hidden)";
    api.log("info", `page: ${fps.toFixed(0)} fps over the first ${span / 1000} s, slowest frame ${ms(worst)}${hidden}`);
  };
  requestAnimationFrame(tick);
}
