import { selectBody, type GearContent } from "./skin";
import type { DatabaseSync } from "node:sqlite";
import zlib from "node:zlib";

import { openManifestDatabase } from "../bungie/manifest-database";

/**
 * Reads Bungie's gear-asset SQLite DB (the `mobileGearAssetDataBases`).
 * Unlike the keyless Lowlines endpoint, this exposes the `gear` array on each
 * item entry — the gear-content `.js` files that hold the dye colors.
 * Use the configured key when available. Public metadata can also serve the sample.
 */

export type GearAssetEntry = {
  geometry: string[];
  textures: string[];
  gear: string[];
};

export type Triple = [number, number, number];
export type Remap = [number, number, number, number];
export type Surface = {
  worn: Triple;
  wornMetal: number;
  metal: number;
  wear: Remap;
  gloss: Remap;
  wornGloss: Remap;
  glow: Triple;
};

export type GearDye = {
  slot: number;
  cloth: boolean;
  investment: number;
  primary: Triple;
  secondary: Triple;
  // Keep legacy fields for rig1 consumers. The third material parameter
  // controls detail blending, not absolute surface roughness.
  emissive: Triple;
  metalness: number;
  roughness: number;
  surfaces?: [Surface, Surface];
  locked?: boolean;
  wisp?: boolean;
};

const signedId = (hash: number) =>
  hash > 0x7fffffff ? hash - 0x100000000 : hash;
const GEAR_CDN = (file: string) =>
  `https://www.bungie.net/common/destiny2_content/geometry/gear/${file}`;

type GearIndex = {
  db: DatabaseSync;
  lookup: ReturnType<DatabaseSync["prepare"]>;
};
let dbPromise: Promise<GearIndex | null> | null = null;

async function loadDb(): Promise<GearIndex | null> {
  const key = process.env.BUNGIE_API_KEY;
  const manifest = await fetch(
    "https://www.bungie.net/Platform/Destiny2/Manifest/",
    {
      headers: key ? { "X-API-Key": key } : {},
      cache: "no-store",
    },
  );
  if (!manifest.ok) return null;
  const manifestJson = (await manifest.json()) as {
    Response?: {
      mobileGearAssetDataBases?: { version: number; path: string }[];
    };
  };
  const dbs = manifestJson.Response?.mobileGearAssetDataBases ?? [];
  const dbPath = dbs[dbs.length - 1]?.path;
  if (!dbPath) return null;

  const archive = await fetch(`https://www.bungie.net${dbPath}`, {
    cache: "no-store",
  });
  if (!archive.ok) return null;
  const db = await openManifestDatabase(archive);
  try {
    const lookup = db.prepare(
      "SELECT json FROM DestinyGearAssetsDefinition WHERE id = ?",
    );
    return { db, lookup };
  } catch (error) {
    db.close();
    throw error;
  }
}

function getDb(): Promise<GearIndex | null> {
  if (!dbPromise) {
    dbPromise = loadDb()
      .catch(() => null)
      .then((db) => {
        if (!db) dbPromise = null;
        return db;
      });
  }
  return dbPromise;
}

function decodeBlob(value: unknown): string {
  const bytes =
    value instanceof Uint8Array
      ? Buffer.from(value)
      : Buffer.from(String(value));
  if (bytes[0] === 0x1f && bytes[1] === 0x8b)
    return zlib.gunzipSync(bytes).toString();
  return bytes.toString().replace(/\0+$/, "");
}

export async function getGearAsset(
  itemHash: number,
  female = false,
): Promise<GearAssetEntry | null> {
  const db = await getDb();
  if (!db) return null;
  const row = db.lookup.get(signedId(itemHash));
  if (!row) return null;
  const parsed = JSON.parse(decodeBlob(row.json)) as {
    gear?: string[];
    content?: GearContent[];
  };
  const content =
    parsed.content?.find((c) => /mobile/i.test(c.platform ?? "")) ??
    parsed.content?.[0] ??
    {};
  return {
    ...selectBody(content, female),
    gear: parsed.gear ?? [],
  };
}

type RawDye = {
  slot_type_index?: number;
  cloth?: boolean;
  investment_hash?: number;
  material_properties?: Record<string, unknown>;
  textures?: { diffuse?: { name?: string } };
};

type GearInfo = {
  default_dyes?: RawDye[];
  custom_dyes?: RawDye[];
  locked_dyes?: RawDye[];
};

