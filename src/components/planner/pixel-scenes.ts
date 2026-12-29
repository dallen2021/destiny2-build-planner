import blueHour from "./pixel-looks/blue-hour";
import cityLights from "./pixel-looks/city-lights";
import dreamingCity from "./pixel-looks/dreaming-city";
import europa from "./pixel-looks/europa";
import lastCity from "./pixel-looks/last-city";
import lowOrbit from "./pixel-looks/low-orbit";
import nessus from "./pixel-looks/nessus";
import noise from "./pixel-looks/noise";
import redSands from "./pixel-looks/red-sands";
import starfall from "./pixel-looks/starfall";
import traveler from "./pixel-looks/traveler";

// The planner's pixel backgrounds. Everything about how one looks is in its own
// file in pixel-looks. An ID stays the same for good, because saved choices and
// shared links use it.
export const themes = [
  { id: "starfall", label: "Starfall" },
  { id: "traveler", label: "The Traveler", group: "Destiny 2" },
  { id: "last-city", label: "The Last City", group: "Destiny 2" },
  { id: "dreaming-city", label: "Dreaming City", group: "Destiny 2" },
  { id: "europa", label: "Europa", group: "Destiny 2" },
  { id: "nessus", label: "Nessus", group: "Destiny 2" },
  { id: "red-sands", label: "Mars", group: "Destiny 2" },
  { id: "city-lights", label: "Neomuna", group: "Destiny 2" },
  { id: "blue-hour", label: "Blue Hour", group: "Deep space" },
  { id: "low-orbit", label: "Low Orbit", group: "Deep space" },
  { id: "black", label: "Black", group: "Simple" },
  { id: "dark-blue", label: "Dark blue", group: "Simple" },
  { id: "noise", label: "Noise", group: "Simple" },
] as const;
export type Theme = (typeof themes)[number]["id"];
// One color and nothing to draw.
export const flat: Partial<Record<Theme, string>> = {
  black: "#000000",
  "dark-blue": "#0e1828",
};
export type Painted = Exclude<Theme, "black" | "dark-blue">;

export type Look = {
  // Color ramps from dark to bright. Each is spread over a few steps.
  palette: string[];
  // The body of the shader. It must define vec3 scene(vec2 p).
  paint: string;
  // Where the picker's picture looks: how close together the main shapes are,
  // and how far down they sit.
  thumb?: [number, number];
  scene: Scene;
};

// A plainer version of the picture for browsers without WebGL, in the same
// colors. The motes are shared by both painters. One unit is about five screen
// pixels on a laptop. x counts from the Guardian, y from the top.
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
    // A glowing wedge cut into it, from the middle of its foot.
    portal?: { x: number; y: number; w: number; h: number; colors: string };
  };
  // Ground along the bottom, or a row of towers.
  land?: {
    // Color stops from its foot to its top edge.
    colors: string;
    // Where it tops out, and how far it dips from there.
    y: number;
    drop: number;
    towers?: boolean;
  };
  motes: {
    colors: string;
    shape: "star" | "flake" | "petal" | "spark";
    count: number;
    drift: [number, number];
  };
};

export const looks: Record<Painted, Look> = {
  starfall,
  traveler,
  "last-city": lastCity,
  "dreaming-city": dreamingCity,
  europa,
  nessus,
  "red-sands": redSands,
  "city-lights": cityLights,
  "blue-hour": blueHour,
  "low-orbit": lowOrbit,
  noise,
};
