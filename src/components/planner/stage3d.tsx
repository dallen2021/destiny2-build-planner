"use client";
import { useMemo, useState } from "react";
import { GearCanvas } from "@/components/render/guardian-canvas";
import type { Item } from "@/lib/planner/model";
import { Select } from "./parts";

// Curated visual previews from the public item manifest. Ownership is irrelevant.
const shaders = [
  [2171727442, "Rivalry Blacksand"],
  [3236196104, "Luminous Void"],
  [2173688423, "Bitterpearl"],
  [2173837803, "Gambit Jadestone"],
  [1422712818, "Calus’s Selected"],
  [2653012761, "Superblack"],
  [3818755493, "Iridescent Coral"],
  [3470260969, "Chatterwhite"],
  [1284563767, "Midnight Talons"],
] as const;

export function Stage3D({ armor }: { armor: Item[] }) {
  const [shader, set] = useState("");
  const pieces = useMemo(
    () =>
      armor.map((i) => ({
        hash: String(i.renderHash ?? i.itemHash),
        dyes: shader ? undefined : i.appliedDyes,
        shader:
          shader ||
          i.sockets
            .find((s) => s.isEnabled && s.category === "shader")
            ?.plugHash.toString() ||
          null,
      })),
    [armor, shader],
  );
  return (
    <>
      <div className="scene">
        <GearCanvas items={pieces} fill={1.28} />
      </div>
      <div className="pref-row">
        Preview shader
        <Select label="Preview shader" value={shader} onChange={set}>
          <option value="">Current appearance</option>
          {shaders.map(([hash, name]) => (
            <option key={hash} value={hash}>
              {name}
            </option>
          ))}
        </Select>
      </div>
      <p className="muted">
        Experimental preview of your draft armor. Drag to rotate. Materials,
        dyes and fit may differ in-game. Nothing is applied.
      </p>
    </>
  );
}
