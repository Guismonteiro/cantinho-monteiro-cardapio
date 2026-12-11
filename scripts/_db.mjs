import { neon } from "@neondatabase/serverless";

export function getSql() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL não configurada. Copie .env.example para .env.local e preencha a conexão do projeto Neon separado.");
  }
  return neon(process.env.DATABASE_URL);
}

/**
 * Divide um arquivo de migration em comandos SQL completos.
 *
 * O driver HTTP do Neon aceita um comando por vez em sql.query, então a
 * divisão precisa respeitar tudo que pode conter ";" sem encerrar o comando:
 * dollar-quoting ($$...$$ e $tag$...$tag$, ex.: blocos DO e funções),
 * strings simples (inclusive E'...' com escapes), identificadores entre
 * aspas duplas e comentários de linha/bloco. Dividir por /;\s*\n/ quebrava
 * blocos DO $$ nos ";" internos e gerava "unterminated dollar-quoted string".
 */
export function splitSqlStatements(text) {
  const statements = [];
  let current = "";
  let hasCode = false;
  let i = 0;
  const isIdentChar = (ch) => ch !== undefined && /[A-Za-z0-9_$]/.test(ch);

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    // Comentário de linha: vai até o fim da linha, ";" dentro não separa.
    if (ch === "-" && next === "-") {
      const end = text.indexOf("\n", i);
      const stop = end === -1 ? text.length : end;
      current += text.slice(i, stop);
      i = stop;
      continue;
    }

    // Comentário de bloco (aninhável no Postgres).
    if (ch === "/" && next === "*") {
      let depth = 0;
      let j = i;
      while (j < text.length) {
        if (text[j] === "/" && text[j + 1] === "*") {
          depth += 1;
          j += 2;
        } else if (text[j] === "*" && text[j + 1] === "/") {
          depth -= 1;
          j += 2;
          if (depth === 0) break;
        } else {
          j += 1;
        }
      }
      if (depth !== 0) throw new Error("Comentário de bloco não terminado na migration.");
      current += text.slice(i, j);
      i = j;
      continue;
    }

    // String simples; '' é aspa escapada e, em E'...', \ também escapa.
    if (ch === "'") {
      const isEscapeString =
        (text[i - 1] === "e" || text[i - 1] === "E") && !isIdentChar(text[i - 2]);
      let j = i + 1;
      let closed = false;
      while (j < text.length) {
        const c = text[j];
        if (isEscapeString && c === "\\") {
          j += 2;
          continue;
        }
        if (c === "'") {
          if (text[j + 1] === "'") {
            j += 2;
            continue;
          }
          closed = true;
          j += 1;
          break;
        }
        j += 1;
      }
      if (!closed) throw new Error("String não terminada na migration.");
      current += text.slice(i, j);
      hasCode = true;
      i = j;
      continue;
    }

    // Identificador entre aspas duplas; "" é aspa escapada.
    if (ch === '"') {
      let j = i + 1;
      let closed = false;
      while (j < text.length) {
        if (text[j] === '"') {
          if (text[j + 1] === '"') {
            j += 2;
            continue;
          }
          closed = true;
          j += 1;
          break;
        }
        j += 1;
      }
      if (!closed) throw new Error("Identificador entre aspas não terminado na migration.");
      current += text.slice(i, j);
      hasCode = true;
      i = j;
      continue;
    }

    // Dollar-quoting: $$...$$ ou $tag$...$tag$. Não confunde com parâmetro
    // posicional ($1) nem com "$" dentro de identificador.
    if (ch === "$" && !isIdentChar(text[i - 1])) {
      const match = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i));
      if (match) {
        const delimiter = match[0];
        const end = text.indexOf(delimiter, i + delimiter.length);
        if (end === -1) {
          throw new Error(`Bloco ${delimiter} não terminado na migration.`);
        }
        const stop = end + delimiter.length;
        current += text.slice(i, stop);
        hasCode = true;
        i = stop;
        continue;
      }
    }

    if (ch === ";") {
      if (hasCode) statements.push(current.trim());
      current = "";
      hasCode = false;
      i += 1;
      continue;
    }

    current += ch;
    if (!/\s/.test(ch)) hasCode = true;
    i += 1;
  }

  if (hasCode) statements.push(current.trim());
  return statements.filter(Boolean);
}

export async function runMigrations(sql) {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const dir = path.join(process.cwd(), "db", "migrations");
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    const text = await fs.readFile(path.join(dir, file), "utf8");
    // O driver HTTP aceita um comando por vez em sql.query; splitSqlStatements
    // mantém blocos DO $$, strings e comentários inteiros.
    const statements = splitSqlStatements(text);
    for (const statement of statements) {
      await sql.query(statement);
    }
    console.log(`migration aplicada: ${file}`);
  }
}
