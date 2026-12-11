import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Decide se o build deve preparar o banco.
 *
 * Somente um build de produção da Vercel com DATABASE_URL configurada roda
 * migrations + seed. Builds locais, Preview e builds sem banco fazem apenas
 * `next build`, sem fingir que o banco foi preparado.
 */
export function shouldPrepareDatabase(env = process.env) {
  return Boolean(env.DATABASE_URL) && env.VERCEL_ENV === "production";
}

export function databasePreparationSkipReason(env = process.env) {
  if (!env.DATABASE_URL) return "DATABASE_URL ausente";
  if (env.VERCEL_ENV !== "production") {
    return `VERCEL_ENV=${env.VERCEL_ENV || "(ausente)"}, não production`;
  }
  return "";
}

function runNodeScript(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: process.cwd(),
    env: process.env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${path.basename(script)} falhou com código ${result.status ?? "desconhecido"}.`);
  }
}

export function runBuild(env = process.env) {
  if (shouldPrepareDatabase(env)) {
    console.log("Build de produção com DATABASE_URL: rodando migrations e seed não-destrutivo antes do Next.js.");
    runNodeScript(path.join(process.cwd(), "scripts", "migrate.mjs"));
    runNodeScript(path.join(process.cwd(), "scripts", "seed.mjs"));
  } else {
    console.log(
      `Banco não preparado neste build (${databasePreparationSkipReason(env)}); ` +
      "rodando apenas o build do Next.js.",
    );
  }

  runNodeScript(
    path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next"),
    ["build"],
  );
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  try {
    runBuild();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
