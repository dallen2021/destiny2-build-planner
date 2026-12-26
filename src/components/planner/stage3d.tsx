"use client";
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Horizon, useSkyMotion, type Theme } from "./horizon";
import {
  Pause,
  Play,
  Focus,
  Palette,
  Rotate3D,
  PersonStanding,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Pose } from "@/lib/render/pose";
import type { Item } from "@/lib/planner/model";
import { ClassIcon, Select } from "./parts";

const GearCanvas = dynamic(
  () => import("@/components/render/guardian-canvas").then((m) => m.GearCanvas),
  { ssr: false },
);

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

export function Stage3D({
  armor,
  theme,
  female,
  poster,
}: {
  armor: Item[];
  theme: Theme;
  female: boolean;
  poster?: string;
}) {
  const { moving, toggleMotion } = useSkyMotion(theme);
  const [pose, setPose] = useState<Pose>("relaxed");
  const [zoom, setZoom] = useState(false);
  const [reset, setReset] = useState(0);
  const [shader, setShader] = useState("");
  const showPoster = poster && pose === "relaxed" && !zoom && !shader;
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
      <Horizon theme={theme} moving={moving} />
      <section className="showcase" aria-label="Guardian in 3D">
        <div className="ground-shadow" />
        <div className="guardian">
          {!showPoster && (
            <div className="await-armor">
              <ClassIcon
                cls={armor.find((i) => i.classType !== 3)?.classType ?? null}
              />
            </div>
          )}
          {showPoster && (
            <div
              className="guardian-poster"
              style={{
                backgroundImage: "url(/planner/" + poster + "-rest.webp)",
              }}
            />
          )}
          <GearCanvas
            items={pieces}
            pose={pose}
            female={female}
            fill={1.075}
            reset={reset}
            zoom={zoom}
          />
        </div>
        <div className="camera-tools">
          <button
            className="tool-icon motion-switch"
            onClick={toggleMotion}
            aria-label={moving ? "Pause background" : "Animate background"}
            title={moving ? "Pause background" : "Animate background"}
          >
            {moving ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button
            className="tool-icon"
            aria-label={zoom ? "Zoom out" : "Zoom in"}
            title={zoom ? "Zoom out" : "Zoom in"}
            onClick={() => setZoom(!zoom)}
          >
            {zoom ? <ZoomOut size={17} /> : <ZoomIn size={17} />}
          </button>
          <button
            className="tool-icon"
            aria-label="Reset camera"
            title="Reset camera"
            onClick={() => {
              setReset((n) => n + 1);
              setZoom(false);
            }}
          >
            <Focus size={17} />
          </button>
        </div>
        <div className="appearance">
          <Select
            label="Guardian pose"
            value={pose}
            onChange={(v) => setPose(v as Pose)}
            icon={<PersonStanding size={18} />}
          >
            <option value="relaxed">Relaxed</option>
            <option value="ready">Ready</option>
            <option value="original">Original</option>
          </Select>
          <span
            className="drag-tip"
            title="Drag to rotate or use the left and right arrow keys"
          >
            <Rotate3D size={18} />
            <small>Drag to rotate</small>
          </span>
          <Select
            label="Preview shader"
            value={shader}
            onChange={setShader}
            icon={<Palette size={15} />}
          >
            <option value="">Equipped</option>
            {shaders.map(([hash, name]) => (
              <option key={hash} value={hash}>
                {name}
              </option>
            ))}
          </Select>
        </div>
      </section>
    </>
  );
}
