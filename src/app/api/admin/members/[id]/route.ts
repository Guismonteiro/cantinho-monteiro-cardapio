import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, readJson } from "@/lib/http";
import { deleteMember, requireMember, saveMember } from "@/lib/repository";
import { memberSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireMember("admin");
    const { id } = await params;
    await saveMember(context, memberSchema.parse(await readJson(request)), z.string().uuid().parse(id));
    return NextResponse.json({ ok: true, id });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireMember("admin");
    const { id } = await params;
    await deleteMember(context, z.string().uuid().parse(id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
