/**
 * Whether a copy of Path of Building works with this app: a small made-up
 * build goes through what the pages ask PoB for. PoB changes with every
 * patch, and bridge.lua uses its insides, so a new version is only taken once
 * it passes (copies.ts), and a built installer can be tested with
 * --check-pob (index.ts).
 */
import { applyEdits } from '../../core/pob/build-edits';
import { PobEngineError, type PobEngine } from './engine';

const CHECK_BUILD = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
	<Build level="80" targetVersion="0_1" bandit="None" className="Ranger" ascendClassName="None" mainSocketGroup="1" viewMode="ITEMS"/>
	<Tree activeSpec="1"><Spec classId="2" ascendClassId="0" nodes=""/></Tree>
	<Skills activeSkillSet="1">
		<SkillSet id="1">
			<Skill enabled="true" mainActiveSkill="1">
				<Gem nameSpec="Lightning Arrow" skillId="LightningArrowPlayer" enabled="true" level="18" quality="0"/>
			</Skill>
		</SkillSet>
	</Skills>
	<Items activeItemSet="1">
		<Item id="1">
Rarity: RARE
Check Song
Dualstring Bow
Item Level: 80
Quality: 0
LevelReq: 65
Implicits: 0
Adds 10 to 20 Physical Damage
		</Item>
		<ItemSet id="1" useSecondWeaponSet="nil">
			<Slot name="Weapon 1" itemId="1"/>
		</ItemSet>
	</Items>
</PathOfBuilding2>
`;

const BETTER_BOW = `Rarity: RARE
Check Song
Dualstring Bow
Item Level: 80
Quality: 20
LevelReq: 65
Implicits: 0
Adds 40 to 80 Physical Damage
150% increased Physical Damage
+80 to maximum Life
`;

interface Row {
  before: number;
  after: number;
}

/** Resolves with the build's DPS before and after a better bow; throws when anything the app needs doesn't work. */
export async function checkPob(engine: PobEngine): Promise<{ before: number; after: number }> {
  const need = (ok: unknown, what: string) => {
    if (!ok) throw new PobEngineError(`Path of Building's check: ${what}.`);
  };
  const info = await engine.load(CHECK_BUILD);
  const skill = info.skills.find((s) => s.name === 'Lightning Arrow');
  need(skill, 'the build has no Lightning Arrow');
  const sheet = await engine.compare<{ offence: { rows?: Row[]; error?: string }[]; defence: Row[] }>(CHECK_BUILD, {
    slot: 'Weapon 1',
    item: BETTER_BOW,
    skills: [{ group: skill!.group, skill: skill!.skill }],
  });
  need(!sheet.offence[0]?.error, `the skill's numbers failed (${sheet.offence[0]?.error})`);
  const dps = sheet.offence[0]?.rows?.find((r) => r.after > r.before && r.before > 0);
  need(dps, 'a better bow gives no more damage');
  need(sheet.defence.some((r) => r.after > r.before), 'more life changes nothing');
  const passives = await engine.passives(CHECK_BUILD, {});
  need(passives.state && passives.points, 'the passive tree gave no answer');
  const jewels = (await engine.jewelData()) as { bases?: unknown[] } | undefined;
  need(jewels?.bases?.length, 'no jewels to make');
  // The Skills tab: a support that fits put in the skill, as PoB saves it, changes its damage.
  const { ids, targets } = await engine.gemFits(CHECK_BUILD, { group: skill!.group, kind: 'support' });
  const target = targets.find((t) => t.dps > 0);
  need(target, "the skill's gems have no damage to measure");
  const { dps: tried } = await engine.gemRank(CHECK_BUILD, { group: skill!.group, gem: 2, ids: ids.slice(0, 40), target: target! });
  const best = Object.entries(tried).sort((a, b) => b[1] - a[1])[0];
  need(best && best[1] > target!.dps, 'no support gives more damage');
  const gems = await engine.gemEdit(CHECK_BUILD, { op: 'add', group: skill!.group, id: best![0] });
  const changed = await engine.versus<{ offence: { rows?: Row[] }[] }>(CHECK_BUILD, applyEdits(CHECK_BUILD, { gems }), [{ before: target!, after: target! }]);
  need(changed.offence[0]?.rows?.some((r) => r.after > r.before), 'a support added changes nothing');
  const items = (await engine.itemData()) as { bases?: unknown[]; mods?: unknown[]; uniques?: unknown[] } | undefined;
  need(items?.bases?.length && items.mods?.length && items.uniques?.length, 'no items to make');
  const bow = (await engine.itemCheck(BETTER_BOW)) as { text?: string; weapon?: { dps?: number } } | undefined;
  need(bow?.text && bow.weapon?.dps, "an item's numbers are missing");
  // The Players like you tab: a support tried on the build, and the best stats for the bow.
  const plan = await engine.playersPlan(CHECK_BUILD, { group: skill!.group, skill: skill!.skill, supports: ['Elemental Armament I'], uniques: ['Headhunter'] });
  const measured = plan.targets.find((t) => t.dps > 0);
  need(measured && plan.supports['Elemental Armament I'] && plan.uniques.Headhunter, 'nothing to try from what other players run');
  const support = await engine.playersTry(CHECK_BUILD, { target: measured!, kind: 'support', name: 'Elemental Armament I' });
  need(Number.isFinite(support.boss) && support.map > 0, "a popular support's numbers are missing");
  const slot = await engine.playersSlot(CHECK_BUILD, measured!, 'Weapon 1');
  need(slot.map && slot.map.best > slot.map.yours && slot.map.lines.length, "a slot's best stats are missing");
  return { before: dps!.before, after: dps!.after };
}
