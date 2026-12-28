// The planner's pixel backgrounds. The motes are shared by both painters. The
// rest is a plainer version of each scene, in the same colors, for browsers
// without WebGL. One unit is about five screen pixels on a laptop. x counts
// from the Guardian, y from the top.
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
    sky: "#060a18 #131c4a #232c78 #3a3d9c #5b50bd #bf9cf0",
    seed: 0,
    grain: [0.8, 1.1],
    fold: 60,
    drift: [1.1, 0.4],
    level: -0.04,
    world: {
      x: 49,
      y: 53,
      r: 25,
      colors: "#071326 #174a86 #58aee0 #a0dcf5 #e8fbff",
      sun: [-0.62, -0.6],
      belts: 0.22,
      glow: 0.34,
      ring: "#4b4166 #bfa9b3 #ecd9c6",
    },
    motes: {
      colors: "#cfe4ff #ffe3b0 #b9a6ff",
      shape: "star",
      count: 120,
      drift: [-0.5, 0.12],
    },
  },
  "last-city": {
    sky: "#130f2c #45265f #743665 #a94c62 #f29c5e #ffc97d",
    seed: 77,
    grain: [0.45, 1.5],
    fold: 40,
    drift: [1.3, 0.1],
    level: -0.06,
    world: {
      x: -37,
      y: 61,
      r: 41,
      colors: "#3a3252 #978089 #c7ab9f #ead2b8 #fffdf4",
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
    sky: "#060c1a #0e2c49 #17496b #11786a #2bb396 #b9efe6",
    seed: 151,
    grain: [1.5, 0.35],
    fold: 52,
    drift: [1.5, 0.1],
    level: -0.05,
    world: {
      x: -43,
      y: 57,
      r: 23,
      colors: "#101a33 #46597f #7486a5 #a9b8cb #ffffff",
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
    sky: "#0a0820 #21154c #3b2373 #623899 #9356b8 #eab2de",
    seed: 219,
    grain: [0.8, 0.9],
    fold: 78,
    drift: [0.7, -0.6],
    level: -0.05,
    world: {
      x: 0,
      y: 76,
      r: 45,
      colors: "#145f85 #1f95ab #51ccc8 #a3f4e0 #ffffff",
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
    sky: "#061a20 #0a3036 #115052 #1c7a74 #35a693 #bdefd0",
    seed: 288,
    grain: [0.7, 0.9],
    fold: 66,
    drift: [0.9, 0.3],
    level: -0.05,
    world: {
      x: 51,
      y: 55,
      r: 22,
      colors: "#21080f #7e1d2e #b9333a #e65f4c #ffd3a6",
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
    sky: "#07142a #0c2445 #143b63 #215a80 #6fa9b2 #ffe4b4",
    seed: 345,
    grain: [0.4, 1.3],
    fold: 38,
    drift: [0.9, 0.1],
    level: -0.1,
    world: {
      x: 60,
      y: 83,
      r: 39,
      colors: "#07101f #1b3355 #3d5f80 #ffe4b4 #fffbea",
      sun: [-0.68, -0.72],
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
    sky: "#1c0b1c #341226 #5d1b2c #8f2c30 #c04a35 #f8a355",
    seed: 420,
    grain: [0.35, 1.7],
    fold: 46,
    drift: [2.1, 0.1],
    level: -0.05,
    world: {
      x: -33,
      y: 80,
      r: 45,
      colors: "#c04a35 #e5743f #f8a355 #ffce80 #fff0bd",
      sun: [0, -0.4],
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
    sky: "#0a0920 #181244 #301a69 #562388 #8c2e9d #f474b4",
    seed: 471,
    grain: [0.9, 0.55],
    fold: 72,
    drift: [1.1, -0.5],
    level: -0.08,
    world: {
      x: 24,
      y: 99,
      r: 62,
      colors: "#070b1e #0b2a54 #0f4f8a #35bfe0 #8bf0f2",
      sun: [-0.9, -0.4],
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
    sky: "#050810 #0a2740 #07413a #0c6d5a #21a67c #a4f0b8",
    seed: 498,
    grain: [1.4, 0.4],
    fold: 58,
    drift: [1.2, 0.2],
    level: -0.12,
    world: {
      x: 14,
      y: 325,
      r: 235,
      colors: "#061423 #0a2740 #0f4262 #18668a #6cc6cd",
      sun: [0.5, -0.8],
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
