import { getSql, runMigrations } from "./_db.mjs";

const sql = getSql();
await runMigrations(sql);
console.log("Migrations concluídas.");
