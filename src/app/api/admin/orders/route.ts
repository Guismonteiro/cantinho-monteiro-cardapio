import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { createManualOrder, requireMember } from "@/lib/repository";
import { manualOrderSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const context = await requireMember("staff");
    const input = manualOrderSchema.parse(await readJson(request));
    const order = await createManualOrder(context, input);
    return NextResponse.json({ ok: true, order }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
