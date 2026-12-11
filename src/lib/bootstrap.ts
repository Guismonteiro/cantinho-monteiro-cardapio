export function bootstrapAdminEmails(
  value: string | undefined = process.env.BOOTSTRAP_ADMIN_EMAILS,
): string[] {
  return (value || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isBootstrapAdmin(email: string, value?: string): boolean {
  return bootstrapAdminEmails(value).includes(email.trim().toLowerCase());
}
