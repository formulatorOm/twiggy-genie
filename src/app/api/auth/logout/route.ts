import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  extractTokenFromRequest,
  revokeApiToken,
} from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const token = await extractTokenFromRequest(req);
    if (token) {
      await revokeApiToken(token);
    }
    const res = NextResponse.json({ ok: true }, { status: 200 });
    return clearSessionCookie(res);
  } catch (err) {
    console.error("POST /api/auth/logout error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
