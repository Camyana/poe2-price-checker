import type { CampaignGuide, GuideObjective } from './types';

/**
 * The built-in campaign route for PoE2 1.0 (released 11 Dec 2026): Acts 1-6,
 * no Interludes.
 *
 * Zones, their order, the objectives and the rewards follow the "Recommended"
 * campaign guide in PoE Overlay II (the version installed on 15 Dec 2026),
 * which the player levels with. Its side objectives (bosses,
 * chests, shrines it marks optional) are `side` items here, and its optional
 * zones are `optional` steps. Its "League Mechanic" rewards are left out: that
 * app hides them too, as out of date. Hover details on bosses are summarised
 * from maxroll's boss guides (Acts 1-3), odealo (Act 4) and outputlag.com and
 * games.gg (end of Act 5 and Act 6), Dec 2026.
 *
 * Rewards (Dec 16 2026): that app calls the book rewards "2 Passives"; the
 * game's item data (poe2db) says each Book of Specialisation, the Sacrificial
 * Heart and the Tattoo of Hinekora give two Weapon Set Passive Skill Points,
 * so the guide says that. The Act 5 and 6 rewards were checked against
 * pathofexile.gg, games.gg, RaidDex, GameRiv, conquestcapped.com and
 * eyesongame: the Cisterns' vial is 5% increased maximum Life, Dear Veronica's
 * book comes when you bring Veronica to The Hideaway, Armando and Oriana drop
 * theirs, and the last one comes from Doryani in The Ziggurat Refuge.
 *
 * Each zone has exactly one step, as in that guide: zones you pass through
 * more than once (hubs like the Cemetery of the Eternals, or The Grelwood
 * before and after The Red Vale) say what to do later with an "After ...:"
 * line. So coming back to a zone always shows that zone, in whatever order
 * you play. A town step shows on your first visit only (going back to town
 * keeps the zone you came from up), so the zone before a town visit says what
 * to do there.
 *
 * Zone names must match the game's own spelling so the log watcher can follow
 * you; a leading "The" is optional. `level` is the area level Client.txt
 * reports (checked against a 1.0 run, 11-16 Dec 2026). The middle chapters of
 * Act 2 and the Act 4 islands have no `level`: their area level depends on
 * the order you play them in (Keth was 21 one run and 25 the next), so the
 * act's level range matches them instead. The settings folder can hold a
 * campaign-guide.json that replaces all of this.
 */

/** An objective with more detail, shown when you rest the mouse on it. */
function o(text: string, info: string): GuideObjective {
  return { text, info };
}

