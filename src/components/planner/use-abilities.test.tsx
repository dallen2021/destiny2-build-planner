// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useAbilityChunk } from "./use-abilities";

vi.mock("./abilities", () => {
  throw Error("offline");
});
afterEach(() => vi.unstubAllGlobals());

it("reports a failed download", async () => {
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
  act(() => root.unmount());
});
