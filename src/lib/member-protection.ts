import type { Role } from "./types";

export interface MemberIdentityState {
  email: string;
  role: Role;
  active: boolean;
}

export const OWNER_PROTECTED_MESSAGE =
  "Proprietário protegido: ninguém pode excluir, desativar, rebaixar ou trocar o email de um proprietário.";

function normalizedEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Um proprietário existente é imutável quanto a identidade e acesso:
 * continua owner, ativo e com o mesmo email. Promover outra pessoa a owner
 * continua permitido para quem já é owner (regra aplicada no repository).
 */
export function ownerProtectionViolation(
  existing: MemberIdentityState,
  next: MemberIdentityState,
): string | null {
  if (existing.role !== "owner") return null;
  if (
    next.role !== "owner"
    || !next.active
    || normalizedEmail(next.email) !== normalizedEmail(existing.email)
  ) {
    return OWNER_PROTECTED_MESSAGE;
  }
  return null;
}

export function isProtectedOwner(member: Pick<MemberIdentityState, "role">): boolean {
  return member.role === "owner";
}
