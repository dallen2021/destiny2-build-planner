// Colors and shapes for the planner's pixel backgrounds. One unit is one pixel
// block on a desktop screen. x counts from the Guardian, y from the top.
export const themes = [
  { id: "starfall", label: "Starfall" },
  { id: "last-city", label: "The Last City" },
  { id: "europa", label: "Europa" },
  { id: "dreaming-city", label: "Dreaming City" },
  { id: "nessus", label: "Nessus" },
  { id: "blue-hour", label: "Blue Hour" },
  { id: "red-sands", label: "Red Sands" },
  { id: "city-lights", label: "City Lights" },
  { id: "low-orbit", label: "Low Orbit" },
] as const;
export type Theme = (typeof themes)[number]["id"];

export type Scene = {
  // Color stops from dark to bright.
  sky: string;
  // Offset into the shared cloud pattern, so no two scenes match.
  seed: number;
  // Cloud detail across and down. Uneven values stretch it into ribbons.
  grain: [number, number];
  // How strongly the clouds fold into each other.
  fold: number;
  // Cloud travel per second.
  drift: [number, number];
  // Lifts or lowers the overall brightness.
  level: number;
  world: {
    x: number;
    y: number;
    r: number;
    // Color stops from its night side to its lit side.
    colors: string;
    // Direction the light comes from.
    sun: [number, number];
    // Strength of the cloud belts on its surface.
    belts: number;
    glow: number;
    ring?: string;
    // An open ring of light instead of a solid world.
    hollow?: boolean;
  };
  motes: {
    colors: string;
    shape: "star" | "flake" | "petal" | "spark";
    count: number;
    drift: [number, number];
  };
};

