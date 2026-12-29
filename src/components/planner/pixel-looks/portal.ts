// The way into the Pale Heart, a wedge cut into the Traveler.
export const portalPalette = [
  "#1c0f24 #4a1f4c #8c3c78 #cf6fa8 #f0a9cc #ffe6f4",
  "#2a2a78 #5a5ad0 #9a94f6 #d6ccff",
  "#2c2438 #5a4a6c #94829f #cdbfd2",
];
// The same colors for browsers without WebGL.
export const portalColors = "#4a1f4c #8c3c78 #cf6fa8 #9a94f6 #ffe6f4";

// d counts from the middle of the foot. Returns how far inside the wedge that
// is, in scene units. The tip leans a little to the right.
export const portalPaint = `
float wedge(vec2 d, vec2 span) {
  float up = -d.y / span.y, x = d.x - up * span.x * .1;
  float worn = (tex(d * 1.3 + 50., 38.).b - .45) * span.x * .07;
  return min(-d.y, (.5 * (1. - up) * span.x - abs(x)) * .9) + worn;
}
// Light folded down the middle like a kaleidoscope, always slowly rising.
vec3 portal(vec2 d, vec2 span, float inside) {
  float up = -d.y / span.y, x = abs(d.x - up * span.x * .1) / span.x;
  vec2 m = vec2(x, up) * 60.;
  float slow = tex(m * vec2(1.2, 1.) + vec2(20., t * .5), 64.).r - .5;
  vec2 q = m + slow * vec2(12., 9.);
  // Bright threads over glowing gas, finer toward the edges.
  float threads = tex(q * 1.5 + vec2(0, t * .7), 44.).g, lace = tex(q * 2.6 + vec2(31., t * 1.1), 40.).g;
  float gas = tex(m * 1.4 - slow * 16. + vec2(70, t * .35), 66.).a;
  // Rosettes sit in the corners, halfway up and near the tip.
  float rose = 0.;
  for (float i = 0.; i < 3.; i++) {
    vec2 o = m - (i < 1. ? vec2(21, 7) : i < 2. ? vec2(13.5, 25) : vec2(0, 42));
    float far = length(o), size = i < 1. ? 7.5 : 5.5;
    rose += glow(far, size) * (.62 + .38 * cos(far * 1.9 - t * .5 + tex(m * 2.2, 30.).b * 5.));
  }
  float core = glow(length((m - vec2(0, 17)) * vec2(1.5, .8)), 13.);
  float v = gas * .5 - .08 + smoothstep(.34, .7, threads) * .5 + smoothstep(.36, .72, lace) * .42 + core * .2 + rose * .2;
  v = mix(v, .34 + v * .3, glow(inside, 1.4) * .7);
  vec3 pink = ramp(hex(0x4a1f4c), hex(0xcf6fa8), hex(0xf0a9cc), hex(0xffe6f4), v);
  vec3 blue = ramp(hex(0x2a2a78), hex(0x5a5ad0), hex(0x9a94f6), hex(0xffe6f4), v);
  float cool = smoothstep(.4, .62, tex(q * 1.1 + 33., 74.).r * .8 + core * .22 + .06) * (1. - smoothstep(30., 50., m.y) * .7);
  return mix(pink, blue, clamp(cool - rose * .9, 0., 1.) * .85);
}
// Sets the wedge into a shell color, with its dark cut sides and its light.
vec3 pierced(vec3 shell, vec2 d, vec2 span) {
  float inside = wedge(d, span), out_ = max(0., -inside);
  float grey = dot(shell, vec3(.3, .6, .1));
  shell = mix(shell, ramp(hex(0x2c2438), hex(0x5a4a6c), hex(0x94829f), hex(0xcdbfd2), grey), glow(out_, span.x * .4) * .8);
  shell = mix(shell, hex(0x1c0f24), glow(out_, span.x * .06) * .85 * (1. - smoothstep(-span.y * .12, span.y * .04, d.y)));
  shell = mix(shell, hex(0xcf6fa8), glow(out_, span.x * .13) * .22);
  return mix(shell, portal(d, span, inside), edge(inside));
}
`;
