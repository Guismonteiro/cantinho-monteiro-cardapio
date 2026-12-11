import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { getAdminData, requireMember } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const context = await requireMember("staff");
    return NextResponse.json({ ok: true, data: await getAdminData(context) });
  } catch (error) {
    return jsonError(error);
  }
}
