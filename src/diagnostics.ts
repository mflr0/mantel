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

/** Logs how long one of several things run side by side takes, once it's done. */
export function timed<T>(what: string, step: string, work: Promise<T>): Promise<T> {
  const start = performance.now();
  return work.then((value) => {
    api.log("info", `${what}: ${step} in ${ms(performance.now() - start)}`);
    return value;
  });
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

/** Once the library is in: what draws the page, when the library reached the screen, and how
 *  smoothly it runs for the next few seconds, as that's what a player sees as lag. A hidden
 *  page, as at a boot with no screen, draws no frames until it's shown: the renderer and the
 *  screen count are asked in an idle moment instead, which a hidden page still has. */
export function logOnScreen() {
  const hiddenAtStart = document.visibilityState !== "visible";
  // After the first frames, so creating a WebGL context doesn't hold up the library's arrival,
  // and before the frame sample, so it doesn't count as a slow frame.
  const probed = new Promise<void>((done) =>
    requestIdleCallback(
      () => {
        void api.reportRenderer(webglRenderer(), performance.now()).catch(() => {});
        done();
      },
      { timeout: 3000 },
    ),
  );
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const shown = hiddenAtStart ? " (the page was hidden until then)" : "";
      api.log("info", `page: first screen at ${ms(performance.now())}${shown}`);
      void probed.then(() => sampleFrames(5000));
    }),
  );
}

function sampleFrames(span: number) {
  let hidden = document.visibilityState !== "visible";
  const onVisibility = () => {
    if (document.visibilityState !== "visible") hidden = true;
  };
  document.addEventListener("visibilitychange", onVisibility);
  let start = -1;
  let last = 0;
  let frames = 0;
  let worst = 0;
  const tick = (now: number) => {
    // Counted from the first frame, so a wait before it isn't taken for a slow frame.
    if (start < 0) {
      start = last = now;
      return void requestAnimationFrame(tick);
    }
    frames++;
    worst = Math.max(worst, now - last);
    last = now;
    if (now - start < span) return void requestAnimationFrame(tick);
    document.removeEventListener("visibilitychange", onVisibility);
    const fps = (frames * 1000) / (now - start);
    const note = hidden ? " (the page was hidden for part of it)" : "";
    api.log("info", `page: ${fps.toFixed(0)} fps over the first ${span / 1000} s, slowest frame ${ms(worst)}${note}`);
  };
  requestAnimationFrame(tick);
}
