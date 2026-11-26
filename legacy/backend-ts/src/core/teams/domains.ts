// Rules about email addresses and allowed domains (UC-18, UC-19). Pure.

const PUBLIC_MAIL_PROVIDERS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com',
  'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'proton.me', 'protonmail.com', 'pm.me', 'gmx.com',
  'gmx.de', 'gmx.net', 'gmx.at', 'web.de', 'aol.com', 'mail.com', 'yandex.com', 'yandex.ru', 'zoho.com',
  'fastmail.com', 'hey.com', 'tutanota.com', 'tuta.io', 'mail.ru', 'qq.com', '163.com',
]);

export function normaliseEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  // One @, something on both sides, a dot in the domain, no spaces. None of , ; < > " either (UC-02 E3):
  // a mailer could read them as a list of addresses or a display name.
  return /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email) && email.length <= 320 ? email : null;
}

export function domainOf(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1);
}

export function normaliseDomain(input: string): string | null {
  const domain = input.trim().toLowerCase().replace(/^@/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) ? domain : null;
}

export function isPublicMailProvider(domain: string): boolean {
  return PUBLIC_MAIL_PROVIDERS.has(domain);
}

/** An empty list means: no domain restriction, an admin approves every request. */
export function matchesAllowedDomains(email: string, allowed: string[]): boolean {
  return allowed.length === 0 || allowed.includes(domainOf(email));
}

export type DomainProblem =
  | { error: 'malformed'; domain: string }
  | { error: 'public_provider'; domain: string }
  | { error: 'excludes_own_address' };

/** Checks a team's allowed domains against the rules of UC-18 E3 and E4. */
export function checkAllowedDomains(input: string[], ownEmail: string): { domains: string[] } | DomainProblem {
  const domains: string[] = [];
  for (const raw of input) {
    const domain = normaliseDomain(raw);
    if (!domain) return { error: 'malformed', domain: raw };
    if (isPublicMailProvider(domain)) return { error: 'public_provider', domain };
    if (!domains.includes(domain)) domains.push(domain);
  }
  if (domains.length > 0 && !domains.includes(domainOf(ownEmail))) return { error: 'excludes_own_address' };
  return { domains };
}
