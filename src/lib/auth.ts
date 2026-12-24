import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { apiTokens, type PublicUser, type User, users } from "@/db/schema";
import { SESSION_COOKIE_NAME } from "./constants";

const TOKEN_BYTES = 24;
const DEFAULT_TOKEN_TTL_DAYS = 30;

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function generateRawToken(): string {
  return `twg_${crypto.randomBytes(TOKEN_BYTES).toString("base64url")}`;
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _passwordHash, ...safe } = user;
  return safe;
}

export async function createApiToken(
  userId: string,
  label = "session",
  ttlDays = DEFAULT_TOKEN_TTL_DAYS
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateRawToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  await db.insert(apiTokens).values({
    userId,
    tokenHash,
    label,
    expiresAt,
  });

  return { token, expiresAt };
}

export async function revokeApiToken(rawToken: string): Promise<void> {
  const tokenHash = hashToken(rawToken);
  await db.delete(apiTokens).where(eq(apiTokens.tokenHash, tokenHash));
}

export function extractTokenFromHeaders(headers: Headers): string | null {
  const authHeader = headers.get("authorization");
  if (authHeader) {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return null;
}

export async function extractTokenFromRequest(
  req: Request
): Promise<string | null> {
  const bearer = extractTokenFromHeaders(req.headers);
  if (bearer) return bearer;

  // Fallback for browser requests using the HttpOnly session cookie.
  const cookieHeader = req.headers.get("cookie");
  if (cookieHeader) {
    const parts = cookieHeader.split(";");
    for (const part of parts) {
      const [name, ...rest] = part.trim().split("=");
      if (name === SESSION_COOKIE_NAME && rest.length > 0) {
        return decodeURIComponent(rest.join("="));
      }
    }
  }

  try {
    const cookieStore = await cookies();
    return cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

export async function getUserByToken(
  rawToken: string
): Promise<PublicUser | null> {
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({ user: users })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(
      and(
        eq(apiTokens.tokenHash, tokenHash),
        or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, now))
      )
    )
    .limit(1);

  if (!rows[0]) return null;
  return toPublicUser(rows[0].user);
}

export async function getUserFromRequest(
  req: Request
): Promise<PublicUser | null> {
  const token = await extractTokenFromRequest(req);
  if (!token) return null;
  return getUserByToken(token);
}

export function unauthorizedResponse(
  message = "Unauthorized: provide a valid Bearer token or sign in."
) {
  return NextResponse.json({ error: message }, { status: 401 });
}

export function attachSessionCookie(
  res: NextResponse,
  token: string,
  expiresAt: Date
): NextResponse {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return res;
}

export function clearSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
