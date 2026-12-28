import { REFERENCE_PREFIX } from "../classify/text-signals";

// A labelled identifier only. Keep this separate from purchase classification:
// a customer number by itself says nothing about whether an order was placed.
const ACCOUNT_PREFIX = new RegExp(
  String.raw`\b(?:`
  + String.raw`(?:customer|member(?:ship)?|client|klant|relatie|lidmaatschap|leden|lid|kunden|mitglieds?|cliente|socio)`
  + String.raw`[ -]?(?:number|nummer|no\.?|nr\.?|id|référence|referentie)`
  + String.raw`|account[ -]?id|(?:numéro|número|numero|nº|n°|codice) (?:de |du )?(?:client|cliente|socio))`
  + String.raw`(?:\s*[:#-]\s*|\s+)`,
  "gi",
);

export function detectReferences(text: string): { account?: string; transaction?: string } {
  function afterLabel(prefix: RegExp): string | undefined {
    for (const match of text.matchAll(prefix)) {
      if (/transaction[ -]?code/i.test(match[0])) continue;
      const value = /^([a-z0-9][a-z0-9-]{2,31})(?=[\s,;.)]|$)/i.exec(
        text.slice(match.index + match[0].length),
      )?.[1];
      if (!value || /^(?:[A-Z]{2}\d{2}[A-Z0-9]{11,30}|\d{13,19})$/i.test(value.replaceAll("-", ""))) continue;
      if (/\d/.test(value) && !value.endsWith("-")) return value;
    }
    return undefined;
  }
  return { account: afterLabel(ACCOUNT_PREFIX), transaction: afterLabel(REFERENCE_PREFIX) };
}
