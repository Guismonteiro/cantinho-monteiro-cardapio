import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let cached: NeonQueryFunction<false, false> | null = null;

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export function getSql(): NeonQueryFunction<false, false> {
  if (!process.env.DATABASE_URL) {
    throw new AppError("Banco de dados não configurado. Defina DATABASE_URL do projeto Neon separado.", 503, "database_not_configured");
  }
  cached ??= neon(process.env.DATABASE_URL);
  return cached;
}

export class AppError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code = "bad_request",
  ) {
    super(message);
  }
}

export function defaultStoreSlug(): string {
  return process.env.DEFAULT_STORE_SLUG || "cantinho-monteiro";
}
