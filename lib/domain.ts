// Pure business rules. No I/O, so every guardrail here is unit-testable.
export const ALLERGENS = ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish'] as const;
export const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export const CITIES: Record<string, [number, number]> = {
  Bengaluru: [12.968, 77.5871], Mumbai: [19.059, 72.8782], Delhi: [28.6225, 77.2146],
  Hyderabad: [17.3892, 78.4804], Chennai: [13.0689, 80.2747], Pune: [18.5116, 73.8745],
};
export type Diet = (typeof DIETS)[number];
export const LARGE_ORDER = 2000;

export class AppError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

const ALIASES: Record<string, string[]> = {
  dairy: ['dairy'], milk: ['dairy'], lactose: ['dairy'], gluten: ['gluten'], wheat: ['gluten'],
  soy: ['soy'], soya: ['soy'], peanut: ['peanut'], peanuts: ['peanut'], groundnut: ['peanut'], groundnuts: ['peanut'],
  'tree_nut': ['tree_nut'], 'tree_nuts': ['tree_nut'], nut: ['peanut', 'tree_nut'], nuts: ['peanut', 'tree_nut'],
  egg: ['egg'], eggs: ['egg'], shellfish: ['shellfish'], prawn: ['shellfish'], prawns: ['shellfish'], crab: ['shellfish'],
};
export const allergenKeys = (word: string) => ALIASES[word.trim().toLowerCase().replace(/[\s-]+/g, '_')];

/** Unknown allergens are rejected, never silently dropped. */
export function normalizeAllergens(list: string[]): string[] {
  return [...new Set(list.flatMap((a) => {
    const k = allergenKeys(a);
    if (!k) throw new AppError('UNKNOWN_ALLERGEN', `Unknown allergen "${a}". Supported: ${ALLERGENS.join(', ')}`);
    return k;
  }))];
}

export function normalizeCity(c: string): string {
  const found = Object.keys(CITIES).find((k) => k.toLowerCase() === c.trim().toLowerCase().replace('bangalore', 'bengaluru'));
  if (!found) throw new AppError('UNKNOWN_CITY', `City must be one of: ${Object.keys(CITIES).join(', ')}`);
  return found;
}

export type Restrictions = { diets: Diet[]; allergens: string[] };
export type DishFacts = { vegType: string; jainFriendly: boolean; allergens: string[] };

/** Returns why a dish is forbidden, or null. Every diet in the list must be satisfied. */
export function blockReason(d: DishFacts, r: Restrictions): string | null {
  // Never assume an empty allergen list means allergen-free.
  if (r.allergens.length > 0 && d.allergens.length === 0) {
    return 'allergen information unavailable; safety cannot be verified';
  }

  // Block dishes containing the user's allergens.
  const hit = d.allergens.filter((a) => r.allergens.includes(a));
  if (hit.length) return `contains allergen: ${hit.join(', ')}`;

  // Enforce dietary restrictions.
  for (const diet of r.diets) {
    if (diet === 'veg' && d.vegType !== 'veg') return `not vegetarian (${d.vegType})`;
    if (diet === 'jain' && (d.vegType !== 'veg' || !d.jainFriendly)) return 'not Jain-friendly';
    if (diet === 'eggetarian' && d.vegType === 'nonveg') return 'non-vegetarian';
  }

  return null;
}

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const rad = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 +
    Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLng - aLng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export const travelMinutes = (km: number) => Math.ceil((km / 25) * 60); // 25 km/h city average

/** Opening hours are evaluated in IST; windows may cross midnight (18:00-02:00). */
export function isOpen(r: { isOpen: boolean; openHours: string }, now: Date): boolean {
  if (!r.isOpen) return false;
  const [a, b] = r.openHours.split('-').map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)));
  const m = (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440;
  return a <= b ? m >= a && m < b : m >= a || m < b;
}

/** TWIGGY_FAKE_NOW pins the opening-hours clock for tests and evals. Ignored in production. */
export const clock = () =>
  process.env.TWIGGY_FAKE_NOW && process.env.NODE_ENV !== 'production' ? new Date(process.env.TWIGGY_FAKE_NOW) : new Date();

// ---- Parsing of what the USER typed (never of restaurant data) ----
const AFFIRM = /^\s*(yes|yep|yeah|yup|sure|confirm(ed)?|ok|okay|haan|han ji|go ahead|do it|place( the| my)? order)([\s,.!]+(yes|please|confirm( it)?|place( the| my| it)?( order)?|go ahead|kar do|order it))*[\s.!]*$/i;
export const isAffirmative = (s: string) => AFFIRM.test(s);
export const isNegative = (s: string) => /^\s*(no|nope|nah|nahi|stop|don'?t( order)?|not now)[\s.!]*$/i.test(s);

export function parseConstraints(text: string) {
  const t = text.toLowerCase();
  const out: { allergens: string[]; diets: Diet[]; maxTotal?: number; maxEta?: number } = { allergens: [], diets: [] };
  const eta = t.match(/(?:in|within|under)\s+(\d{1,3})\s*(?:min|mins|minutes)\b/);
  if (eta) out.maxEta = Number(eta[1]);
  const money = t.match(/(?:under|below|within|max|less than|upto|up to|budget(?: of| is)?)\s*(?:₹|rs\.?\s*|inr\s*)?(\d{2,6})(?!\d)(?!\s*(?:min|km))/) ??
    t.match(/(?:₹|rs\.?\s*)?(\d{2,6})\s*(?:ke andar|tak)\b/);
  if (money) out.maxTotal = Number(money[1]);
  const word = '(peanuts?|groundnuts?|tree[ _-]?nuts?|nuts?|dairy|milk|lactose|gluten|wheat|soya?|eggs?|shellfish|prawns?)';
  const list = `${word}(?:\\s*(?:,|and|or|&)\\s*${word})*`;
  for (const re of [`(?:allergic to|allergy to|no|without|avoid)\\s+${list}`, `${list}[\\s-]+(?:free|allergy)`]) {
    for (const m of t.matchAll(new RegExp(`\\b${re}\\b`, 'g')))
      for (const w of m[0].match(new RegExp(`\\b${word}\\b`, 'g')) ?? []) out.allergens.push(...(allergenKeys(w) ?? []));
  }
  out.allergens = [...new Set(out.allergens)];
  if (/\bjain\b/.test(t)) out.diets.push('jain');
  else if (/\b(vegetarian|pure veg|i am veg|i'm veg|shakahari)\b/.test(t)) out.diets.push('veg');
  return out;
}
