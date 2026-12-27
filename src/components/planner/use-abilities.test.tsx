// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useAbilityChunk } from "./use-abilities";

const load = vi.hoisted(() => ({ broken: true }));
vi.mock("./abilities", () => {
  if (load.broken) throw Error("offline");
  return { Abilities: () => null };
});
afterEach(() => vi.unstubAllGlobals());

it("reports a failed download and loads it on a retry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let state!: ReturnType<typeof useAbilityChunk>;
  function Probe() {
    const chunk = useAbilityChunk(true);
    return (
      <button
        ref={() => {
          state = chunk;
        }}
      />
    );
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));
  await vi.waitFor(() => act(async () => expect(state.failed).toBe(true)));
  expect(state.chunk).toBeUndefined();
  load.broken = false;
  vi.resetModules();
  await act(async () => state.retry());
  expect(state.failed).toBe(false);
  expect(state.chunk).toBeDefined();
  act(() => root.unmount());
});
