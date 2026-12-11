import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, readJson } from "@/lib/http";
import { requireMember, updateOrder } from "@/lib/repository";
import { orderPatchSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireMember("staff");
    const { id } = await params;
    const order = await updateOrder(context, z.string().uuid().parse(id), orderPatchSchema.parse(await readJson(request)));
    return NextResponse.json({ ok: true, order });
  } catch (error) {
    return jsonError(error);
  }
}
