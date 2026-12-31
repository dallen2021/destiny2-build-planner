// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  abilityCatalog as catalog,
  createPlan,
  type ArtifactProgress,
} from "@/lib/planner/abilities";
import { armorHashes } from "@/lib/planner/gear";
import {
  baseDraft,
  STATS,
  totals,
  values,
  plus,
  type Item,
} from "@/lib/planner/model";
import { SAMPLE } from "@/lib/planner/sample";
import { search, type Request } from "@/lib/planner/search";
import { snapshot } from "@/lib/planner/library";
import { Planner } from "./planner";

// jsdom has neither IndexedDB nor Web Crypto digest support.
vi.mock("@/lib/planner/library-revision", () => ({
  fingerprint: async (raw: string) => raw,
  libraryRevision: async () => ({
    publish: async (_mark: string, write: () => void) => write(),
    close: () => {},
  }),
}));
vi.mock("./stage3d", () => ({ Stage3D: () => null }));
vi.mock("next/image", () => ({ default: () => null }));

const [hunter, titan] = SAMPLE.characters;
const catalogStart = catalog.version.split(".").slice(0, 2).join(".");
const gunslinger = 2240888816;
const prismatic = 4282591831;
const shadebinder = 3291545503;

// A subclass as Bungie reports it, with every socket, also the empty ones.
function subclass(
  hash: number,
  character = hunter,
  picks: string[] = [],
  known = true,
): Item {
  const sub = catalog.subclasses[hash];
  const model = SAMPLE.items.find(
    (i) => i.bucketHash === 3284755031 && i.characterId === character.id,
  )!;
  const left = [...picks];
  const sockets = sub.sockets.map((s) => {
    const chosen = left.findIndex((name) =>
      s.choices.some((h) => catalog.plugs[h].name === name),
    );
    const plugHash =
      chosen >= 0
        ? s.choices.find((h) => catalog.plugs[h].name === left[chosen])!
        : (s.initial ?? s.empty[0] ?? s.choices[0]);
    if (chosen >= 0) left.splice(chosen, 1);
    return {
      index: s.index,
      plugHash,
      name: catalog.plugs[plugHash]?.name ?? "Empty",
      icon: null,
      description: null,
      category: null,
      isEnabled: true,
      isVisible: true,
      reusablePlugHashes: [],
      reusablePlugs: [],
    };
  });
  if (left.length) throw Error("Not placed: " + left);
  return {
    ...model,
    itemHash: hash,
    name: sub.name,
    classType: sub.classType,
    sockets: known ? sockets : [],
  };
}
const others = (id: string) =>
  SAMPLE.items.filter(
    (i) => i.bucketHash !== 3284755031 || i.characterId !== id,
  );
const wearing = (item: Item) => [...others(item.characterId!), item];

// Reported totals for the equipped armor, so every adjustment is known.
const reported = SAMPLE.characters.map((c) => {
  const worn = SAMPLE.items.filter(
    (i) => i.isEquipped && i.characterId === c.id && i.kind === "armor",
  );
  const sum = worn
    .map(values)
    .reduce(
      plus,
      totals([], baseDraft(SAMPLE.items, c), [20, 20, 20, 20, 20, 20]),
    );
  return {
    ...c,
    stats: STATS.map((name, i) => ({
      name,
      hash: armorHashes[i],
      value: sum[i],
      sortOrder: i,
      display: "bar" as const,
      maximum: 200,
    })),
  };
});

const name = (hash: unknown) => catalog.plugs[hash as number]?.name;

let root: Root;
let items: Item[];
let narrow = false;
let version = SAMPLE.manifestVersion;
let progress: ArtifactProgress | undefined;
let partialArtifact = false;
let mintedAt: string | undefined;
// The page stays in the document behind the ability screen.
const buttons = () =>
  Array.from(
    (document.querySelector(".ability-screen") ?? document).querySelectorAll(
      "button",
    ),
  );
const label = (b: Element) =>
  b.getAttribute("aria-label") ?? b.textContent!.replace(/\s+/g, " ").trim();
const find = (name: string | RegExp, all = buttons()) =>
  all.find((b) =>
    typeof name === "string" ? label(b) === name : name.test(label(b)),
  );
function button(name: string | RegExp) {
  const found = find(name);
  if (!found) throw Error("No button " + name);
  return found;
}
const press = (name: string | RegExp) =>
  act(async () => {
    const target = button(name);
    target.focus();
    target.click();
  });
const text = (selector: string) =>
  document.querySelector(selector)?.textContent?.replace(/\s+/g, " ") ?? "";
const wait = (ms = 5) =>
  act(async () => new Promise((done) => setTimeout(done, ms)));
async function until(ready: () => unknown) {
  for (let i = 0; i < 200 && !ready(); i++) await wait();
  if (!ready()) throw Error("Timed out: " + ready);
}
const screen = () => text(".ability-screen");
const status = () => text(".ability-foot [role=status]");
const tab = (name: string) =>
  act(async () =>
    Array.from(document.querySelectorAll<HTMLElement>("[role=tab]"))
      .find((t) => t.textContent!.startsWith(name))!
      .click(),
  );
