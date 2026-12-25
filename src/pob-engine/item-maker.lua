-- PoE2 Price Checker: what the item maker on the Path of Building page needs
-- from Path of Building: every base, modifier, rune, catalyst, anointment and
-- unique it knows, and an item's text read back the way PoB reads it.
--
-- Loaded by bridge.lua, which passes its handlers table and its shared helpers.
-- Plain Lua 5.1 only, like bridge.lua.

return function(handlers, helpers)

local understood = helpers.understood
local t_insert, t_concat, t_sort = table.insert, table.concat, table.sort

-- An empty Lua table would turn into [] in JSON; this one stays an object.
local function object(t)
	return setmetatable(t or { }, { __jsontype = "object" })
end

local function array(t)
	return setmetatable(t or { }, { __jsontype = "array" })
end

--- The spawn keys of a mod in PoB's order ("!key" = the base can't roll it): the first one a base has decides.
local function spawnKeys(mod)
	local keys = array()
	for i, key in ipairs(mod.weightKey or { }) do
		local on = (mod.weightVal and mod.weightVal[i] or 0) > 0
		t_insert(keys, on and key or "!" .. key)
	end
	-- A mod nothing can roll any more needs no keys at all.
	for _, key in ipairs(keys) do
		if key:sub(1, 1) ~= "!" then return keys end
	end
	return array()
end

local function linesOf(mod)
	return array({ unpack(mod) })
end

local function modEntry(id, mod, extra)
	local entry = {
		id = id, type = mod.type, affix = mod.affix ~= "" and mod.affix or nil, lines = linesOf(mod), group = mod.group,
		level = mod.level or 1, keys = spawnKeys(mod), tags = array({ unpack(mod.modTags or { }) }),
	}
	if mod.statOrder then entry.order = mod.statOrder[1] end
	-- Tags the mod gives the item once it's on it (a fire spell mod keeps cold ones off a wand).
	if mod.tags and #mod.tags > 0 then entry.adds = array({ unpack(mod.tags) }) end
	for k, v in pairs(extra or { }) do entry[k] = v end
	return entry
end

local LORD = { ulaman_mod = "Ulaman", amanamu_mod = "Amanamu", kurgal_mod = "Kurgal", unveiled_mod = "" }

--- Which of PoB's mod lists a base rolls from (its affix pool): "Item", "Flask", "Charm"...
local function poolOf(base)
	if base.subType and data.itemMods[base.type .. base.subType] then return base.type .. base.subType end
	return data.itemMods[base.type] and base.type or "Item"
end

--- The slot names a base's runes are looked up under: its broad kind ("armour") and its own ("body armour").
local function augmentTypes(base)
	local item = { base = base }
	local broad, own = common.classes.Item.GetSocketedAugmentTypes(item)
	local types = array()
	if broad then t_insert(types, broad) end
	if own and own ~= broad then t_insert(types, own) end
	return types
end

local function baseEntry(id, base)
	local tags = array()
	for tag, on in pairs(base.tags or { }) do
		if on then t_insert(tags, tag) end
	end
	t_sort(tags)
	local implicits = array()
	for i, line in ipairs(base.implicitLines or { }) do
		t_insert(implicits, { text = line, tags = array({ unpack((base.implicitModTypes or { })[i] or { }) }) })
	end
	local req = base.req or { }
	local entry = {
		name = base.name, id = id, type = base.type, subType = base.subType, tags = tags, pool = poolOf(base), hidden = base.hidden and true or nil,
		req = { level = req.level or 0, str = req.str or 0, dex = req.dex or 0, int = req.int or 0 },
		implicits = implicits, quality = base.quality, sockets = base.socketLimit or 0, spirit = base.spirit, charms = base.charmLimit,
		augments = (base.socketLimit or 0) > 0 and augmentTypes(base) or nil,
	}
	-- Two bases that share a name need PoB's own id in the item's text.
	if #(data.itemBasesByName[base.name] or { }) > 1 then entry.shared = true end
	if base.weapon then
		local w = base.weapon
		entry.weapon = { min = w.PhysicalMin, max = w.PhysicalMax, crit = w.CritChanceBase, speed = w.AttackRateBase }
	end
	if base.armour then
		local a = base.armour
		entry.armour = { armour = a.Armour, evasion = a.Evasion, energyShield = a.EnergyShield, ward = a.Ward, block = a.BlockChance }
	end
	if base.flask then entry.flask = { life = base.flask.life, mana = base.flask.mana } end
	if base.charm and base.charm.buff then entry.buff = array({ unpack(base.charm.buff) }) end
	return entry