// Content-addressed public gear files only. Concurrent pieces and the
// shader detail lookup can share a download. Never retain failed reads.
const gearFiles = new Map<string, Promise<GearInfo>>();
function readGear(file: string) {
  const prior = gearFiles.get(file);
  if (prior) return prior;
  const pending = fetch(GEAR_CDN(file), { cache: "no-store" }).then(
    async (response) => {
      if (!response.ok) throw new Error("Gear metadata unavailable");
      return (await response.json()) as GearInfo;
    },
  );
  if (gearFiles.size >= 64) gearFiles.delete(gearFiles.keys().next().value!);
  gearFiles.set(file, pending);
  void pending.catch(() => {
    if (gearFiles.get(file) === pending) gearFiles.delete(file);
  });
  return pending;
}

function tuple(value: unknown, fallback: Remap): Remap {
  if (!Array.isArray(value)) return fallback;
  return fallback.map((f, i) =>
    Number.isFinite(value[i]) ? value[i] : f,
  ) as Remap;
}
const rgb = (value: unknown, fallback: Triple): Triple =>
  tuple(value, [...fallback, 1]).slice(0, 3) as Triple;

const hasWisp = (dye: RawDye) =>
  /(?:^|_)wisp(?:_|$)/i.test(dye.textures?.diffuse?.name ?? "");

function parseDye(dye: RawDye, locked: boolean): GearDye {
  const mp = dye.material_properties ?? {};
  const primary = rgb(mp.primary_albedo_tint, [0.5, 0.5, 0.5]);
  const secondary = rgb(mp.secondary_albedo_tint, primary);
  function surface(side: string, color: Triple): Surface {
    const params = tuple(mp[side + "_material_params"], [0, 0, 0.6, 0.3]);
    const gloss = tuple(mp[side + "_roughness_remap"], [0, 1, 0, 1]);
    return {
      worn: rgb(mp[side + "_worn_albedo_tint"], color),
      metal: params[3],
      wornMetal: tuple(mp[side + "_worn_material_parameters"], params)[3],
      wear: tuple(mp[side + "_wear_remap"], [1, 0, 0, 1]),
      gloss,
      wornGloss: tuple(mp[side + "_worn_roughness_remap"], gloss),
      glow: rgb(mp[side + "_emissive_tint_color"], [1, 1, 1]),
    };
  }
  const main = surface("primary", primary);
  return {
    slot: dye.slot_type_index ?? 0,
    cloth: Boolean(dye.cloth),
    investment: dye.investment_hash ?? 0,
    primary,
    secondary,
    emissive: main.glow,
    metalness: main.metal,
    roughness: tuple(mp.primary_material_params, [0, 0, 0.6, 0.3])[2],
    surfaces: [main, surface("secondary", secondary)],
    ...(locked && { locked: true }),
    ...(hasWisp(dye) && { wisp: true }),
  };
}

function dyeSet(info: GearInfo) {
  return info.default_dyes?.length
    ? info.default_dyes
    : (info.custom_dyes ?? []);
}

export async function getGearDyes(files: string[]): Promise<GearDye[]> {
  const info = await Promise.all(
    files.map((file) => readGear(file).catch(() => null)),
  );
  return info.flatMap((entry) =>
    entry
      ? [
          ...(entry.locked_dyes ?? []).map((d) => parseDye(d, true)),
          ...dyeSet(entry).map((d) => parseDye(d, false)),
        ]
      : [],
  );
}

export async function getItemDyes(itemHash: number) {
  const asset = await getGearAsset(itemHash);
  return asset?.gear.length ? getGearDyes(asset.gear) : [];
}

// Only a named wisp is an emission pattern. Ordinary metal and cloth
// detail maps must never light up an unrelated layer.
export async function getShaderDetail(shaderHash: number) {
  const asset = await getGearAsset(shaderHash);
  if (!asset?.gear.length || !asset.textures.length) return null;
  const info = await readGear(asset.gear[0]);
  const name = dyeSet(info).find(hasWisp)?.textures?.diffuse?.name;
  return name ? { textures: asset.textures, name } : null;
}

/**
 * Among an item's socket plug hashes, find the equipped shader — the plug whose
 * gear-asset entry carries dye gear files but no geometry (armor/ornaments have
 * geometry; shaders are dye-only).
 */
export async function findShader(plugHashes: number[]): Promise<number | null> {
  for (const hash of plugHashes) {
    if (!hash) continue;
    const asset = await getGearAsset(hash);
    if (asset && asset.gear.length > 0 && asset.geometry.length === 0) {
      return hash;
    }
  }
  return null;
}