/** One of the four map pieces Makoru needs to sail to Plunder's Point. */
function mapPiece(where: string, name: string, n: number): GuideObjective {
  return o(`${where}: the ${name} Map Piece (${n} of 4).`, "Makoru needs all four to sail to Plunder's Point.");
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
              'Kill the Bloated Miller.',
              'Take a weapon from the chests on the way. The Miller is simple: dodge his slams and hit him between swings.',
            ),
            'Enter Clearfell Encampment.',
          ],
        },
        {
          zone: 'Clearfell Encampment',
          level: 15,
          town: true,
          objectives: [
            o('Speak to Renly, then go to Clearfell.', 'Renly is the blacksmith: he sells and repairs gear.'),
            'After The Red Vale: speak to Renly again, then go back to The Grelwood.',
          ],
        },
        {
          zone: 'Clearfell',
          level: 2,
          objectives: ['Go to The Grelwood.'],
          side: [
            o(
              'Kill Beira: +10% Cold Resistance.',
              'Her frost shards track you, and from about 80% life she raises undead wolves around the arena. Watch the ring of ice: the shards show before they burst outward.',
            ),
            'Find the Campsite: a level 1 Skill Gem.',
          ],
          rewards: ['+10% Cold Resistance (Beira)'],
        },
        {
          zone: 'Mud Burrow',
          level: 3,
          optional: true,
          objectives: [
            o(
              'Kill the Devourer: a level 1 Support Gem.',
              'From about 75% life its tail joins in and sweeps anyone close. Move away from the head when it turns green, and dodge roll through its poison barrage.',
            ),
          ],
          tip: 'Skip it unless you want the gem.',
        },
        {
          zone: 'The Grelwood',
          level: 4,
          objectives: [
            'Go to The Red Vale.',
            'After The Red Vale: visit the Tree of Souls and place the Runed Spikes.',
            'Then go to The Grim Tangle.',
          ],
          side: [
            o(
              'Kill the Brambleghast: a level 1 Skill Gem.',
              'His Volatile Slam hits very hard and can one-shot you with low life. Kill the vines his screech raises.',
            ),
            o('Kill the Forgotten Witch: a level 1 Support Gem.', 'At her hut. One of the hardest early fights.'),
          ],
        },
        {
          zone: 'The Red Vale',
          level: 5,
          objectives: [
            o('Activate the three Obelisks of Rust.', 'The Rust King comes once all three are done.'),
            o('Kill the Rust King.', 'Watch for Sword Scatter: swords circle him, then fly outward.'),
            o('Return to town and speak to Renly.', 'Then go back to The Grelwood to place his Runed Spikes.'),
          ],
        },
        {
          zone: 'The Grim Tangle',
          level: 6,
          objectives: ['Go to the Cemetery of the Eternals.'],
          side: [
            o(
              'Kill Ervig: a level 1 Support Gem.',
              'Hit him while he channels to stop his vines. When he slams down the boulder he lifted, dodge roll.',
            ),
          ],
        },
        {
          zone: 'Cemetery of the Eternals',
          level: 7,
          objectives: [
            'Clear the Mausoleum of the Praetor.',
            'Clear the Tomb of the Consort.',
            o(
              'Kill Lachlann.',
              'His Earthquake is a cone of upturned earth that can one-shot low-life characters. His barrages hinder you and leave chilled ground.',
            ),
            'Go to the Hunting Grounds.',
          ],
          side: ['Find the Ancient Ruin: an Iron or Lazuli Ring.'],
        },
        {
          zone: 'Mausoleum of the Praetor',
          level: 8,
          objectives: [
            o(
              'Kill Draven.',
              'From about 75% life he pulls spirits to him. Spirits on the graves raise Eternal Knights that reflect damage while blocking. His Perishing Sunder stomps in a line that spreads to the sides.',
            ),
            'Return to the Cemetery of the Eternals.',
          ],
        },
        {
          zone: 'Tomb of the Consort',
          level: 9,
          objectives: [
            o(
              'Kill Asinia.',
              'She teleports behind you and slows you before slashing. Step off her four runes (the last is bigger and later), and break out of the bone wall fast.',
            ),
            'Return to the Cemetery of the Eternals.',
          ],
          side: ['Find the Haunted Treasure: a level 1 Support Gem.'],
        },
        {
          zone: 'Hunting Grounds',
          level: 10,
          objectives: ['Go to Freythorn.', 'After Freythorn: go to the Ogham Farmlands.'],
          side: [
            o(
              'Kill the Crowbell: 2 weapon set passive points.',
              'Most of his attacks have a warning sound. Dodge roll, then hit him after he swings.',
            ),
            'The Dryadic Ritual, at the edge of the map: a level 1 Support Gem.',
          ],
          rewards: ['2 weapon set passive points (Crowbell)'],
        },
        {
          zone: 'Freythorn',
          level: 11,
          objectives: [
            'Activate the three Ritual Altars.',
            o(
              'Kill the King in the Mists: +30 Spirit and a level 4 Spirit Gem.',
              'Purple Ritual of Dance: keep moving. Red Ritual of Meditation: stand still. Bait his spores to the edge of the arena.',
            ),
            'Return to the Hunting Grounds.',
          ],
          rewards: ['+30 Spirit (King in the Mists)'],
          tip: 'Spirit lets you run your first persistent buff or minion.',
        },
        {
          zone: 'Ogham Farmlands',
          level: 12,
          objectives: ['Go to Ogham Village.'],
          side: ["Find Una's Lute: 2 weapon set passive points."],
          rewards: ["2 weapon set passive points (Una's Lute)"],
          tip: 'Finish Freythorn first.',
        },
        {
          zone: 'Ogham Village',
          level: 13,
          objectives: [
            o(
              'Kill the Executioner.',
              'When his axe glows red, get clear of the slam and its explosion. Soldiers keep coming: kill them so you are not swarmed.',
            ),
            'Go to The Manor Ramparts.',
          ],
          side: [o('Find the Smithing Tools.', "They unlock the Salvage Bench in town, and give an Artificer's Orb and a Blank Rune.")],
          rewards: ['Salvage Bench (Smithing Tools)'],
        },
        {
          zone: 'The Manor Ramparts',
          level: 14,
          objectives: ['Go to Ogham Manor.'],
          side: ['Go to town and speak to Leitis: a level 5 Skill Gem.', 'Find the Gallows, at the edge of the map: a level 1 Support Gem.'],
        },
        {
          zone: 'Ogham Manor',
          level: 15,
          objectives: [
            o(
              'Kill Count Geonor.',
              'Keep your Cold Resistance up. In his second phase, dodge roll through his sword swings, not away from them. Roll through the frost walls to dodge his Avalanche slam.',
            ),
            'Return to town and speak to The Hooded One.',
          ],
          side: ['Kill Candlemass, on the first floor: +20 maximum Life.'],
          rewards: ['+20 maximum Life (Candlemass)'],
        },
      ],
    },
    {
      id: 'act2',
      name: 'Act 2: The Vastiri',
      levels: '16-32',
      note: 'Travel by the caravan map, in the order The Ardura Caravan lists.',
      steps: [
        {
          zone: 'Vastiri Outskirts',
          level: 16,
          objectives: [
            o(
              'Kill Rathbreaker: a level 5 Skill Gem.',
              'Below about 60% life he calls hyena packs: kill them fast. He charges with spears falling beside him, and spearmen drop in after he dies.',
            ),
            'Return to the camp and speak to Zarka.',
            'Enter The Ardura Caravan.',
          ],
        },
        {
          zone: 'The Ardura Caravan',
          level: 32,
          town: true,
          objectives: [
            'Mawdun Quarry, then Mawdun Mine.',
            "Traitor's Passage, then The Halani Gates.",
            'Mastodon Badlands, then The Bone Pits.',
            'Keth, then on to the Buried Shrines.',
            'Valley of the Titans, then The Titan Grotto.',
            'Deshar, then The Spires of Deshar.',
            'Dreadnought, then on to Sandswept Marsh.',
          ],
          tip: 'Each chapter ends back here: speak to whoever the last step names.',
        },
        {
          zone: 'Mawdun Quarry',
          level: 17,
          objectives: ['Go to Mawdun Mine.'],
          side: ["Find the Faridun War Cache: an Artificer's Orb."],
        },
        {
          zone: 'Mawdun Mine',
          level: 18,
          objectives: [
            o(
              'Kill Rudja.',
              'Her oil grenades slow you and lower your Fire Resistance, and her flamethrower lights the oil. Lead her through a grenade that has not gone off to stagger her.',
            ),
            'Free Risu.',
            'Return to The Ardura Caravan and speak to Risu.',
          ],
        },
        {
          zone: "Traitor's Passage",
          level: 19,
          objectives: ['Go to The Halani Gates.'],
          side: [
            o(
              "Kill Balbala: Balbala's Barya.",
              'The Barya opens the Trial of the Sekhemas, your first Ascendancy. She hits hard with chaos damage. While she hides, poison gas spreads: find her to clear it, then roll away.',
            ),
          ],
          rewards: ["Balbala's Barya (Ascendancy trial)"],
        },
        {
          zone: 'Trial of the Sekhemas',
          level: 22,
          optional: true,
          objectives: [
            'Kill Rattlecage: a Spirit Gem.',
            o("Run the trial with Balbala's Barya.", 'Finishing it gives your first two Ascendancy points.'),
          ],
        },
        {
          zone: 'The Halani Gates',
          level: 20,
          objectives: [
            'Escort Sekhema Asala through the three gates.',
            o(
              'Fight Jamanra, then take the stairs: a level 7 Skill Gem.',
              'On his Flameblast warning, run to the sword and stand in the small circle. Leave the tornado before it bursts into shards. At 25% life he calls a sandstorm and Volatile Scarabs.',
            ),
            'Return to The Ardura Caravan and speak to Zarka and Sekhema Asala.',
          ],
        },
        // From here to The Titan Grotto the area level depends on the order you play
        // the chapters in, so these steps have no `level`.
        {
          zone: 'Mastodon Badlands',
          objectives: ['Go to The Bone Pits.'],
          side: ['Find the Effigy, at the edge of the map: a level 2 Support Gem.'],
        },
        {
          zone: 'The Bone Pits',
          objectives: [
            o(
              'Kill Iktab and Ekbab: a level 2 Support Gem.',
              'Kill Iktab first: Ekbab is easier to handle once empowered. From far away Ekbab charges until he hits a wall.',
            ),
            'Return to The Ardura Caravan and speak to Zarka.',
          ],
          side: [o('Farm the Sun Clan Relic.', 'Place it with the Kabala Clan Relic at the altar in Valley of the Titans: +1 Charm Slot.')],
        },
        {
          zone: 'Keth',
          objectives: ['Go to The Lost City.'],
          side: [
            o(
              'Kill Kabala: 2 weapon set passive points.',
              'When bone walls close in, find the one opening or break a wall before the blast. Her tail sweep grows as her life drops.',
            ),
            'Find the Abandoned Prayer: a Magic Amulet.',
          ],
          rewards: ['2 weapon set passive points (Kabala)'],
        },
        {
          zone: 'The Lost City',
          objectives: ['Go to the Buried Shrines.'],
          side: [
            o('Farm the Kabala Clan Relic.', 'For the altar in Valley of the Titans. It also drops in the Buried Shrines.'),
            'Search for the Golden Tomb: a level 6 Spirit Gem.',
          ],
        },
        {
          zone: 'Buried Shrines',
          objectives: [
            o(
              'Kill Azarian.',
              'His fire is the danger, and the arena shrinks fast. Time a dodge as he starts spinning, and stay off the burning pitch.',
            ),
            'Speak to the Water Goddess: a level 2 Support Gem.',
            'Return to The Ardura Caravan and speak to Zarka.',
          ],
          side: [
            'Farm the Kabala Clan Relic, if you still need it.',
            o('Find the Elemental Shrine: a resistance ring.', 'Pick the Fire Resistance ring: Azarian deals fire damage.'),
          ],
        },
        {
          zone: 'Valley of the Titans',
          objectives: ['Activate the three Ancient Seals.', 'Go to The Titan Grotto.'],
          side: ['Place both relics at the altar: +1 Charm Slot.'],
          rewards: ['+1 Charm Slot (relics)'],
        },
        {
          zone: 'The Titan Grotto',
          objectives: [
            o(
              'Kill Zalmarath: a level 2 Support Gem.',
              'At half life, stand behind the dagger to escape his beam. At about 35%, flying constructs come in: break them before they blow up. Aim at his hand if his body is hard to target.',
            ),
            'Take The Flame Ruby.',
            'Return to The Ardura Caravan and speak to Zarka.',
          ],
          side: ["Find the Titan's Sword: a Lesser Rune."],
        },
        {
          zone: 'Deshar',
          level: 28,
          objectives: ['Go to the Path of Mourning.'],
          side: [
            "Search the Unremembered Skeleton: an Artificer's Orb.",
            'Loot the Final Letter: 2 weapon set passive points.',
          ],
          rewards: ['2 weapon set passive points (Final Letter)'],
        },
        {
          zone: 'Path of Mourning',
          level: 29,
          objectives: ['Go to The Spires of Deshar.'],
          side: ['Search for the Hushed Urn: a level 2 Support Gem.'],
        },
        {
          zone: 'The Spires of Deshar',
          level: 30,
          objectives: [
            o(
              'Kill Tor Gul.',
              'His Flame Breath burns a third of the arena. His Toxic Spew raises skeletons, and below half life flame runes spawn fire tornadoes.',
            ),
            'Return to The Ardura Caravan and speak to Sekhema Asala.',
          ],
          side: [o('Find the Sisters of Garukhan: +10% Lightning Resistance.', 'Do it before Tor Gul.')],
          rewards: ['+10% Lightning Resistance (Sisters of Garukhan)'],
        },
        {
          zone: 'Dreadnought',
          level: 31,
          objectives: [
            o(
              'Kill Jamanra.',
              "Run past him when he throws the beacons. In the sandstorm, hide behind Sekhema Asala's shield and kill the zombies fast. His second phase adds a whip of air that knocks you back.",
            ),
            'Return to The Ardura Caravan and speak to The Hooded One.',
          ],
          tip: 'A good place to farm experience and gear.',
        },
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
          objectives: ['Enter the Ziggurat Encampment.'],
          side: [
            o(
              'Kill Rootdredge: a level 9 Skill Gem.',
              'Roll away from the corpses that home in on you, and step out of his slowing tornado.',
            ),
            "Find the Orok Campfire: a Lesser Jeweller's Orb.",
            'Search the corpse at the Hanging Tree: a Magic Ring.',
          ],
        },
        {
          zone: 'Ziggurat Encampment',
          level: 44,
          town: true,
          objectives: [
            'Speak to everyone, then go to the Jungle Ruins.',
            'After The Matlan Waterways: speak to Alva, then go to The Drowned City.',
            'After the Apex of Filth: speak to Alva, then go to the Temple of Kopec.',
            'After the Temple of Kopec: follow Alva into the past, to Utzaal.',
          ],
        },
        {
          zone: 'Jungle Ruins',
          level: 34,
          objectives: [
            'Go to the Infested Barrens.',
            "After Jiquani's Sanctum: place the Large Soul Core on the Stone Altar.",
            'Then go to The Matlan Waterways.',
          ],
          side: [
            o(
              'Kill Mighty Silverfist: 2 weapon set passive points.',
              'His overhead slam can one-shot you without defences: dodge roll to the side. His roll is deadly with low armour.',
            ),
            'Find the Troubled Camp: a vendor and rare items.',
          ],
          rewards: ['2 weapon set passive points (Silverfist)'],
          tip: 'Take the waypoint: you come back here.',
        },
        {
          zone: 'The Venom Crypts',
          level: 35,
          optional: true,
          objectives: [
            o(
              'Get the Corpse-snake Venom: a permanent bonus.',
              "Pick one: 25% Stun Threshold, 30% Mana Regeneration or 25% Elemental Ailment Threshold. Also an Artificer's Orb.",
            ),
            'Return to the Jungle Ruins.',
          ],
          rewards: ['Stun, Mana Regeneration or Ailment Threshold (venom)'],
        },
        {
          zone: 'Infested Barrens',
          level: 35,
          objectives: ['Go to the Chimeral Wetlands.'],
          side: ['Find the Troubled Camp: a vendor and rare items.'],
        },
        {
          zone: 'Chimeral Wetlands',
          level: 36,
          objectives: [
            o(
              'Kill Xyclucian.',
              'Hide behind the stone pillars from his ranged attacks. Every 25% of his life he flies to a pillar: break the platform to stun him.',
            ),
            o('Loot the Chimeral Inscribed Ultimatum.', 'It opens the Trial of Chaos, for more Ascendancy points.'),
            "Go to Jiquani's Machinarium.",
          ],
        },
        {
          zone: "Jiquani's Machinarium",
          level: 37,
          objectives: ['Use the Small Soul Cores to open the doors.', "Go to Jiquani's Sanctum."],
          side: [
            o(
              'Kill Blackjaw: +10% Fire Resistance.',
              'His door takes a third Small Soul Core. Hide behind pillars from his flamethrower. His slam gains new combos as his life drops.',
            ),
          ],
          rewards: ['+10% Fire Resistance (Blackjaw)'],
          tip: 'Two Small Soul Cores open the way, a third opens Blackjaw.',
        },
        {
          zone: "Jiquani's Sanctum",
          level: 38,
          objectives: [
            'Find the two Medium Soul Cores.',
            'Power both generators.',
            o(
              'Kill Zicoatl.',
              'Stand outside a corner of his Pyramid Slam triangle. Watch which fonts light up before the lasers connect, and roll through a laser to get out.',
            ),
            'Loot the Large Soul Core.',
            'Return to the Jungle Ruins.',
          ],
        },
        {
          zone: 'The Matlan Waterways',
          level: 39,
          objectives: [
            'Drain the water-filled sections.',
            'Return to the Ziggurat Encampment and speak to Alva.',
            'Then go to The Drowned City.',
          ],
          side: ["Find Narag's Hut: a rare weapon."],
        },
        {
          zone: 'The Azak Bog',
          level: 40,
          optional: true,
          objectives: [
            o(
              'Kill Ignagduk: +30 Spirit and a level 10 Spirit Gem.',
              'Light the Flameskin Ritual fires first for a short buff. Below 75% she lights the effigies; her corridor blast is V-shaped, so stand behind her.',
            ),
            'Return to The Matlan Waterways.',
          ],
          rewards: ['+30 Spirit (Ignagduk)'],
          tip: 'A good place to farm experience and gear.',
        },
        {
          zone: 'The Drowned City',
          level: 40,
          objectives: ['Go to the Apex of Filth.'],
        },
        {
          zone: 'The Molten Vault',
          level: 41,
          optional: true,
          objectives: [
            o(
              "Kill Mektul: a level 10 Skill Gem and the Forgemaster's Bench.",
              'He resists fire and physical damage. Molten gold floods the room after about 4 minutes.',
            ),
            'Return to The Drowned City.',
          ],
          rewards: ["Forgemaster's Bench (Mektul)"],
          tip: 'Mektul has a 4 minute timer.',
        },
        {
          zone: 'Apex of Filth',
          level: 41,
          objectives: [
            o(
              'Kill the Queen of Filth.',
              'Her mushrooms explode in chains when stepped on: set them off to make room. She calls flatheads you need to clear.',
            ),
            'Loot the Temple Door Idol.',
            'Return to the Ziggurat Encampment and speak to Alva.',
            'Then go to the Temple of Kopec.',
          ],
          side: ['Bring 3 mushrooms to the cauldron: a Life Flask and a Mana Flask.'],
        },
        {
          zone: 'Temple of Kopec',
          level: 42,
          objectives: [
            'Take the corner stairs to the top floor.',
            o(
              'Kill Ketzuli.',
              'The sun burns you in the open, so keep to the shade between packs. Run toward him and roll past his Gamma Ray; his black hole orbs slow you the closer you are.',
            ),
            'Speak to Alva and return to the Ziggurat Encampment.',
            'Then follow Alva into the past, to Utzaal.',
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
            'Go to Aggorat.',
          ],
          side: [
            o('Find the Sacrificial Heart.', 'Stab it at the altar in Aggorat for 2 weapon set passive points.'),
            o('Find the Chaos Statue: an Inscribed Ultimatum.', 'Another key to the Trial of Chaos.'),
            'Find the Peculiar Fortunes: gold.',
          ],
        },
        {
          zone: 'Aggorat',
          level: 44,
          objectives: ['Go to The Black Chambers.'],
          side: [
            'Stab the Sacrificial Heart at the altar: 2 weapon set passive points.',
            'Find the Peculiar Fortunes: gold.',
          ],
          rewards: ['2 weapon set passive points (Sacrificial Heart)'],
        },
        {
          zone: 'The Black Chambers',
          level: 45,
          objectives: [
            o(
              'Fight Doryani.',
              'Keep running from his Fist and roll when it slows near the edge. Move out of the Orbital Strike beam as it charges, and keep away from burning orbs: he blows them up.',
            ),
            'Return to the Ziggurat Encampment and speak to Doryani.',
          ],
        },
      ],
    },
    {
      id: 'act4',
      name: 'Act 4: Ngamakanui',
      levels: '46-54',
      note: 'Sail from Kingsmarch. The islands can be done in any order; this is the recommended one.',
      // The islands' area level depends on the order you sail to them, so most
      // steps here have no `level`.
      steps: [
        {
          zone: 'Kingsmarch',
          level: 53,
          town: true,
          objectives: [
            'Isle of Kin, then the Volcanic Warrens.',
            "Kedge Bay, then Journey's End.",
            'Abandoned Prison, then Solitary Confinement.',
            'Whakapanu Island, then the Singing Caverns.',
            'Shrike Island, then the Eye of Hinekora.',
            'The Halls of the Dead and the Trial of the Ancestors.',
            'Arastas, The Excavation, then Ngakanu.',
            'Speak to Makoru and sail to Oriath Harbour.',
          ],
        },
        {
          zone: 'Isle of Kin',
          objectives: ['Go to the Volcanic Warrens.'],
          side: [
            'Kill the Blind Beast: a Greater Rune.',
            'Kill the rare beast in the Beast Pen: a level 4 Support Gem.',
            "Search the Fossilized Formation: a Lesser Jeweller's Orb.",
            mapPiece("Search the Sailor's Body on the shore", 'Torn', 1),
          ],
        },
        {
          zone: 'Volcanic Warrens',
          objectives: [
            o(
              'Kill Krutog.',
              'He is at the far end of the winding cave: follow the big passages even when they curve back. Avoid his heavy stomps and sulphite attacks.',
            ),
            'Return to the ship and sail to Kedge Bay.',
          ],
          side: ['Kill the 2 Golems in their nest: a Magic Ring and a Rare Ring.'],
        },
        {
          zone: 'Kedge Bay',
          objectives: ["Go to Journey's End."],
          side: ["Find the Abandoned Ship: a Lesser Jeweller's Orb.", mapPiece("Open the Dead Man's Chest", 'Ripped', 2)],
        },
        {
          zone: "Journey's End",
          objectives: [
            o('Kill Captain Hartlin.', 'Keep moving away from his cannon and anchor attacks.'),
            'Loot the Verisium Ingots.',
            'Speak to Dannig in Kingsmarch.',
            'Free Freya.',
            'Kill Omniphobia: a level 13 Skill Gem and 2 weapon set passive points.',
            'Sail to the Abandoned Prison.',
          ],
          rewards: ['2 weapon set passive points (Omniphobia)'],
        },
        {
          zone: 'Abandoned Prison',
          objectives: ['Go to Solitary Confinement.'],
          side: [
            o('Get the Chapel Key and open the Chapel: a flask bonus.', 'Pick 30% more Life or 30% more Mana from flasks.'),
            'Pull the lever in the Armoury: rare items.',
          ],
          rewards: ['30% flask Life or Mana (Chapel)'],
        },
        {
          zone: 'Solitary Confinement',
          objectives: [
            o('Kill the Prisoner.', 'When he turns invulnerable and heals, use a Ballista at the edge of the arena.'),
            'Speak to The Hooded One.',
            'Sail to Whakapanu Island.',
          ],
        },
        {
          zone: 'Whakapanu Island',
          objectives: ['Go to the Singing Caverns.'],
          side: [
            o(
              'Kill the Great White One: a permanent defence bonus.',
              'Pick one: 30% increased Armour, Evasion and Energy Shield, or 15% of Armour against elemental damage, Deflection and faster Energy Shield.',
            ),
            'Kill the rare crab in its cave: a level 4 Support Gem.',
            mapPiece('Search the Petrified Pirate', 'Frayed', 3),
          ],
          rewards: ['Defence bonus (Great White One)'],
        },
        {
          zone: 'Singing Caverns',
          objectives: [
            o('Kill Diamora.', 'She is in the far section. Get clear of big waves and geysers before they land.'),
            'Speak to The Hooded One.',
            'Return to the ship and sail to Shrike Island.',
          ],
          side: ['Find the Beckoning Clam: a rare Pearlescent Amulet.'],
        },
        {
          zone: 'Shrike Island',
          objectives: [
            o('Kill the Scourge.', 'Stay out of its big pecks and sweeps, and clear its summons.'),
            'Free Matiki and return to the ship.',
            'Speak to Matiki and sail to the Eye of Hinekora.',
          ],
          side: [mapPiece('Search the Corpse Nest', 'Ragged', 4)],
        },
        {
          zone: 'Eye of Hinekora',
          objectives: [
            'Speak to Matiki and Navali.',
            "Pass Kaom's, Maata's and Rakiata's tests.",
            'Go to the Halls of the Dead.',
          ],
          side: ['Pay your respects in the Silent Halls: +5% maximum Mana.'],
          rewards: ['+5% maximum Mana (Silent Halls)'],
        },
        {
          zone: 'Halls of the Dead',
          objectives: [
            o('Kill Yama: 2 weapon set passive points.', 'He drops a Book of Specialisation and the Silver Coin.'),
            'Loot the Silver Coin.',
            'Go to the Trial of the Ancestors.',
          ],
          side: ['Pass all three tests: 3 Blank Tattoos.'],
          rewards: ['2 weapon set passive points (Yama)'],
        },
        {
          zone: 'Trial of the Ancestors',
          level: 51,
          objectives: [
            o(
              'Speak to Navali: 2 weapon set passive points.',
              'She gives you the Tattoo of Hinekora: right-click it for the points.',
            ),
            'Return to the ship and sail to Arastas.',
          ],
          rewards: ['2 weapon set passive points (Navali)'],
        },
        {
          zone: 'Arastas',
          level: 52,
          objectives: [
            'Speak to Missionary Lorandis.',
            o('Kill Torvian.', 'Casters on the platforms make him stronger. Move away when he throws a boulder.'),
            'Go to The Excavation.',
          ],
          side: ['Ring the Morning Bell in the square: 3 Regal Orbs.', 'Ring the Evening Bell on the cliff: 3 Exalted Orbs.'],
        },
        {
          zone: 'The Excavation',
          level: 52,
          objectives: [
            o(
              'Kill Benedictus.',
              'Move through the safe gaps in his Earthen Maze and stay out of his big elemental attacks.',
            ),
            'Follow Tavakai and Makoru.',
            'Speak to The Hooded One and return to Kingsmarch.',
          ],
        },
        {
          zone: 'Ngakanu',
          level: 53,
          objectives: ['Go to the Heart of the Tribe.'],
        },
        {
          zone: 'Heart of the Tribe',
          level: 53,
          objectives: [
            o('Defeat Tavakai.', 'Keep moving through his wide melee and jade attacks, and hit him in the openings.'),
            'Wait for Tavakai and Makoru to recover.',
            'Return to Kingsmarch, speak to Makoru and sail to Oriath Harbour.',
          ],
          side: ['Find the Meeting House: rare items.'],
        },
        {
          zone: "Plunder's Point",
          level: 53,
          optional: true,
          objectives: [
            o(
              'Bring Makoru the four map pieces and sail here.',
              'Torn (Isle of Kin), Ripped (Kedge Bay), Frayed (Whakapanu Island) and Ragged (Shrike Island).',
            ),
            'The Expedition introduction.',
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
            'Free the Stranded Man and speak to Cedrus.',
            o("Kill Odyg, at the water's edge.", 'Get him before he can report you.'),
            'Enter The Hideaway.',
          ],
          side: ["Find the Seafarer's Key and open the trunk: 3 rare jewels."],
        },
        {
          zone: 'The Hideaway',
          level: 60,
          town: true,
          objectives: [
            'Go to the Slums of Theopolis.',
            'After The Cisterns: take the Mysterious Vial from Elwynian and drink it (5% increased maximum Life).',
            'After The Grand Arena: hand in Veronica for a Book of Specialisation, then take the waypoint to Gardens of Cecilia.',
            'After Blighted Crypt: speak to Elwynian (a level 14 Skill Gem), then take the waypoint to the Estate of the High Templar.',
          ],
          rewards: ['5% increased maximum Life (Mysterious Vial)', '2 weapon set passive points (Dear Veronica)'],
        },
        {
          zone: 'Slums of Theopolis',
          level: 54,
          objectives: ['Enter The Cisterns, near the Orphanage.'],
          side: ["Kill Ursea in the Orphanage: a Greater Jeweller's Orb."],
        },
        {
          zone: 'The Cisterns',
          level: 55,
          objectives: [
            o(
              'Destroy the Roach Nests on the Waterwheel: 5% increased maximum Life.',
              'Elwynian gives you the Mysterious Vial for it in The Hideaway. Drink it.',
            ),
            'Kill the Vermin Lord, near the exit.',
            'Go to Plaza of Patrons.',
          ],
          rewards: ['5% increased maximum Life (Mysterious Vial)'],
        },
        {
          zone: 'Plaza of Patrons',
          level: 55,
          objectives: [
            o(
              'Activate the waypoint and go to The Hideaway.',
              'Take the Mysterious Vial from Elwynian there and drink it for 5% increased maximum Life, then take the waypoint back.',
            ),
            'Follow the statues to The Grand Arena.',
            'Go to the Eternal Pantheon.',
          ],
        },
        {
          zone: 'The Grand Arena',
          level: 56,
          objectives: [
            'Activate the waypoint, then go back to Plaza of Patrons.',
            'After The Hallowed Tombs: kill Thrax and pick up Veronica.',
            o(
              'Bring Veronica to The Hideaway: a Book of Specialisation, 2 weapon set passive points.',
              'Guides disagree on who hands the book over (Cedrus or Elwynian), and a few players got none: check your bags. Then take the waypoint to Gardens of Cecilia.',
            ),
          ],
          rewards: ['2 weapon set passive points (Dear Veronica)'],
        },
        {
          zone: 'Eternal Pantheon',
          level: 56,
          objectives: ['Free Innocence at the Temple Gate, at the edge of the map.', 'Go to The Hallowed Tombs.'],
          side: ['Solve the Ring of Statues: jewellery.'],
        },
        {
          zone: 'The Hallowed Tombs',
          level: 56,
          objectives: [
            'Activate the waypoints in Blighted Crypt and Gardens of Cecilia, in either order.',
            'Take the second one to The Grand Arena.',
          ],
        },
        {
          zone: 'Blighted Crypt',
          level: 58,
          objectives: [
            o(
              'Activate the waypoint.',
              'If it is the first of the two, go back to The Hallowed Tombs. If it is the second, take it to The Grand Arena.',
            ),
            'After the Estate of the High Templar: kill the Blight Swarms at the Plagued Core.',
            'Use the Gemcrust Skull: +40 Spirit.',
            o(
              'Return to The Hideaway and speak to Elwynian: a level 14 Skill Gem.',
              'Then take the waypoint to the Estate of the High Templar.',
            ),
          ],
          rewards: ['+40 Spirit (Gemcrust Skull)'],
        },
        {
          zone: 'Gardens of Cecilia',
          level: 57,
          objectives: [
            o(
              'Activate the waypoint.',
              'If it is the first of the two, go back to The Hallowed Tombs. If it is the second, take it to The Grand Arena.',
            ),
            'After The Grand Arena: follow the edge of the gardens to the Fallen Estates.',
          ],
          side: ['Search the chessboard: a Greater Rune.', 'Kill Anatolia: a Rare Ring.'],
        },
        {
          zone: 'Fallen Estates',
          level: 57,
          objectives: [
            'Speak to Cedrus at the gate.',
            'Skip the Den of Pleasure for now.',
            'Go to the Estate of the High Templar.',
          ],
        },
        {
          zone: 'Estate of the High Templar',
          level: 58,
          objectives: [
            'Activate the waypoint and take it to Blighted Crypt.',
            'After Blighted Crypt: find the busts on both floors.',
            'Place the busts in the Dining Hall.',
            'Kill Siro and enter The Undercroft.',
          ],
          side: [
            "Use the Gemling Apparatus: a Gemcutter's Prism.",
            'Loot the Exhibit of Wealth: Regal, Exalted and Alchemy Orbs.',
          ],
        },
        {
          zone: 'The Undercroft',
          level: 58,
          objectives: ['Open the panel and enter the Den of Pleasure.', 'After the Den of Pleasure: go to the Cradle of the Nine.'],
          side: ['Loot the Makeshift Prison: a Spirit Gem.'],
        },
        {
          zone: 'Den of Pleasure',
          level: 59,
          objectives: [
            o(
              'Kill Armando, at the edge of the map: 2 weapon set passive points.',
              "He drops a Book of Specialisation: right-click it. He also gives 5 Rogue's Markers.",
            ),
            'Return to The Undercroft.',
          ],
          rewards: ['2 weapon set passive points (Armando)'],
        },
        {
          zone: 'Cradle of the Nine',
          level: 59,
          objectives: [
            'Follow the voice to the Ceremony.',
            'Kill Paulius in the arena.',
            'Open the sarcophagus and speak to Innocence.',
            'Go to The Procession Hall.',
          ],
        },
        {
          zone: 'The Procession Hall',
          level: 59,
          objectives: ['Kill Nero.', 'Go to the Noble Terraces.'],
        },
        {
          zone: 'Noble Terraces',
          level: 60,
          objectives: ['Kill Magnus and pull the lever.', 'Go to the Square of the Saviour.'],
        },
        {
          zone: 'Square of the Saviour',
          level: 60,
          objectives: [
            o(
              'Kill Lumerius.',
              "Two phases. The first is mostly physical melee: dodge his inward and downward slams, they can't be blocked.\nThe second adds lightning beams and a flamethrower.",
            ),
            'Enter All That Remains.',
          ],
          tip: 'Cap your Lightning and Fire resistances first.',
        },
      ],
    },
    {
      id: 'act6',
      name: 'Act 6: The Beast',
      levels: '61-64',
      note: "The three Dreams can be done in any order. Oriana's Dream opens after them.",
      steps: [
        {
          zone: 'All That Remains',
          level: 64,
          town: true,
          objectives: ["Collect Lumerius's loot.", 'Go to the Corrupted Expanse.'],
        },
        {
          zone: 'Corrupted Expanse',
          level: 61,
          objectives: [
            "Clear Asala's Dream.",
            "Clear Doryani's Dream.",
            "Clear Tavakai's Dream.",
            "Speak to The Hooded One and enter Oriana's Dream.",
          ],
        },
        // The Dreams' area level is 61 to 63, by the order you clear them.
        {
          zone: "Asala's Dream",
          level: 62,
          objectives: [
            o(
              'Rescue Sekhema Asala.',
              "She fights with bow and spear and raises ice walls. The walls bursting are her biggest physical hits, and her arrow-rain slam can't be blocked: get off the walls before they burst.",
            ),
            'Return to the Corrupted Expanse.',
          ],
          side: ['Check the vendor: a unique item.'],
        },
        {
          zone: "Doryani's Dream",
          level: 62,
          objectives: [
            o(
              'Rescue Doryani.',
              "Mostly lightning, so cap Lightning Resistance first. Watch the spinning laser, the big beam, thrown crystals that explode, and a chest blast you can't block. His twin flamethrowers and clap slam add fire.",
            ),
            'Return to the Corrupted Expanse.',
          ],
        },
        {
          zone: "Tavakai's Dream",
          level: 62,
          objectives: [
            o(
              'Rescue Tavakai.',
              'All melee: jade stomps, triple slams, leaps with an earthquake after, and spinning slams that send out waves. Stay out of the slam circles and hit him after each combo.',
            ),
            'Return to the Corrupted Expanse.',
          ],
        },
        {
          zone: "Oriana's Dream",
          level: 63,
          objectives: [
            o(
              'Kill Oriana, at the end: 2 weapon set passive points.',
              "Sword barrages from both sides, spinning blades you can't parry, sword fans from portals, and portal dashes. Keep moving sideways and save your dodge roll for her slams.\nShe drops a Book of Specialisation; it can take a few seconds to appear.",
            ),
            'Go to the Domain of the Beast.',
          ],
          rewards: ['2 weapon set passive points (Oriana)'],
        },
        {
          zone: 'Domain of the Beast',
          level: 64,
          objectives: ['Go to the Nexus of Nightmare.'],
          side: ['Clear the two encounters: Essences.'],
        },
        {
          zone: 'Nexus of Nightmare',
          level: 64,
          objectives: [
            o(
              'Kill the Beast and collect its loot.',
              "Phase 1: leave the beam's line early, and don't stand at the heart when it pulses.\nPhase 2: roll away from the Walling Slam, its heaviest hit, and step off the bone markers before they burst.\nPhase 3: dodge roll the Orbital Pounce. Exploding flesh walls leave burning ground.",
            ),
            'Speak to Doryani and go to The Ziggurat Refuge.',
            o(
              'Speak to Doryani again there: the last Book of Specialisation, 2 weapon set passive points.',
              "Most guides say Doryani hands it over in The Ziggurat Refuge; one says to check The Beast's loot chest too.",
            ),
          ],
          side: ['Loot sections 2 and 3 before the fight: 2 Strongboxes.'],
          rewards: ['2 weapon set passive points (Doryani, after the Beast)'],
          tip: 'Next is the Atlas: The Ziggurat Refuge is the endgame town.',
        },
      ],
    },
  ],
};
