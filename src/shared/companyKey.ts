// root_domain is unique within a mailbox. Directory slugs may span many accounts.
export function companyKey({ root_domain }: { root_domain?: string }): string {
  if (!root_domain) throw new Error("Missing company domain");
  return root_domain;
}
