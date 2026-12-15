import type { CampaignGuide, GuideObjective, GuideStep } from './types';

/**
 * The built-in campaign route, written for this app, for PoE2 1.0 (released
 * 11 Dec 2026): Acts 1-6, no Interludes.
 *
 * Acts 1-5 and the start of Act 6 (the town, Corrupted Expanse, Tavakai's
 * and Asala's Dreams) follow a real 1.0 run: zone names, order and area levels
 * are taken from Client.txt. The other Act 6 Dreams and the Beast's zones come
 * from web walkthroughs and have no `level`, so the act's level range is used
 * to match them instead.
 *
 * Hover details and side content are summarised from the 1.0 walkthroughs on
 * pathofexile.gg (11 Dec 2026). Boss tips for Acts 1-3 are from maxroll's
 * boss guides (written for 0.2), for Act 4 from odealo (Dec 2026), and for the
 * end of Act 5 and Act 6 from outputlag.com and games.gg (Dec 2026).
 *
 * Zone names must match the game's own spelling so the log watcher can
 * follow you; a leading "The" is optional. `level` is the area level the log
 * reports for the zone. The settings folder can hold a campaign-guide.json
 * that replaces all of this.
 */

/** An objective with more detail, shown when you rest the mouse on it. */
function o(text: string, info: string): GuideObjective {
  return { text, info };
}

/**
 * A Conquerors of Wraeclast army mission: optional side zones new in 1.0
 * (area ids "Conquerors_*" in the log).
 */
function mission(zone: string, level: number, boss?: string): GuideStep {
  return {
    zone,
    level,
    optional: true,
    objectives: ['Conquerors mission: win it to recruit troops.', ...(boss ? [`Kill ${boss}.`] : [])],
  };
}

/** One of the four map pieces Makoru needs for Plunder's Point. */
function mapPiece(name: string, where: string): GuideObjective {
  return o(`The ${name} Map Piece.`, `${where} One of the four pieces Makoru needs to sail to Plunder's Point.`);
}

