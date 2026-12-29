"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { loadGear, loadPalette } from "@/lib/render/gear-model";
import { materialMotion } from "@/lib/render/material-motion";
import { poseTransforms, type Pose } from "@/lib/render/pose";

export type GearItem = {
  hash: string;
  shader?: string | null;
  dyes?: number[];
};

type Piece = Awaited<ReturnType<typeof loadGear>>;
type Colors = Awaited<ReturnType<typeof loadPalette>>;
type View = { pose: Pose; zoom: boolean; reset: number; moving?: boolean };
function gearUrl(item: GearItem, female: boolean) {
  const params = new URLSearchParams({
    format: "rig1",
    compact: "1",
    body: female ? "1" : "0",
  });
  if (item.shader) params.set("shader", item.shader);
  if (item.dyes?.length) params.set("dyes", item.dyes.join(","));
  return "/api/render/gear/" + item.hash + "?" + params;
}

function createScene(
  mount: HTMLDivElement,
  fill: number,
  interactive: boolean,
) {
  const canvas = document.createElement("canvas");
  const attributes = {
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  } as const;
  const context = canvas.getContext("webgl2", attributes);
  if (!(context instanceof WebGL2RenderingContext))
    throw new Error("No WebGL 2");
  const renderer = new THREE.WebGLRenderer({ canvas, context, ...attributes });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.91;
  mount.appendChild(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.02, 60);
  const controls = new OrbitControls(camera, canvas);
  controls.enabled = interactive;
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.minPolarAngle = Math.PI * 0.3;
  controls.maxPolarAngle = Math.PI * 0.66;
  controls.rotateSpeed = 0.65;
  if (!interactive) canvas.style.pointerEvents = "none";
  else {
    canvas.style.touchAction = "pan-y pinch-zoom";
    canvas.tabIndex = 0;
    canvas.setAttribute(
      "aria-label",
      "3D armor. Drag or use the left and right arrow keys to rotate.",
    );
    canvas.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      controls.rotateLeft(
        ((event.key === "ArrowLeft" ? -1 : 1) * Math.PI) / 12,
      );
    });
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04, 0.1, 100, { size: 128 });
  room.dispose();
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.68;
  scene.add(new THREE.HemisphereLight(0xc3dbff, 0x3a271d, 1));
  const light = (
    color: number,
    power: number,
    x: number,
    y: number,
    z: number,
  ) => {
    const lamp = new THREE.DirectionalLight(color, power);
    lamp.position.set(x, y, z);
    scene.add(lamp);
  };
  // Keep the silhouette lighting neutral so black and silver don't pick
  // up a permanent gold rim independent of the player's shader.
  light(0xfff8ef, 2.25, 3, 3, 2);
  light(0xd4e3ff, 1.05, -3, 1, 2);
  light(0xe3ebff, 2.5, -2, 1.7, -2);
  light(0xfff7e9, 1.5, 1, 0.5, -2);
  // The front of mobile gear is +X. Map it to camera-facing +Z.
  const group = new THREE.Group();
  group.rotation.y = -Math.PI / 2;
  const model = new THREE.Group();
  model.rotation.x = -Math.PI / 2;
  group.add(model);
  scene.add(group);

  const motion = materialMotion(() => renderer.render(scene, camera));
  const { render } = motion;
  controls.addEventListener("change", render);
  let assets = new Map<string, Piece>();
  let palettes = new Map<string, Colors>();
  let view: View = { pose: "relaxed", zoom: false, reset: 0 };
  let animated = false;
  let visible = true;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  function updateMotion() {
    motion.animate(
      animated &&
        visible &&
        !document.hidden &&
        (view.moving ?? !reduced.matches) &&
        (!document.querySelector("dialog[open]") ||
          !!mount.closest("dialog[open]")),
    );
  }
  // A full-screen item viewer can cover an intersecting canvas. Check
  // when dialogs change instead of querying the page on each frame.
  function dialogChanged(event: Event) {
    if (event.target instanceof HTMLDialogElement) updateMotion();
  }
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updateMotion();
  });
  visibility.observe(mount);
  document.addEventListener("visibilitychange", updateMotion);
  document.addEventListener("toggle", dialogChanged, true);
  reduced.addEventListener("change", updateMotion);
  let female = false;
  let height = 1.87;
  const frame = (reset = false) => {
    const distance =
      (height / 2 / Math.tan((camera.fov * Math.PI) / 360)) *
      fill *
      (view.zoom ? 0.61 : 1);
    const direction = reset
      ? new THREE.Vector3(0.28, 0.014, 1)
      : camera.position.clone().sub(controls.target);
    controls.target.set(0, view.zoom ? height * 0.178 : 0, 0);
    camera.position
      .copy(direction.normalize().multiplyScalar(distance))
      .add(controls.target);
    controls.update();
    render();
  };
  const resize = () => {
    const w = mount.clientWidth || 1,
      h = mount.clientHeight || 1;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  };
  camera.position.z = 4;
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(mount);
  function pose() {
    const joints = poseTransforms(view.pose, female);
    for (const piece of assets.values())
      for (const apply of piece.rigs) apply(joints);
    render();
  }
  return {
    stop: motion.dispose,
    change(next: View) {
      const previous = view;
      view = next;
      updateMotion();
      if (view.pose !== previous.pose) pose();
      if (view.reset !== previous.reset || view.zoom !== previous.zoom)
        frame(view.reset !== previous.reset);
    },
    async equip(urls: string[], body: boolean, signal: AbortSignal) {
      // Separate geometry identity from the shader and applied dye hashes.
      // Commit both maps together so an aborted preview can't recolor the
      // current model, even when an in-flight response arrives out of order.
      const requests = urls.map((url) => {
        const { pathname, searchParams } = new URL(url, location.origin);
        const shader = searchParams.get("shader") ?? "";
        const applied = (searchParams.get("dyes") ?? "")
          .split(",")
          .map(Number)
          .filter(Boolean);
        searchParams.delete("shader");
        searchParams.delete("dyes");
        searchParams.set("materials", "2");
        return { key: pathname + "?" + searchParams, shader, applied };
      });
      const incoming = new Map<string, Piece>();
      const colors = new Map<string, Colors>();
      const shaders = new Set(requests.map((r) => r.shader).filter(Boolean));
      await Promise.allSettled([
        ...Array.from(new Set(requests.map((r) => r.key)), async (key) => {
          incoming.set(
            key,
            assets.get(key) ?? (await loadGear(key, signal, motion.phase)),
          );
        }),
        ...Array.from(shaders, async (hash) => {
          colors.set(
            hash,
            palettes.get(hash) ?? (await loadPalette(hash, signal)),
          );
        }),
      ]);
      if (signal.aborted) {
        for (const [key, a] of incoming) if (!assets.has(key)) a.dispose();
        for (const [key, p] of colors) if (!palettes.has(key)) p.dispose();
        return;
      }
      const initial = !assets.size || female !== body;
      model.clear();
      for (const [key, a] of assets) if (!incoming.has(key)) a.dispose();
      for (const [key, p] of palettes) if (!colors.has(key)) p.dispose();
      assets = incoming;
      palettes = colors;
      female = body;
      animated = false;
      for (const { key, shader, applied } of requests) {
        const asset = assets.get(key);
        if (!asset) continue;
        if (asset.shade(colors.get(shader), applied)) animated = true;
        model.add(asset.model);
      }
      updateMotion();
      if (!assets.size) {
        render();
        return "No matching 3D assets";
      }
      pose();
      group.position.setScalar(0);
      const box = new THREE.Box3().setFromObject(group);
      const size = box.getSize(new THREE.Vector3());
      height = Math.max(size.y, size.z, size.x, 0.01);
      const center = box.getCenter(new THREE.Vector3());
      group.position.set(
        urls.length >= 4 ? 0 : -center.x,
        -center.y,
        urls.length >= 4 ? 0 : -center.z,
      );
      frame(initial);
      if (assets.size === urls.length && colors.size < shaders.size)
        return "Shader unavailable · showing armor defaults";
      return assets.size === urls.length
        ? ""
        : assets.size + " of " + urls.length + " pieces loaded";
    },
    dispose() {
      motion.dispose();
      visibility.disconnect();
      document.removeEventListener("visibilitychange", updateMotion);
      document.removeEventListener("toggle", dialogChanged, true);
      reduced.removeEventListener("change", updateMotion);
      observer.disconnect();
      controls.removeEventListener("change", render);
      controls.dispose();
      for (const asset of assets.values()) asset.dispose();
      for (const palette of palettes.values()) palette.dispose();
      environment.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}

type Props = {
  items: GearItem[];
  showStatus?: boolean;
  interactive?: boolean;
  fill?: number;
  female?: boolean;
  pose?: Pose;
  moving?: boolean;
  zoom?: boolean;
  reset?: number;
};

export function GearCanvas({
  items,
  showStatus = true,
  interactive = true,
  fill = 1.13,
  female = false,
  pose = "relaxed",
  moving,
  zoom = false,
  reset = 0,
}: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const stage = useRef<ReturnType<typeof createScene> | null>(null);
  const [status, setStatus] = useState("Loading armor…");
  const [retry, setRetry] = useState(0);
  // Pinning a piece or renaming a build can produce a new items array without
  // any visual changes. Use the encoded URLs as the dependency for loading.
  const key = [...new Set(items.map((i) => gearUrl(i, female)))]
    .sort()
    .join(" ");
  useEffect(() => {
    const container = mount.current!;
    try {
      const scene = createScene(container, fill, interactive);
      stage.current = scene;
      const lost = (event: Event) => {
        event.preventDefault();
        scene.stop();
        setStatus("3D paused");
      };
      container.addEventListener("webglcontextlost", lost, true);
      return () => {
        container.removeEventListener("webglcontextlost", lost, true);
        scene.dispose();
        stage.current = null;
      };
    } catch {
      container.replaceChildren();
      const id = setTimeout(() => setStatus("WebGL 2 unavailable"), 0);
      return () => clearTimeout(id);
    }
  }, [fill, interactive, retry]);
  useEffect(() => {
    stage.current?.change({ pose, zoom, reset, moving });
  }, [pose, zoom, reset, moving, fill, interactive, retry]);
  useEffect(() => {
    const current = stage.current;
    if (!current) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      setStatus("Loading armor…");
      void current
        .equip(key ? key.split(" ") : [], female, signal)
        .then((message) => {
          if (!signal.aborted) setStatus(message ?? "");
        })
        .catch(() => {
          if (!signal.aborted) setStatus("3D unavailable");
        });
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, female, fill, interactive, retry]);
  const loading = status === "Loading armor…";
  return (
    <div
      className="gear-view"
      data-unavailable={
        status === "WebGL 2 unavailable" || status === "3D paused"
      }
      data-state={!status ? "ready" : loading ? "loading" : "error"}
      style={{ position: "relative", width: "100%", height: "100%" }}
    >
      <div
        ref={mount}
        className="model-mount"
        style={{ width: "100%", height: "100%" }}
      />
      {showStatus && status && (
        <div className="model-status" role="status">
          {status}
          {!loading && (
            <button onClick={() => setRetry((n) => n + 1)}>Retry</button>
          )}
        </div>
      )}
    </div>
  );
}