end

local CATALYSTS = {
	{ "Flesh", "Life", { "life" } }, { "Neural", "Mana", { "mana" } },
	{ "Carapace", "Defence", { "defences", "armour", "evasion", "energy_shield" } }, { "Uul-Netol's", "Physical", { "physical" } },
	{ "Xoph's", "Fire", { "fire" } }, { "Tul's", "Cold", { "cold" } }, { "Esh's", "Lightning", { "lightning" } },
	{ "Chayula's", "Chaos", { "chaos" } }, { "Reaver", "Attack", { "attack" } }, { "Sibilant", "Caster", { "caster" } },
	{ "Skittering", "Speed", { "speed" } }, { "Adaptive", "Attribute", { "attribute" } }, { "Necrotic", "Minion", { "minion" } },
}

--- The passive tree's nodes: the open build's, else the newest tree's.
local function treeNodes()
	local build = helpers.build()
	local tree = build and build.spec and build.spec.tree or main.tree and main.tree[latestTreeVersion]
	return tree and tree.nodes or { }
end

--- Everything the item maker offers, straight from the Path of Building the app runs (so it follows its updates).
--- Jewels are left out: the jewel maker has those. Asking PoB's parser about every line would take seconds, so the
--- maker asks for the lines it shows (itemKnown).
function handlers.itemData()
	local bases, mods, runes, catalysts, essences, uniques, anoints = array(), array(), array(), array(), array(), array(), array()

	local jewelBases = { }
	for id, base in pairs(data.itemBases) do
		if base.type == "Jewel" then
			jewelBases[base.name or id] = true
		elseif base.name then
			t_insert(bases, baseEntry(id, base))
		end
	end
	t_sort(bases, function(a, b)
		if a.name ~= b.name then return a.name < b.name end
		return a.id < b.id
	end)

	-- The pools bases roll from; mods nothing rolls any more come along, so an old item still reads.
	local pools = { }
	for _, b in ipairs(bases) do pools[b.pool] = true end
	for pool in pairs(pools) do
		for id, mod in pairs(data.itemMods[pool]) do
			if mod.type == "Prefix" or mod.type == "Suffix" then t_insert(mods, modEntry(id, mod, { pool = pool })) end
		end
	end
	for id, mod in pairs(data.itemMods.Desecrated or { }) do
		local lord
		-- Every one of them is an "unveiled_mod"; most name their lord as well.
		for _, tag in ipairs(mod.modTags or { }) do
			if LORD[tag] and (not lord or lord == "") then lord = LORD[tag] end
		end
		if lord and (mod.type == "Prefix" or mod.type == "Suffix") then
			t_insert(mods, modEntry(id, mod, { source = "desecrated", lord = lord ~= "" and lord or nil }))
		end
	end
	for id, mod in pairs(data.itemMods.Bloodmarked or { }) do
		t_insert(mods, modEntry(id, mod, { source = "bloodmarked", type = mod.type or "Suffix" }))
	end
	for id, mod in pairs(data.itemMods.Corruption or { }) do
		if mod.type == "Corrupted" or mod.type == "SpecialCorrupted" then
			t_insert(mods, modEntry(id, mod, { source = mod.type == "Corrupted" and "corrupted" or "glimpse" }))
		end
	end
	t_sort(mods, function(a, b) return a.id < b.id end)

	for name, slots in pairs(data.itemMods.Runes or { }) do
		local entry = { name = name, slots = object() }
		for slot, mod in pairs(slots) do
			entry.type = entry.type or mod.type
			entry.limit = entry.limit or mod.limit
			entry.level = math.max(entry.level or 0, tonumber(mod.levelReq) or 0)
			entry.unique = entry.unique or mod.canSocketInUniqueItems or false
			entry.jewellery = entry.jewellery or mod.canSocketInJewellery or false
			entry.bound = entry.bound or mod.isSocketBound or nil
			entry.order = math.min(entry.order or 1e9, mod.statOrder and mod.statOrder[1] or 1e9)
			entry.slots[slot] = { lines = linesOf(mod), bonded = mod.bonded and linesOf(mod.bonded) or nil }
		end
		if entry.type then t_insert(runes, entry) end
	end
	t_sort(runes, function(a, b) return a.name < b.name end)

	for i, c in ipairs(CATALYSTS) do catalysts[i] = { name = c[1], label = c[2], tags = c[3] } end

	-- What an essence puts on each kind of item ("Ring", "Body Armour"...).
	for _, essence in pairs(data.essences or { }) do
		local puts = object()
		for itemType, id in pairs(essence.mods or { }) do puts[itemType] = id end
		t_insert(essences, { name = essence.name, level = essence.tierLevel, mods = puts })
	end
	t_sort(essences, function(a, b) return a.name < b.name end)

	-- Notables the tree has an anointing recipe for.
	local seen = { }
	for _, node in pairs(treeNodes()) do
		if node.recipe and node.type == "Notable" and node.dn and not seen[node.dn] and not node.ascendancyName then
			seen[node.dn] = true
			t_insert(anoints, { name = node.dn, lines = array({ unpack(node.sd or { }) }) })
		end
	end
	t_sort(anoints, function(a, b) return a.name < b.name end)

	local flavours = { }
	for _, entry in pairs(data.flavourText or { }) do
		if type(entry) == "table" and entry.name and type(entry.text) == "table" and not flavours[entry.name] then
			flavours[entry.name] = t_concat(entry.text, "\n")
		end
	end
	for kind, list in pairs(data.uniques) do
		if type(list) == "table" and kind ~= "jewel" then
			for _, raw in ipairs(list) do
				local isJewel = false
				if kind == "generated" or kind == "race" then
					for line in raw:gmatch("[^\n]+") do
						if jewelBases[(line:gsub("{[^}]*}", ""):gsub("^%s+", ""):gsub("%s+$", ""))] then isJewel = true end
					end
				end
				if not isJewel then
					local name = raw:match("^%s*([^\n]-)%s*\n")
					t_insert(uniques, { raw = raw, kind = kind, flavour = name and flavours[name] or nil })
				end
			end
		end
	end
	t_sort(uniques, function(a, b) return a.raw < b.raw end)

	return {
		bases = bases, mods = mods, runes = runes, catalysts = catalysts, essences = essences, anoints = anoints, uniques = uniques,
		influences = object(data.runeInfluences and copyTable(data.runeInfluences) or { }),
	}
