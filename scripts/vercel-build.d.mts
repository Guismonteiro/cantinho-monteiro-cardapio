export function shouldPrepareDatabase(env?: Record<string, string | undefined>): boolean;
export function databasePreparationSkipReason(env?: Record<string, string | undefined>): string;
export function runBuild(env?: Record<string, string | undefined>): void;
