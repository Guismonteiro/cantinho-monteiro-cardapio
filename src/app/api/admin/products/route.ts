import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/http";
import { requireMember, saveProduct } from "@/lib/repository";
import { productSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const context = await requireMember("admin");
    const id = await saveProduct(context, productSchema.parse(await readJson(request)));
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
