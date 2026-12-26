// Run with npm run render:horizon from the repository root.
import sharp from "sharp";
import { renderStarfall } from "./landscapes/starfall.mjs";
import { W, H, pixels, begin } from "./landscapes/raster.mjs";
import { blueHour, redSands, cityLights, lowOrbit } from "./landscapes/landscapes.mjs";
import { lastCity, europa, dreamingCity, nessus } from "./landscapes/destinations.mjs";

for (const [name, draw] of Object.entries({
  "blue-hour": blueHour,
  "red-sands": redSands,
  "city-lights": cityLights,
  "low-orbit": lowOrbit,
  "last-city": lastCity,
  europa,
  "dreaming-city": dreamingCity,
  nessus,
})) {
  begin(5991);
  draw();
  await sharp(pixels, { raw: { width: W, height: H, channels: 3 } })
    .webp({ lossless: true, effort: 6 })
    .toFile("public/planner/" + name + ".webp");
}

await renderStarfall();
