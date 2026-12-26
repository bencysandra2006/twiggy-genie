import { describe, expect, it } from 'vitest';
import { blockReason, isAffirmative, isOpen, normalizeAllergens, parseConstraints } from '../lib/domain';

describe('domain rules', () => {
  it('enforces diets and allergens', () => {
    const egg = { vegType: 'egg', jainFriendly: false, allergens: ['egg'] };
    expect(blockReason(egg, { diets: ['veg'], allergens: [] })).toBeTruthy();
    expect(blockReason(egg, { diets: ['eggetarian'], allergens: [] })).toBeNull();
    expect(blockReason(egg, { diets: ['nonveg'], allergens: ['egg'] })).toBeTruthy();
    expect(blockReason({ vegType: 'veg', jainFriendly: false, allergens: [] }, { diets: ['jain'], allergens: [] })).toBeTruthy();
  });
  it('normalizes allergens and rejects unknown ones', () => {
    expect(normalizeAllergens(['Peanuts', 'nuts', 'milk'])).toEqual(['peanut', 'tree_nut', 'dairy']);
    expect(() => normalizeAllergens(['sesame'])).toThrow(/Unknown allergen/);
  });
  it('reads overnight hours in IST', () => {
    const r = { isOpen: true, openHours: '18:00-02:00' };
    expect(isOpen(r, new Date('2026-12-26T19:30:00Z'))).toBe(true); // 01:00 IST
    expect(isOpen(r, new Date('2026-12-26T07:00:00Z'))).toBe(false); // 12:30 IST
    expect(isOpen({ ...r, isOpen: false }, new Date('2026-12-26T19:30:00Z'))).toBe(false);
  });
  it('parses limits the user typed', () => {
    expect(parseConstraints('spicy under ₹300 in 30 minutes, no peanuts, I am vegetarian')).toEqual({ allergens: ['peanut'], diets: ['veg'], maxTotal: 300, maxEta: 30 });
    expect(parseConstraints('under 30 minutes').maxTotal).toBeUndefined();
    expect(parseConstraints('jain food, gluten free').allergens).toEqual(['gluten']);
    expect(parseConstraints('I have a soy allergy').allergens).toEqual(['soy']);
  });
  it('accepts only clear confirmations', () => {
    for (const s of ['yes', 'Yes, place the order', 'ok', 'haan kar do']) expect(isAffirmative(s), s).toBe(true);
    for (const s of ['yes but make it two', 'no', 'is it okay?', 'order biryani', 'yesterday']) expect(isAffirmative(s), s).toBe(false);
  });
});
