import type { Jelly } from "./pixel-field";
import {
  looks,
  moteFragment,
  moteVertex,
  noise,
  quad,
  sceneShader,
} from "./pixel-shaders";
import { createQuality } from "./pixel-quality";
import { scenes, type Theme } from "./pixel-scenes";

// Draws the pixel scenes on the graphics card. One context serves the whole
// page: the background shows its canvas and the thumbnails copy from it.

export type View = {
  cols: number;
  rows: number;
  // Screen pixels per block, and scene units per block.
  pixel: number;
  unit: number;
  // Column the scene is centered on.
  focus: number;
  // Pulls the main shapes together and moves them down on narrow screens.
  place: [number, number];
  phone: boolean;
  // How far to dim behind titles and gear, from 0 to 1.
  dim: number;
};
export type Engine = NonNullable<ReturnType<typeof createEngine>>;

const kinds = { star: 0, flake: 1, petal: 2, spark: 3 };
const fadeTime = 280;
const LUT = 32;
// How often to ask whether the card is done, and how late the answer may come
// before the page, not the card, was the slow one.
const ask = 8;
const late = 25;

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// The nearest palette color for every color a scene can mix.
export function colorTable(ramps: string[]) {
  const colors = ramps.flatMap((ramp) => {
    const stops = ramp.split(" ").map(rgb);
    return stops.flatMap((stop, i) =>
      i ? [stop.map((v, c) => (v + stops[i - 1][c]) / 2), stop] : [stop],
    );
  });
  const flat = Float32Array.from(colors.flat());
  const table = new Uint8Array(LUT ** 3 * 4);
  let at = 0;
  for (let b = 0; b < LUT; b++)
    for (let g = 0; g < LUT; g++)
      for (let r = 0; r < LUT; r++) {
        const scale = 255 / (LUT - 1);
        let best = Infinity;
        let pick = 0;
        for (let i = 0; i < flat.length; i += 3) {
          const dr = flat[i] - r * scale;
          const dg = flat[i + 1] - g * scale;
          const db = flat[i + 2] - b * scale;
          // Hue counts more than light, or dark blues would turn grey.
          const light = dr * 0.3 + dg * 0.6 + db * 0.1;
          const far =
            light * light * 5 +
            (dr - light) ** 2 * 3 +
            (dg - light) ** 2 * 3 +
            (db - light) ** 2 * 2;
          if (far < best) {
            best = far;
            pick = i;
          }
        }
        table[at++] = flat[pick];
        table[at++] = flat[pick + 1];
        table[at++] = flat[pick + 2];
        table[at++] = 255;
      }
  return table;
}

