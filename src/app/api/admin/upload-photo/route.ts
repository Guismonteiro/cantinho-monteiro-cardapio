import { NextResponse } from "next/server";
import { AppError } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { requireMember } from "@/lib/repository";
import { uploadProductPhoto } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireMember("admin");
    const form = await request.formData();
    const file = form.get("file");
    const productName = String(form.get("productName") || "produto").slice(0, 160);
    if (!(file instanceof File)) throw new AppError("Selecione uma foto.", 400, "missing_file");
    const url = await uploadProductPhoto(file, productName);
    return NextResponse.json({ ok: true, url }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
