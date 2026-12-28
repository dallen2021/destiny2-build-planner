// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  failure,
  type ItemActionCode,
  type PopupStep,
} from "@/lib/destiny/action-contract";
import { SAMPLE } from "@/lib/planner/sample";
import type { Item } from "@/lib/planner/model";
import { newer } from "./moves";
import { Planner } from "./planner";

vi.mock("./stage3d", () => ({ Stage3D: () => null }));
vi.mock("next/image", () => ({ default: () => null }));

// Nothing here reaches Bungie. The server below moves items the way it would.
const account = "4611686018000000001";
const guardian = (n: number) => "230584300900000000" + (n + 1);
const characters = SAMPLE.characters.map((c, n) => ({
  ...c,
  id: guardian(n),
}));
const [first, second] = characters;
const itemId = "6917529000000000001";

type Reply = {
  status?: number;
  body?: unknown;
  // Whether Bungie did it, whatever it answered.
  done?: boolean;
  lost?: boolean;
};
let root: Root;
let server: {
  items: Item[];
  minted: number | null;
  actions: "off" | "reauth" | "ready";
  space: number;
  // Answers in place of success, in order.
  replies: (Reply | undefined)[];
  steps: PopupStep[];
  times: number[];
  reads: number;
  open: number;
  most: number;
  // Holds every answer back until released.
  gate?: Promise<void>;
  // Keeps answering with the inventory from before.
  cached?: boolean;
  down?: boolean;
};
const sleep = (ms = 5) =>
  act(async () => new Promise((done) => setTimeout(done, ms)));
async function until(check: () => unknown, ms = 2500) {
  for (let i = 0; i < ms / 5 && !check(); i++) await sleep();
  if (!check()) throw Error("Never happened. Status: " + status());
}
const popup = () => document.querySelector<HTMLElement>(".item-popup");
const status = () =>
  (
    document.querySelector(".pop-moves .move-status") ??
    document.querySelector(".move-bar")
  )?.textContent?.replace(/\s+/g, " ") ?? "";
const button = (name: string) => {
  const found = Array.from(document.querySelectorAll("button")).find((b) =>
    (b.getAttribute("aria-label") ?? b.textContent!.trim()).startsWith(name),
  );
  if (!found) throw Error("No button " + name);
  return found;
};
const press = (target: HTMLElement) =>
  act(async () => {
    target.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    target.focus();
    target.click();
  });
const blocked = (name: string) =>
  button(name).getAttribute("aria-disabled") === "true";
const names = () => server.steps.map((s) => s.action);
const stamp = (n: number) =>
  "2026-12-28T10:00:" + String(n).padStart(2, "0") + ".1234567Z";

function apply(step: PopupStep) {
  server.items = server.items.map((i) => {
    if (i.id !== step.itemId)
      return step.action === "equip" &&
        i.isEquipped &&
        i.characterId === step.characterId &&
        i.slotName === "Kinetic Weapons"
        ? { ...i, isEquipped: false, location: "carried" }
        : i;
    if (step.action === "set-lock")
      return { ...i, state: { ...i.state, locked: step.locked } };
    if (step.action === "transfer-to-vault")
      return { ...i, location: "vault", characterId: null };
    return {
      ...i,
      characterId: step.characterId,
      isEquipped: step.action === "equip",
      location: step.action === "equip" ? "equipped" : "carried",
    };
  });
  if (server.minted != null) server.minted++;
}
const payload = () => ({
  ...SAMPLE,
  characters,
  items: server.items,
  membershipId: account,
  membershipType: 3,
  itemActions: server.actions,
  mintedAt: server.minted == null ? null : stamp(server.minted),
  itemSpace: {
    vault: server.space,
    carried: Object.fromEntries(
      characters.map((c) => [c.id, { 1498876634: 3 }]),
    ),
  },
  loadoutItems: [],
  partial: false,
  fetchedAt: new Date(0).toISOString(),
});

async function show(change: Partial<Item> = {}) {
  const base = SAMPLE.items.find((i) => i.slotName === "Kinetic Weapons")!;
  const item: Item = {
    ...base,
    id: itemId,
    itemInstanceId: itemId,
    name: "Test Rifle",
    quantity: 1,
    classType: 3,
    rarity: "Legendary",
    characterId: null,
    isEquipped: false,
    location: "vault",
    missingState: undefined,
    slot: { ...base.slot, hash: 1498876634 },
    state: {
      ...base.state,
      canEquip: true,
      canTransfer: true,
      canLock: true,
      locked: false,
    },
    ...change,
  };
  server.items = [
    ...SAMPLE.items.map((i) => ({
      ...i,
      characterId:
        characters[SAMPLE.characters.findIndex((c) => c.id === i.characterId)]
          ?.id ?? null,
    })),
    item,
  ];
  await act(async () =>
    root.render(
      <Planner signedIn membership={account} accounts={[]} view="inventory" />,
    ),
  );
  await until(() => document.querySelector(".tile"));
  await open();
}
async function open() {
  await press(
    document.querySelector<HTMLElement>('.tile[data-id="' + itemId + '"]')!,
  );
}