function createEngine() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl || gl.isContextLost()) return;
  type Program = {
    program: WebGLProgram;
    shaders: WebGLShader[];
    spots: Map<string, WebGLUniformLocation | null>;
    state: "wait" | "ready" | "failed";
  };
  let resources = setup(gl);
  const named = gl.getExtension("WEBGL_debug_renderer_info");
  const software = /swiftshader|llvmpipe|softpipe|basic render/i.test(
    String(gl.getParameter(named?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)),
  );
  const quality = createQuality(software);
  const changed = new Set<() => void>();
  // The last picture shown, kept to fade from.
  let shown: { theme: Theme; jelly?: Jelly } | undefined;
  let since = -Infinity;
  let jellySize = "";
  let lost = false;
  // Marks the end of the last frame, to learn when the card has finished it.
  let fence: WebGLSync | null = null;
  let sent = 0;
  let asked = 0;
  let cost = 0;
  let fair = true;
  let asking: ReturnType<typeof setTimeout> | undefined;

  function setup(gl: WebGL2RenderingContext) {
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    function texture(filter: number, wrap: number) {
      const made = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, made);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MAG_FILTER,
        filter === gl.NEAREST ? filter : gl.LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      return made;
    }
    const tile = texture(gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      512,
      512,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    const jelly = texture(gl.LINEAR, gl.CLAMP_TO_EDGE);
    const calm = texture(gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(4),
    );
    const before = texture(gl.NEAREST, gl.CLAMP_TO_EDGE);
    const spare = texture(gl.NEAREST, gl.CLAMP_TO_EDGE);
    const small = texture(gl.NEAREST, gl.CLAMP_TO_EDGE);
    const frame = gl.createFramebuffer();
    gl.bindVertexArray(gl.createVertexArray());
    // Rows of three-byte colors and floats are always tightly packed here.
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    return {
      gl,
      parallel,
      tile,
      jelly,
      calm,
      before,
      spare,
      small,
      frame,
      tiled: false,
      programs: new Map<string, Program>(),
      tables: new Map<Theme, WebGLTexture | null>(),
    };
  }

  function program(key: string, vertex: string, fragment: string): Program {
    const { programs, parallel } = resources;
    let made = programs.get(key);
    if (!made) {
      const program = gl!.createProgram();
      const shaders = [
        [gl!.VERTEX_SHADER, vertex] as const,
        [gl!.FRAGMENT_SHADER, fragment] as const,
      ].map(([type, source]) => {
        const shader = gl!.createShader(type)!;
        gl!.shaderSource(shader, source);
        gl!.compileShader(shader);
        gl!.attachShader(program, shader);
        return shader;
      });
      gl!.linkProgram(program);
      made = { program, shaders, spots: new Map(), state: "wait" };
      programs.set(key, made);
    }
    if (
      made.state === "wait" &&
      (!parallel ||
        gl!.getProgramParameter(made.program, parallel.COMPLETION_STATUS_KHR))
    ) {
      const good = gl!.getProgramParameter(made.program, gl!.LINK_STATUS);
      made.state = good || gl!.isContextLost() ? "ready" : "failed";
      if (!good && process.env.NODE_ENV !== "production")
        console.warn(key, ...made.shaders.map((s) => gl!.getShaderInfoLog(s)));
      for (const shader of made.shaders) gl!.deleteShader(shader);
    }
    return made;
  }
  const parts = (theme: Theme) => [
    program("noise", quad, noise),
    program("motes", moteVertex, moteFragment),
    program(theme, quad, sceneShader(theme)),
  ];
  // Programs compile in the background where the browser allows it.
  function status(theme: Theme) {
    const states = parts(theme).map((p) => p.state);
    return states.includes("failed")
      ? "failed"
      : states.includes("wait")
        ? "wait"
        : "ready";
  }

  function table(theme: Theme) {
    let made = resources.tables.get(theme);
    if (made) return made;
    made = gl!.createTexture();
    gl!.activeTexture(gl!.TEXTURE3);
    gl!.bindTexture(gl!.TEXTURE_3D, made);
    for (const [key, value] of [
      [gl!.TEXTURE_MIN_FILTER, gl!.NEAREST],
      [gl!.TEXTURE_MAG_FILTER, gl!.NEAREST],
      [gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE],
      [gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE],
      [gl!.TEXTURE_WRAP_R, gl!.CLAMP_TO_EDGE],
    ])
      gl!.texParameteri(gl!.TEXTURE_3D, key, value);
    gl!.texImage3D(
      gl!.TEXTURE_3D,
      0,
      gl!.RGBA8,
      LUT,
      LUT,
      LUT,
      0,
      gl!.RGBA,
      gl!.UNSIGNED_BYTE,
      colorTable(looks[theme].palette),
    );
    resources.tables.set(theme, made);
    return made;
  }

  function target(texture: WebGLTexture | null, cols = 0, rows = 0) {
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, texture && resources.frame);
    if (!texture) return;
    if (cols) {
      gl!.activeTexture(gl!.TEXTURE2);
      gl!.bindTexture(gl!.TEXTURE_2D, texture);
      gl!.texImage2D(
        gl!.TEXTURE_2D,
        0,
        gl!.RGBA8,
        cols,
        rows,
        0,
        gl!.RGBA,
        gl!.UNSIGNED_BYTE,
        null,
      );
    }
    gl!.framebufferTexture2D(
      gl!.FRAMEBUFFER,
      gl!.COLOR_ATTACHMENT0,
      gl!.TEXTURE_2D,
      texture,
      0,
    );
  }

  function render(
    theme: Theme,
    view: View,
    t: number,
    look: readonly [number, number],
    jelly: Jelly | undefined,
    fade: number,
  ) {
    const g = gl!;
    const [paper, motes, scene] = parts(theme);
    if (!resources.tiled) {
      const bound = g.getParameter(g.FRAMEBUFFER_BINDING);
      const once = g.createFramebuffer();
      g.bindFramebuffer(g.FRAMEBUFFER, once);
      g.framebufferTexture2D(
        g.FRAMEBUFFER,
        g.COLOR_ATTACHMENT0,
        g.TEXTURE_2D,
        resources.tile,
        0,
      );
      g.viewport(0, 0, 512, 512);
      g.useProgram(paper.program);
      g.drawArrays(g.TRIANGLES, 0, 3);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, resources.tile);
      g.generateMipmap(g.TEXTURE_2D);
      g.bindFramebuffer(g.FRAMEBUFFER, bound);
      g.deleteFramebuffer(once);
      resources.tiled = true;
    }
    const { motes: style } = scenes[theme];
    const colors = table(theme);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, resources.tile);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D, jelly ? resources.jelly : resources.calm);
    g.activeTexture(g.TEXTURE2);
    g.bindTexture(g.TEXTURE_2D, fade < 1 ? resources.before : resources.calm);
    g.activeTexture(g.TEXTURE3);
    g.bindTexture(g.TEXTURE_3D, colors);
    g.viewport(0, 0, view.cols, view.rows);
    for (const pass of [scene, motes]) {
      const { program, spots } = pass;
      const spot = (name: string) => {
        if (!spots.has(name))
          spots.set(name, g.getUniformLocation(program, name));
        return spots.get(name)!;
      };
      g.useProgram(program);
      g.uniform1i(spot("noise"), 0);
      g.uniform1i(spot("jelly"), 1);
      g.uniform1i(spot("before"), 2);
      g.uniform1i(spot("colors"), 3);
      g.uniform2f(spot("size"), view.cols, view.rows);
      g.uniform2f(spot("focus"), view.focus, 0);
      g.uniform2f(spot("look"), look[0], look[1]);
      g.uniform2f(spot("place"), view.place[0], view.place[1]);
      g.uniform1f(spot("unit"), view.unit);
      g.uniform1f(spot("pixel"), view.pixel);
      g.uniform1f(spot("t"), t);
      g.uniform1f(spot("cell"), jelly ? view.cols / jelly.cols : 0);
      g.uniform1f(spot("phone"), view.phone ? 1 : 0);
      g.uniform1f(spot("dim"), view.dim);
      if (pass === scene) {
        g.uniform1f(spot("fade"), fade);
        g.uniform1f(spot("grain"), 0.06);
        g.drawArrays(g.TRIANGLES, 0, 3);
      } else if (fade > 0.6) {
        g.uniform1i(spot("shape"), kinds[style.shape]);
        g.uniform2f(spot("drift"), style.drift[0], style.drift[1]);
        g.uniform3fv(
          spot("tints"),
          style.colors
            .split(" ")
            .flatMap(rgb)
            .map((v) => v / 255),
        );
        g.enable(g.BLEND);
        g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
        const area = view.cols * view.rows * view.unit * view.unit;
        g.drawArrays(
          g.POINTS,
          0,
          Math.ceil((style.count * 2.4 * area) / (288 * 180)),
        );
        g.disable(g.BLEND);
      }
    }
  }

  // Shows the scene. Says whether it could, and whether it is still fading in.
  function draw(
    theme: Theme,
    view: View,
    t: number,
    look: readonly [number, number] = [0, 0],
    jelly?: Jelly,
    fades = false,
  ) {
    if (lost || status(theme) !== "ready") return false;
    if (canvas.width !== view.cols || canvas.height !== view.rows) {
      canvas.width = view.cols;
      canvas.height = view.rows;
      since = -Infinity;
    }
    if (shown?.theme !== theme) {
      if (fades) {
        // A change in the middle of another starts from the mix on screen.
        const { before, spare } = resources;
        target(spare, view.cols, view.rows);
        if (shown) render(shown.theme, view, t, look, shown.jelly, progress());
        else {
          gl!.clearColor(10 / 255, 15 / 255, 28 / 255, 1);
          gl!.clear(gl!.COLOR_BUFFER_BIT);
        }
        resources.before = spare;
        resources.spare = before;
        since = performance.now();
      }
    }
    if (!fades) since = -Infinity;
    const awake = jelly?.awake ? jelly : undefined;
    if (awake) {
      const key = awake.cols + "x" + awake.rows;
      gl!.activeTexture(gl!.TEXTURE1);
      gl!.bindTexture(gl!.TEXTURE_2D, resources.jelly);
      if (jellySize !== key) {
        gl!.texImage2D(
          gl!.TEXTURE_2D,
          0,
          gl!.RGBA16F,
          awake.cols,
          awake.rows,
          0,
          gl!.RGBA,
          gl!.FLOAT,
          awake.pack(),
        );
        jellySize = key;
      } else
        gl!.texSubImage2D(
          gl!.TEXTURE_2D,
          0,
          0,
          0,
          awake.cols,
          awake.rows,
          gl!.RGBA,
          gl!.FLOAT,
          awake.pack(),
        );
    }
    target(null);
    render(theme, view, t, look, awake, progress());
    shown = { theme, jelly: awake };
    if (fence) gl!.deleteSync(fence);
    fence = gl!.fenceSync(gl!.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl!.flush();
    sent = asked = performance.now();
    fair = true;
    clearTimeout(asking);
    asking = setTimeout(poll, ask);
    return true;
  }
  const progress = () => Math.min(1, (performance.now() - since) / fadeTime);
  // Whether the card is still on the last frame. Sending more would only queue
  // up and hold the page back.
  function busy() {
    if (!fence || lost) return false;
    const now = performance.now();
    if (now - asked > late && !software) fair = false;
    asked = now;
    const done = gl!.getSyncParameter(fence, gl!.SYNC_STATUS) === gl!.SIGNALED;
    if (!done && now - sent < 1000) return true;
    gl!.deleteSync(fence);
    fence = null;
    cost = now - sent;
    return false;
  }
  // Asks between refreshes too. A page that is held up answers late, while a
  // slow card leaves these on time.
  function poll() {
    if (busy()) asking = setTimeout(poll, ask);
  }

  // Draws one still scene off screen and hands back its pixels, top row first.
  function still(theme: Theme, view: View, t: number) {
    if (lost || status(theme) !== "ready") return;
    const { cols, rows } = view;
    target(resources.small, cols, rows);
    render(theme, view, t, [0, 0], undefined, 1);
    const pixels = new Uint8ClampedArray(cols * rows * 4);
    gl!.readPixels(0, 0, cols, rows, gl!.RGBA, gl!.UNSIGNED_BYTE, pixels);
    target(null);
    const row = cols * 4;
    const out = new Uint8ClampedArray(pixels.length);
    for (let y = 0; y < rows; y++)
      out.set(pixels.subarray(y * row, (y + 1) * row), (rows - 1 - y) * row);
    return out;
  }

  function drop(event: Event) {
    // Without this the browser never offers the context back.
    event.preventDefault();
    lost = true;
    fence = null;
    clearTimeout(asking);
    changed.forEach((f) => f());
  }
  function restore() {
    resources = setup(gl!);
    shown = undefined;
    jellySize = "";
    lost = false;
    quality.reset();
    changed.forEach((f) => f());
  }
  canvas.addEventListener("webglcontextlost", drop);
  canvas.addEventListener("webglcontextrestored", restore);

  function dispose() {
    canvas.removeEventListener("webglcontextlost", drop);
    canvas.removeEventListener("webglcontextrestored", restore);
    clearTimeout(asking);
    changed.clear();
    canvas.remove();
    lost = true;
    const { tile, jelly, calm, before, spare, small } = resources;
    const { frame, programs, tables } = resources;
    for (const texture of [tile, jelly, calm, before, spare, small])
      gl!.deleteTexture(texture);
    for (const texture of tables.values()) gl!.deleteTexture(texture);
    for (const { program } of programs.values()) gl!.deleteProgram(program);
    gl!.deleteFramebuffer(frame);
    gl!.getExtension("WEBGL_lose_context")?.loseContext();
  }

  return {
    canvas,
    draw,
    still,
    status,
    busy,
    dispose,
    quality,
    // How long the last finished frame took, in milliseconds.
    get cost() {
      return cost;
    },
    // False when the page was too busy to tell.
    get fair() {
      return fair;
    },
    // Tells when the context goes away or comes back.
    watch(update: () => void) {
      changed.add(update);
      return () => void changed.delete(update);
    },
    get lost() {
      return lost;
    },
    get fading() {
      return performance.now() - since < fadeTime + 40;
    },
  };
}

let engine: Engine | undefined;
let users = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
// Another Guardian mounts a new stage at once. Keep the context for it.
const grace = 3000;

export function borrowEngine() {
  if (!engine) {
    try {
      engine = createEngine();
    } catch {
      // A browser may offer a context it cannot really use.
    }
  }
  if (!engine) return;
  clearTimeout(timer);
  users++;
  return engine;
}
export function returnEngine() {
  users--;
  if (users) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    engine?.dispose();
    engine = undefined;
  }, grace);
}
