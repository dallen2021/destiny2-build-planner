import { NextRequest, NextResponse } from "next/server";
import {
  catalogSearch,
  catalogDetail,
  catalogIndexBody,
  catalogVersion,
} from "@/lib/planner/catalog";
import { catalogQuery } from "@/lib/planner/catalog-search";

const immutable = "public, max-age=31536000, s-maxage=31536000, immutable";
const short = "public, max-age=900, s-maxage=3600";
// Only the public index is immutable for the lifetime of this release.
// Each response reads its own stream from the same encoded bytes.
const bodies: Partial<Record<"index" | "rows1", Blob>> = {};

function error(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

export function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const hash = params.get("hash");
  const index = params.get("index");
  const version = params.get("version");
  const format = params.get("format");
  const rawLimit = params.get("limit") ?? "40";
  const offset = Number(params.get("offset") || 0);
  const limit = Number(rawLimit);
  if (
    (hash !== null && !/^\d{1,10}$/.test(hash)) ||
    (index !== null && hash !== null) ||
    (format !== null && (index === null || format !== "rows1")) ||
    (version !== null && hash === null) ||
    ["hash", "version", "index", "limit", "offset", "format"].some(
      (key) => params.getAll(key).length > 1,
    ) ||
    !/^\d{1,3}$/.test(rawLimit) ||
    limit < 1 ||
    limit > 200 ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    return error("Invalid lookup", 400);

  // Never cache the current content under a stale client's version.
  const requested = index ?? version;
  if (requested !== null && requested !== catalogVersion)
    return error("Catalog version changed", 409);

  if (index !== null) {
    const key = format === "rows1" ? format : "index";
    const body = (bodies[key] ??= new Blob([catalogIndexBody(key)], {
      type: "application/json",
    }));
    return new NextResponse(body, {
      headers: { "Cache-Control": immutable },
    });
  }
  if (hash !== null) {
    const detail = catalogDetail(Number(hash));
    if (!detail) return error("Definition unavailable", 404);
    return NextResponse.json(detail, {
      headers: { "Cache-Control": version !== null ? immutable : short },
    });
  }

  const { query, perks, kind } = catalogQuery(params);
  return NextResponse.json(catalogSearch(query, perks, kind, offset, limit), {
    headers: { "Cache-Control": short },
  });
}