beforeEach(() => {
  server = {
    items: [],
    minted: 1,
    actions: "ready",
    space: 5,
    replies: [],
    steps: [],
    times: [],
    reads: 0,
    open: 0,
    most: 0,
  };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: false }),
  );
  vi.stubGlobal("scrollTo", () => {});
  let before: ReturnType<typeof payload> | undefined;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!String(url).includes("item-actions")) {
      server.reads++;
      if (server.down) return Response.json({ error: "Down" }, { status: 502 });
      if (!server.cached || !before) before = payload();
      return Response.json(before);
    }
    const step = JSON.parse(init!.body as string) as PopupStep;
    server.steps.push(step);
    server.times.push(performance.now());
    server.most = Math.max(server.most, ++server.open);
    await server.gate;
    server.open--;
    const reply = server.replies.shift();
    if (!reply || reply.done) apply(step);
    if (reply?.lost) throw new TypeError("network");
    return Response.json(reply?.body ?? { ok: true }, {
      status: reply?.status ?? 200,
    });
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});
const refuse = (code: ItemActionCode, retryAfter?: number): Reply => ({
  status: 409,
  body: failure(code, retryAfter),
});

it("compares timestamps past the millisecond, and never trusts a missing one", () => {
  expect(newer(stamp(2), stamp(1))).toBe(true);
  expect(newer(stamp(1), stamp(1))).toBe(false);
  expect(
    newer("2026-01-01T00:00:00.1234568Z", "2026-01-01T00:00:00.1234567Z"),
  ).toBe(true);
  expect(
    newer("2026-01-01T00:00:00.123Z", "2026-01-01T00:00:00.1230000Z"),
  ).toBe(false);
  expect(newer("2026-01-01T01:00:00+01:00", "2026-01-01T00:00:00Z")).toBe(
    false,
  );
  expect(newer(null, stamp(1))).toBe(false);
  expect(newer(stamp(1), null)).toBe(false);
});

it("locks an item, then shows what the new inventory says", async () => {
  await show();
  await press(button("Lock"));
  await until(() => status() === "Locked.");
  expect(server.steps).toEqual([
    {
      action: "set-lock",
      membershipId: account,
      characterId: first.id,
      itemId,
      locked: true,
    },
  ]);
  expect(server.reads).toBe(2);
  // The same button now undoes it, and kept its focus.
  expect(document.activeElement).toBe(button("Unlock"));
  expect(popup()!.textContent).toContain("Locked");
});

it("equips across Guardians one confirmed step at a time", async () => {
  await show({ location: "carried", characterId: first.id });
  await press(button("Equip on " + second.className));
  await until(() => status() === "Equipped on your " + second.className + ".");
  expect(server.steps.map((s) => [s.action, s.characterId])).toEqual([
    ["transfer-to-vault", first.id],
    ["transfer-to-character", second.id],
    ["equip", second.id],
  ]);
  expect(server.most).toBe(1);
  expect(server.times[1] - server.times[0]).toBeGreaterThan(95);
  expect(server.times[2] - server.times[1]).toBeGreaterThan(95);
  // One read at the start and one at the end.
  expect(server.reads).toBe(2);
});

it("sends one move for a double click and blocks others meanwhile", async () => {
  await show();
  let release = () => {};
  server.gate = new Promise((done) => (release = done));
  await act(async () => {
    button("Pull to " + first.className).click();
    button("Pull to " + first.className).click();
    button("Lock").click();
  });
  expect(server.steps).toHaveLength(1);
  expect(status()).toBe("Moving to your " + first.className + "…");
  expect(blocked("Lock")).toBe(true);
  await press(button("Lock"));
  expect(status()).toContain("Wait for the current move to finish.");
  expect(button("Refresh inventory").disabled).toBe(true);
  // Leaving now asks first.
  const leaving = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(leaving);
  expect(leaving.defaultPrevented).toBe(true);
  release();
  await until(() => status() === "On your " + first.className + ".");
  expect(server.steps).toHaveLength(1);
  const later = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(later);
  expect(later.defaultPrevented).toBe(false);
});

it("stops at a failure and says where the item is", async () => {
  await show({ location: "carried", characterId: first.id });
  server.replies = [undefined, refuse("location")];
  await press(button("Equip on " + second.className));
  await until(() => !blocked("Lock"));
  expect(names()).toEqual(["transfer-to-vault", "transfer-to-character"]);
  expect(status()).toContain(
    "In the vault. Go to orbit or a social space, then try again.",
  );
  await press(button("Dismiss"));
  expect(status()).toBe("");
  expect(document.activeElement?.className).toBe("pop-body");
});

it("moves nothing when a needed stop is full", async () => {
  await show({ location: "carried", characterId: first.id });
  server.space = 0;
  await press(button("Refresh inventory"));
  await open();
  await press(button("Pull to " + second.className));
  expect(status()).toBe("Make room in the vault first.");
  expect(server.steps).toEqual([]);
});

