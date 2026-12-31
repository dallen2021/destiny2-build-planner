"use client";
import { useEffect, useMemo, useState } from "react";
import { GearCanvas } from "@/components/render/guardian-canvas";
import { Horizon, useSkyMotion, type Theme } from "./horizon";
import {
  Pause,
  Play,
  Palette,
  Rotate3D,
  PersonStanding,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Pose } from "@/lib/render/pose";
import type { Item } from "@/lib/planner/model";
import { ClassIcon, GameImage, Select } from "./parts";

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

const shaderSocket = (item: Item) =>
  item.sockets.find((s) => s.isEnabled && s.category === "shader");

// Both default plugs in the public manifest lack palettes. Their colors
// come with the mesh, even when the socket label is missing or translated.
function armorShader(item: Item) {
  const plug = shaderSocket(item);
  if (
    !plug?.plugHash ||
    plug.plugHash === 2325217837 ||
    plug.plugHash === 4248210736 ||
    /^(?:Default Shader|Empty Shader Socket)$/i.test(plug.name)
  )
    return null;
  return String(plug.plugHash);
}

export function Stage3D({
  armor,
  theme,
  female,
  poster,
  onFirstFrame,
}: {
  armor: Item[];
  theme: Theme;
  female: boolean;
  poster?: string;
  onFirstFrame?: () => void;
}) {
  const { moving, toggleMotion } = useSkyMotion(theme);
  // Prioritize the visible Guardian. A slow asset, an offscreen model or a
  // user-initiated theme preview must not block the background indefinitely.
  const [firstTheme] = useState(theme);
  useEffect(() => {
    if (!onFirstFrame) return;
    const timer = setTimeout(onFirstFrame, 5000);
    return () => clearTimeout(timer);
  }, [onFirstFrame]);
  const motionLabel = moving
    ? "Pause background and shaders"
    : "Animate background and shaders";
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
        shader: shader || armorShader(i),
      })),
    [armor, shader],
  );
  // The armor may be a draft, so nothing here says equipped.
  // The shader on every piece, or none when they differ or Bungie names none.
  const worn = armor.map(shaderSocket);
  const own = worn.every((s) => s?.plugHash === worn[0]?.plugHash)
    ? worn[0]
    : undefined;
  const mixed = !own && worn.some(Boolean);
  // Only the game's own icon. The list above has names and no pictures.
  const swatch = shader
    ? worn.find((s) => String(s?.plugHash) === shader)?.icon
    : own?.icon;
  return (
    <>
      <Horizon
        theme={theme}
        moving={moving}
        pending={!!onFirstFrame && firstTheme === theme}
      />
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
            onFirstFrame={onFirstFrame}
            items={pieces}
            moving={moving}
            pose={pose}
            female={female}
            fill={1.075}
            reset={reset}
            zoom={zoom}
          />
        </div>
        <div className="stage-tools">
          <div className="stage-strip" role="group" aria-label="Guardian view">
            <Select
              label="Preview shader"
              value={shader}
              onChange={setShader}
              icon={
                <span className="shader-swatch">
                  <GameImage path={swatch} fallback={<Palette size={16} />} />
                </span>
              }
            >
              <option value="">
                {own?.name
                  ? own.name + " (on armor)"
                  : mixed
                    ? "Armor’s shaders"
                    : "Armor’s shader"}
              </option>
              {shaders.map(([hash, name]) => (
                <option key={hash} value={hash}>
                  {name}
                </option>
              ))}
            </Select>
            <button
              type="button"
              className="stage-restore"
              title="Restore the armor’s shader, relaxed pose and default view"
              onClick={() => {
                setShader("");
                setPose("relaxed");
                setZoom(false);
                setReset((n) => n + 1);
              }}
            >
              <RotateCcw size={15} aria-hidden="true" />
              Restore
            </button>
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
              title="Reset camera. Drag the Guardian or use the arrow keys to rotate."
              onClick={() => {
                setReset((n) => n + 1);
                setZoom(false);
              }}
            >
              <Rotate3D size={17} />
            </button>
            <button
              className="tool-icon motion-switch"
              onClick={toggleMotion}
              aria-label={motionLabel}
              title={motionLabel}
            >
              {moving ? <Pause size={15} /> : <Play size={15} />}
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
