import type { Look } from "../pixel-scenes";

const look: Look = {
  palette: ["#000000 #0b0b0c #19191b #2b2b2e #434347 #626268 #85858c"],
  paint: `
vec3 scene(vec2 p) {
  p -= look * 1.2;
  // Drops fall one after another and spread as rings that bend the noise.
  vec2 push = vec2(0);
  float crest = 0.;
  for (float i = 0.; i < 4.; i++) {
    float time = t / 11. + i * .25, drop = floor(time), age = fract(time);
    vec2 d = p - vec2((rnd(vec2(drop, i)) - .5) * 260., rnd(vec2(i + 9., drop)) * 170.);
    float far = length(d) + .01, off = far - age * 170.;
    float wave = sin(off * .3) * glow(off, 24.) * smoothstep(0., .06, age) * (1. - age);
    push += d / far * wave * 7.;
    crest += wave;
  }
  vec2 q = p + push;
  float slow = tex(q * .9 + vec2(t * .9, -t * .4), 150.).r;
  float fine = tex(q * 1.1 + vec2(-t * .7, t * .6) + slow * 30., 60.).a;
  float grit = rnd(floor(q / unit) + 700.);
  float v = (slow * .75 + fine * .6 - .5) * 1.25 + (grit - .5) * .3 + crest * .42;
  return hex(0x85858c) * clamp(v, 0., 1.);
}`,
  thumb: [0.86, 0],
  scene: {
    sky: "#000000 #0b0b0c #19191b #2b2b2e #434347 #626268",
    seed: 120,
    grain: [1.4, 1.4],
    fold: 34,
    drift: [1.4, 0.8],
    level: 0,
    world: {
      x: 0,
      y: 0,
      r: 0,
      colors: "#19191b #626268",
      sun: [0, 0],
      belts: 0,
      glow: 0,
    },
    motes: {
      colors: "#434347 #626268 #85858c",
      shape: "spark",
      count: 0,
      drift: [0, 0],
    },
  },
};
export default look;