export const CAMPAIGN_GUIDE: CampaignGuide = {
  title: 'Campaign route',
  gameVersion: '1.0',
  acts: [
    {
      id: 'act1',
      name: 'Act 1: Ogham',
      levels: '1-15',
      steps: [
        {
          zone: 'The Riverbank',
          level: 1,
          objectives: [
            o(
              'Follow the river and kill The Bloated Miller.',
              'Talk to the wounded man and take a weapon from the chests on the way. The Miller is simple: dodge his slams and hit him between swings.',
            ),
            'Carry on to Clearfell Encampment.',
          ],
        },
        {
          zone: 'Clearfell Encampment',
          level: 15,
          town: true,
          objectives: [
            o(
              'Talk to Renly and take your first Uncut Skill Gem.',
              'Renly is the blacksmith: he sells and repairs gear. Bringing back his Smithing Tools later unlocks the Salvage Bench.',
            ),
            'Socket a skill and a support before heading out.',
          ],
        },
        {
          zone: 'Clearfell',
          level: 2,
          objectives: [
            o(
              'Kill Beira of the Rotten Pack.',
              'Her frost shards track you, and from about 80% life she raises undead wolves around the arena. Watch the ring of ice: the shards show before they burst outward.',
            ),
            'Find the road to The Grelwood.',
          ],
          rewards: ['+10% Cold Resistance (Beira)'],
          side: [o('The Abandoned Stash at the Mysterious Campsite.', 'Uncut Skill and Support Gems.')],
        },
        {
          zone: 'Mud Burrow',
          level: 3,
          optional: true,
          objectives: [
            o(
              'Kill The Devourer at the end of the burrow.',
              'From about 75% life its tail joins in and sweeps anyone close. Move away from the head when it turns green, and dodge roll through its poison barrage.',
            ),
            'Go back to Clearfell and on to The Grelwood.',
          ],
        },
        {
          zone: 'The Grelwood',
          level: 4,
          objectives: [
            o('Take the waypoint.', 'Una is here. You come back through The Grelwood often.'),
            o(
              'Find the roads to The Red Vale and The Grim Tangle.',
              'Take both waypoints on the way so you can come straight back.',
            ),
          ],
          side: [
            o(
              'Gerung, the Brambleghast.',
              'His Volatile Slam hits very hard and can one-shot you with low life. Kill the vines his screech raises.',
            ),
            o(
              "Areagne's Hut, the witch hut.",
              'Called the hardest early fight. Gives an Uncut Skill Gem, an Uncut Support Gem and Medium Life and Mana Flasks.',
            ),
          ],
        },
        {
          zone: 'The Red Vale',
          level: 5,
          objectives: [
            o('Loot the three Obelisks of Rust.', 'The Rust King comes once all three are done.'),
            o('Kill The Rust King.', 'Watch for Sword Scatter: swords circle him, then fly outward.'),
            o(
              'Waypoint back to The Grelwood.',
              "Take Renly's Runed Spikes there and activate the three Runic Seals.",
            ),
          ],
        },
        {
          zone: 'The Grim Tangle',
          level: 6,
          objectives: [
            'Summon Una, then Farrow.',
            o(
              'Kill Ervig, the Rotten Druid, to reach the Cemetery of the Eternals.',
              'Hit him while he channels to stop his vines. When he slams down the boulder he lifted, dodge roll. He drops an Uncut Support Gem.',
            ),
          ],
        },
        {
          zone: 'Cemetery of the Eternals',
          level: 7,
          objectives: [
            'Take the waypoint.',
            o(
              'The Memorial Gate needs two keys: one from the Mausoleum, one from the Tomb.',
              'Draven in the Mausoleum of the Praetor and Asinia in the Tomb of the Consort each drop a piece of the Memorial Key.',
            ),
          ],
          side: [o('The Haunted Treasure.', 'A level 3 Uncut Skill Gem and an Uncut Support Gem.')],
        },
        mission('Forest Outpost', 5),
        {
          zone: 'Mausoleum of the Praetor',
          level: 8,
          objectives: [
            o(
              'Kill Draven, the Eternal Praetor, and take his key.',
              'From about 75% life he pulls spirits to him. Spirits on the graves raise Eternal Knights that reflect damage while blocking. His Perishing Sunder stomps in a line that spreads to the sides.',
            ),
          ],
        },
        {
          zone: 'Tomb of the Consort',
          level: 9,
          objectives: [
            o(
              "Kill Asinia, the Praetor's Consort, and take her key.",
              'She teleports behind you and slows you before slashing. Step off her four runes (the last is bigger and later), and break out of the bone wall fast.',
            ),
          ],
        },
        {
          zone: 'Cemetery of the Eternals',
          level: 7,
          objectives: [
            'Open the Memorial Gate.',
            o(
              'Kill Lachlann of Endless Lament.',
              'His Earthquake is a cone of upturned earth that can one-shot low-life characters. His barrages hinder you and leave chilled ground.',
            ),
          ],
        },
        {
          zone: 'Hunting Grounds',
          level: 10,
          objectives: [
            o('Kill The Crowbell.', 'Most of his attacks have a warning sound. Dodge roll, then hit him after he swings.'),
            o('Find the way to Freythorn.', 'Finish the small ritual here: it points you to Freythorn.'),
          ],
          rewards: ['+2 weapon set passives (book)'],
        },
        {
          zone: 'Freythorn',
          level: 11,
          objectives: [
            o('Light the ritual sites to call The King in the Mists.', 'Activate the three small altars.'),
            o(
              'Kill The King in the Mists.',
              'Purple Ritual of Dance: keep moving. Red Ritual of Meditation: stand still. Bait his spores to the edge of the arena.',
            ),
          ],
          rewards: ['+30 Spirit', 'Uncut Spirit Gem'],
          tip: 'Spirit lets you run your first persistent buff or minion.',
        },
        {
          zone: 'Ogham Farmlands',
          level: 12,
          objectives: [
            o(
              "Find Una's Lute and bring it to her.",
              'The Lute Box is in a house near the checkpoint. Una is in Clearfell Encampment.',
            ),
            'Head on to Ogham Village.',
          ],
          rewards: ['+2 weapon set passives (Una)'],
        },
        mission('Corrupted Hamlet', 7),
        mission('Crimson Cemetery', 8),
        mission('Threatened Village', 13),
        {
          zone: 'Ogham Village',
          level: 13,
          objectives: [
            o("Find Renly's Smithing Tools and bring them to him.", 'They unlock the Salvage Bench in town.'),
            o(
              'Kill The Executioner to free Leitis.',
              'When his axe glows red, get clear of the slam and its explosion. Soldiers keep coming: kill them so you are not swarmed.',
            ),
          ],
          side: [o("The Blacksmith's Chest.", "An Artificer's Orb and a Blank Rune.")],
        },
        {
          zone: 'The Manor Ramparts',
          level: 14,
          objectives: ['Climb the ramparts to Ogham Manor.'],
          side: [o('The Gallows near the checkpoint.', 'An Uncut Support Gem.')],
        },
        {
          zone: 'Ogham Manor',
          level: 15,
          objectives: [
            o('Kill Candlemass, the Living Rite.', 'He is on the way down through the manor.'),
            o(
              'Kill Count Geonor to finish Act 1.',
              'Keep your Cold Resistance up. In his second phase, dodge roll through his sword swings, not away from them. Roll through the frost walls to dodge his Avalanche slam.',
            ),
          ],
          rewards: ['+20 maximum Life (Candlemass)'],
        },
        mission('Ogham Prison', 15, 'Moricar, the Fell Warden'),
      ],
    },
    {
      id: 'act2',
      name: 'Act 2: The Vastiri',
      levels: '16-32',
      steps: [
        {
          zone: 'Vastiri Outskirts',
          level: 16,
          objectives: [
            o(
              'Kill Rathbreaker.',
              'Below about 60% life he calls hyena packs: kill them fast. He charges with spears falling beside him, and spearmen drop in after he dies. Drops an Uncut Skill Gem.',
            ),
            'Meet Zarka and follow the road to the caravan.',
          ],
        },
        {
          zone: 'The Ardura Caravan',
          level: 32,
          town: true,
          objectives: ['Talk to the Hooded One and Sekhema Asala.', 'Travel by the desert map from here on.'],
        },
        mission('Bandit Caravan', 20),
        {
          zone: 'Mawdun Quarry',
          level: 17,
          objectives: ['Cross the quarry to the Mawdun Mine.'],
          side: [o('The Faridun War Cache near the checkpoint.', "An Artificer's Orb.")],
        },
        {
          zone: 'Mawdun Mine',
          level: 18,
          objectives: [
            o(
              'Kill Rudja, the Dread Engineer, and free Risu.',
              'Her oil grenades slow you and lower your Fire Resistance, and her flamethrower lights the oil. Lead her through a grenade that has not gone off to stagger her.',
            ),
          ],
        },
        {
          zone: "Traitor's Passage",
          level: 19,
          objectives: [
            'Activate the Ancient Seal and the three Runic Seals.',
            o(
              "Kill Balbala, the Traitor, for Balbala's Barya.",
              'She hits hard with chaos damage, so come a little over-levelled. While she hides, poison gas spreads: find her to clear it, then roll away.',
            ),
          ],
          tip: 'The Barya opens the Trial of the Sekhemas: your first Ascendancy.',
        },
        {
          zone: 'The Halani Gates',
          level: 20,
          objectives: [
            o(
              'Summon Asala to open the gates, then fight Jamanra, the Risen King.',
              'On his Flameblast warning, run to the sword and stand in the small circle. Leave the tornado before it bursts into shards. At 25% life he calls a sandstorm and Volatile Scarabs.',
            ),
            'Take the Trial of the Sekhemas waypoint.',
          ],
        },
        {
          zone: 'Trial of the Sekhemas',
          level: 22,
          optional: true,
          objectives: ["Use Balbala's Barya to run the trial."],
          rewards: ['Ascendancy: first 2 points'],
        },
        {
          zone: 'Keth',
          level: 21,
          objectives: [
            'Get the Kabala Clan Relic from the snakes.',
            o(
              'Kill Kabala, Constrictor Queen.',
              'When bone walls close in, find the one opening or break a wall before the blast. Her tail sweep grows as her life drops.',
            ),
            'Go on to The Lost City.',
          ],
          rewards: ['+2 weapon set passives (Kabala)'],
          side: ['A resistance ring and an Uncut Spirit Gem are in Keth.'],
        },
        {
          zone: 'The Lost City',
          level: 22,
          objectives: ['Find the way down to the Buried Shrines.'],
          side: ['The Golden Tomb is worth a stop.'],
        },
        {
          zone: 'Buried Shrines',
          level: 23,
          objectives: [
            o(
              'Kill Azarian, the Forsaken Son.',
              'His fire is the danger, so raise your Fire Resistance, and the arena shrinks fast. Time a dodge as he starts spinning, and stay off the burning pitch.',
            ),
            'Light the Essence of Water.',
          ],
          side: ['The offering at the shrines is worth a stop.'],
        },
        mission('Serpent Clan Stronghold', 24),
        {
          zone: 'Valley of the Titans',
          level: 24,
          objectives: [
            o('Use the Medallion for a charm bonus.', 'You can change the bonus later.'),
            'Activate the three Ancient Seals to open The Titan Grotto.',
          ],
          rewards: ['Charm bonus (Medallion)'],
        },
        {
          zone: 'The Titan Grotto',
          level: 25,
          objectives: [
            o(
              'Kill Zalmarath, the Colossus.',
              'At half life, stand behind the dagger to escape his beam. At about 35%, flying constructs come in: break them before they blow up. Aim at his hand if his body is hard to target.',
            ),
          ],
        },
        {
          zone: 'Mastodon Badlands',
          level: 26,
          objectives: ['Kill hyenas for the Sun Clan Relic.', 'Find the entrance to The Bone Pits.'],
          side: [
            o(
              'The Lightless Passage to the Well of Souls.',
              'Talk to the Lurking Creature, then Sin, to reveal Desecrated modifiers for crafting.',
            ),
          ],
        },
        {
          zone: 'The Bone Pits',
          level: 27,
          objectives: [
            o(
              'Kill Iktab and Ekbab for the Mastodon Tusks.',
              'Kill Iktab first: Ekbab is easier to handle once empowered. From far away Ekbab charges until he hits a wall.',
            ),
            'Head on to Deshar.',
          ],
        },
        {
          zone: 'Deshar',
          level: 28,
          objectives: [
            o("Take the Final Letter from Lailuma's body.", 'Hand it in back in town for the passives.'),
            'Continue to the Path of Mourning.',
          ],
          rewards: ['+2 weapon set passives (letter)'],
          side: [o('Hunin and Mugin.', 'They drop a Djinn Barya, another Trial of the Sekhemas key.')],
        },
        {
          zone: 'Path of Mourning',
          level: 29,
          objectives: ['Climb to The Spires of Deshar.'],
          side: [o('The urn encounter.', 'An Uncut Support Gem.')],
        },
        {
          zone: 'The Spires of Deshar',
          level: 30,
          objectives: [
            o(
              'Pray at the Sisters of Garukhan shrine.',
              'Do it before Tor Gul and cap your Lightning Resistance first: he is one of the hardest fights.',
            ),
            o(
              'Kill Tor Gul, the Defiler.',
              'His Flame Breath burns a third of the arena. His Toxic Spew raises skeletons, and below half life flame runes spawn fire tornadoes.',
            ),
          ],
          rewards: ['+10% Lightning Resistance'],
        },
        {
          zone: 'Dreadnought',
          level: 31,
          objectives: [
            'Fight to the front of the Dreadnought.',
            o(
              'Kill Jamanra, the Abomination, to finish Act 2.',
              "Run past him when he throws the beacons. In the sandstorm, hide behind Sekhema Asala's shield and kill the zombies fast. His second phase adds a whip of air that knocks you back.",
            ),
          ],
        },
        mission('Fortified Gate', 23),
      ],
    },
    {
      id: 'act3',
      name: 'Act 3: Utzaal',
      levels: '33-45',
      steps: [
        {
          zone: 'Sandswept Marsh',
          level: 33,
          objectives: ['Find the Ziggurat Encampment.'],
          side: [
            o(
              'Rootdredge.',
              'Drops an Uncut Skill Gem. Roll away from the corpses that home in on you, and step out of his slowing tornado.',
            ),
            o('The basket at the Orok Campsite.', "Kill Ranbu and Garkam first. Gives a Lesser Jeweller's Orb."),
          ],
        },
        {
          zone: 'Ziggurat Encampment',
          level: 44,
          town: true,
          objectives: [o('Talk to Alva, Oswald and The Hooded One.', 'Buy the new flask tier while you are here.')],
        },
        mission('Sacred Temple', 28),
        mission('Imperilled Encampment', 35),
        {
          zone: 'Jungle Ruins',
          level: 34,
          objectives: [
            o(
              'Kill Mighty Silverfist.',
              'His overhead slam can one-shot you without defences: dodge roll to the side. His roll is deadly with low armour.',
            ),
            'Light the Vaal beacon and find The Venom Crypts.',
          ],
          rewards: ['+2 weapon set passives (Silverfist)'],
          side: [o('The Jungle Grave.', 'A choice of rare belts.')],
        },
        {
          zone: 'The Venom Crypts',
          level: 35,
          objectives: [
            o(
              'Take the Orok poison back to Servi in town.',
              'It is the Corpse-snake Venom. Some snake corpses here get up and attack; the sarcophagi hold random loot.',
            ),
          ],
          rewards: ['Permanent choice: stun threshold, ailment threshold or mana regen'],
        },
        {
          zone: 'Infested Barrens',
          level: 35,
          objectives: [o('Find Alva and the path to the Chimeral Wetlands.', 'There is a waypoint next to her.')],
          side: [
            o('Larva Hollow.', 'The Brood Queen and random loot.'),
            o('The Troubled Camp.', 'Sebastian Carroway sells things, and a chest there always has rare boots.'),
          ],
        },
        {
          zone: 'Chimeral Wetlands',
          level: 36,
          objectives: [
            o(
              'Kill Xyclucian, the Chimera.',
              'Hide behind the stone pillars from his ranged attacks. Every 25% of his life he flies to a pillar: break the platform to stun him.',
            ),
            o('Take the Inscribed Ultimatum it drops.', 'It opens the Trial of Chaos. Take the Temple of Chaos waypoint too.'),
          ],
          side: [o('The Ravaged Camp.', 'Chests and rare armour.'), o('The Noxious Behemoth.', 'Always drops a Magic Amulet.')],
        },
        {
          zone: "Jiquani's Machinarium",
          level: 37,
          objectives: [
            'Power the doors with Small Soul Cores.',
            o(
              'Kill Blackjaw, the Remnant.',
              'Hide behind pillars from his flamethrower. His slam gains new combos as his life drops.',
            ),
          ],
          rewards: ['+10% Fire Resistance'],
          side: ['Unmarked treasure vaults with gold and chests.'],
        },
        {
          zone: 'The Temple of Chaos',
          level: 38,
          optional: true,
          objectives: ['Walk through to The Trial of Chaos.'],
        },
        {
          zone: 'The Trial of Chaos',
          level: 38,
          optional: true,
          objectives: ['Use the Inscribed Ultimatum to run the trial.'],
          rewards: ['Ascendancy: points 3 and 4'],
        },
        {
          zone: "Jiquani's Sanctum",
          level: 38,
          objectives: [
            'Power the two generators with Medium Soul Cores.',
            o(
              'Kill Zicoatl, Warden of the Core, for the Large Soul Core.',
              'Stand outside a corner of his Pyramid Slam triangle. Watch which fonts light up before the lasers connect, and roll through a laser to get out.',
            ),
          ],
          side: [o("Paquate's Mechanism.", 'Corrupts an item.')],
        },
        {
          zone: 'The Matlan Waterways',
          level: 39,
          objectives: [
            o('Place the Large Soul Core on the Stone Altar.', 'The altar is near the Jungle Ruins waypoint.'),
            'Step on every pressure plate, then pull the Canal Lever.',
          ],
          side: [o("Narag's Hut.", 'A rare weapon. Narag casts a slow meteor.')],
        },
        {
          zone: 'The Azak Bog',
          level: 40,
          objectives: [
            o(
              'Kill Ignagduk, the Bog Witch.',
              'Light the Flameskin Ritual fires first for a short buff. Below 75% she lights the effigies; her corridor blast is V-shaped, so stand behind her.',
            ),
            o('Bring her Ghastly Spear to Servi.', 'Servi gives you a Thawing Charm.'),
          ],
          rewards: ['+30 Spirit'],
        },
        {
          zone: 'The Drowned City',
          level: 40,
          objectives: [
            'Take the waypoint.',
            o(
              'Find The Molten Vault and the Apex of Filth.',
              'Both have waypoints from here. Watch for a Crawler ambush at a chokepoint after the bridge checkpoint.',
            ),
          ],
          side: [o('The Foul Quarters.', 'Gold and chests.')],
        },
        {
          zone: 'The Molten Vault',
          level: 41,
          objectives: [
            o(
              'Kill Mektul, the Forgemaster.',
              'He resists fire and physical damage. Molten gold floods the room after about 4 minutes.',
            ),
            o('Give the Hammer of Kamasa to Oswald.', 'It unlocks the Reforging Bench in town.'),
          ],
        },
        mission('Azak Village', 38),
        mission('Menacing Ritual Site', 40),
        {
          zone: 'Apex of Filth',
          level: 41,
          objectives: [
            o(
              'Kill the Queen of Filth for the temple idol.',
              'Her mushrooms explode in chains when stepped on: set them off to make room. She calls flatheads you need to clear.',
            ),
          ],
          side: [o('The Gentle Crone.', 'She sells things. Mushrooms in her cauldron give quality flasks.')],
        },
        {
          zone: 'Temple of Kopec',
          level: 42,
          objectives: [
            o(
              'Kill Ketzuli, High Priest of the Sun.',
              'The sun burns you in the open, so keep to the shade between packs. Run toward him and roll past his Gamma Ray; his black hole orbs slow you the closer you are.',
            ),
          ],
        },
        {
          zone: 'Utzaal',
          level: 43,
          objectives: [
            o(
              'Kill Viper Napuatzi.',
              "His Serpent's Bite can't be blocked: dodge sideways as it starts. The arena shrinks after two spear phases.",
            ),
            'Take the Sacrificial Heart from a Vaal Goliath.',
          ],
          side: [o('Golden Idols.', 'Sell them to Oswald.')],
        },
        {
          zone: 'Aggorat',
          level: 44,
          objectives: ['Use the Sacrificial Heart at the altar.', 'Find The Black Chambers.'],
          rewards: ['+2 weapon set passives (altar)'],
        },
        {
          zone: 'The Black Chambers',
          level: 45,
          objectives: [
            o(
              'Kill Doryani, Royal Thaumaturge, to finish Act 3.',
              'Keep running from his Fist and roll when it slows near the edge. Move out of the Orbital Strike beam as it charges, and keep away from burning orbs: he blows them up.',
            ),
          ],
        },
        mission('Foreboding Village', 44, 'Lythara, the Wayward Spear'),
      ],
    },
    {
      id: 'act4',
      name: 'Act 4: Ngamakanui',
      levels: '46-54',
      freeOrder: true,
      note: 'Islands in any order. Sail from Kingsmarch.',
      steps: [
        {
          zone: 'Kingsmarch',
          level: 53,
          town: true,
          objectives: [
            o('Talk to Doryani and Alva, then Makoru at the ship.', "Give Makoru Rog's Boat Charter to sail to the islands."),
            o('Ange gives you a hideout.', 'She offers Hostile Takeover: clear the Shoreline Hideout.'),
          ],
        },
        {
          zone: 'Isle of Kin',
          level: 46,
          objectives: [
            o('Kill The Blind Beast and drink its Sulphite Potion.', 'The potion gives the Lightning Resistance.'),
            o('Find the entrance to the Volcanic Warrens.', 'Usually on the far side of the island.'),
          ],
          rewards: ['+10% Lightning Resistance (Blind Beast)'],
          side: [
            mapPiece('Torn', 'On the Flayed Sailor by the coastline.'),
            o('Mimok in the Beast Pen.', 'A level 4 Uncut Support Gem.'),
            o('The Primal Arena boss.', 'A Greater Blank Rune.'),
            o('The Fossilised Formation.', "A Lesser Jeweller's Orb."),
          ],
        },
        {
          zone: 'Volcanic Warrens',
          level: 47,
          objectives: [
            o(
              'Kill Krutog, Lord of Kin.',
              'He is at the far end of the winding cave: follow the big passages even when they curve back. Avoid his heavy stomps and sulphite attacks.',
            ),
          ],
          side: [o('The Magma Twins in the Volcanic Nest.', 'They drop a Ruby or Topaz ring.')],
        },
        mission('Kinfolk Bestiary', 47),
        mission('Lost Men Ritual Site', 49),
        {
          zone: 'Whakapanu Island',
          level: 47,
          objectives: [
            o('Kill the Great White One for the Shark Fin.', 'Take the fin to Kaimana on Ngakanu for a Lesson.'),
            o('Find the Singing Caverns.', 'The exit is not always opposite the entrance.'),
          ],
          rewards: ["Kaom's Lesson (30% increased Armour, Evasion and ES) or Rakiata's Lesson"],
          side: [
            mapPiece('Frayed', 'On the Petrified Pirate.'),
            o('The Crabshell Cavern.', 'Clawcrunch, and a level 4 Uncut Support Gem.'),
          ],
        },
        {
          zone: 'Singing Caverns',
          level: 48,
          objectives: [
            o(
              'Kill Diamora, the Song of Death.',
              'She is in the far section. Get clear of big waves and geysers before they land.',
            ),
          ],
          side: [
            o('The Beckoning Clam.', 'Bring its Humming Pearl to Rog for a rare Pearlescent Amulet.'),
            o('The Egg Cave.', 'A level 4 Uncut Support Gem.'),
          ],
        },
        {
          zone: 'Eye of Hinekora',
          level: 48,
          objectives: [
            'Free Matiki at the well.',
            o('Pass the Fire, Nature and Cold tests.', 'The altar in the Silent Hall gives the mana.'),
          ],
          rewards: ['+5% maximum Mana'],
          side: [o('The waterfall chest.', 'A level 12 Uncut Spirit Gem.')],
        },
        {
          zone: 'Halls of the Dead',
          level: 49,
          objectives: [
            o(
              "Pass Tawhoa's, Tasalio's and Ngamahu's tests.",
              'One tattoo each.\nNgamahu: +5 Strength or +5% Fire Resistance.\nTasalio: +5 Intelligence or +5% Cold Resistance.\nTawhoa: +5 Dexterity or +5% Lightning Resistance.',
            ),
            o('Kill Yama the White.', 'He drops the Silver Coin that leads to the Trial of the Ancestors.'),
          ],
          rewards: ['Three picks, each +5 to an attribute or +5% to a resistance'],
        },
        {
          zone: 'Trial of the Ancestors',
          level: 51,
          objectives: ['Talk to Navali for the Tattoo of Hinekora.'],
          rewards: ['+2 weapon set passives'],
        },
        {
          zone: 'Abandoned Prison',
          level: 49,
          objectives: [
            o('Get the Chapel Key from the monsters and open the Chapel.', 'Water slows you here. You can skip the Armoury and Forgotten Cells.'),
            o('Kill Forael and pick a flask blessing at the Goddess of Justice.', 'Life or Mana recovery from flasks. You can change it later.'),
            'Find the way to Solitary Confinement.',
          ],
          rewards: ['30% increased flask Life or Mana recovery'],
        },
        {
          zone: 'Solitary Confinement',
          level: 50,
          objectives: [o('Kill The Prisoner.', 'When he turns invulnerable and heals, use a Ballista at the edge of the arena.')],
        },
        mission('Embattled Tribe', 51),
        {
          zone: 'Shrike Island',
          level: 50,
          objectives: [o('Kill The Scourge of the Skies.', 'Stay out of its big pecks and sweeps, and clear its summons.')],
          side: [mapPiece('Ragged', 'In the Corpse Nest near the end.')],
        },
        {
          zone: 'Arastas',
          level: 52,
          objectives: [
            o('Kill Torvian.', 'Casters on the platforms make him stronger. Move away when he throws a boulder.'),
            'Find The Excavation.',
          ],
          side: [o('Ring the bells.', '3 Exalted or 3 Regal Orbs.')],
        },
        {
          zone: 'The Excavation',
          level: 52,
          objectives: [
            o(
              'Kill Benedictus, First Herald of Utopia.',
              'He is at the Precursor Forge. Move through the safe gaps in his Earthen Maze and stay out of his big elemental attacks.',
            ),
          ],
        },
        {
          zone: 'Kedge Bay',
          level: 51,
          objectives: ["Go on to Journey's End."],
          side: [mapPiece('Ripped', "In the Dead Man's Chest.")],
        },
        {
          zone: "Journey's End",
          level: 52,
          objectives: [
            o(
              'Summon Tujen, then kill Captain Hartlin.',
              'Keep moving away from his cannon and anchor attacks. He drops Verisium Ingots: Dannig makes them into Verisium Spikes in town.',
            ),
            o('Kill Omniphobia, Fear Manifest, then talk to Tujen.', 'The passives come from Tujen after Omniphobia, not from Hartlin.'),
          ],
          rewards: ['+2 weapon set passives (Tujen)'],
        },
        {
          zone: 'Ngakanu',
          level: 53,
          objectives: [
            o('Give the Shark Fin to Kaimana, if you have it.', "Pick Kaom's Lesson or Rakiata's Lesson."),
            o('Fight to the Heart of the Tribe.', 'Head north when you can.'),
          ],
          side: ['The Mad Butcher.', 'The Meeting House chests.'],
        },
        {
          zone: 'Heart of the Tribe',
          level: 53,
          objectives: [
            o('Kill Tavakai, the Chieftain.', 'Keep moving through his wide melee and jade attacks, and hit him in the openings.'),
            'Sail from Kingsmarch to Oriath Harbour for Act 5.',
          ],
        },
        mission('Raider Village', 53),
        {
          zone: "Plunder's Point",
          level: 53,
          optional: true,
          objectives: [
            o(
              'Show Makoru the four map pieces.',
              'Frayed (Whakapanu Island), Ragged (Shrike Island), Torn (Isle of Kin) and Ripped (Kedge Bay).',
            ),
            o('Reach the Deserted Post.', 'It unlocks Runeforging at the Verisium Anvil. Worth doing.'),
          ],
        },
      ],
    },
    {
      id: 'act5',
      name: 'Act 5: Oriath',
      levels: '54-60',
      steps: [
        {
          zone: 'Oriath Harbour',
          level: 54,
          objectives: [
            o('Free Cedrus and kill Odyg, the Watch Sergeant.', 'Get Odyg before he can report it.'),
            'Find The Hideaway.',
          ],
          side: [o('A key and a locked chest.', 'On the Admiral and the Fair Marylene ships.')],
        },
        {
          zone: 'The Hideaway',
          level: 60,
          town: true,
          objectives: ['Talk to Cedrus, The Hooded One and Elwynian.'],
        },
        mission('Enslavement Quarry', 55),
        mission('Twilight Watchtower', 60),
        {
          zone: 'Slums of Theopolis',
          level: 54,
          objectives: [o('Kill Ursea, Matron of the Slumborn.', 'There is no waypoint in this zone.')],
        },
        {
          zone: 'The Cisterns',
          level: 55,
          objectives: [
            'Kill The Vermin Lord.',
            o('Destroy the Roach Nests on the Waterwheel, then use the Mysterious Vial.', "Elwynian's vial gives the life."),
          ],
          rewards: ['5% increased maximum Life'],
        },
        {
          zone: 'Plaza of Patrons',
          level: 55,
          objectives: [
            'Kill The Profane Colossus.',
            o('Summon Cedrus to start Dear Veronica.', 'The Grand Arena is entered from here.'),
          ],
        },
        {
          zone: 'The Grand Arena',
          level: 56,
          optional: true,
          objectives: ['Kill Thrax, Cyclops of Trarthus.', 'Bring Veronica to The Hideaway.'],
          rewards: ['+2 weapon set passives'],
        },
        {
          zone: 'Eternal Pantheon',
          level: 56,
          objectives: ['Kill Phanos, Last Disciple of Auria.', 'Speak to Innocence.'],
        },
        {
          zone: 'The Hallowed Tombs',
          level: 56,
          objectives: [o('Kill Caelus, Blighted Knight.', 'The Blighted Crypt opens from here.')],
        },
        {
          zone: 'Gardens of Cecilia',
          level: 57,
          objectives: ['Carry on to the Fallen Estates.'],
          side: ['Anatolia, the Dawn Artist.', 'The Hedge Maze.', 'The Overgrown Greenhouse.'],
        },
        {
          zone: 'Blighted Crypt',
          level: 58,
          optional: true,
          objectives: [
            'Destroy the Heart of the Blight.',
            o('Break the Gemcrust Skull.', 'It gives the Spirit. Elwynian then gives you a level 14 Uncut Skill Gem.'),
          ],
          rewards: ['+40 Spirit', 'Level 14 Uncut Skill Gem'],
        },
        {
          zone: 'Fallen Estates',
          level: 57,
          objectives: ["Reach the High Templar's gate."],
        },
        {
          zone: 'Estate of the High Templar',
          level: 58,
          objectives: [o('Place the four busts.', 'That brings out Siro.'), 'Kill Siro, the Tortured Beast.'],
          rewards: ['+5% Chaos Resistance'],
        },
        {
          zone: 'The Undercroft',
          level: 58,
          objectives: ['Find Rafe in the Makeshift Prison.'],
          side: ['The Black Strider.'],
        },
        {
          zone: 'Den of Pleasure',
          level: 59,
          optional: true,
          objectives: [o('Kill Armando, the Showman.', "He also gives 5 Rogue's Markers.")],
          rewards: ['+2 weapon set passives (book)'],
        },
        mission('Garrisoned Estate', 58),
        {
          zone: 'Cradle of the Nine',
          level: 59,
          objectives: [o('Kill Paulius, Protector of the Nine.', 'He gives the Twilight Doctrine: experience.')],
        },
        mission('Heretical Temple', 60),
        {
          zone: 'The Procession Hall',
          level: 59,
          objectives: ['Kill Nero, Pontifex of Utopia.', 'Go on to Noble Terraces.'],
        },
        {
          zone: 'Noble Terraces',
          level: 60,
          objectives: [
            'Find the Sea Gate and hear Lumerius speak.',
            o('Kill Magnus, Gavel of the Saviour.', 'That opens the Sea Gate.'),
          ],
        },
        {
          zone: 'Square of the Saviour',
          level: 60,
          objectives: [
            'Speak to The Hooded One.',
            o(
              'Kill Lumerius, the Saviour, to finish Act 5.',
              "Two phases. The first is mostly physical melee: dodge his inward and downward slams, they can't be blocked.\nThe second adds lightning beams and a flamethrower. A 12 Dec hotfix made it hit less hard.",
            ),
          ],
          tip: 'Cap your Lightning and Fire resistances first.',
        },
      ],
    },
    {
      id: 'act6',
      name: 'Act 6: The Beast',
      levels: '61-64',
      freeOrder: true,
      note: "The first three Dreams in any order. Oriana's Dream opens after them.",
      steps: [
        {
          zone: 'All That Remains',
          level: 64,
          town: true,
          objectives: ['Speak to The Hooded One.', 'Cross the Corrupted Expanse to reach the Dreams.'],
        },
        {
          zone: 'Corrupted Expanse',
          level: 61,
          objectives: [
            'Take the waypoint.',
            o(
              'Find the way into the Dreams.',
              "The Expanse joins all four. Free Asala, Doryani and Tavakai, then go back to The Hooded One to enter Oriana's Dream.",
            ),
          ],
          side: [
            o(
              'Rare monsters: Wicked Amalgam, Twisted Brute, Twisted Sanguimancer and Malformed Fleshmass.',
              'No special reward. The Malformed Fleshmass has the most life.',
            ),
          ],
        },
        {
          zone: "Asala's Dream",
          level: 62,
          objectives: [
            o(
              'Free Asala, the Divine Sekhema, and defeat her.',
              "She fights with bow and spear and raises ice walls. The walls bursting are her biggest physical hits, and her arrow-rain slam can't be blocked: get off the walls before they burst.",
            ),
            'Open the cocoon.',
          ],
          side: [
            o('Ivory Allegiance.', 'A rare monster. No permanent reward.'),
            o('Kaladi, the Water Priestess.', 'Free her at the Serene Interloper marker. No permanent reward.'),
          ],
        },
        // Doryani's Dream and the zones after Tavakai's are from web walkthroughs, not yet seen in a log.
        {
          zone: "Doryani's Dream",
          objectives: [
            o(
              'Free Doryani, the Prodigium, and defeat him.',
              "Mostly lightning, so cap Lightning Resistance first. Watch the spinning laser, the big beam, thrown crystals that explode, and a chest blast you can't block. His twin flamethrowers and clap slam add fire.",
            ),
            'Open the cocoon.',
          ],
          side: [o('The Discarded Prototype.', 'A rare monster. No permanent reward.')],
        },
        {
          zone: "Tavakai's Dream",
          level: 61,
          objectives: [
            o(
              'Free Tavakai, the Ngakuramakoi, and defeat him.',
              'All melee: jade stomps, triple slams, leaps with an earthquake after, and spinning slams that send out waves. Stay out of the slam circles and hit him after each combo.',
            ),
            'Open the cocoon.',
          ],
          side: [o('Jade Legacy.', 'A rare monster: Akoya, turned to jade. No permanent reward.')],
        },
        {
          zone: "Oriana's Dream",
          objectives: [
            o('Find Oriana and listen to her.', 'The Hooded One opens this Dream once Asala, Doryani and Tavakai are free.'),
            o(
              'Kill Oriana, the Fractured, at the Church of the Fractured.',
              "Sword barrages from both sides, spinning blades you can't parry, sword fans from portals, and portal dashes. Keep moving sideways and save your dodge roll for her slams.\nThe book can take about 30 seconds to drop.",
            ),
          ],
          rewards: ['+2 weapon set passives (book)'],
          side: [o('Rare monsters: Seraph of Blind Faith, Remnant of Dogma and Husk of Fervour.', 'No special reward.')],
        },
        {
          zone: 'Domain of the Beast',
          objectives: [
            'Fight through to the Nexus of Nightmare.',
            o('Take the Essences on the way.', 'Crystals, marked on the map.'),
          ],
          side: [
            o(
              'Rare monsters: Dread Abomination, Aperture of Nightmare and Sentient Carapace.',
              'Each has close to half a million life. Skip them if your damage is low.',
            ),
          ],
        },
        {
          zone: 'Nexus of Nightmare',
          objectives: [
            o('Cap all three elemental resistances.', 'The Beast is mostly physical, so armour and life matter most, but its second phase adds fire, cold and lightning beams.'),
            o(
              'Kill The Beast to finish the campaign.',
              "Phase 1: leave the beam's line early, and don't stand at the heart when it pulses. Keep a life flask ready.\nPhase 2: roll away from the Walling Slam, its heaviest hit, and step off the bone markers before they burst.\nPhase 3: dodge roll the Orbital Pounce. Exploding flesh walls leave burning ground.",
            ),
            o(
              'Check your bags for the Book of Specialisation.',
              'Most guides say The Beast gives a second book with +2 weapon set passives. It has no map marker. One guide says Doryani hands it over in The Ziggurat Refuge.',
            ),
          ],
          rewards: ['+2 weapon set passives (book)'],
          side: [o('Strongboxes.', 'One guide says to open them before the fight, because the quest moves you on right after.')],
          tip: 'Next is the Atlas: go with Doryani to The Ziggurat Refuge, the endgame town. He gives you your first Waystone.',
        },
      ],
    },
  ],
};
