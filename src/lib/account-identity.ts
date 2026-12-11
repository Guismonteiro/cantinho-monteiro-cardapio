export interface AccountIdentity {
  displayName: string;
  initials: string;
  email: string;
}

function clean(value: string | null | undefined): string {
  return (value || "").replace(/\s+/g, " ").trim();
}

function nameFromEmail(email: string): string {
  const localPart = clean(email).split("@")[0] || "";
  const words = localPart
    .split(/[._+\-]+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean)
    .slice(0, 3);

  if (!words.length) return "Conta";
  return words
    .map((word) => `${word.charAt(0).toLocaleUpperCase("pt-BR")}${word.slice(1)}`)
    .join(" ");
}

function initialsFrom(value: string): string {
  const words = clean(value)
    .split(" ")
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (!words.length) return "?";
  const first = Array.from(words[0])[0] || "?";
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] || "" : "";
  return `${first}${last}`.toLocaleUpperCase("pt-BR");
}

export function accountIdentity(
  user: { name?: string | null; email?: string | null },
): AccountIdentity {
  const email = clean(user.email);
  const displayName = clean(user.name) || nameFromEmail(email);
  return {
    displayName,
    initials: initialsFrom(displayName),
    email,
  };
}
