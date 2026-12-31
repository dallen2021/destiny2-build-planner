import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { zipSync } from "fflate";
import { expect, it } from "vitest";
import { openManifestDatabase } from "./manifest-database";

function archive(level: 0 | 6 = 6) {
  const dir = mkdtempSync(path.join(tmpdir(), "manifest-test-"));
  try {
    const file = path.join(dir, "test.sqlite");
    const db = new DatabaseSync(file);
    db.exec(
      "CREATE TABLE defs(id INTEGER PRIMARY KEY, data BLOB); INSERT INTO defs VALUES(-1, randomblob(600000))",
    );
    db.close();
    return zipSync({ "world.content": readFileSync(file) }, { level });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it.each([6, 0] as const)(
  "opens a read-only database across split headers and chunks, level %i",
  async (level) => {
    const bytes = archive(level);
    let offset = 0;
    const stream = new ReadableStream({
      pull(controller) {
        if (offset >= bytes.length) return controller.close();
        const start = offset;
        offset += start < 50 ? 1 : 13007;
        controller.enqueue(bytes.subarray(start, offset));
      },
    });
    const db = await openManifestDatabase(new Response(stream));
    try {
      expect(
        db.prepare("SELECT length(data) AS n FROM defs WHERE id = -1").get(),
      ).toMatchObject({ n: 600000 });
      expect(() => db.exec("DELETE FROM defs")).toThrow(/readonly/);
    } finally {
      db.close();
    }
  },
);

it("keeps the order and checksum when very small reads alternate with large buffers", async () => {
  const bytes = archive();
  let i = 0;
  let start = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (start >= bytes.length) return controller.close();
      const end = start + (i++ % 40 === 0 ? 65536 : 127);
      controller.enqueue(bytes.subarray(start, end));
      start = end;
    },
  });
  const db = await openManifestDatabase(new Response(stream));
  try {
    expect(
      db.prepare("SELECT length(data) AS n FROM defs").get(),
    ).toMatchObject({ n: 600000 });
  } finally {
    db.close();
  }
});

it("rejects incomplete, mis-sized and corrupt archives before exposing the handle", async () => {
  const zip = archive();
  const open = (data: Uint8Array) =>
    openManifestDatabase(new Response(Uint8Array.from(data)));
  for (const length of [0, 29, 70, zip.length / 2])
    await expect(open(zip.subarray(0, length))).rejects.toThrow();
  for (const index of [0, 14, 18, 22]) {
    const broken = zip.slice();
    broken[index] ^= 1;
    await expect(open(broken)).rejects.toThrow();
  }
});

it("propagates a failed download mid-stream", async () => {
  const partial = archive().subarray(0, 500);
  let sent = false;
  const stream = new ReadableStream({
    pull(controller) {
      if (sent) return controller.error(new Error("interrupted"));
      controller.enqueue(partial);
      sent = true;
    },
  });
  await expect(openManifestDatabase(new Response(stream))).rejects.toThrow(
    "interrupted",
  );
});
