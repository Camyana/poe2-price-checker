/**
 * "Tiered gear": the filter's rules for unidentified gear by the tier the
 * game marks on it (Tier 5 the best), a row per tier. Each can be switched
 * off, or just its magic or rare gear, and has the rarity border the chase
 * bases have. Under the chase bases in both modes.
 */
import {
  gearTierRarities,
  gearTiers,
  hasRarityBorder,
  hiddenGearRarities,
  listedItems,
  ruleRarities,
  setHiddenGearRarities,
  setRarityBorder,
  type FilterBlock,
  type FilterDocument,
  type GearTier,
  type ItemRarity,
} from '../../core/filter';
import { keepPlace, type ChaseHost } from './chase-view';
import { h, rarityCheck, ruleLabel } from './preview';

const shows = (b: FilterBlock) => b.enabled && b.visibility !== 'Hide';

/** The card, or null for a filter without rules for tiered gear. */
export function gearTierCard(host: ChaseHost): HTMLElement | null {
  const doc = host.doc();
  const tiers = doc ? gearTiers(doc) : [];
  if (!doc || !tiers.length) return null;
  const row = (gear: GearTier) => {
    const { tier, rules } = gear;
    const rarities = gearTierRarities(gear);
    const hidden = hiddenGearRarities(doc, tier).filter((r) => rarities.includes(r));
    const on = hidden.length < rarities.length;
    const hide = (from: EventTarget | null, next: ItemRarity[]) => {
      keepPlace(from instanceof Element ? from : null, () => host.edit((d: FilterDocument) => setHiddenGearRarities(d, tier, next)));
      const kept = rarities.filter((r) => !next.includes(r));
      const now = !next.length ? 'on again.' : kept.length ? `only ${kept.join(' and ').toLowerCase()}. Save to see it in game.` : 'off. Save to hide it in game.';
      host.status(`Tier ${tier} gear: ${now}`);
    };

    const showing = rules.filter(shows);
    // One drop of each rarity, as its first showing rule draws it.
    const samples = rarities.flatMap((rarity) => {
      const rule = showing.find((b) => ruleRarities(b).includes(rarity));
      return rule ? [ruleLabel(rule, `${rarity} ${listedItems(rule)[0] ?? 'gear'}`, hidden.includes(rarity) ? 'Hide' : 'Show', 0.36, { rarity })] : [];
    });

    const power = h('input', { type: 'checkbox', class: 'gt-on', 'data-place': `on:${tier}`, checked: on, 'aria-label': `Tier ${tier} gear` });
    power.addEventListener('change', () => hide(power, power.checked ? [] : rarities));

    const chips = rarities.map((r) => {
      const active = !hidden.includes(r);
      return h(
        'button',
        {
          class: `s-chip ch-rarity rarity-${r.toLowerCase()}${active ? ' active' : ''}`,
          'data-gear-rarity': r,
          'data-place': `rarity:${tier}:${r}`,
          'aria-pressed': active ? 'true' : 'false',
          onclick: (e) => hide(e.currentTarget, active ? [...hidden, r] : hidden.filter((x) => x !== r)),
        },
        r,
      );
    });

    const ticked = rules.filter(hasRarityBorder).length;
    const check = rarityCheck(ticked === rules.length, (border, box) => {
      keepPlace(box, () => host.edit((d: FilterDocument) => gearTiers(d).find((t) => t.tier === tier)?.rules.forEach((b) => setRarityBorder(b, border))));
      host.status(border ? `Tier ${tier} gear: border in its rarity colour. Save to see it in game.` : `Tier ${tier} gear: the filter's own border.`);
    }, `border:${tier}`);
    check.querySelector('input')!.indeterminate = ticked > 0 && ticked < rules.length;

    return h(
      'div',
      { class: `gt-row${ticked === rules.length ? ' bordered' : ''}${on ? '' : ' off'}`, 'data-gear-tier': tier },
      h('label', { class: 'gt-power', title: on ? `Hide tier ${tier} gear` : `Show tier ${tier} gear again` }, h('span', { class: 'switch' }, power, h('span', { class: 'slider' })), h('span', { class: 'gt-name' }, `Tier ${tier}`)),
      h('div', { class: 'gt-samples' }, ...(samples.length ? samples : [h('span', { class: 'ch-meta' }, 'Hidden at this loot level')])),
      h('div', { class: 'ch-quality' }, h('div', { class: 's-chips ch-rarities' }, ...chips), check),
    );
  };
  return h(
    'div',
    { class: 'gt', id: 'gear-tiers' },
    h('div', {}, h('h2', { class: 'gt-title' }, 'Tiered gear'), h('div', { class: 'ch-hint' }, 'Unidentified gear the game marks with a tier. Switch a tier off to hide it in maps; chase bases above still show.')),
    h('div', { class: 'ch-list' }, ...tiers.map(row)),
  );
}
