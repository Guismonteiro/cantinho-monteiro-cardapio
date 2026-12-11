export interface SqlLike {
  query(statement: string): Promise<unknown>;
}

export function getSql(): SqlLike;
export function splitSqlStatements(text: string): string[];
export function runMigrations(sql: SqlLike): Promise<void>;
