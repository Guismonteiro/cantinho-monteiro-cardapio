import type { Role } from "./types";

const roleLabels: Record<Role, string> = {
  owner: "Proprietária",
  admin: "Administrador",
  staff: "Equipe",
};

export function signupConfirmation(name: string, email: string, authorized?: boolean) {
  const cleanName = name.trim();
  const cleanEmail = email.trim().toLowerCase();
  return {
    title: "Cadastro realizado com sucesso",
    summary: cleanName
      ? `${cleanName}, sua conta foi criada para ${cleanEmail}.`
      : `Sua conta foi criada para ${cleanEmail}.`,
    nextStep: authorized === false
      ? "Sua conta já existe, mas o acesso à gestão ainda não foi liberado. Peça ao proprietário ou administrador para adicionar este mesmo email na equipe."
      : "Toque em Entrar agora. Se este email já estiver autorizado na equipe, a gestão abre em seguida.",
  };
}

export function memberAccessConfirmation(email: string, role: Role) {
  const cleanEmail = email.trim().toLowerCase();
  return {
    title: "Acesso cadastrado",
    summary: `${cleanEmail} foi cadastrado como ${roleLabels[role]}.`,
    nextStep: "Peça para a pessoa criar a conta em /gestao usando exatamente este email. Depois do cadastro, ela entra com a própria senha.",
  };
}

export function passwordResetConfirmation() {
  return {
    title: "Pedido registrado",
    summary: "Se houver uma conta com esse email, enviaremos um link para criar uma nova senha.",
    nextStep: "Confira também a caixa de spam. Por segurança, não confirmamos se um email específico está cadastrado.",
  };
}

export function passwordChangedConfirmation() {
  return {
    title: "Senha alterada com sucesso",
    summary: "Sua nova senha já está valendo.",
    nextStep: "Entre na gestão usando a nova senha.",
  };
}
