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
import { guardianName, newer, settle, type Move } from "./moves";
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
  // A newer inventory exists, whether or not anything moved.
  newer?: boolean;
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
  // Seconds a 429 on the inventory asks for.
  limit?: number;
  // An answer to the next read in place of the current inventory.
  next?: object;
};
const sleep = (ms = 5) =>
  act(async () =>
    vi.isFakeTimers()
      ? void (await vi.advanceTimersByTimeAsync(ms))
      : new Promise<void>((done) => setTimeout(done, ms)),
  );
// Only the test moves the clock on, so a slow machine can't use up a wait.
const holdClock = () =>
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
async function until(check: () => unknown, ms = 2500) {
  for (let i = 0; i < ms / 5 && !check(); i++) await sleep();
  if (!check()) throw Error("Never happened. Status: " + status());
}
const popup = () => document.querySelector<HTMLElement>(".item-popup");
const status = () =>
  (
    document.querySelector(".pop-moves [role=status]") ??
    document.querySelector(".move-bar[role=status]")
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
let people = characters;
const payload = () => ({
  ...SAMPLE,
  characters: people,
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
  people = characters;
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
      if (server.limit)
        return Response.json(
          { error: "Bungie is busy." },
          { status: 429, headers: { "Retry-After": "" + server.limit } },
        );
      await server.gate;
      if (server.next) {
        const next = server.next;
        server.next = undefined;
        return Response.json(next);
      }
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
    if (reply?.newer) server.minted!++;
    if (reply?.lost) throw new TypeError("network");
    return Response.json(reply?.body ?? { ok: true }, {
      status: reply?.status ?? 200,
    });
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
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

it("keeps the result in view when moves are switched off halfway", async () => {
  await show({ location: "carried", characterId: first.id });
  server.replies = [undefined, refuse("off")];
  // Don't race the 100 ms transfer gap. Hold the in-flight response until
  // the next inventory read is guaranteed to reflect the server switch.
  let release = () => {};
  server.gate = new Promise((done) => (release = done));
  await press(button("Pull to " + second.className));
  expect(server.steps).toHaveLength(1);
  server.actions = "off";
  release();
  await until(() => status().includes("Dismiss"));
  expect(status()).toContain("In the vault. In-game item actions are off.");
  expect(blocked("Lock")).toBe(true);
  await press(button("Dismiss"));
  expect(popup()!.textContent).toContain("Not switched on yet.");
});

it.each([
  ["Pull to " + first.className],
  ["Equip on " + first.className],
  ["Lock"],
])("does not trust a newer inventory without the change: %s", async (name) => {
  await show(
    name.startsWith("Equip")
      ? { location: "carried", characterId: first.id }
      : {},
  );
  server.replies = [{ lost: true, newer: true }];
  await press(button(name));
  await until(() => status().includes("Check again"));
  expect(status()).toContain("Could not confirm the action.");
  expect(server.steps).toHaveLength(1);
});

it("confirms a move only from the same account", () => {
  const data = {
    ...payload(),
    items: [{ ...SAMPLE.items[0], id: itemId, location: "vault" as const }],
  };
  const move: Move = {
    id: itemId,
    name: "Test Rifle",
    steps: [
      {
        action: "transfer-to-vault",
        membershipId: account,
        characterId: first.id,
        itemId,
      },
    ] as PopupStep[],
    since: stamp(0),
    confirmed: 1,
    state: "checking",
  };
  expect(settle(move, data).state).toBe("settled");
  expect(settle(move, { ...data, membershipId: "2" }).state).toBe("unsure");
  expect(settle({ ...move, since: stamp(1) }, data).state).toBe("unsure");
});

it("stops when the account changes", async () => {
  await show({ location: "carried", characterId: first.id });
  server.replies = [undefined, refuse("account")];
  await press(button("Equip on " + second.className));
  await until(() => status().includes("Dismiss"));
  expect(names()).toEqual(["transfer-to-vault", "transfer-to-character"]);
  expect(status()).toContain("The selected Destiny account changed.");
});

it("stays blocked after a stopped move the inventory does not show yet", async () => {
  await show({ location: "carried", characterId: first.id });
  server.cached = true;
  server.replies = [undefined, refuse("location")];
  await press(button("Equip on " + second.className));
  await until(() => status().includes("Check again"));
  expect(status()).toContain("Your inventory here hasn’t caught up yet.");
  expect(blocked("Send to vault")).toBe(true);
  server.cached = false;
  await press(button("Check again"));
  await until(() => !blocked("Lock"));
  expect(status()).toContain("In the vault. Go to orbit");
});

it("does not claim where an item is after a lost later answer", async () => {
  await show({ location: "carried", characterId: first.id });
  server.cached = true;
  server.replies = [undefined, { lost: true, done: true }];
  await press(button("Pull to " + second.className));
  await until(() => status().includes("Check again"));
  expect(status()).toContain("Last confirmed: in the vault.");
});

it("waits between steps and before reading when a success asks for it", async () => {
  await show();
  server.replies = [
    { body: { ok: true, retryAfter: 1 }, done: true },
    { body: { ok: true, retryAfter: 1 }, done: true },
  ];
  await press(button("Equip on " + first.className));
  await until(() => status().includes("Bungie asked for a 1 second wait."));
  expect(status()).toContain("On your " + first.className + ".");
  await until(() => server.steps.length === 2);
  expect(server.times[1] - server.times[0]).toBeGreaterThan(990);
  await until(() => server.reads === 2);
  expect(performance.now() - server.times[1]).toBeGreaterThan(990);
  await until(() => status().startsWith("Equipped on your "));
});

it("sends nothing while Bungie asked the inventory to wait", async () => {
  await show();
  holdClock();
  server.limit = 1;
  await press(button("Refresh inventory"));
  await open();
  await until(() => server.reads === 2 && blocked("Lock"));
  await press(button("Lock"));
  expect(status()).toContain("Bungie asked for a short wait.");
  expect(server.steps).toEqual([]);
  server.limit = undefined;
  await sleep(900);
  expect(blocked("Lock")).toBe(true);
  await sleep(100);
  expect(blocked("Lock")).toBe(false);
  // The reason is gone with the wait.
  expect(status()).toBe("");
});

it("lets the wait pass before checking again", async () => {
  await show();
  holdClock();
  server.limit = 1;
  await press(button("Pull to " + first.className));
  await until(() => status().includes("Check again"));
  server.limit = undefined;
  await press(button("Check again"));
  expect(status()).toContain("Bungie asked for a 1 second wait.");
  await until(() => status() === "On your " + first.className + ".");
  expect(server.reads).toBe(3);
});

it("ignores an older inventory but not what it says about sign-in", async () => {
  await show();
  const old = { ...payload(), mintedAt: stamp(0), itemActions: "reauth" };
  await press(button("Pull to " + first.className));
  await until(() => status() === "On your " + first.className + ".");
  server.next = old;
  await press(button("Refresh inventory"));
  await open();
  await until(() => blocked("Lock"));
  expect(popup()!.textContent).toContain(first.className + " ·");
  // The way to sign in is there without pressing anything, and stays.
  const link = () => popup()!.querySelectorAll('a[href="/api/auth/login"]');
  expect(link()).toHaveLength(1);
  await press(button("Lock"));
  expect(link()).toHaveLength(1);
  expect(server.steps).toHaveLength(1);
});

it.each([
  ["a success", undefined],
  ["a lost answer", { lost: true, done: true }],
])(
  "checks a move after %s against the inventory on screen",
  async (_, reply) => {
    await show(); // unlocked at 1
    server.replies = [reply];
    server.next = { ...payload(), mintedAt: stamp(3) }; // unlocked at 3
    await press(button("Lock"));
    await until(() => status().includes("Check again"));
    // Locked at 2, which is older than what is on screen.
    await press(button("Check again"));
    await until(() => server.reads === 3 && status().includes("Check again"));
    expect(status()).not.toContain("Refreshing");
    expect(blocked("Lock")).toBe(true);
    server.minted = 4;
    await press(button("Check again"));
    await until(() => status() === "Locked.");
    expect(blocked("Unlock")).toBe(false);
    expect(server.steps).toHaveLength(1);
  },
);

it("drops a reason once it stops being true", async () => {
  await show();
  let release = () => {};
  server.gate = new Promise((done) => (release = done));
  await press(button("Refresh inventory"));
  await open();
  await press(button("Lock"));
  expect(status()).toBe("Your inventory is refreshing.");
  release();
  await until(() => !blocked("Lock"));
  expect(status()).toBe("");
  expect(server.steps).toEqual([]);
});

it("collects from the Postmaster on the way", async () => {
  await show({ location: "postmaster", characterId: first.id });
  await press(button("Pull to " + second.className));
  await until(() => status() === "On your " + second.className + ".");
  expect(server.steps.map((s) => [s.action, s.characterId])).toEqual([
    ["pull-postmaster", first.id],
    ["transfer-to-vault", first.id],
    ["transfer-to-character", second.id],
  ]);
});

it("returns focus to the tile where the item now is", async () => {
  await show({ location: "carried", characterId: first.id });
  await press(button("Equip on " + first.className));
  await until(() => status().startsWith("Equipped on your "));
  await press(button("Close"));
  const tile = document.activeElement as HTMLElement;
  expect(tile.dataset.id).toBe(itemId);
  expect(tile.closest(".worn")).not.toBeNull();
});

it("lets good news leave by itself", { timeout: 9000 }, async () => {
  await show();
  await press(button("Lock"));
  await press(button("Close"));
  await until(() => status() === "Test Rifle · Locked.");
  await until(() => status() === "", 5000);
});

it("tells two Guardians of one class apart", async () => {
  people = [
    first,
    { ...second, className: first.className, classType: first.classType },
    ...characters.slice(2),
  ];
  await show();
  const twin = people[1];
  const label = guardianName(people, twin.id);
  expect(label).not.toBe(guardianName(people, first.id));
  // Lock and vault go through the Guardian picked on the page.
  const pick = Array.from(
    document.querySelectorAll<HTMLElement>(".guardians button"),
  )[1];
  await press(pick);
  await open();
  await press(button("Lock"));
  await until(() => status() === "Locked.");
  expect(server.steps[0].characterId).toBe(twin.id);
  await press(button("Pull to " + label));
  await until(() => status() === "On your " + label + ".");
  expect(server.steps[1].characterId).toBe(twin.id);
  const tied = people.map((c) => ({ ...c, light: 200 }));
  expect(guardianName(tied, twin.id)).toBe(first.className + " 200 (2)");
});
