import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { requireMember, saveMember } from "@/lib/repository";
import { memberSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const context = await requireMember("admin");
    const id = await saveMember(context, memberSchema.parse(await readJson(request)));
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
