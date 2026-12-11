import { NextResponse } from "next/server";
import { AppError } from "@/lib/db";
import { todayInSaoPaulo } from "@/lib/format";
import { jsonError, readJson } from "@/lib/http";
import { customerOrderMessage, whatsappUrl } from "@/lib/messages";
import { createPublicOrder } from "@/lib/repository";
import { publicOrderSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const idempotencyKey = request.headers.get("idempotency-key")?.trim() || "";
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(idempotencyKey)) {
      throw new AppError("Chave de idempotência inválida.", 400, "invalid_idempotency_key");
    }
    const input = publicOrderSchema.parse(await readJson(request));
    if (input.deliveryDate < todayInSaoPaulo()) {
      throw new AppError("Escolha uma data de hoje em diante.", 400, "past_delivery_date");
    }
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const { store, order, duplicate } = await createPublicOrder(input, idempotencyKey, ip);
    if (!order) throw new AppError("Não foi possível registrar o pedido.", 500, "order_not_created");
    return NextResponse.json({
      ok: true,
      duplicate,
      order,
      whatsappUrl: whatsappUrl(store.whatsappPhone, customerOrderMessage(order, store)),
    }, { status: duplicate ? 200 : 201 });
  } catch (error) {
    return jsonError(error);
  }
}
