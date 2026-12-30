// Read the scripts Next actually assigns to the home page and worker. No
// server, network, account, Playwright install, or machine timing required.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const build = resolve(".next");
const read = (file) => readFileSync(resolve(build, file));
await import(
  pathToFileURL(resolve(build, "server/app/page_client-reference-manifest.js"))
);
const home = globalThis.__RSC_MANIFEST["/page"].entryJSFiles;
const routes = Object.keys(home).filter((name) =>
  /\/src\/app\/(layout|page)$/.test(name),
);
if (routes.length !== 2) throw Error("Check Next home manifest format");
const root = JSON.parse(read("build-manifest.json")).rootMainFiles;
const startup = new Set([...root, ...routes.flatMap((name) => home[name])]);
const worker = new Set();
function check(label, files, rawLimit, gzipLimit) {
  if (!files.size) throw Error("No chunks detected for " + label);
  let raw = 0,
    zipped = 0;
  for (const file of files) {
    const bytes = read(file);
    raw += bytes.length;
    zipped += gzipSync(bytes).length;
  }
  console.log(label, raw, "bytes,", zipped, "gzip");
  if (raw > rawLimit || zipped > gzipLimit) {
    throw Error(
      label +
        " exceeded " +
        rawLimit +
        " bytes or " +
        gzipLimit +
        " gzip. Inspect new dependencies.",
    );
  }
}

// Current Turbopack writes the worker bootstrap and its dependency list
// together. Fail loudly if the format changes rather than measuring zero.
for (const file of startup) {
  const source = read(file).toString();
  const bootstrap =
    /"(static\/chunks\/turbopack-worker-[^"]+\.js)",(\[[^\]]+\])/g;
  for (const [, runtime, deps] of source.matchAll(bootstrap)) {
    worker.add(runtime);
    for (const dep of JSON.parse(deps)) worker.add(dep);
  }
}
check("Planner entry", startup, 1_550_000, 455_000);
check("Optimizer worker including bootstrap", worker, 100_000, 33_000);