it("explains worn gear, a place it already is, and a class that can’t wear it", async () => {
  await show({ location: "equipped", isEquipped: true, characterId: first.id });
  await press(button("Send to vault"));
  expect(status()).toBe("Equip something else in that slot first.");
  await press(button("Equip on " + first.className));
  expect(status()).toBe("Already equipped on your " + first.className + ".");
  await press(button("Pull to " + second.className));
  expect(status()).toBe("Equip something else in that slot first.");
  // Worn gear can still be locked.
  expect(blocked("Lock")).toBe(false);
  expect(server.steps).toEqual([]);
});

it("says who can wear another class’s armor", async () => {
  await show({
    kind: "armor",
    classType: first.classType,
    className: first.className,
  });
  await press(button("Equip on " + second.className));
  expect(status()).toBe("Only a " + first.className + " can wear this.");
  await press(button("Send to vault"));
  expect(status()).toBe("Already in the vault.");
  expect(server.steps).toEqual([]);
});

it("treats a lost answer as unknown and never sends it again", async () => {
  await show();
  server.replies = [{ lost: true }];
  await press(button("Pull to " + first.className));
  await until(() => status().includes("Check again"));
  expect(status()).toContain("Could not confirm the action.");
  expect(server.steps).toHaveLength(1);
  expect(server.reads).toBe(2);
  await press(button("Pull to " + first.className));
  expect(server.steps).toHaveLength(1);
  // It arrives late, and the next look finds it.
  apply(server.steps[0]);
  await press(button("Check again"));
  await until(() => status() === "On your " + first.className + ".");
  expect(server.steps).toHaveLength(1);
});

it("finds out by itself when a lost answer had worked", async () => {
  await show();
  server.replies = [{ lost: true, done: true }];
  await press(button("Pull to " + first.className));
  await until(() => status() === "On your " + first.className + ".");
});

it("says the rest was not sent after a lost first step that worked", async () => {
  await show({ location: "carried", characterId: first.id });
  server.replies = [{ status: 502, body: "<html>", done: true }];
  await press(button("Pull to " + second.className));
  await until(() => !blocked("Lock"));
  expect(status()).toContain("In the vault. The rest of the move wasn’t sent.");
  expect(names()).toEqual(["transfer-to-vault"]);
});

it("does not call a move done until a newer inventory shows it", async () => {
  await show();
  server.cached = true;
  await press(button("Pull to " + first.className));
  await until(() => status().includes("Check again"));
  expect(status()).toContain(
    "On your " +
      first.className +
      ". Your inventory here hasn’t caught up yet.",
  );
  expect(blocked("Send to vault")).toBe(true);
  // The refresh button does the same check.
  server.cached = false;
  await press(button("Refresh inventory"));
  await until(
    () => status() === "Test Rifle · On your " + first.className + ".",
  );
});

it("lets the user carry on when Bungie sends no timestamp", async () => {
  server.minted = null;
  await show();
  await press(button("Lock"));
  await until(() => status().includes("Carry on"));
  expect(blocked("Send to vault")).toBe(true);
  await press(button("Carry on"));
  expect(status()).toBe("");
  expect(blocked("Unlock")).toBe(false);
});

it("keeps the result when the refresh afterwards fails", async () => {
  await show();
  server.down = true;
  await press(button("Pull to " + first.className));
  await until(() => status().includes("Check again"));
  server.down = false;
  await press(button("Check again"));
  await until(() => status() === "On your " + first.className + ".");
});

it("waits as long as Bungie asks before reading again", async () => {
  await show();
  server.replies = [refuse("busy", 1)];
  const began = performance.now();
  await press(button("Lock"));
  await until(() => status().includes("Bungie asked for a 1 second wait."));
  expect(server.reads).toBe(1);
  await until(() => server.reads === 2);
  expect(performance.now() - began).toBeGreaterThan(990);
  await until(() => !blocked("Lock"));
  expect(status()).toContain("Bungie is busy. Try again shortly.");
});

it("asks for a new sign-in when Bungie wants one", async () => {
  await show();
  server.replies = [refuse("reauth")];
  server.actions = "reauth";
  await press(button("Lock"));
  await until(() => status().includes("Sign in again"));
  await until(() => server.reads === 2);
  expect(popup()!.querySelector('a[href="/api/auth/login"]')).not.toBeNull();
  expect(server.steps).toHaveLength(1);
  await until(() => blocked("Lock"));
});

it("tells the result at the foot of the page once the popup is closed", async () => {
  await show();
  let release = () => {};
  server.gate = new Promise((done) => (release = done));
  await press(button("Pull to " + first.className));
  await press(button("Close"));
  expect(popup()).toBeNull();
  expect(status()).toBe("Test Rifle · Moving to your " + first.className + "…");
  release();
  await until(() => status().endsWith("On your " + first.className + "."));
});

it("switches everything off again when the server says so", async () => {
  server.actions = "off";
  await show();
  expect(button("Lock").disabled).toBe(true);
  expect(popup()!.textContent).toContain("Not switched on yet.");
});
