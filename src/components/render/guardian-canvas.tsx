"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { preload } from "react-dom";
import { markStartup } from "@/lib/planner/startup";
import type { Pose } from "@/lib/render/pose";
import {
  gearUrl,
  gearRequest,
  paletteUrl,
  type GearItem,
} from "@/lib/render/gear-request";
import type { createScene } from "./guardian-scene";

export type { GearItem };
type Scene = ReturnType<typeof createScene>;
type Status = { state: "loading" | "ready" | "error"; message: string };
const loading: Status = { state: "loading", message: "Loading armor…" };

// The planner hides the WebGL canvas on errors. A missing palette or
// individual mesh still leaves a usable model with a retryable warning.
function outfitStatus(
  loaded: number,
  total: number,
  missingShader: boolean,
): Status {
  if (!loaded) return { state: "error", message: "No matching 3D assets" };
  if (loaded < total)
    return {
      state: "ready",
      message: loaded + " of " + total + " pieces loaded",
    };
  return {
    state: "ready",
    message: missingShader ? "Shader unavailable · showing armor defaults" : "",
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
  onFirstFrame?: () => void;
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
  onFirstFrame,
}: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const recovery = useRef<HTMLSpanElement>(null);
  const [stage, setStage] = useState<Scene>();
  const [status, setStatus] = useState<Status>(loading);
  const [retry, setRetry] = useState(0);
  const [retryAssets, setRetryAssets] = useState(0);
  // Pinning a piece or renaming a build can produce a new items array without
  // any visual changes. Use the encoded URLs as the dependency for loading.
  const key = [...new Set(items.map((i) => gearUrl(i, female)))]
    .sort()
    .join(" ");
  // Hint only the first visible outfit. Later switches are already handled by
  // the scene's asset cache. A preload is optional and never required for correctness.
  const warm = useEffectEvent(() => {
    if (!key) return;
    if (showStatus && interactive) markStartup("gear-preload");
    const urls = new Set<string>();
    for (const url of key.split(" ")) {
      const request = gearRequest(url);
      urls.add(request.key);
      if (
        /^\d{1,10}$/.test(request.shader) &&
        Number(request.shader) <= 0xffffffff
      )
        urls.add(paletteUrl(request.shader));
    }
    for (const url of urls)
      preload(url, { as: "fetch", crossOrigin: "anonymous" });
  });

  useEffect(() => {
    const container = mount.current!;
    let scene: Scene | undefined;
    let disposed = false;
    let visible = typeof IntersectionObserver === "undefined";
    let started = false;
    function lost(event: Event) {
      event.preventDefault();
      scene?.stop();
      setStage(undefined);
      setStatus({ state: "error", message: "3D paused" });
    }
    async function start() {
      if (disposed || started || !visible || document.hidden) return;
      started = true;
      observer?.disconnect();
      document.removeEventListener("visibilitychange", start);
      const canvas = document.createElement("canvas");
      try {
        // The actual renderer reuses this WebGL context. No throwaway probe or
        // renderer download on devices that can only display the poster.
        const context = canvas.getContext("webgl2", {
          antialias: true,
          alpha: true,
          powerPreference: "low-power",
        });
        if (!context) {
          setStatus({ state: "error", message: "WebGL 2 unavailable" });
          return;
        }
        warm();
        const loadingScene = import("./guardian-scene");
        const { createScene } = await loadingScene;
        if (disposed) return;
        scene = createScene(container, fill, interactive, canvas, context);
        container.addEventListener("webglcontextlost", lost, true);
        setStage(scene);
      } catch {
        if (!disposed) {
          canvas.remove();
          setStatus({ state: "error", message: "3D unavailable" });
        }
      }
    }
    const observer = visible
      ? undefined
      : new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting;
          void start();
        });
    document.addEventListener("visibilitychange", start);
    observer?.observe(container);
    const timer = observer ? undefined : setTimeout(start, 0);
    return () => {
      disposed = true;
      clearTimeout(timer);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", start);
      container.removeEventListener("webglcontextlost", lost, true);
      scene?.dispose();
      setStage(undefined);
    };
  }, [fill, interactive, retry]);
  useEffect(() => {
    stage?.change({ pose, zoom, reset, moving });
  }, [pose, zoom, reset, moving, stage]);
  useEffect(() => {
    const current = stage;
    if (!current) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      setStatus(loading);
      const urls = key ? key.split(" ") : [];
      void current
        .equip(urls, female, signal)
        .then((result) => {
          if (!signal.aborted && result)
            setStatus(
              outfitStatus(result.loaded, urls.length, result.missingShader),
            );
        })
        .catch(() => {
          if (!signal.aborted)
            setStatus({ state: "error", message: "3D unavailable" });
        });
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, female, stage, retryAssets]);
  const { state, message } = status;
  useEffect(() => {
    if (recovery.current) recovery.current.textContent = "";
    if (state === "loading") return;
    if (restoreFocus.current) {
      restoreFocus.current = false;
      if (recovery.current && state === "ready" && !message)
        recovery.current.textContent = "3D armor loaded.";
      if (document.activeElement === document.body) {
        const target =
          retryButton.current ??
          mount.current?.querySelector("canvas[tabindex]");
        if (target instanceof HTMLElement)
          target.focus({ preventScroll: true });
      }
    }
    if (!showStatus || !interactive) return;
    markStartup(state === "ready" ? "outfit-ready" : "outfit-fallback");
    // The scene schedules its draw on the next frame. Allow a paint before
    // starting the decorative canvas, including on the poster fallback.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (state === "ready") markStartup("outfit-frame");
        onFirstFrame?.();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [state, message, onFirstFrame, showStatus, interactive]);
  return (
    <div
      className="gear-view"
      data-unavailable={
        message === "WebGL 2 unavailable" || message === "3D paused"
      }
      data-state={state}
      style={{ position: "relative", width: "100%", height: "100%" }}
    >
      <div
        ref={mount}
        className="model-mount"
        style={{ width: "100%", height: "100%" }}
      />
      {showStatus && <span className="sr-only" role="status" ref={recovery} />}
      {showStatus && message && (
        <div className="model-status" role="status">
          {message}
          {state !== "loading" && (
            <button
              ref={retryButton}
              onClick={(event) => {
                restoreFocus.current =
                  event.detail === 0 &&
                  document.activeElement === event.currentTarget;
                setStatus(loading);
                // A working scene can reuse its meshes, palettes and camera.
                if (state === "ready") setRetryAssets((n) => n + 1);
                else setRetry((n) => n + 1);
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}
    </div>
  );
}
