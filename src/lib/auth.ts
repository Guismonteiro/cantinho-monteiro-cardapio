import { createNeonAuth } from "@neon/auth/next/server";
import { AppError } from "./db";

type NeonAuthInstance = ReturnType<typeof createNeonAuth>;
let cached: NeonAuthInstance | null = null;

export function isAuthConfigured(): boolean {
  return Boolean(
    process.env.NEON_AUTH_BASE_URL &&
    process.env.NEON_AUTH_COOKIE_SECRET &&
    process.env.NEON_AUTH_COOKIE_SECRET.length >= 32,
  );
}

export function getAuth(): NeonAuthInstance {
  if (!isAuthConfigured()) {
    throw new AppError(
      "Login não configurado. Defina NEON_AUTH_BASE_URL e NEON_AUTH_COOKIE_SECRET (32+ caracteres).",
      503,
      "auth_not_configured",
    );
  }
  cached ??= createNeonAuth({
    baseUrl: process.env.NEON_AUTH_BASE_URL!,
    cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET! },
  });
  return cached;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const auth = getAuth();
  const result = await auth.getSession();
  const user = result.data?.user;
  if (!user?.id || !user.email) return null;
  return {
    id: String(user.id),
    email: String(user.email).trim().toLowerCase(),
    name: String(user.name || ""),
  };
}