end

--- {lines} -> for each, whether PoB understands it (a line it doesn't changes none of its numbers).
function handlers.itemKnown(args)
	local known = array()
	for i, line in ipairs(args.lines or { }) do
		local ok = true
		for part in tostring(line):gmatch("[^\n]+") do ok = ok and understood(part) end
		known[i] = ok
	end
	return { known = known }
end

local function num(v)
	v = tonumber(v)
	return v and v ~= 0 and v or nil
end

--- An item as PoB reads it: {text} -> its full text (runes worked into their lines, defences and weapon numbers filled
--- in, ready to paste into PoB), its numbers, its requirements, how many modifiers fit, and each line with whether PoB
--- understands it.
function handlers.itemCheck(args)
	local text = type(args.text) == "string" and args.text or ""
	local item = new("Item"):Item(text)
	if not item.base then error("Path of Building doesn't know this item's base.", 0) end
	if (item.itemSocketCount or 0) > 0 then item:UpdateRunes() end
	item:BuildAndParseRaw()

	local lines = array()
	local function add(list, place)
		for _, modLine in ipairs(list or { }) do
			if modLine.line and modLine.line ~= "" and item:CheckModLineVariant(modLine) then
				local shown = modLine.line
				if modLine.range then shown = itemLib.applyRange(shown, modLine.range) end
				if place == "rune" and modLine.displayValueScalar then shown = itemLib.applyRange(shown, 1, modLine.displayValueScalar) end
				local ok = not modLine.extra
				if modLine.bonded then ok = understood((shown:gsub("^Bonded: ", ""))) end
				-- A catalyst's quality (or a line that boosts others) raises what it gives; the item in game shows the raised number.
				local raised
				if place ~= "rune" and modLine.valueScalar and modLine.valueScalar ~= 1 then
					raised = itemLib.applyRange(modLine.line, modLine.range or 1, modLine.valueScalar, modLine.corruptedRange)
				end
				t_insert(lines, {
					text = shown, place = place, ok = ok and true or false, raised = raised ~= shown and raised or nil,
					bonded = modLine.bonded or nil, crafted = modLine.crafted or nil, fractured = modLine.fractured or nil,
					desecrated = modLine.desecrated or nil, disabled = modLine.disabled or nil,
				})
			end
		end
	end
	add(item.runeModLines, "rune")
	add(item.enchantModLines, "enchant")
	add(item.implicitModLines, "implicit")
	add(item.explicitModLines, "explicit")

	local req = item.requirements or { }
	local out = {
		text = item:BuildRaw(), name = item.title or item.name, base = item.baseName, baseId = item.base.id, type = item.type, rarity = item.rarity,
		req = { level = num(req.level) or 0, str = num(req.strMod) or 0, dex = num(req.dexMod) or 0, int = num(req.intMod) or 0 },
		quality = num(item.quality), spirit = num(item.spiritValue), charms = num(item.charmLimit), sockets = item.itemSocketCount or 0,
		prefixes = item.prefixes and item.prefixes.limit or (item.affixLimit or 0) / 2,
		suffixes = item.suffixes and item.suffixes.limit or (item.affixLimit or 0) / 2,
		lines = lines,
	}
	local catalyst = item.catalyst and CATALYSTS[item.catalyst]
	if catalyst and num(item.catalystQuality) then out.catalyst = { label = catalyst[2], quality = num(item.catalystQuality) } end
	local a = item.armourData
	if a then
		out.armour = { armour = num(a.Armour), evasion = num(a.Evasion), energyShield = num(a.EnergyShield), ward = num(a.Ward), block = num(a.BlockChance) }
	end
	local w = item.weaponData and item.weaponData[1]
	if item.base.weapon and w then
		local damage = array()
		for _, kind in ipairs({ "Physical", "Fire", "Cold", "Lightning", "Chaos" }) do
			local lo, hi = num(w[kind .. "Min"]), num(w[kind .. "Max"])
			if hi then t_insert(damage, { type = kind, min = lo or 0, max = hi }) end
		end
		out.weapon = { damage = damage, crit = num(w.CritChance), speed = num(w.AttackRate), dps = num(w.TotalDPS), physicalDps = num(w.PhysicalDPS), elementalDps = num(w.ElementalDPS) }
	end
	local f = item.flaskData
	if f and item.base.flask then
		out.flask = { life = num(f.lifeTotal), mana = num(f.manaTotal), duration = num(f.duration), charges = num(f.chargesMax), used = num(f.chargesUsed) }
	end
	-- Which runes PoB lets into this item's sockets (some uniques take only soul cores, or other kinds' cores).
	local build = helpers.build()
	if out.sockets > 0 and build and build.itemsTab then
		local names = array()
		local ok, valid = pcall(function() return build.itemsTab:GetValidRunesForItem(item) end)
		for _, rune in ipairs(ok and valid or { }) do
			if rune.name and rune.name ~= "None" then t_insert(names, rune.name) end
		end
		if ok then out.runes = names end
	end
	return out
end

end