async function legacyTemplate() {
  const select = document.querySelector<HTMLSelectElement>(
    ".artifact-mode select",
  )!;
  await act(async () => {
    select.value = "2894222926";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(screen()).toContain("Legacy unlocks");
}
async function type(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
// Opens a slot, looks at one option and takes it.
async function choose(slot: RegExp, name: string) {
  await press(slot);
  await look(name);
  await press("Use " + name);
}
const look = (name: string) =>
  act(async () => {
    const row = Array.from(
      document.querySelectorAll<HTMLElement>(".option-row"),
    ).find((r) => r.querySelector("strong")!.textContent === name);
    if (!row) throw Error("No option " + name);
    if (row.ariaExpanded !== "true") row.click();
  });
const card = (title: string) =>
  Array.from(document.querySelectorAll(".advice-tab .advice-card"))
    .find((c) => c.querySelector("h4")!.textContent === title)
    ?.textContent?.replace(/\s+/g, " ");
const stat = (name: string) =>
  Array.from(document.querySelectorAll(".ability-stats li"))
    .find((l) => l.textContent!.startsWith(name))!
    .textContent!.slice(name.length);

async function start(next = items, plan = true) {
  items = next;
  await act(async () =>
    root.render(<Planner signedIn membership="1000" accounts={[]} />),
  );
  await until(
    () => find("Refresh inventory") && document.querySelector(".intel"),
  );
  if (plan) await press(/^Subclass · /);
}
async function refresh(next: Item[]) {
  items = next;
  await press("Refresh inventory");
  await wait();
}
const back = async () => {
  await press("Back to build");
  await until(() => !document.querySelector(".ability-screen"));
};

beforeEach(() => {
  items = SAMPLE.items;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom does not implement Web Locks.
  vi.stubGlobal("navigator", {
    locks: {
      request: async (
        _key: string,
        _options: LockOptions,
        run: () => unknown,
      ) => run(),
    },
  });
  narrow = false;
  version = SAMPLE.manifestVersion;
  progress = undefined;
  partialArtifact = false;
  mintedAt = undefined;
  vi.stubGlobal("matchMedia", (query: string) =>
    Object.assign(new EventTarget(), {
      matches: narrow && query.includes("940px"),
    }),
  );
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("fetch", async () =>
    Response.json({
      ...SAMPLE,
      manifestVersion: version,
      items,
      characters: progress
        ? reported.map((c) => ({ ...c, artifactProgress: progress }))
        : reported,
      membershipId: "1000",
      membershipType: 3,
      loadoutItems: [],
      partial: partialArtifact,
      mintedAt,
      manifestMissingDefinitionCount: 0,
      fetchedAt: new Date(0).toISOString(),
    }),
  );
  vi.stubGlobal(
    "Worker",
    class {
      onmessage?: (e: { data: unknown }) => void;
      postMessage(request: Request) {
        asked = request;
        const data = search(request);
        setTimeout(() => this.onmessage?.({ data }), 0);
      }
      terminate() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
let asked: Request | undefined;
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const fiveFragments = [
  "Knock 'Em Down",
  "On Your Mark",
  "Ember of Mercy",
  "Ember of Resolve",
  "Ember of Singeing",
  "Ember of Beams",
  "Ember of Ashes",
];

describe("the subclass editor", () => {
  it("shows the equipped setup and keeps fragments that lose their point", async () => {
    await start(wearing(subclass(gunslinger, hunter, fiveFragments)));
    expect(screen()).toContain("5 of 5 points");
    expect(button(/^Aspect 2/).textContent).toContain("Equipped");
    await press(/^Aspect 2 · On Your Mark/);
    await look("Gunpowder Gamble");
    // The consequence is there before the choice is made.
    expect(text(".option-detail .effects")).toContain(
      "Fragment points 5 of 5" + "5 of 4",
    );
    expect(status()).toContain("Fragments 5 of 5");
    await press("Use Gunpowder Gamble");
    expect(status()).toContain("Fragments 5 of 4");
    expect(status()).toContain("1 to fix");
    expect(text(".problems")).toContain("Remove 1 fragment");
    // Nothing was dropped on the player's behalf.
    expect(document.querySelectorAll(".fragments .socket-clear")).toHaveLength(
      5,
    );
    expect(button(/^Aspect 2/).textContent).toContain("Planned");

    await press("Undo last change");
    expect(status()).toContain("Fragments 5 of 5");
    expect(button(/^Aspect 2/).textContent).toContain("On Your Mark");

    await choose(/^Aspect 2/, "Gunpowder Gamble");
    await press("Remove Ember of Ashes");
    expect(status()).toContain("Fragments 4 of 4");
    expect(document.querySelector(".problems")).toBeNull();
    await press("Reset to equipped");
    expect(status()).toContain("Fragments 5 of 5");
    expect(button("Reset to equipped").ariaDisabled).toBe("true");
  });

  it("keeps focus on the slot after a removal and on the row after a choice", async () => {
    await start(wearing(subclass(gunslinger, hunter, fiveFragments)));
    await press("Remove Ember of Ashes");
    expect(label(document.activeElement!)).toContain("Empty, choose one");
    await choose(/^Grenade/, "Healing Grenade");
    expect(document.activeElement!.textContent).toContain("Healing Grenade");
  });

  it("keeps observed choices visible when a different socket cannot be verified", async () => {
    const partial = subclass(gunslinger, hunter, [
      "Healing Grenade",
      ...fiveFragments,
    ]);
    partial.sockets = partial.sockets.filter((s) => s.index !== 3);
    await start(wearing(partial));
    expect(screen()).toContain(
      "Melee couldn’t be verified because the socket reading is missing.",
    );
    expect(button(/^Grenade/).textContent).toContain("Healing Grenade");
    expect(screen()).toContain("Ember of Ashes");
    expect(stat("Health")).toBe("–");
  });

  it("doesn't call unverified abilities equipped", async () => {
    await start(wearing(subclass(gunslinger, hunter, [], false)));
    expect(screen()).toContain("couldn’t be verified");
    expect(screen()).toContain("Default");
    expect(document.querySelector('[data-state="equipped"]')).toBeNull();
    expect(stat("Health")).toBe("–");
    await press("Suggest fragments");
    expect(text(".suggest")).toContain("haven’t set any");
  });

  it("offers all six subclasses of the class and remembers each one", async () => {
    await start(wearing(subclass(gunslinger, hunter, fiveFragments)));
    expect(document.querySelectorAll(".subclasses button")).toHaveLength(6);
    await choose(/^Grenade/, "Healing Grenade");
    await press("Prismatic Hunter");
    expect(find(/^Transcendent grenade/)!.textContent).toContain("Fixed");
    expect(screen()).toContain("You have Gunslinger equipped in game");
    expect(stat("Health")).toBe("–");
    await press(/^Gunslinger · Equipped/);
    expect(button(/^Grenade/).textContent).toContain("Healing Grenade");
  });

  it("groups the four abilities in game order and gives Prismatic its own pair", async () => {
    await start(wearing(subclass(gunslinger, hunter, fiveFragments)));
    const roles = (selector: string) =>
      Array.from(
        document.querySelectorAll<HTMLElement>(selector + " [data-role]"),
        (el) => el.dataset.role,
      );
    expect(roles(".kit-prism")).toEqual([]);
    for (const sub of [/^Gunslinger · Equipped/, "Prismatic Hunter"]) {
      await press(sub);
      expect(roles(".kit-abilities")).toEqual([
        "classAbility",
        "movement",
        "melee",
        "grenade",
      ]);
      expect(roles(".kit-aspects")).toEqual(["aspect", "aspect"]);
      expect(roles(".kit-fragments")).toHaveLength(6);
      expect(
        document.querySelector(".kit > [data-role=super] button"),
      ).not.toBeNull();
    }
    expect(roles(".kit-prism")).toEqual([
      "transcendence",
      "transcendenceGrenade",
    ]);
    await press(/^Transcendent grenade/);
    expect(screen()).toContain("This subclass always uses this ability");
    await press(/^Gunslinger · Equipped/);
    expect(document.querySelector(".kit-prism")).toBeNull();
  });

  it("forgets the plans that a reset threw away", async () => {
    await start(wearing(subclass(gunslinger, hunter, fiveFragments)));
    await choose(/^Grenade/, "Healing Grenade");
    await press("Reset to equipped");
    await press("Prismatic Hunter");
    await press(/^Gunslinger · Equipped/);
    expect(button(/^Grenade/).textContent).toContain("Swarm Grenade");
  });

  it("doesn't blame the setup when the catalog is from another version", async () => {
    version = "250000.1";
    await start(wearing(subclass(gunslinger, hunter, fiveFragments)));
    expect(text(".hint")).toContain("another game version");
    await tab("Artifact");
    expect(screen()).toContain("Catalog snapshot " + catalogStart);
  });

  it("lets the keyboard reach the choices and come back", async () => {
    await start(wearing(subclass(gunslinger, hunter, fiveFragments)));
    await press(/^Grenade/);
    await wait(40);
    expect(document.activeElement!.className).toBe("option-row");
    const key = (name: string) =>
      act(async () =>
        document.activeElement!.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: name,
            bubbles: true,
            cancelable: true,
          }),
        ),
      );
    const first = document.activeElement!.textContent;
    await key("ArrowDown");
    expect(document.activeElement!.textContent).not.toBe(first);
    await key("Escape");
    expect(label(document.activeElement!)).toContain("Grenade");
    expect(document.querySelector(".ability-screen")).not.toBeNull();
  });

  it("closes the sheet on a phone once a choice is made", async () => {
    narrow = true;
    await start(wearing(subclass(gunslinger, hunter, fiveFragments)));
    expect(document.querySelector(".ability-sheet")).toBeNull();
    await press(/^Aspect 2/);
    expect(document.querySelector(".ability-sheet")).not.toBeNull();
    await look("Gunpowder Gamble");
    await press("Use Gunpowder Gamble");
    expect(document.querySelector(".ability-sheet")).toBeNull();
    expect(status()).toContain("Fragments 5 of 4");
    await tab("Artifact");
    await legacyTemplate();
    await type(".points-field input", "3");
    await press(/^Anti-Barrier Hand Cannon/);
    await press("Pick for 1 point");
    expect(document.querySelector(".ability-sheet")).toBeNull();
    expect(status()).toContain("Artifact 1 of 3");
  });

  it("shows equipped Stormcaller and numeric totals across a sync with alternate empty fragments", async () => {
    const storm = subclass(3168997075, SAMPLE.characters[2], [
      "Chaos Reach",
      "Arc Soul",
      "Electrostatic Mind",
      "Spark of Resistance",
      "Spark of Frequency",
      "Spark of Beacons",
      "Spark of Haste",
    ]);
    storm.sockets[11].plugHash = 3363787531;
    storm.sockets[12].plugHash = 3251563851;
    await start(wearing(storm), false);
    await press(/^Warlock/);
    await until(() => find(/^Subclass · Stormcaller/));
    for (const sync of [false, true]) {
      if (sync) await refresh(wearing(structuredClone(storm)));
      await press(/^Subclass · Stormcaller/);
      expect(screen()).not.toContain("couldn’t be verified");
      expect(button(/^Super/).textContent).toContain("Chaos Reach");
      expect(button(/^Fragment 1/).textContent).toContain("Equipped");
      expect(stat("Health")).toMatch(/^\d+$/);
      await back();
    }
  });

  it("shows what a fragment swap costs, once", async () => {
    const warlock = SAMPLE.characters[2];
    await start(
      wearing(
        subclass(shadebinder, warlock, [
          "Iceflare Bolts",
          "Glacial Harvest",
          "Whisper of Conduction",
        ]),
      ),
      false,
    );
    await press(/^Warlock/);
    await until(() => find(/^Subclass · Shadebinder/));
    await press(/^Subclass · Shadebinder/);
    const before = [stat("Health"), stat("Super"), stat("Melee")].map(Number);
    await press(/^Fragment 1/);
    await look("Whisper of Hunger");
    const effects = text(".option-detail .effects");
    expect(effects).toContain("−10 Health");
    expect(effects).toContain("−10 Super");
    expect(effects).toContain("−20 Melee");
    await press("Use Whisper of Hunger");
    expect([stat("Health"), stat("Super"), stat("Melee")]).toEqual([
      before[0] - 10 + "−10",
      before[1] - 10 + "−10",
      before[2] - 20 + "−20",
    ]);
    // Looking at the numbers again, or syncing, doesn't add them twice.
    await tab("Stats");
    await tab("Subclass");
    expect(stat("Melee")).toBe(before[2] - 20 + "−20");
    await back();
    await refresh([...items]);
    await press(/^Subclass · Shadebinder/);
    expect(stat("Melee")).toBe(before[2] - 20 + "−20");
  });
});

describe("fragment suggestions", () => {
  const conduction = [
    "Iceflare Bolts",
    "Glacial Harvest",
    "Whisper of Conduction",
  ];
  async function warlock(known = true) {
    const guardian = SAMPLE.characters[2];
    await start(
      wearing(subclass(shadebinder, guardian, conduction, known)),
      false,
    );
    await press(/^Warlock/);
    await until(() => find(/^Subclass · Shadebinder/));
    await press("Edit targets");
    await type('[aria-label="Health minimum"]', "200");
    await press("Set targets");
    await press(/^Subclass · Shadebinder/);
    await press("Suggest fragments");
  }
  it("previews one change, keeps what is there and can be undone", async () => {
    await warlock();
    const panel = text(".suggest");
    expect(panel).toContain("Health");
    expect(panel).toMatch(/Still short|Meets every target/);
    const add = button(/^Add \d fragment/);
    expect(status()).toContain("Fragments 1 of");
    await act(async () => add.click());
    expect(button(/^Fragment 1/).textContent).toContain(
      "Whisper of Conduction",
    );
    expect(
      document.querySelectorAll(".fragments .socket-clear").length,
    ).toBeGreaterThan(1);
    await press("Undo ability change");
    expect(document.querySelectorAll(".fragments .socket-clear")).toHaveLength(
      1,
    );
  });
  it("asks for an aspect before anything else", async () => {
    await warlock();
    await press("Remove Whisper of Conduction");
    await press("Remove Iceflare Bolts");
    await press("Remove Glacial Harvest");
    expect(text(".suggest")).toContain("Choose an aspect first");
  });
  it("holds back without a verified baseline", async () => {
    await warlock(false);
    expect(text(".suggest")).toContain("couldn’t be verified");
    expect(find(/^Add \d fragment/)).toBeUndefined();
  });
});

describe("the artifact", () => {
  const prismaticHunter = () =>
    wearing(subclass(prismatic, hunter, ["Silence and Squall"]));
  async function three() {
    await start(prismaticHunter());
    await tab("Artifact");
    await legacyTemplate();
    await type(".points-field input", "4");
    for (const p of ["Hand Cannon", "Sniper Rifle"])
      await press("Pick Anti-Barrier " + p);
    await press("Pick Overload Pulse Rifle");
  }
  it("opens a tier with enough picks and keeps picks when it locks again", async () => {
    await start(prismaticHunter());
    await tab("Artifact");
    await legacyTemplate();
    const charge = /^(Pick|Remove) Gravitic-Voltaic Charge/;
    expect(button(charge).ariaDisabled).toBe("true");
    await type(".points-field input", "4");
    for (const p of [
      "Anti-Barrier Hand Cannon",
      "Anti-Barrier Sniper Rifle",
      "Overload Pulse Rifle",
    ])
      await press("Pick " + p);
    expect(button(charge).ariaDisabled).toBeNull();
    await press("Pick Gravitic-Voltaic Charge");
    // Out of points now, so nothing else can go in.
    expect(button(/^Pick Expert Handling/).ariaDisabled).toBe("true");
    await press(/^Pick Expert Handling/);
    expect(status()).toContain("Artifact 4 of 4");

    await press("Remove Overload Pulse Rifle");
    expect(text(".problems")).toContain("Tier 2 is locked. Pick 1 more");
    expect(button(charge).getAttribute("aria-pressed")).toBe("true");
    await press("Undo last change");
    expect(document.querySelector(".problems")).toBeNull();
  });
  it("links the Super to the perk, and drops the link with another Super", async () => {
    await three();
    await press("Pick Gravitic-Voltaic Charge");
    await tab("Advice");
    expect(card("Gravitic-Voltaic Charge")).toContain(
      "requires an Arc or Void Super",
    );
    await tab("Subclass");
    await press(/^Super/);
    await look("Storm's Edge");
    expect(text(".option-detail .effects")).toContain("Resolves the mismatch");
    await press("Use Storm's Edge");
    await tab("Advice");
    expect(card("Gravitic-Voltaic Charge")).toContain("In your build");
  });
  it("reports going over the points without removing a pick", async () => {
    await three();
    await type(".points-field input", "2");
    expect(text(".problems")).toContain(
      "3 perks picked with 2 points. Remove 1",
    );
    expect(status()).toContain("Artifact 3 of 2");
    await type(".points-field input", "2.5");
    expect(text(".problems")).toContain("whole number");
    await type(".points-field input", "");
    expect(document.querySelector(".problems")).toBeNull();
    expect(screen()).toContain("Enter your total points");
    expect(document.querySelectorAll(".tier li[data-picked]")).toHaveLength(3);
  });
  it("doesn't call a perk useless because the points ran out", async () => {
    await start(prismaticHunter());
    await tab("Artifact");
    await legacyTemplate();
    await type(".points-field input", "1");
    await press("Pick Overload Pulse Rifle");
    await press(/^Anti-Barrier Hand Cannon/);
    expect(text(".perk-detail")).toContain("Free a point");
    await tab("Advice");
    expect(text(".champions")).toContain("BarrierNot checked, no points left");
  });
  it("undoes a typed number, a button press and a later number one by one", async () => {
    await start(prismaticHunter());
    await tab("Artifact");
    const field = () =>
      document.querySelector<HTMLInputElement>(".points-field input")!;
    const visit = async (...numbers: string[]) => {
      await act(async () => field().focus());
      for (const n of numbers) await type(".points-field input", n);
    };
    await visit("1", "12");
    await act(async () => field().blur());
    await press("One point more");
    await press("One point more");
    expect(field().value).toBe("14");
    await press("Undo ability change");
    expect(field().value).toBe("13");
    await press("Undo ability change");
    expect(field().value).toBe("12");
    // A screen closed from the field never reports a blur.
    await act(async () => field().focus());
    await act(async () => {
      document
        .querySelector(".ability-screen")!
        .dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    await until(() => !document.querySelector(".ability-screen"));
    await press(/^Subclass · /);
    await tab("Artifact");
    await visit("3", "30");
    await press("Undo ability change");
    expect(field().value).toBe("12");
    await press("Undo ability change");
    expect(field().value).toBe("");
    // Two visits with nothing between them.
    await visit("5");
    await act(async () => field().blur());
    await visit("6");
    await press("Undo ability change");
    expect(field().value).toBe("5");
  });
  it("says that it is a simulation", async () => {
    await start(prismaticHunter());
    await tab("Artifact");
    expect(screen()).toContain("isn’t connected to your account");
    expect(screen()).not.toContain("Unlocked");
  });
});

describe("advice", () => {
  // Trust, first without the trait it could have and then with it.
  const trait = 4293542123;
  function trust(hash: number): Item[] {
    const kinetic = SAMPLE.items.find(
      (i) =>
        i.slotName === "Kinetic Weapons" &&
        i.isEquipped &&
        i.characterId === hunter.id,
    )!;
    const plug = {
      index: 3,
      plugHash: trait,
      name: "Incandescent",
      icon: null,
      description: null,
      category: "frames",
      isEnabled: true,
      isVisible: true,
    };
    const plain = { ...plug, plugHash: 1, name: "Plain" };
    const [on, off] = hash === trait ? [plug, plain] : [plain, plug];
    const weapon: Item = {
      ...kinetic,
      itemHash: 810474118,
      name: "Trust",
      sockets: [
        {
          ...on,
          reusablePlugHashes: [off.plugHash],
          reusablePlugs: [{ ...off, canInsert: true }],
        },
      ],
    };
    return wearing(
      subclass(gunslinger, hunter, [
        "Healing Grenade",
        "Weighted Throwing Knife",
      ]),
    ).map((i) =>
      i.id === kinetic.id
        ? weapon
        : i.kind === "weapon" && i.isEquipped
          ? { ...i, sockets: [] }
          : i,
    );
  }
  it("counts a trait only when it is selected on the weapon", async () => {
    await start(trust(1));
    await tab("Advice");
    expect(card("Weighted Throwing Knife")).toBeUndefined();
    await back();
    await refresh(trust(trait));
    await press(/^Subclass · Gunslinger/);
    await tab("Advice");
    expect(card("Weighted Throwing Knife")).toContain("ignite");
    expect(card("Weighted Throwing Knife")).toContain("On Trust");
  });

  it("previews one fix, applies it and works everything out again", async () => {
    await start(
      wearing(subclass(gunslinger, hunter, ["Golden Gun: Marksman"])).map(
        (i) => i,
      ),
      false,
    );
    // The sample Hunter wears Celestial Nighthawk, which wants Golden Gun.
    await press(/^Subclass · Gunslinger/);
    await choose(/^Super/, "Blade Barrage");
    expect(status()).toContain("1 mismatch");
    await back();
    const first = document.querySelector(".intel .advice-card")!;
    expect(first.getAttribute("data-status")).toBe("mismatch");
    await press(/^Preview · Switch to Golden Gun/);
    expect(text(".intel .effects")).toContain("Resolves the mismatch");
    await press(/^Switch to Golden Gun/);
    expect(
      document.querySelector('.intel [data-status="mismatch"]'),
    ).toBeNull();
    // The button went with the advice. Focus stays in the section.
    expect(document.activeElement!.closest(".intel")).not.toBeNull();
    await press("Undo ability change");
    expect(
      document.querySelector('.intel [data-status="mismatch"]'),
    ).not.toBeNull();
  });
});

// The first tiers of the artifact, as readArtifactProgress returns them.
const definition = Object.values(catalog.artifacts)[0];
const [firstPerk, secondPerk] = definition.tiers[0].perks;
const reportedArtifact = (points: number, ...perks: number[]) => ({
  active: { artifactHash: definition.hash, perkHashes: perks },
  artifactPoints: points,
  visible: definition.tiers.flatMap((t) => t.perks.map((p) => p.hash)),
});
const copyKey = "d2bp:draft:v1:3:1000:" + hunter.id;
// Where earlier versions kept the abilities on their own.
const legacyKey = "d2bp:abilities:v1:3:1000:" + hunter.id;
const libraryKey = "d2bp:builds:v2:3:1000";
const kept = () =>
  JSON.parse(localStorage.getItem(copyKey) ?? "null")?.[0].draft.abilities ??
  null;
const submit = () =>
  act(async () => {
    document
      .querySelector("dialog form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
const budget = () =>
  document.querySelector<HTMLInputElement>(".points-field input")?.value;

describe("the artifact of the account", () => {
  const worn = () => wearing(subclass(gunslinger, hunter, fiveFragments));
  it("counts the reported points and never stores them", async () => {
    progress = reportedArtifact(2, firstPerk.hash);
    await start(worn());
    await tab("Artifact");
    expect(document.querySelector(".points-field")).toBeNull();
    expect(text(".artifact-points")).toBe("Your points2Picked1Left1");
    expect(screen()).toContain("from your last sync");
    expect(text(".tier li[data-picked]")).toContain("Active in game");
    expect(localStorage.getItem(copyKey)).toBeNull();
    await press("Pick " + secondPerk.name);
    expect(status()).toContain("Artifact 2 of 2");
    expect(kept().plan.artifact.perkHashes).toEqual([
      firstPerk.hash,
      secondPerk.hash,
    ]);
    expect(localStorage.getItem(copyKey)).not.toMatch(
      /artifactPoints|visible|active/,
    );
    // A later sync moves the budget, not the picks.
    await back();
    progress = reportedArtifact(1, firstPerk.hash);
    await refresh(worn());
    await press(/^Subclass · /);
    await tab("Artifact");
    expect(status()).toContain("Artifact 2 of 1");
    expect(text(".problems")).toContain("Remove 1");
    await press("Use my current picks");
    expect(status()).toContain("Artifact 1 of 1");
  });
  it("swaps a plan for another artifact only on request", async () => {
    const plan = {
      ...createPlan(gunslinger),
      artifact: { artifactHash: 123, perkHashes: [456] },
    };
    localStorage.setItem(legacyKey, JSON.stringify({ plan }));
    progress = reportedArtifact(1, firstPerk.hash);
    await start(worn(), false);
    await until(() => find(/^Subclass · .* · Planned/));
    await press(/^Subclass · /);
    await tab("Artifact");
    // Looking at it is no edit, so it stays where it was.
    expect(localStorage.getItem(legacyKey)).toContain("123");
    expect(kept()).toBeNull();
    await press("Use my current artifact");
    expect(status()).toContain("Artifact 1 of 1");
    expect(kept().plan.artifact).toEqual(progress.active);
    expect(localStorage.getItem(legacyKey)).toBeNull();
  });
});

describe("keeping a plan", () => {
  const worn = () => wearing(subclass(gunslinger, hunter, fiveFragments));
  const plan = () => ({
    plan: {
      ...createPlan(prismatic),
      artifact: { artifactHash: definition.hash, perkHashes: [firstPerk.hash] },
    },
    artifactPoints: 7,
  });
  const reopen = async () => {
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await start(worn(), false);
    await wait();
  };
  const planned = () => find(/^Subclass · .* · Planned/);
  const saved = () =>
    snapshot(
      "a",
      { ...baseDraft(items, hunter), name: "Mine", abilities: plan() },
      items.filter((i) => i.isEquipped && i.characterId === hunter.id),
      hunter.id,
      SAMPLE.manifestVersion,
    );

  // The same draft with these abilities, as another tab would store it.
  const copy = (space?: number) =>
    JSON.stringify([{ ...saved(), id: "draft" }], null, space);

  it("shows the artifact budget a saved build was stored with", async () => {
    items = worn();
    localStorage.setItem(libraryKey, JSON.stringify([saved()]));
    await start(items, false);
    await press(/^Saved builds/);
    await until(() => find("Open Mine"));
    await press("Open Mine");
    await press(/^Subclass · Prismatic Hunter · Planned/);
    await tab("Artifact");
    expect(budget()).toBe("7");
    expect(status()).toContain("Artifact 1 of 7");
    // Looking at a build is no edit.
    expect(kept()).toBeNull();
    // The account counts from here on, and the stored total is still named.
    progress = reportedArtifact(3);
    await back();
    await refresh(items);
    await press(/^Subclass · /);
    await tab("Artifact");
    expect(status()).toContain("Artifact 1 of 3");
    expect(screen()).toContain("made with a total of 7 points");
    expect(
      JSON.parse(localStorage.getItem(libraryKey)!)[0].draft.abilities
        .artifactPoints,
    ).toBe(7);
  });
  it("comes back after a reload, and goes once it is saved", async () => {
    await start(worn());
    await choose(/^Grenade/, "Healing Grenade");
    await tab("Artifact");
    await type(".points-field input", "12");
    await back();
    await reopen();
    expect(planned()).toBeDefined();
    expect(text(".draft-state")).toBe("Unsaved draft");
    await press(/^Subclass · /);
    expect(button(/^Grenade/).textContent).toContain("Healing Grenade");
    await tab("Artifact");
    expect(budget()).toBe("12");
    await back();
    await press(/^Save build/);
    await submit();
    expect(kept()).toBeNull();
    await reopen();
    expect(planned()).toBeUndefined();
  });
  it("shares one history with the gear", async () => {
    await start(worn());
    await choose(/^Grenade/, "Healing Grenade");
    const grenade = kept();
    await choose(/^Melee/, "Weighted Throwing Knife");
    await back();
    const gun = () => button(/^Kinetic Weapons · /).ariaLabel;
    const before = gun();
    await press(/^Kinetic Weapons · /);
    await press(/Pin/);
    expect(gun()).toContain("Pinned");
    const both = kept();
    await press("Undo");
    expect(gun()).toBe(before);
    expect(kept()).toEqual(both);
    await press("Undo");
    expect(kept()).toEqual(grenade);
    await press("Undo");
    expect(kept()).toBeNull();
    expect(planned()).toBeUndefined();
  });
  it("asks before a saved build replaces the plan left on another Guardian", async () => {
    items = worn();
    localStorage.setItem(libraryKey, JSON.stringify([saved()]));
    const left = { plan: createPlan(gunslinger) };
    localStorage.setItem(legacyKey, JSON.stringify(left));
    await start(items, false);
    await press(/^Titan/);
    // Only the start of a Guardian brings a plan back, never another one's.
    expect(planned()).toBeUndefined();
    await press(/^Saved builds/);
    await until(() => find("Open Mine"));
    await press("Open Mine");
    expect(text("dialog")).toContain("replaces the draft you haven’t saved");
    expect(localStorage.getItem(legacyKey)).toBe(JSON.stringify(left));
    await press("Open saved build");
    expect(find(/^Subclass · Prismatic Hunter · Planned/)).toBeDefined();
    expect(kept()).toBeNull();
    expect(localStorage.getItem(legacyKey)).toBeNull();
  });
  it("keeps both plans apart when another tab changes them", async () => {
    await start(worn());
    await choose(/^Grenade/, "Healing Grenade");
    await back();
    const mine = kept();
    const elsewhere = async () => {
      localStorage.setItem(copyKey, copy());
      await act(async () =>
        window.dispatchEvent(new StorageEvent("storage", { key: copyKey })),
      );
    };
    await elsewhere();
    expect(text(".notice")).toContain("Another tab changed");
    expect(find(/^Subclass · Gunslinger · Planned/)).toBeDefined();
    await press("Keep mine");
    expect(kept()).toEqual(mine);
    expect(find("Keep mine")).toBeUndefined();
    await elsewhere();
    await press("Use the other tab’s build");
    expect(find(/^Subclass · Prismatic Hunter · Planned/)).toBeDefined();
    expect(kept()).toEqual(plan());
    await press("Undo");
    expect(kept()).toEqual(mine);
  });
  it("leaves an unreadable plan alone until the player replaces it", async () => {
    localStorage.setItem(copyKey, "{broken");
    await start(worn());
    await choose(/^Grenade/, "Healing Grenade");
    await back();
    expect(localStorage.getItem(copyKey)).toBe("{broken");
    expect(text(".notice")).toContain("can’t be read");
    await press("Replace it");
    expect(kept().plan.subclassHash).toBe(gunslinger);
    expect(find("Replace it")).toBeUndefined();
  });
  // Storage that refuses to write the plan copy, and nothing else.
  const refuse = (name: string) => {
    const write = Storage.prototype.setItem;
    return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key,
      value,
    ) {
      if (key === copyKey) throw new DOMException("No", name);
      write.call(this, key, value);
    });
  };
  const elsewhere = async (raw: string, tell = true) => {
    localStorage.setItem(copyKey, raw);
    if (tell)
      await act(async () =>
        window.dispatchEvent(new StorageEvent("storage", { key: copyKey })),
      );
  };
  it.each([
    ["QuotaExceededError", "storage is full"],
    ["SecurityError", "storage isn’t available"],
  ])(
    "keeps the other tab’s bytes when Keep mine meets %s",
    async (name, why) => {
      await start(worn());
      await choose(/^Grenade/, "Healing Grenade");
      await back();
      const mine = kept();
      const raw = copy(1);
      await elsewhere(raw);
      const refused = refuse(name);
      await press("Keep mine");
      expect(localStorage.getItem(copyKey)).toBe(raw);
      expect(text(".notice")).toContain(why);
      expect(text(".notice")).toContain("other tab’s build is still stored");
      expect(find(/^Subclass · Gunslinger · Planned/)).toBeDefined();
      // Something newer that nobody was told about is not written over.
      refused.mockRestore();
      const newer = copy(2);
      await elsewhere(newer, false);
      await press("Keep mine");
      expect(localStorage.getItem(copyKey)).toBe(newer);
      expect(text(".notice")).toContain("Another tab changed");
      await press("Keep mine");
      expect(kept()).toEqual(mine);
      expect(find("Keep mine")).toBeUndefined();
    },
  );
  it("can still use the other tab’s plan after a failed Keep mine", async () => {
    await start(worn());
    await choose(/^Grenade/, "Healing Grenade");
    await back();
    await elsewhere(copy());
    const refused = refuse("QuotaExceededError");
    await press("Keep mine");
    refused.mockRestore();
    await press("Use the other tab’s build");
    expect(find(/^Subclass · Prismatic Hunter · Planned/)).toBeDefined();
    expect(kept()).toEqual(plan());
  });
  it("keeps unreadable bytes when Replace it fails", async () => {
    localStorage.setItem(copyKey, "{broken");
    await start(worn());
    await choose(/^Grenade/, "Healing Grenade");
    await back();
    const refused = refuse("QuotaExceededError");
    await press("Replace it");
    expect(localStorage.getItem(copyKey)).toBe("{broken");
    expect(text(".notice")).toContain("storage is full");
    expect(text(".notice")).toContain("older build is still stored");
    refused.mockRestore();
    await press("Replace it");
    expect(kept().plan.subclassHash).toBe(gunslinger);
    expect(find("Replace it")).toBeUndefined();
    // The copy is this tab’s now, so removing the plan removes it.
    await press("Undo");
    expect(localStorage.getItem(copyKey)).toBeNull();
  });
  it("tries again after a plan could not be stored", async () => {
    await start(worn());
    const refused = refuse("QuotaExceededError");
    await choose(/^Grenade/, "Healing Grenade");
    await back();
    expect(kept()).toBeNull();
    expect(text(".notice")).toContain("storage is full");
    refused.mockRestore();
    await press("Try again");
    expect(kept().plan.subclassHash).toBe(gunslinger);
    expect(find("Try again")).toBeUndefined();
  });
  it("searches with the same draft and the original offset", async () => {
    const look = async () => {
      asked = undefined;
      await press("Optimize armor");
      await wait(20);
      const request = asked!;
      await press("Close");
      return request;
    };
    progress = reportedArtifact(1);
    await start(worn(), false);
    const before = await look();
    expect(before.abilitySource).toBeUndefined();
    await press(/^Subclass · /);
    await press("Remove Ember of Resolve");
    await back();
    const { offset, draft, abilitySource } = await look();
    expect(offset).toEqual(before.offset);
    expect(abilitySource!.selection).toBe(JSON.stringify(draft.abilities));
    expect(abilitySource!.character.id).toBe(hunter.id);
    expect(abilitySource).toHaveProperty("adjustmentDelta");
    // One pick more than the account has points: nothing is sent.
    await press(/^Subclass · /);
    await tab("Artifact");
    await press("Pick " + firstPerk.name);
    await back();
    progress = reportedArtifact(0);
    await refresh(worn());
    asked = undefined;
    await press("Optimize armor");
    expect(asked).toBeUndefined();
    expect(text(".goal-abilities")).toContain("Remove 1");
  });
});

describe("a plan next to the rest of the planner", () => {
  const setup = () => wearing(subclass(gunslinger, hunter, fiveFragments));
  const planned = async () => {
    await start(setup());
    await choose(/^Grenade/, "Healing Grenade");
    await back();
  };
  it("follows the game until it is edited, and never after", async () => {
    await start(setup());
    await back();
    await refresh(wearing(subclass(prismatic)));
    expect(find(/^Subclass · Prismatic Hunter/)).toBeDefined();
    await press(/^Subclass · Prismatic Hunter/);
    await choose(/^Super/, "Storm's Edge");
    await back();
    await refresh(setup());
    expect(find(/^Subclass · Prismatic Hunter · Planned/)).toBeDefined();
    await press(/^Subclass · Prismatic Hunter/);
    expect(button(/^Super/).textContent).toContain("Storm's Edge");
  });
  it("shows what the subclass holds in its one tile", async () => {
    await planned();
    const tile = document.querySelector(".subclass-slot")!;
    const group = (name: string) =>
      tile.querySelector(`[data-group="${name}"]`)!.textContent;
    expect(group("Super")).toMatch(/^Super: ./);
    expect(group("Abilities")).toContain("Healing Grenade");
    expect(group("Aspects")).toMatch(/^Aspects: ./);
    expect(group("Fragments")).toMatch(/^Fragments 5 of \d/);
    expect(group("Artifact")).toContain("picks");
    // The advice below no longer names the subclass a second time.
    expect(
      Array.from(document.querySelectorAll("button, h2, h3, strong")).filter(
        (e) => e.textContent === "Gunslinger",
      ),
    ).toHaveLength(1);
  });
  it("names the artifact in the advice header, for phones", async () => {
    await planned();
    await press(/^Artifact · 0 picks/);
    expect(button(/^Artifact/).getAttribute("aria-selected")).toBe("true");
  });
  it("keeps one plan per Guardian", async () => {
    await planned();
    await press(new RegExp("^" + titan.className));
    await until(() => find(/^Subclass · Striker/));
    expect(find(/^Subclass · Striker/)!.textContent).not.toContain("Planned");
    await press(new RegExp("^" + hunter.className));
    await press(/^Subclass · Gunslinger/);
    expect(button(/^Grenade/).textContent).toContain("Healing Grenade");
  });
  it("survives other views, and goes with a save and a search", async () => {
    await planned();
    await press(/^Inventory/);
    expect(document.querySelector(".intel")).toBeNull();
    await press("Planner");
    await press(/^Save build/);
    expect(text("dialog")).toContain("are saved with it");
    await act(async () => {
      document
        .querySelector("dialog form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
    const saved = localStorage.getItem("d2bp:builds:v2:3:1000")!;
    expect(JSON.parse(saved)).toHaveLength(1);
    const { plan } = JSON.parse(saved)[0].draft.abilities;
    expect(plan.subclassHash).toBe(gunslinger);
    expect(Object.values(plan.sockets).map(name)).toContain("Healing Grenade");
    // Nobody picked artifact perks, so no season is stored either.
    expect(saved).not.toContain("perkHashes");
    await press("Optimize armor");
    await wait(20);
    expect(asked!.draft.abilities).toEqual(
      JSON.parse(saved)[0].draft.abilities,
    );
    expect(asked!.abilitySource).toBeDefined();
    await press("Close");
    await press(/^Subclass · Gunslinger/);
    expect(button(/^Grenade/).textContent).toContain("Healing Grenade");
  });
  it("counts fragment stats once in the totals, and Undo takes them back", async () => {
    const warlock = SAMPLE.characters[2];
    await start(
      wearing(
        subclass(shadebinder, warlock, [
          "Iceflare Bolts",
          "Glacial Harvest",
          "Whisper of Conduction",
        ]),
      ),
      false,
    );
    await press(/^Warlock/);
    await until(() => find(/^Subclass · Shadebinder/));
    const all = () =>
      STATS.map((stat) =>
        Number(
          Array.from(document.querySelectorAll(".stat-row"))
            .find((r) => r.textContent!.startsWith(stat))!
            .querySelector("strong")!.textContent,
        ),
      );
    const before = all();
    await press(/^Subclass · Shadebinder/);
    await press("Remove Whisper of Conduction");
    await back();
    const fragment = Object.values(catalog.plugs).find(
      (p) => p.name === "Whisper of Conduction",
    )!;
    expect(all()).toEqual(
      before.map(
        (n, i) =>
          n -
          (fragment.investments.find((v) => v.statHash === armorHashes[i])
            ?.value ?? 0),
      ),
    );
    expect(all()).not.toEqual(before);
    await press("Edit targets");
    expect(text(".goal-abilities")).toContain("Counted once in every search");
    await press("Close");
    await press("Undo");
    expect(all()).toEqual(before);
    expect(find(/^Subclass · Shadebinder/)!.textContent).not.toContain(
      "Planned",
    );
  });
  it("offers a search without a plan that can't be counted", async () => {
    await start(setup());
    // Bungie only adds this fragment's stat under a condition.
    await press("Remove Ember of Mercy");
    await back();
    expect(text(".stat-status")).toContain("Planned abilities not counted");
    asked = undefined;
    await press("Optimize armor");
    expect(asked).toBeUndefined();
    const optimize = () =>
      document.querySelector<HTMLButtonElement>("dialog .buttons .primary")!;
    expect(optimize().disabled).toBe(true);
    expect(text(".goal-abilities")).toContain("conditional effects");
    await press("Remove the ability plan");
    expect(optimize().disabled).toBe(false);
  });
  it("comes back to open targets after a look at the abilities", async () => {
    await start(setup());
    await back();
    await press("Edit targets");
    await act(async () =>
      document
        .querySelectorAll<HTMLInputElement>(
          '[aria-label="Melee rank"] input',
        )[2]
        .click(),
    );
    await act(async () => find("Plan abilities")!.click());
    await choose(/^Grenade/, "Healing Grenade");
    await back();
    await until(() => document.querySelector(".goal-order"));
    expect(text(".goal-order strong")).toBe("Only Melee counts.");
    expect(text(".goal-abilities")).toContain("Planned abilities");
  });
  it("suggests fragments for the targets being edited", async () => {
    await start(setup());
    await back();
    await press("Edit targets");
    await act(async () => find("Plan abilities")!.click());
    await press("Suggest fragments");
    expect(text(".suggest")).toContain("You haven’t set any yet");
    // Back to the form, which keeps its edits.
    await press("Set armor targets");
    await until(() => document.querySelector(".goal-order"));
    await act(async () =>
      document
        .querySelectorAll<HTMLInputElement>(
          '[aria-label="Melee rank"] input',
        )[1]
        .click(),
    );
    await act(async () => find("Plan abilities")!.click());
    await press("Suggest fragments");
    expect(text(".suggest")).not.toContain("You haven’t set any yet");
    await back();
    await until(() => document.querySelector(".goal-order"));
    // Edits that were dropped don't count for a later visit.
    await act(async () =>
      document
        .querySelector<HTMLElement>('dialog [aria-label="Close"]')!
        .click(),
    );
    await press(/^Subclass · /);
    await press("Suggest fragments");
    expect(text(".suggest")).toContain("You haven’t set any yet");
  });
  it("returns to the abilities button and the scroll position of the targets", async () => {
    await start(setup());
    await back();
    await press("Edit targets");
    document.querySelector("dialog")!.scrollTop = 420;
    await act(async () => find("Plan abilities")!.click());
    await until(() => document.querySelector(".ability-screen"));
    await back();
    await until(() => document.querySelector(".goal-order"));
    await wait();
    expect(document.activeElement!.textContent).toBe("Plan abilities");
    expect(document.querySelector("dialog")!.scrollTop).toBe(420);
  });
  it("closes with the browser's Back button", async () => {
    await start(setup());
    await act(async () => window.history.back());
    await until(() => !document.querySelector(".ability-screen"));
    expect(document.querySelector(".intel")).not.toBeNull();
  });
  it("still answers what is missing from the stats", async () => {
    await start(
      setup().filter(
        (i) =>
          !(
            i.isEquipped &&
            i.slotName === "Legs" &&
            i.characterId === hunter.id
          ),
      ),
      false,
    );
    await press("What’s missing");
    expect(screen()).toContain("no reading from your equipped legs");
    await back();
    // The same without the subclass, where there is nothing to plan yet.
    await refresh(
      others(hunter.id).filter(
        (i) =>
          !(
            i.isEquipped &&
            i.slotName === "Legs" &&
            i.characterId === hunter.id
          ),
      ),
    );
    await press("What’s missing");
    expect(screen()).toContain("isn’t in this sync");
    expect(screen()).toContain("no reading from your equipped legs");
  });
});

describe("socketed artifact budgets", () => {
  const worn = () => wearing(subclass(gunslinger, hunter, fiveFragments));
  it("defaults to equipped Tablet of Ruin, enforces the slot groups and offers explicit future planning", async () => {
    const { socketLayout } = await import(
      "@/lib/planner/abilities/socket-artifacts"
    );
    const d = socketLayout(3821685388)!;
    const [a, b, c] = d.tiers.map((t) => t.perks);
    const picks = [a[0], a[1], b[0], b[1], b[2], c[0], c[1]];
    progress = {
      artifactPoints: 7,
      active: { artifactHash: d.hash, perkHashes: picks.map((p) => p.hash) },
      visible: d.tiers.flatMap((t) => t.perks.map((p) => p.hash)),
      enabled: [0, 1, 2, 3, 4, 5, 6],
    };
    await start(worn());
    await tab("Artifact");
    expect(screen()).toContain("Tablet of Ruin");
    expect(screen()).toContain("7 / 7 planned");
    expect(document.querySelectorAll(".tier li[data-picked]")).toHaveLength(7);
    expect(button(new RegExp("^Pick " + a[2].name)).ariaDisabled).toBe("true");
    await press(new RegExp("^Pick " + a[2].name));
    expect(screen()).not.toContain("8 perks picked with 7 points");
    expect(document.querySelectorAll(".tier li[data-picked]")).toHaveLength(7);
    await press("Remove " + a[0].name);
    expect(button(new RegExp("^Pick " + c[2].name)).ariaDisabled).toBe("true");
    expect(button("Pick " + a[2].name).ariaDisabled).toBeNull();
    await press("Simulate a different budget");
    await type(".points-field input", "3");
    expect(screen()).toContain("6 perks picked with 3 points");
    expect(kept().simulateArtifact).toBe(true);
    await type(".points-field input", "17");
    expect(screen()).toContain("effective budget is 7");
    await press("Use my current picks");
    expect(screen()).toContain("7 / 7 planned");
    expect(kept().simulateArtifact).toBeUndefined();
  });
  it.each(["same", "legacy"])(
    "shows equipped sockets beside a %s draft without replacing it",
    async (which) => {
      const { socketLayout } = await import(
        "@/lib/planner/abilities/socket-artifacts"
      );
      const d = socketLayout(3821685388)!;
      const [a, b, c] = d.tiers.map((t) => t.perks);
      const picks = [a[0], a[1], b[0], b[1], b[2], c[0], c[1]];
      progress = {
        artifactPoints: 7,
        active: { artifactHash: d.hash, perkHashes: picks.map((p) => p.hash) },
        visible: d.tiers.flatMap((t) => t.perks.map((p) => p.hash)),
        enabled: [0, 1, 2, 3, 4, 5, 6],
      };
      const artifact =
        which === "same"
          ? { artifactHash: d.hash, perkHashes: [a[0].hash] }
          : { artifactHash: definition.hash, perkHashes: [firstPerk.hash] };
      const stored = JSON.stringify({
        plan: { ...createPlan(gunslinger), artifact },
      });
      localStorage.setItem(legacyKey, stored);
      await start(worn(), false);
      await until(() => find(/^Subclass · .* · Planned/));
      await press(/^Subclass · /);
      await tab("Artifact");
      const synced = document.querySelector(".synced-artifact")!;
      expect(synced.textContent).toContain(
        "Equipped artifact · Tablet of Ruin",
      );
      expect(synced.textContent).toContain("7 / 7 slots filled");
      expect(
        Array.from(synced.querySelectorAll("li"), (li) => li.textContent),
      ).toEqual(picks.map((p) => p.name));
      expect(synced.querySelectorAll("li .glyph")).toHaveLength(7);
      expect(synced.querySelector("button")).toBeNull();
      if (which === "same") {
        expect(text(".artifact-mode")).toContain("Artifact draft");
        expect(text(".artifact-points")).toBe("Slots7Planned1Left6");
        expect(document.querySelectorAll(".tier li[data-picked]")).toHaveLength(
          1,
        );
      } else {
        expect(find("Use my current artifact")).toBeDefined();
      }
      expect(localStorage.getItem(legacyKey)).toBe(stored);
      expect(kept()).toBeNull();
    },
  );
  it("holds additions when unknown, enables manual planning, and never permits one more", async () => {
    await start(worn());
    await tab("Artifact");
    const first = () =>
      document.querySelector<HTMLButtonElement>(
        ".tier button[aria-label^='Pick ']",
      )!;
    expect(document.querySelectorAll(".tier")).toHaveLength(3);
    expect(first().ariaDisabled).toBe("true");
    await act(async () => first().click());
    expect(find("Pick for 1 point")).toBeUndefined();
    await type(".points-field input", "1");
    expect(first().ariaDisabled).toBeNull();
    await act(async () => first().click());
    expect(first().ariaDisabled).toBe("true");
    expect(text(".artifact-capacity")).toContain("1 / 1");
  });
  it("does not accept progression from an incomplete snapshot as current", async () => {
    partialArtifact = true;
    progress = reportedArtifact(12, firstPerk.hash);
    await start(worn());
    await tab("Artifact");
    expect(screen()).toContain("Incomplete inventory");
    expect(document.querySelector(".synced-artifact")).toBeNull();
    expect(screen()).toContain("Budget unknown");
    expect(document.querySelectorAll(".tier li[data-picked]")).toHaveLength(0);
  });
  it("shows the accepted artifact read-only after rejecting an older response", async () => {
    mintedAt = "2026-10-20T10:10:50Z";
    progress = reportedArtifact(3, firstPerk.hash);
    await start(worn());
    await back();
    mintedAt = "2026-10-20T10:10:49Z";
    progress = reportedArtifact(1);
    await refresh(worn());
    await press(/^Subclass · /);
    await tab("Artifact");
    expect(text(".synced-artifact")).toContain(
      "Last known artifact · unverified",
    );
    expect(text(".synced-artifact")).toContain(firstPerk.name);
    expect(text(".synced-artifact")).toContain("1 / 3");
    expect(screen()).not.toContain("Manual simulation");
    expect(
      document.querySelector(".artifact-board button, .perk-detail"),
    ).toBeNull();
    expect(kept()).toBeNull();
  });
  it("flags repeated snapshots and rejects older budgets without losing edited picks", async () => {
    mintedAt = "2026-10-20T10:10:50Z";
    progress = reportedArtifact(3, firstPerk.hash);
    await start(worn());
    await tab("Artifact");
    await press("Pick " + secondPerk.name);
    await back();
    mintedAt = "2026-10-20T11:10:50.0000000+01:00";
    await refresh(worn());
    expect(text(".sync")).toContain("Repeated snapshot");
    expect(document.querySelector(".sync")?.getAttribute("data-tone")).toBe(
      "warn",
    );
    expect(text(".sync")).toContain(
      new Date(mintedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
    );
    await press(/^Subclass · /);
    await tab("Artifact");
    expect(screen()).toContain("repeated this snapshot");
    expect(status()).toContain("Artifact 2 of 3");
    await back();
    mintedAt = "2026-10-20T10:10:49Z";
    progress = reportedArtifact(1);
    await refresh(worn());
    expect(text(".sync")).toContain("Older snapshot");
    expect(document.querySelector(".sync")?.getAttribute("title")).toContain(
      "ignored",
    );
    await press(/^Subclass · /);
    await tab("Artifact");
    expect(screen()).toContain("older snapshot");
    expect(status()).toContain("Artifact unverified");
    expect(document.querySelectorAll(".tier li[data-picked]")).toHaveLength(2);
    expect(
      document
        .querySelector(".tier button[aria-label^='Pick ']")
        ?.getAttribute("aria-disabled"),
    ).toBe("true");
  });
  it("syncs an artifact into a subclass-only saved plan without editing it", async () => {
    const value = { plan: createPlan(gunslinger) };
    localStorage.setItem(legacyKey, JSON.stringify(value));
    progress = reportedArtifact(3, firstPerk.hash);
    await start(worn(), false);
    await until(() => find(/^Subclass · .* · Planned/));
    await press(/^Subclass · /);
    await tab("Artifact");
    expect(status()).toContain("Artifact 1 of 3");
    expect(kept()).toBeNull();
    expect(localStorage.getItem(legacyKey)).toBe(JSON.stringify(value));
    await press("Clear picks");
    expect(status()).toContain("Artifact 0 of 3");
    expect(kept().plan.artifact.perkHashes).toEqual([]);
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await start(worn(), false);
    await until(() => find(/^Subclass · .* · Planned/));
    await press(/^Subclass · /);
    await tab("Artifact");
    expect(status()).toContain("Artifact 0 of 3");
    await press("Use my current picks");
    expect(status()).toContain("Artifact 1 of 3");
  });
  it("retains a 17-pick legacy plan as unverified, and permits repair only", async () => {
    const perkHashes = definition.tiers
      .flatMap((t) => t.perks.map((p) => p.hash))
      .slice(0, 17);
    localStorage.setItem(
      legacyKey,
      JSON.stringify({
        plan: {
          ...createPlan(gunslinger),
          artifact: { artifactHash: definition.hash, perkHashes },
        },
      }),
    );
    await start(worn(), false);
    await until(() => find(/^Subclass · .* · Planned/));
    await press(/^Subclass · /);
    await tab("Artifact");
    expect(screen()).toContain("17 unverified picks retained");
    expect(screen()).toContain("Legacy unlocks");
    const add = document.querySelectorAll<HTMLButtonElement>(
      ".tier button[aria-label^='Pick ']",
    );
    expect(add.length).toBeGreaterThan(0);
    expect([...add].every((b) => b.ariaDisabled === "true")).toBe(true);
    await press("Remove " + firstPerk.name);
    expect(document.querySelectorAll(".tier li[data-picked]")).toHaveLength(16);
  });
});
