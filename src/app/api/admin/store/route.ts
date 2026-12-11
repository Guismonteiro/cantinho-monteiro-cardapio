import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { requireMember, updateStore } from "@/lib/repository";
import { storeSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    const context = await requireMember("admin");
    await updateStore(context, storeSchema.parse(await readJson(request)));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
