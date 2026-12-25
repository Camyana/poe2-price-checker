/**
 * "Tiered gear": the filter's rules for unidentified gear by the tier the
 * game marks on it (Tier 5 the best), a row per tier, each with the rarity
 * border the chase bases have. Under the chase bases in both modes.
 */
import { gearTiers, hasRarityBorder, listedItems, ruleRarities, setRarityBorder, type FilterBlock, type FilterDocument } from '../../core/filter';
import { keepPlace, type ChaseHost } from './chase-view';
import { h, rarityCheck, ruleLabel } from './preview';

const shows = (b: FilterBlock) => b.enabled && b.visibility !== 'Hide';

/** The card, or null for a filter without rules for tiered gear. */
export function gearTierCard(host: ChaseHost): HTMLElement | null {
  const doc = host.doc();
  const tiers = doc ? gearTiers(doc) : [];
  if (!tiers.length) return null;
  const row = ({ tier, rules }: (typeof tiers)[number]) => {
    const showing = rules.filter(shows);
    // One drop of each rarity, as its first showing rule draws it.
    const samples = (['Magic', 'Rare'] as const).flatMap((rarity) => {
      const rule = showing.find((b) => ruleRarities(b).includes(rarity));
      return rule ? [ruleLabel(rule, `${rarity} ${listedItems(rule)[0] ?? 'gear'}`, 'Show', 0.36, { rarity })] : [];
    });
    const ticked = rules.filter(hasRarityBorder).length;
    const check = rarityCheck(ticked === rules.length, (on, box) => {
      keepPlace(box, () => host.edit((d: FilterDocument) => gearTiers(d).find((t) => t.tier === tier)?.rules.forEach((b) => setRarityBorder(b, on))));
      host.status(on ? `Tier ${tier} gear: border in its rarity colour. Save to see it in game.` : `Tier ${tier} gear: the filter's own border.`);
    }, `border:${tier}`);
    check.querySelector('input')!.indeterminate = ticked > 0 && ticked < rules.length;
    return h(
      'div',
      { class: 'gt-row', 'data-gear-tier': tier },
      h('span', { class: 'gt-name' }, `Tier ${tier}`),
      h('div', { class: 'gt-samples' }, ...(samples.length ? samples : [h('span', { class: 'ch-meta' }, 'Hidden at this loot level')])),
      check,
    );
  };
  return h(
    'div',
    { class: 'gt', id: 'gear-tiers' },
    h('div', {}, h('h2', { class: 'gt-title' }, 'Tiered gear'), h('div', { class: 'ch-hint' }, 'Unidentified gear the game marks with a tier. Chase bases above come first.')),
    h('div', { class: 'ch-list' }, ...tiers.map(row)),
  );
}
