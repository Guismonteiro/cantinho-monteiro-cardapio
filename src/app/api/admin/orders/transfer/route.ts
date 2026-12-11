import { NextResponse } from "next/server";
import { AppError } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { MAX_ORDER_IMPORT_BYTES } from "@/lib/order-transfer.mjs";
import { exportOrders, importOrders, requireMember } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const context = await requireMember("admin");
    const backup = await exportOrders(context);
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(`${JSON.stringify(backup, null, 2)}\n`, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="cantinho-pedidos-${date}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const context = await requireMember("admin");

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_ORDER_IMPORT_BYTES) {
      throw new AppError(
        `Arquivo grande demais; o limite é ${MAX_ORDER_IMPORT_BYTES} bytes.`,
        413,
        "payload_too_large",
      );
    }

    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_ORDER_IMPORT_BYTES) {
      throw new AppError(
        `Arquivo grande demais; o limite é ${MAX_ORDER_IMPORT_BYTES} bytes.`,
        413,
        "payload_too_large",
      );
    }

    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new AppError("Arquivo não contém JSON válido.", 400, "invalid_json");
    }

    const result = await importOrders(context, payload);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return jsonError(error);
  }
}
