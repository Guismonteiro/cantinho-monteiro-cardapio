import { NextResponse } from "next/server";
import { getAuth, isAuthConfigured } from "@/lib/auth";

export const dynamic = "force-dynamic";

function notConfigured() {
  return NextResponse.json(
    { ok: false, error: "auth_not_configured", message: "Login ainda não configurado neste ambiente." },
    { status: 503 },
  );
}

async function handle(request: Request, context: { params: Promise<{ path: string[] }> }) {
  if (!isAuthConfigured()) return notConfigured();
  const handlers = getAuth().handler();
  const method = request.method as keyof typeof handlers;
  return handlers[method](request, context);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
