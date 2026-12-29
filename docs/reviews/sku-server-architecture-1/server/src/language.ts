// Copied unchanged from outputs/sku-foundation-v1-candidate-r3/ts/src/language.ts (the decided language rule).
// One fixed normalisation rule for product_features.language (candidate, engineering choice — see CONTRACT.md §4).
// Accepted shape: BCP-47 subset  lang[-Script][-REGION]
//   lang   2–3 letters          -> lower case   (EN -> en)
//   Script 4 letters            -> Title case   (hant -> Hant)
//   REGION 2 letters | 3 digits -> upper case   (us -> US)
// '_' is accepted as a separator and rewritten to '-'. Surrounding whitespace is trimmed.
// Anything else (empty, spaces inside, words such as "English", extra subtags) is REFUSED — never guessed,
// never mapped to a "closest" language. Mapping legacy words like "English" is a migration crosswalk decision.

export type LanguageResult =
  | { ok: true; value: string }
  | { ok: false; reason: 'LANGUAGE_MISSING' | 'LANGUAGE_INVALID' };

export function canonicalLanguage(input: unknown): LanguageResult {
  if (input === null || input === undefined) return { ok: false, reason: 'LANGUAGE_MISSING' };
  if (typeof input !== 'string') return { ok: false, reason: 'LANGUAGE_INVALID' };
  const t = input.trim();
  if (t === '') return { ok: false, reason: 'LANGUAGE_MISSING' };
  const parts = t.split(/[-_]/);
  if (parts.length < 1 || parts.length > 3) return { ok: false, reason: 'LANGUAGE_INVALID' };
  const out: string[] = [];
  const lang = parts[0] ?? '';
  if (!/^[A-Za-z]{2,3}$/.test(lang)) return { ok: false, reason: 'LANGUAGE_INVALID' };
  out.push(lang.toLowerCase());
  let sawScript = false;
  let sawRegion = false;
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i] ?? '';
    if (!sawScript && !sawRegion && /^[A-Za-z]{4}$/.test(p)) {
      out.push(p.charAt(0).toUpperCase() + p.slice(1).toLowerCase());
      sawScript = true;
    } else if (!sawRegion && (/^[A-Za-z]{2}$/.test(p) || /^[0-9]{3}$/.test(p))) {
      out.push(p.toUpperCase());
      sawRegion = true;
    } else {
      return { ok: false, reason: 'LANGUAGE_INVALID' };
    }
  }
  return { ok: true, value: out.join('-') };
}
