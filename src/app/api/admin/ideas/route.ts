import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { requireMember, saveIdea } from "@/lib/repository";
import { ideaSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const context = await requireMember("staff");
    const id = await saveIdea(context, ideaSchema.parse(await readJson(request)));
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