export const scenes: Record<Theme, Scene> = {
  starfall: {
    sky: "#060a1c #0d1636 #1a2a63 #3a3d93 #6b4fb4 #b57fd6",
    seed: 0,
    grain: [0.8, 1.1],
    fold: 60,
    drift: [1.1, 0.4],
    level: -0.04,
    world: {
      x: -3,
      y: 62,
      r: 37,
      colors: "#0b1440 #173a86 #2f75c8 #7cc4f2 #e4f8ff",
      sun: [-0.62, -0.6],
      belts: 0.22,
      glow: 0.34,
      ring: "#3b3a78 #8d82c9 #f0d9c8",
    },
    motes: {
      colors: "#cfe4ff #ffe3b0 #b9a6ff",
      shape: "star",
      count: 120,
      drift: [-0.5, 0.12],
    },
  },
  "last-city": {
    sky: "#120f2b #2b1c4a #5b2f62 #a04c61 #e2805c #ffc87f",
    seed: 77,
    grain: [0.45, 1.5],
    fold: 40,
    drift: [1.3, 0.1],
    level: -0.06,
    world: {
      x: 0,
      y: 58,
      r: 35,
      colors: "#51394f #8c6470 #cfa294 #f6dcc0 #fffaf0",
      sun: [-0.5, -0.7],
      belts: 0.1,
      glow: 0.42,
    },
    motes: {
      colors: "#ffd48a #ffb06a #fff0cf",
      shape: "spark",
      count: 85,
      drift: [0.7, -1.3],
    },
  },
  europa: {
    sky: "#071226 #0d2747 #17507a #2c8ba4 #6fd0cf #d8fff2",
    seed: 151,
    grain: [1.5, 0.35],
    fold: 52,
    drift: [1.5, 0.1],
    level: -0.05,
    world: {
      x: 2,
      y: 56,
      r: 38,
      colors: "#1c2c4c #4b5f85 #9a9fb4 #dcc9bd #fff3e2",
      sun: [0.6, -0.55],
      belts: 0.42,
      glow: 0.26,
    },
    motes: {
      colors: "#ffffff #c9f2ff #8fd6ef",
      shape: "flake",
      count: 130,
      drift: [-1.6, 3.2],
    },
  },
  "dreaming-city": {
    sky: "#120c2c #281a55 #523089 #8a4fb5 #cf86cf #ffd5ea",
    seed: 219,
    grain: [0.8, 0.9],
    fold: 78,
    drift: [0.7, -0.6],
    level: -0.05,
    world: {
      x: 0,
      y: 60,
      r: 40,
      colors: "#1f3f7c #2c86a8 #58d6d2 #b8fff0 #ffffff",
      sun: [-0.4, -0.7],
      belts: 0.3,
      glow: 0.3,
      hollow: true,
    },
    motes: {
      colors: "#a5fff0 #f7c9ff #ffffff",
      shape: "star",
      count: 95,
      drift: [0.3, -0.9],
    },
  },
  nessus: {
    sky: "#061a1f #0c3437 #14605a #2f9378 #86cb98 #e6f7c4",
    seed: 288,
    grain: [0.7, 0.9],
    fold: 66,
    drift: [0.9, 0.3],
    level: -0.05,
    world: {
      x: 0,
      y: 58,
      r: 36,
      colors: "#4a1426 #962739 #dc4f43 #ff9a6a #ffe3b3",
      sun: [-0.55, -0.6],
      belts: 0.34,
      glow: 0.22,
    },
    motes: {
      colors: "#ff6a55 #d63a43 #ffb58a",
      shape: "petal",
      count: 95,
      drift: [-2.2, 1.7],
    },
  },
  "blue-hour": {
    sky: "#060d20 #0c1f3f #173f68 #2a6a8a #5f9fab #c4dfd6",
    seed: 345,
    grain: [0.4, 1.3],
    fold: 38,
    drift: [0.9, 0.1],
    level: -0.1,
    world: {
      x: 0,
      y: 58,
      r: 35,
      colors: "#0b1c39 #14345a #4d7f9d #cfe5e0 #fffbe6",
      sun: [0.86, -0.36],
      belts: 0.16,
      glow: 0.24,
    },
    motes: {
      colors: "#ffe9a8 #fff6d8 #a9d8e6",
      shape: "spark",
      count: 75,
      drift: [0.4, -0.5],
    },
  },
  "red-sands": {
    sky: "#1b0b1f #431531 #822b3a #c4513a #ee8d4c #ffd18a",
    seed: 420,
    grain: [0.35, 1.7],
    fold: 46,
    drift: [2.1, 0.1],
    level: -0.05,
    world: {
      x: 0,
      y: 60,
      r: 37,
      colors: "#a5303a #e0573a #ff9148 #ffc66a #fff0b8",
      sun: [0, -0.75],
      belts: 0.12,
      glow: 0.44,
    },
    motes: {
      colors: "#ffc27a #ff935a #ffe5b0",
      shape: "petal",
      count: 95,
      drift: [4.2, 0.5],
    },
  },
  "city-lights": {
    sky: "#0b0a24 #1d1450 #472080 #922c98 #e6509a #ffa9b4",
    seed: 471,
    grain: [0.9, 0.55],
    fold: 72,
    drift: [1.1, -0.5],
    level: -0.08,
    world: {
      x: 0,
      y: 58,
      r: 36,
      colors: "#16246c #2a55c0 #2fb2e8 #8ff4ee #f7ffe8",
      sun: [-0.5, 0.6],
      belts: 0.5,
      glow: 0.3,
    },
    motes: {
      colors: "#7ff3ff #ffcf7d #ff9ed2",
      shape: "spark",
      count: 105,
      drift: [-0.3, 2.6],
    },
  },
  "low-orbit": {
    sky: "#030a14 #06202c #0b4a4c #168a70 #62d39a #d8ffc9",
    seed: 498,
    grain: [1.4, 0.4],
    fold: 58,
    drift: [1.2, 0.2],
    level: -0.12,
    world: {
      x: 0,
      y: 178,
      r: 112,
      colors: "#041822 #0b3f4e #14708a #4fc0c4 #d9fff0",
      sun: [-0.2, -0.95],
      belts: 0.32,
      glow: 0.3,
    },
    motes: {
      colors: "#e8fff6 #a5f3d6 #ffe9b8",
      shape: "star",
      count: 120,
      drift: [-0.6, 0.1],
    },
  },
};
