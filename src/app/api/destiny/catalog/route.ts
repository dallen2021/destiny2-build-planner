import { NextRequest, NextResponse } from "next/server";
import { catalogSearch, catalogDetail } from "@/lib/planner/catalog";

export function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const h = params.get("hash");
  const offset = Number(params.get("offset") || 0);
  if (
    (h !== null && !/^\d{1,10}$/.test(h)) ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    return NextResponse.json({ error: "Invalid lookup" }, { status: 400 });
  const results = h
    ? catalogDetail(+h)
    : catalogSearch(
        (params.get("q") ?? "").slice(0, 100),
        (params.get("perks") ?? "")
          .slice(0, 160)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 4),
        params.get("kind") ?? "",
        offset,
      );
  if (!results)
    return NextResponse.json(
      { error: "Definition unavailable" },
      { status: 404 },
    );
  return NextResponse.json(results, {
    headers: { "Cache-Control": "public, max-age=900, s-maxage=3600" },
  });
}
