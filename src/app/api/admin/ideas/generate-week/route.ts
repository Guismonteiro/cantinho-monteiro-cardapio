import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { generateWeekIdeas, requireMember } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const context = await requireMember("staff");
    return NextResponse.json({ ok: true, created: await generateWeekIdeas(context) });
  } catch (error) {
    return jsonError(error);
  }
}
