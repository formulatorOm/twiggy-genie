import { NextResponse } from "next/server";
import { isAppError } from "./errors";

export function handleApiError(err: unknown, context: string) {
  if (isAppError(err)) {
    return NextResponse.json(err.toJSON(), { status: err.status });
  }
  console.error(`${context} error:`, err);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

export function parseOptionalNumber(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

