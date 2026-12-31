import { createWriteStream } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { createInflateRaw, crc32 } from "node:zlib";
import { unzipSync } from "fflate";

// Bungie's mobile databases are single-file ZIPs. For a sized deflate entry
// we can inflate on the native worker pool as the download arrives, without
// keeping either the ZIP or the expanded world in memory. Never extract paths.
async function extract(response: Response, file: string) {
  if (!response.body) throw new Error("Empty manifest");
  const reader = response.body.getReader();
  try {
    let prefix: Buffer = Buffer.alloc(0);
    while (prefix.length < 30) {
      const { value, done } = await reader.read();
      if (done) throw new Error("Incomplete ZIP header");
      prefix = Buffer.concat([prefix, value]);
    }
    if (prefix.readUInt32LE(0) !== 0x04034b50)
      throw new Error("Invalid manifest archive");
    const flags = prefix.readUInt16LE(6);
    const method = prefix.readUInt16LE(8);
    const checksum = prefix.readUInt32LE(14);
    const compressed = prefix.readUInt32LE(18);
    const size = prefix.readUInt32LE(22);
    if (
      method !== 8 ||
      flags & 9 ||
      !compressed ||
      compressed === 0xffffffff ||
      size === 0xffffffff
    ) {
      // Preserve support for stored entries, descriptors and ZIP64.
      const chunks: Uint8Array[] = [prefix];
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      const [bytes] = Object.values(unzipSync(Buffer.concat(chunks)));
      if (!bytes?.length) throw new Error("Empty manifest");
      return await writeFile(file, bytes);
    }

    const start = 30 + prefix.readUInt16LE(26) + prefix.readUInt16LE(28);
    const end = start + compressed;
    async function* entry() {
      let offset = 0;
      // Each input to the native inflater requires a worker round trip.
      // Combine small network reads, but pass large buffers through directly.
      let pending: Uint8Array[] = [];
      let bytes = 0;
      let chunk: Uint8Array = prefix;
      for (;;) {
        const next = offset + chunk.byteLength;
        if (next > start && offset < end) {
          const part = chunk.subarray(
            Math.max(0, start - offset),
            end - offset,
          );
          const direct = part.byteLength > 8 * 1024;
          if (!direct && part.byteLength) {
            pending.push(part);
            bytes += part.byteLength;
          }
          if (
            bytes &&
            (direct ||
              bytes >= 64 * 1024 ||
              pending.length >= 32 ||
              next >= end)
          ) {
            yield pending.length === 1
              ? pending[0]
              : Buffer.concat(pending, bytes);
            pending = [];
            bytes = 0;
          }
          if (direct) yield part;
        }
        offset = next;
        const { done, value } = await reader.read();
        if (done) break;
        chunk = value;
      }
      if (offset < end + 22) throw new Error("Truncated manifest archive");
    }
    const decoder = createInflateRaw({ chunkSize: 256 * 1024 });
    let check = 0;
    let written = 0;
    await pipeline(
      entry(),
      decoder,
      async function* verify(source) {
        for await (const chunk of source) {
          written += chunk.length;
          if (written > size) throw new Error("Oversized manifest");
          check = crc32(chunk, check);
          yield chunk;
        }
      },
      createWriteStream(file),
    );
    if (
      written !== size ||
      check !== checksum ||
      decoder.bytesWritten !== compressed
    )
      throw new Error("Invalid manifest contents");
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function openManifestDatabase(response: Response) {
  const dir = await mkdtemp(path.join(tmpdir(), "planner-"));
  const file = path.join(dir, "manifest.sqlite");
  try {
    await extract(response, file);
    return new DatabaseSync(file, { readOnly: true });
  } finally {
    // On Vercel/Linux an open handle survives unlink until the index closes.
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
