"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

const motionQuery = "(prefers-reduced-motion: reduce)";
const key = "d2bp:motion";
function preference() {
  try {
    const saved = localStorage.getItem(key);
    if (saved === "off") return false;
    if (saved === "on") return true;
  } catch {
    /* private browsing */
  }
  return !window.matchMedia(motionQuery).matches;
}
function subscribe(update: () => void) {
  const media = matchMedia(motionQuery);
  window.addEventListener("storage", update);
  media.addEventListener("change", update);
  return () => {
    window.removeEventListener("storage", update);
    media.removeEventListener("change", update);
  };
}
export function useSkyMotion() {
  return useSyncExternalStore(subscribe, preference, () => false);
}
export function rememberMotion(moving: boolean) {
  try {
    localStorage.setItem(key, moving ? "on" : "off");
  } catch {
    /* page-only setting */
  }
}

// Paint only transient light. The landscape is rendered offline at 4K, and
// WebGL belongs entirely to the armor viewer.
export function Horizon({ moving }: { moving: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || !moving) return;
    const motes = Array.from({ length: 138 }, () => ({
      x: Math.random() - 0.5,
      phase: Math.random(),
      speed: 0.021 + Math.random() * 0.047,
      size: 0.42 + Math.random() ** 3 * 1.42,
    }));
    let w = 1,
      h = 1,
      frame = 0,
      last = 0,
      time = 0,
      visible = false;
    const resize = new ResizeObserver(() => {
      const dpr = Math.min(
        window.devicePixelRatio || 1,
        1.5,
        1728 / Math.max(el.clientWidth, 1),
      );
      w = el.width = Math.max(1, Math.round(el.clientWidth * dpr));
      h = el.height = Math.max(1, Math.round(el.clientHeight * dpr));
    });
    resize.observe(el);
    const glow = (x: number, y: number, size: number, energy: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, size);
      g.addColorStop(0, "#fff5be");
      g.addColorStop(0.17, "#ffb64894");
      g.addColorStop(0.52, "#ff923c30");
      g.addColorStop(1, "#ff6b1300");
      ctx.globalAlpha = energy;
      ctx.fillStyle = g;
      ctx.fillRect(x - size, y - size, 2 * size, 2 * size);
    };
    const paint = (stamp: number) => {
      frame = requestAnimationFrame(paint);
      if (stamp - last < 1000 / 30) return;
      time += Math.min(0.07, (stamp - last) / 1000);
      last = stamp;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      // Flares run along the sun's limb at two different angular speeds.
      const unit = Math.max(h, (w * 1920) / 4096);
      for (let i = 0; i < 2; i++) {
        const phase = time * (i ? 0.29 : 0.19) + i * 2.3;
        const angle = (i ? -0.62 : -2.63) + 0.48 * Math.sin(phase);
        const x = w / 2 + unit * 0.324 * Math.cos(angle);
        const y = h / 2 + unit * (0.324 * Math.sin(angle) - 0.095);
        const power =
          0.66 + 0.19 * Math.sin(phase * 5) + 0.13 * Math.cos(time * 1.32);
        glow(x, y, unit * 0.093, power * 0.62);
        glow(x, y, unit * 0.023, power);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(1, 0.017);
        glow(0, 0, unit * 0.17, power * 0.53);
        ctx.restore();
      }
      for (const m of motes) {
        const age = (m.phase + time * m.speed) % 1;
        const offset = age * 4 + m.phase * 47;
        const x =
          w / 2 +
          m.x * Math.min(w, h * 1.48) +
          (0.038 * Math.sin(offset) + 0.09 * age) * h;
        const y = h * (0.894 - age * 0.79);
        const a =
          Math.sin(Math.PI * age) *
          (0.59 + 0.3 * Math.sin(time * 1.7 + offset));
        const r = m.size * Math.min(1.4, h / 650);
        if (r > 1.1) glow(x, y, r * 4, a * 0.57);
        ctx.globalAlpha = a;
        ctx.fillStyle = "#ffdb92";
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // A short meteor trail in the outer field, with a quiet interval.
      const flight = (time + 5) % 12;
      if (flight < 1.35) {
        const side = Math.floor((time + 5) / 12) % 2 ? 1 : -1;
        const x = w / 2 + side * (0.77 - flight * 0.31) * h,
          y = (0.035 + flight * 0.18) * h;
        const trail = ctx.createLinearGradient(
          x,
          y,
          x + side * h * 0.19,
          y - h * 0.11,
        );
        trail.addColorStop(0, "#fff6dd");
        trail.addColorStop(1, "#ffebb000");
        ctx.globalAlpha = 0.88 * Math.sin((Math.PI * flight) / 1.35);
        ctx.strokeStyle = trail;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + side * h * 0.19, y - h * 0.11);
        ctx.stroke();
        glow(x, y, 8, ctx.globalAlpha);
      }
    };
    const run = () => {
      cancelAnimationFrame(frame);
      if (visible && !document.hidden) frame = requestAnimationFrame(paint);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      run();
    });
    observer.observe(el);
    document.addEventListener("visibilitychange", run);
    return () => {
      document.removeEventListener("visibilitychange", run);
      cancelAnimationFrame(frame);
      observer.disconnect();
      resize.disconnect();
      ctx.clearRect(0, 0, w, h);
    };
  }, [moving]);
  return (
    <div aria-hidden="true" className="horizon" data-moving={moving}>
      <div className="horizon-sky">
        <canvas ref={canvas} />
      </div>
    </div>
  );
}
