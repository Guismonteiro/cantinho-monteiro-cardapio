import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, readJson } from "@/lib/http";
import { requireMember, updateOrder } from "@/lib/repository";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  status: z.enum(["recebido", "confirmado", "preparando", "pronto", "entregue", "cancelado"]).optional(),
  paymentStatus: z.enum(["pendente", "sinal", "pago"]).optional(),
  notes: z.string().trim().max(1000).optional(),
}).refine((value) => Object.keys(value).length > 0, "Nada para atualizar");

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireMember("staff");
    const { id } = await params;
    const order = await updateOrder(context, z.string().uuid().parse(id), patchSchema.parse(await readJson(request)));
    return NextResponse.json({ ok: true, order });
  } catch (error) {
    return jsonError(error);
  }
}
