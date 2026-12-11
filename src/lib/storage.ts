import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { AppError } from "./db";
import { slugify } from "./format";

const allowedTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export function isStorageConfigured(): boolean {
  return Boolean(
    process.env.AWS_ACCESS_KEY_ID &&
    process.env.AWS_SECRET_ACCESS_KEY &&
    process.env.AWS_ENDPOINT_URL_S3 &&
    process.env.AWS_REGION,
  );
}

export async function uploadProductPhoto(file: File, productName: string): Promise<string> {
  if (!isStorageConfigured()) {
    throw new AppError(
      "Upload de fotos não configurado. Configure o Neon Object Storage ou informe uma URL de foto.",
      503,
      "storage_not_configured",
    );
  }
  const extension = allowedTypes.get(file.type);
  if (!extension) throw new AppError("Envie uma imagem JPG, PNG ou WebP.", 400, "invalid_image_type");
  if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
    throw new AppError("A foto deve ter no máximo 5 MB.", 413, "image_too_large");
  }

  const bucket = process.env.NEON_STORAGE_BUCKET || "product-photos";
  const endpoint = process.env.AWS_ENDPOINT_URL_S3!.replace(/\/+$/, "");
  const key = `products/${slugify(productName)}-${randomUUID()}.${extension}`;
  const client = new S3Client({
    region: process.env.AWS_REGION,
    endpoint,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    },
  });

  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: Buffer.from(await file.arrayBuffer()),
    ContentType: file.type,
    CacheControl: "public, max-age=31536000, immutable",
  }));

  return `${endpoint}/${bucket}/${key}`;
}
