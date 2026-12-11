import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { getCatalog } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ ok: true, catalog: await getCatalog() });
  } catch (error) {
    return jsonError(error);
  }
}
