import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, readJson } from "@/lib/http";
import { deleteIdea, requireMember, saveIdea } from "@/lib/repository";
import { ideaSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireMember("staff");
    const { id } = await params;
    await saveIdea(context, ideaSchema.parse(await readJson(request)), z.string().uuid().parse(id));
    return NextResponse.json({ ok: true, id });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireMember("staff");
    const { id } = await params;
    await deleteIdea(context, z.string().uuid().parse(id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
