import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError } from "./db";

export function jsonError(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json({ ok: false, error: error.code, message: error.message }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      { ok: false, error: "validation_error", message: error.issues[0]?.message || "Dados inválidos", issues: error.issues },
      { status: 400 },
    );
  }
  console.error(error);
  return NextResponse.json(
    { ok: false, error: "internal_error", message: "Não foi possível concluir agora. Tente novamente." },
    { status: 500 },
  );
}

export async function readJson(request: Request, maxBytes = 64_000): Promise<unknown> {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new AppError("Dados enviados são grandes demais.", 413, "payload_too_large");
  }
  try {
    return JSON.parse(text || "{}");
  } catch {
    throw new AppError("JSON inválido.", 400, "invalid_json");
  }
}
