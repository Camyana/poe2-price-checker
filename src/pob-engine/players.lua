-- PoE2 Buddy: the "Players like you" tab's numbers. What players on
-- poe.ninja run is only a list of things to try: each one is put on the loaded
-- build here and Path of Building works out what it does to the build's own
-- skill, on bosses and in maps.
--
--   playersPlan   the skill parts numbers can be measured on, and what of the usage list can be tried
--   playersTry    one unique, support gem or anointment, tried where it does best
--   playersSlot   what a gear slot gives now, and the best modifiers that can roll on it
--
-- Loaded by bridge.lua, which passes its handlers table and its shared helpers.
-- Plain Lua 5.1 only, like bridge.lua. Every call leaves the build as it was loaded.

return function(handlers, api)

local function build() return api.build() end
local t_insert, t_sort = table.insert, table.sort

local function object(t)
	return setmetatable(t or { }, { __jsontype = "object" })
end

local function array(t)
	return setmetatable(t or { }, { __jsontype = "array" })
end

---------------------------------------------------------------------------
-- The two fights numbers are worked out for
---------------------------------------------------------------------------

-- "Pinnacle" is PoB's name for the bosses at the end of the Atlas. A map's monsters are level 81 at most.
local SCENES = {
	boss = { enemyIsBoss = "Pinnacle" },
	map = { enemyIsBoss = "None", enemyLevel = 81 },
}
local SCENE_ORDER = { "boss", "map" }

--- Numbers of the build as loaded, by skill, fight and assumption; gone with the next build.
local kept = { }
local load = handlers.load
function handlers.load(args)
	kept = { }
	return load(args)
end

--- Runs fn with settings of PoB's Configuration tab changed; they're put back after.
local function withConfig(changes, fn)
	local tab = build().configTab
	local set = tab.configSets and tab.configSets[tab.activeConfigSetId]
	local input = set and set.input or tab.input
	local old = { }
	for var, value in pairs(changes) do
		old[#old + 1] = { var = var, value = input[var] }
		input[var] = value
	end
	local function rebuilt()
		if wipeGlobalCache then wipeGlobalCache() end
		tab:BuildModList()
	end
	rebuilt()
	local ok, res = pcall(fn)
	for _, o in ipairs(old) do input[o.var] = o.value end
	rebuilt()
	if not ok then error(res, 0) end
	return res
end

local function sceneConfig(scene, extra)
	local out = { }
	for k, v in pairs(SCENES[scene]) do out[k] = v end
	-- A character still in the campaign fights monsters of its own level.
	if out.enemyLevel and (build().characterLevel or 1) < 65 then out.enemyLevel = nil end
	for k, v in pairs(extra or { }) do out[k] = v end
	return out
end

---------------------------------------------------------------------------
-- One skill, worked out
---------------------------------------------------------------------------

--- The combined DPS of the skill (its minions' when they do the damage), as the Skills tab ranks gems.
local function dpsOf(out)
	local own = tonumber(out.CombinedDPS) or tonumber(out.TotalDPS) or 0
	local minion = out.Minion and (tonumber(out.Minion.CombinedDPS) or tonumber(out.Minion.TotalDPS)) or 0
	return math.max(own, minion)
end

--- target: { group, skill, statSet, weaponSet }. Returns DPS, effective life and the calculation itself.
local function measure(target, override)
	local _, restore = api.useSkill(target)
	local o = { mainSocketGroup = target.group, weaponSet = target.weaponSet }
	for k, v in pairs(override or { }) do o[k] = v end
	local ok, out, _, env = pcall(api.run, o)
	restore()
	if not ok then error(out, 0) end
	return { dps = dpsOf(out), ehp = tonumber(out.TotalEHP) or 0, reserved = tonumber(env.player.output.LifeReservedPercent) or 0, env = env }
end

--- What a fight assumes on top: a build that builds Rage is measured at full Rage unless it says how much itself.
local function assumed(target)
	local key = "assumed"
	if not kept[key] then
		local out = { }
		local tab = build().configTab
		local set = tab.configSets and tab.configSets[tab.activeConfigSetId]
		local input = set and set.input or tab.input
		local env = measure(target).env
		if input.multiplierRage == nil and env.player.modDB:Flag(nil, "Condition:CanGainRage") then out.multiplierRage = 100 end
		kept[key] = out
	end
	return kept[key]
end

local function inScene(target, scene, extra, fn)
	local more = { }
	for k, v in pairs(assumed(target)) do more[k] = v end
	for k, v in pairs(extra or { }) do more[k] = v end
	return withConfig(sceneConfig(scene, more), fn)
end

local function targetKey(t)
	return string.format("%d:%d:%s:%s", t.group, t.skill or 1, tostring(t.statSet or ""), tostring(t.weaponSet or ""))
end

---------------------------------------------------------------------------
-- What a number depends on ("while you're on Low Life")
---------------------------------------------------------------------------

--- PoB's Configuration checkboxes by the condition they answer: { you = { LowLife = option }, enemy = { ... } }.
local options
local function conditionOptions()
	if options then return options end
	options = { you = { }, enemy = { } }
	local ok, list = pcall(LoadModule, "Modules/ConfigOptions")
	for _, o in ipairs(ok and type(list) == "table" and list or { }) do
		if o.type == "check" and o.var and o.label then
			local function add(where, cond)
				for _, name in ipairs(type(cond) == "table" and cond or { cond }) do
					if not options[where][name] then options[where][name] = o end
				end
			end
			if o.ifCond then add("you", o.ifCond) end
			if o.ifEnemyCond then add("enemy", o.ifEnemyCond) end
		end
	end
	return options
end

--- How many modifiers wait for a condition that isn't met, by condition: { ["you:LowLife"] = 2 }.
local function waiting(env)
	local out = { }
	local db, enemy = env.player.modDB, env.enemyDB
	local function add(where, var)
		if not var then return end
		local holder = where == "you" and db or enemy
		if not holder.conditions[var] and not holder:GetCondition(var) then
			local key = where .. ":" .. var
			out[key] = (out[key] or 0) + 1
		end
	end
	local function scan(mod, own)
		for _, tag in ipairs(mod) do
			if not tag.neg and (tag.type == "Condition" or (tag.type == "ActorCondition" and tag.var)) then
				local where = own
				if tag.type == "ActorCondition" then
					if tag.actor == "enemy" then where = "enemy" elseif own == "enemy" and tag.actor == "player" then where = "you" elseif own == "you" then where = nil end
				end
				if where and tag.varList then
					for _, var in ipairs(tag.varList) do add(where, var) end
				elseif where then
					add(where, tag.var)
				end
			end
		end
	end
	for _, list in pairs(db.mods) do
		for _, mod in ipairs(list) do scan(mod, "you") end
	end
	-- The skill's own modifiers; what its supports add is in the base list.
	local skill = env.player.mainSkill or { }
	for _, list in ipairs({ skill.skillModList or { }, skill.baseSkillModList or { } }) do
		for _, mod in ipairs(list) do scan(mod, "you") end
	end
	for _, list in pairs(enemy.mods) do
		for _, mod in ipairs(list) do scan(mod, "enemy") end
	end
	return out
end

---------------------------------------------------------------------------
-- The build as it is
---------------------------------------------------------------------------

--- The build's own DPS and effective life in a fight; `cond` is a Configuration checkbox taken as ticked.
local function baseline(target, scene, cond)
	local key = "base|" .. targetKey(target) .. "|" .. scene .. "|" .. (cond or "")
	if not kept[key] then
		kept[key] = inScene(target, scene, cond and { [cond] = true }, function()
			local m = measure(target)
			local out = { dps = m.dps, ehp = m.ehp, reserved = m.reserved }
			if not cond then out.waiting = waiting(m.env) end
			return out
		end)
	end
	return kept[key]
end

local function change(after, before)
	if not before or before <= 0 then return 0 end
	return (after / before - 1) * 100
end

---------------------------------------------------------------------------
-- Trying something
---------------------------------------------------------------------------

--- places: { { label, override = {...} or put = function returning an undo } }. Each is tried in both fights; the one
--- with the best sum of the two wins. Then, if the thing's modifiers wait for something, it's tried with that met.
local function tryPlaces(target, places)
	local tried = { }
	for _, scene in ipairs(SCENE_ORDER) do
		local base = baseline(target, scene)
		inScene(target, scene, nil, function()
			for i, place in ipairs(places) do
				local undo = place.put and place.put()
				local ok, m = pcall(measure, target, place.override)
				if undo then undo() end
				local t = tried[i] or { place = place }
				tried[i] = t
				if ok then
					t[scene] = { dps = change(m.dps, base.dps), ehp = change(m.ehp, base.ehp), reserves = m.reserved - base.reserved }
					if scene == "boss" then
						t.waits = { }
						for key, n in pairs(waiting(m.env)) do
							if n > (base.waiting[key] or 0) then t.waits[key] = true end
						end
					end
				else
					t.error = tostring(m)
				end
			end
			return true
		end)
	end
	local best
	for _, t in ipairs(tried) do
		if t.boss and t.map then
			t.sum = t.boss.dps + t.map.dps
			-- Nothing between two places: the one that costs less life.
			if not best or t.sum > best.sum + 0.05 or (math.abs(t.sum - best.sum) <= 0.05 and t.map.ehp > best.map.ehp) then best = t end
		end
	end
	if not best then
		local first = tried[1]
		error(first and first.error or "There's no place for it in this build.", 0)
	end
	local conditions, known = array(), conditionOptions()
	--- The thing in its best place, with a Configuration checkbox ticked.
	local function with(scene, var)
		return pcall(inScene, target, scene, { [var] = true }, function()
			local undo = best.place.put and best.place.put()
			local okRun, res = pcall(measure, target, best.place.override)
			if undo then undo() end
			if not okRun then error(res, 0) end
			return res
		end)
	end
	-- Something that reserves life (Atziri's Communion) is worn to get to Low Life: what the build does there, against
	-- how it is now.
	local lowLife
	if best.map.reserves > 1 and known.you.LowLife then
		lowLife = { }
		for _, scene in ipairs(SCENE_ORDER) do
			local ok, m = with(scene, known.you.LowLife.var)
			lowLife[scene] = ok and change(m.dps, baseline(target, scene).dps) or 0
		end
	end
	local names = { }
	for key in pairs(best.waits or { }) do names[#names + 1] = key end
	t_sort(names)
	local asked = { }
	for _, key in ipairs(names) do
		local where, cond = key:match("^(%a+):(.+)$")
		local option = known[where] and known[where][cond]
		if option and not asked[option.var] and #names <= 12 then
			asked[option.var] = true
			local entry = { condition = cond, enemy = where == "enemy" or nil, label = option.label }
			for _, scene in ipairs(SCENE_ORDER) do
				local okBase, base = pcall(baseline, target, scene, option.var)
				local ok, m = with(scene, option.var)
				if ok and okBase then entry[scene] = change(m.dps, base.dps) end
			end
			-- Worth a word only when it changes the answer.
			if entry.boss and entry.map and math.max(entry.boss - best.boss.dps, entry.map - best.map.dps) >= 3 then conditions[#conditions + 1] = entry end
		end
	end
	t_sort(conditions, function(a, b) return a.boss + a.map > b.boss + b.map end)
	while #conditions > 2 do table.remove(conditions) end
	return {
		boss = best.boss.dps, map = best.map.dps, ehp = best.map.ehp, ehpBoss = best.boss.ehp,
		place = best.place.label, slot = best.place.slot, instead = best.place.instead, conditions = conditions, lowLife = lowLife,
	}
end

---------------------------------------------------------------------------
-- Uniques
---------------------------------------------------------------------------

local uniqueRaws
local function uniqueRaw(name)
	if not uniqueRaws then
		uniqueRaws = { }
		for _, list in pairs(data.uniques) do
			for _, raw in ipairs(type(list) == "table" and list or { }) do
				local title = type(raw) == "string" and raw:match("^%s*([^\n]-)%s*\n")
				if title and not uniqueRaws[title] then uniqueRaws[title] = raw end
			end
		end
	end
	return uniqueRaws[name]
end

--- Kinds of a unique that aren't just its older versions: { "Owl", "Serpent" }.
local function kindsOf(item)
	local out = { }
	for i, label in ipairs(item.variantList or { }) do
		if not label:match("^Pre ") and not label:match("^Current") and not label:match("%d%.%d") then out[#out + 1] = { index = i, label = label } end
	end
	return out
end

--- At most this many kinds are tried one by one to find a unique's best version.
local KINDS_MAX = 16
local PICKS = { "variant", "variantAlt", "variantAlt2", "variantAlt3", "variantAlt4", "variantAlt5" }

--- The kinds a unique can have picked at once: { "variant", "variantAlt", ... }.
local function picksOf(item)
	local out = { "variant" }
	for i, flag in ipairs({ "hasAltVariant", "hasAltVariant2", "hasAltVariant3", "hasAltVariant4", "hasAltVariant5" }) do
		if item[flag] then out[#out + 1] = PICKS[i + 1] end
	end
	return out
end

--- A unique as Path of Building has it, its rolls in the middle. One that comes in kinds takes the kind made for the
--- skill ("Gas Arrow" for a Prism of Belief). With none for it, the second value says what can be done: "try" (few
--- enough to find the best) or "varies" (which one a player has can't be told).
local function uniqueItem(name, skill)
	local raw = uniqueRaw(name)
	if not raw then return nil end
	-- A few levels to one skill ("+(1-3) to Level of all Gas Arrow Skills"): most copies have the lowest, the highest cost many times more.
	raw = raw:gsub("%+%((%d+)%-%d+%) to Level", "+%1 to Level")
	local item = new("Item"):Item("Rarity: UNIQUE\n" .. raw)
	if not item.base then return nil end
	local kinds = kindsOf(item)
	if #kinds > 1 or item.hasAltVariant then
		local index
		for _, k in ipairs(kinds) do
			if k.label == skill then index = k.index end
		end
		if not index then return item, #kinds <= KINDS_MAX and "try" or "varies" end
		item.variant = index
	end
	item:BuildAndParseRaw()
	return item
end

--- The best version of a unique for a skill in one slot, on bosses and in maps together: its kinds are picked one at
--- a time, the best one each time and none twice (a second of the same does more on a few, but those are the rare
--- ones). Gives the kinds' names too.
local function bestVersion(item, target, place)
	local kinds, picks, names, used = kindsOf(item), picksOf(item), { }, { }
	local function scores(list)
		local sums = { }
		for _, scene in ipairs(SCENE_ORDER) do
			local base = baseline(target, scene)
			inScene(target, scene, nil, function()
				for i, k in ipairs(list) do
					for at = k.at, #picks do item[picks[at]] = k.index end
					item:BuildAndParseRaw()
					local undo = place.put and place.put()
					local ok, m = pcall(measure, target, place.override)
					if undo then undo() end
					sums[i] = (sums[i] or 0) + (ok and change(m.dps, base.dps) or -100)
				end
				return true
			end)
		end
		return sums
	end
	for at, field in ipairs(picks) do
		local list = { }
		for _, k in ipairs(kinds) do
			if not used[k.index] then list[#list + 1] = { at = at, index = k.index, label = k.label } end
		end
		if #list == 0 then break end
		local sums, best = scores(list), 1
		for i, sum in ipairs(sums) do if sum > sums[best] + 0.01 then best = i end end
		for later = at, #picks do item[picks[later]] = list[best].index end
		used[list[best].index] = true
		-- Picks that change nothing aren't worth naming.
		local spread = 0
		for _, sum in ipairs(sums) do spread = math.max(spread, math.abs(sum - sums[best])) end
		if spread > 0.01 then names[#names + 1] = list[best].label end
	end
	item:BuildAndParseRaw()
	return names
end

local function wornItem(slotName)
	local tab = build().itemsTab
	local slot = tab.slots[slotName]
	return slot and tab.items[slot.selItemId or 0] or nil
end

local function itemLabel(item)
	return item and (item.title or item.name) or nil
end

--- The gear slots of the build, without the weapon set the skill isn't used with.
local GEAR = { "Weapon 1", "Weapon 2", "Weapon 1 Swap", "Weapon 2 Swap", "Helmet", "Body Armour", "Gloves", "Boots", "Belt", "Amulet", "Ring 1", "Ring 2", "Ring 3" }
local OTHER = { "Flask 1", "Flask 2", "Charm 1", "Charm 2", "Charm 3" }

local function inSet(slotName, target)
	local slot = build().itemsTab.slots[slotName]
	return slot and (not slot.weaponSet or not target.weaponSet or slot.weaponSet == target.weaponSet)
end

local function usable(slotName)
	local slot = build().itemsTab.slots[slotName]
	if not slot then return false end
	-- A third ring slot or charm slot the build doesn't have.
	if slot.shown and type(slot.shown) == "function" then
		local ok, shown = pcall(slot.shown, slot)
		if ok and not shown then return false end
	end
	return true
end

--- Sockets on the tree the build has taken, as { node, slot name }.
local function jewelSockets()
	local b, out = build(), { }
	for nodeId, slot in pairs(b.itemsTab.sockets or { }) do
		local node = b.spec.nodes[nodeId]
		if node and node.alloc then out[#out + 1] = { node = nodeId, slot = slot.slotName or ("Jewel " .. nodeId) } end
	end
	t_sort(out, function(a, b2) return a.node < b2.node end)
	return out
end

local function uniquePlaces(item, target)
	local b, places = build(), { }
	local tab = b.itemsTab
	if item.type == "Jewel" then
		for _, s in ipairs(jewelSockets()) do
			local ok, fits = pcall(tab.IsItemValidForSlot, tab, item, "Jewel " .. s.node)
			if ok and fits then
				local worn = wornItem("Jewel " .. s.node)
				-- Another unique is there for a reason of its own; an empty socket or a plain jewel makes way.
				if not worn or worn.rarity ~= "UNIQUE" or #places == 0 then
					t_insert(places, {
						label = "Jewel", slot = "Jewel " .. s.node, instead = itemLabel(worn),
						put = function() return api.placeJewels({ [tostring(s.node)] = item:BuildRaw() }) end,
					})
				end
			end
		end
		return places
	end
	local function add(list)
		for _, name in ipairs(list) do
			if inSet(name, target) and usable(name) then
				local ok, fits = pcall(tab.IsItemValidForSlot, tab, item, name)
				if ok and fits then
					t_insert(places, { label = name, slot = name, instead = itemLabel(wornItem(name)), override = { repSlotName = name, repItem = item } })
				end
			end
		end
	end
	add(GEAR)
	if #places == 0 then add(OTHER) end
	return places
end

---------------------------------------------------------------------------
-- Support gems
---------------------------------------------------------------------------

local gemIds
local function supportId(name)
	if not gemIds then
		gemIds = { }
		for id, g in pairs(data.gems) do
			if g.grantedEffect and g.grantedEffect.support and g.name and not gemIds[g.name] then gemIds[g.name] = id end
		end
	end
	return gemIds[name]
end

local function isSupport(gem)
	local effect = gem.gemData and gem.gemData.grantedEffect or gem.grantedEffect
	return effect and effect.support and true or false
end

local function gemName(gem)
	return gem.gemData and gem.gemData.name or gem.nameSpec
end

--- A skill holds its own gem and five supports.
local SUPPORTS_MAX = 5

--- What each support of the measured skill is worth: the DPS lost without it, by place in the group. One with nothing
--- to lose in either fight is `silent`: it's there for something Path of Building doesn't count (area, an isolated
--- enemy, comfort), so its number can't say whether something else should take its place.
local function supportWorth(target)
	local key = "worth|" .. targetKey(target)
	if kept[key] then return kept[key] end
	local group, out = build().skillsTab.socketGroupList[target.group], { }
	for i, gem in ipairs(group.gemList) do
		if isSupport(gem) and gem.enabled ~= false then out[i] = { name = gemName(gem) } end
	end
	for _, scene in ipairs(SCENE_ORDER) do
		local base = baseline(target, scene)
		inScene(target, scene, nil, function()
			for i, w in pairs(out) do
				group.gemList[i].enabled = false
				local ok, m = pcall(measure, target)
				group.gemList[i].enabled = true
				w[scene] = ok and change(m.dps, base.dps) or 0
			end
			return true
		end)
	end
	for _, w in pairs(out) do w.silent = math.abs(w.boss) < 0.05 and math.abs(w.map) < 0.05 end
	kept[key] = out
	return out
end

local function gemPlaces(id, target, everywhere)
	local places, effect = { }, data.gems[id].grantedEffect
	local groups = build().skillsTab.socketGroupList
	for gi, group in ipairs(groups) do
		local own = gi == target.group
		if group.enabled ~= false and (own or everywhere) and not (everywhere and own) and not group.source then
			local fits
			for _, active in ipairs(group.displaySkillList or { }) do
				if calcLib.canGrantedEffectSupportActiveSkill(effect, active) then fits = active break end
			end
			if fits then
				local supports, last = 0
				for i, gem in ipairs(group.gemList) do
					if isSupport(gem) and gem.enabled ~= false then supports, last = supports + 1, i end
				end
				local function at(index, instead)
					t_insert(places, {
						label = api.skillName(fits), instead = instead,
						put = function()
							local list, shown, skills = group.gemList, group.displayGemList, group.displaySkillList
							local old = list[index]
							list[index] = (api.newGem(id))
							return function()
								list[index] = old
								group.displayGemList, group.displaySkillList = shown, skills
							end
						end,
					})
				end
				if supports < SUPPORTS_MAX then
					at(#group.gemList + 1)
				elseif own then
					local worth, all = supportWorth(target), true
					for _, w in pairs(worth) do all = all and w.silent end
					for i, gem in ipairs(group.gemList) do
						if worth[i] and (all or not worth[i].silent) then at(i, gemName(gem)) end
					end
				else
					at(last, gemName(group.gemList[last]))
				end
			end
		end
	end
	return places
end

---------------------------------------------------------------------------
-- Anointments
---------------------------------------------------------------------------

--- The notables anointed on the amulet now.
local function anointed()
	local item, out = wornItem("Amulet"), { }
	for _, line in ipairs(item and item.enchantModLines or { }) do
		local name = line.line and line.line:match("^Allocates (.+)$")
		if name then out[#out + 1] = name end
	end
	return out
end

--- What an anointment allocates: a notable, or a jewel socket (Zarokh's Gift).
local function anointNode(name)
	for _, node in pairs(build().spec.nodes) do
		if node.dn == name and not node.ascendancyName and node.recipe and #node.recipe > 0 then return node end
	end
end

local function anointPlaces(name)
	local item = wornItem("Amulet")
	if not item then return { } end
	local now = anointed()[1]
	local text = item:BuildRaw()
	if now then
		local plain = now:gsub("%p", "%%%0")
		text = text:gsub("Allocates " .. plain .. "%f[\n%z]", function() return "Allocates " .. name end, 1)
	else
		local put
		text = text:gsub("(\nImplicits: )(%d+)", function(head, n)
			put = true
			return head .. (tonumber(n) + 1) .. "\n{enchant}Allocates " .. name
		end, 1)
		if not put then return { } end
	end
	local new = api.parseItem(text)
	return { { label = "Amulet", slot = "Amulet", instead = now, override = { repSlotName = "Amulet", repItem = new } } }
end

---------------------------------------------------------------------------
-- Calls
---------------------------------------------------------------------------

--- The parts of a skill group that do damage (of one skill, or of all in it), each with the weapon set it does the most with.
local function targetsOf(groupIndex, only)
	local b = build()
	local group, out = b.skillsTab.socketGroupList[groupIndex], array()
	if not group or group.enabled == false then return out end
	local sets = { }
	for set = 1, b.itemsTab:GetWeaponSetCount() do
		if group["set" .. set] ~= false then sets[#sets + 1] = set end
	end
	for si, active in ipairs(group.displaySkillList or { }) do
		local effect = active.activeEffect
		local stats = effect and effect.grantedEffect and effect.grantedEffect.statSets or { }
		for i = 1, (not only or only == si) and math.max(1, #stats) or 0 do
			local best
			for _, set in ipairs(sets) do
				local t = { group = groupIndex, skill = si, statSet = #stats > 1 and i or nil, weaponSet = set }
				local ok, m = pcall(measure, t)
				if ok and m.dps > 0 and (not best or m.dps > best.dps * 1.001) then
					best = t
					best.dps = m.dps
				end
			end
			if best then
				best.name = api.skillName(active)
				local label = #stats > 1 and stats[i].label or nil
				if label and label ~= "" and label ~= best.name then best.part = label end
				out[#out + 1] = best
			end
		end
	end
	return out
end

--- args: uniques, supports, others (names on the usage lists), group (the skill measured; the build's main one when
--- left out). What can be tried of them, and what the build has already.
function handlers.playersPlan(args)
	local b = build()
	local group = tonumber(args.group) or b.mainSocketGroup or 1
	local targets = targetsOf(group, tonumber(args.skill))
	if #targets == 0 and group ~= (b.mainSocketGroup or 1) then targets = targetsOf(b.mainSocketGroup or 1) end
	local worn, gems, mainGems = object(), object(), array()
	for id, slot in pairs(b.itemsTab.slots) do
		local item = b.itemsTab.items[slot.selItemId or 0]
		local node = type(id) == "string" and tonumber(id:match("^Jewel (%d+)$"))
		if item and item.rarity == "UNIQUE" and (not node or (b.spec.nodes[node] and b.spec.nodes[node].alloc)) then worn[itemLabel(item)] = id end
	end
	for gi, g in ipairs(b.skillsTab.socketGroupList) do
		for _, gem in ipairs(g.enabled ~= false and g.gemList or { }) do
			if gem.enabled ~= false and gemName(gem) then
				gems[gemName(gem)] = true
				if gi == group and isSupport(gem) then mainGems[#mainGems + 1] = gemName(gem) end
			end
		end
	end
	local uniques, supports, anoints = object(), object(), object()
	for _, name in ipairs(args.uniques or { }) do
		local raw = uniqueRaw(name)
		if raw then
			local ok, item, varies = pcall(uniqueItem, name, targets[1] and targets[1].name)
			if ok and item then uniques[name] = { type = item.type, base = item.baseName, varies = varies == "varies" or nil } end
		end
	end
	for _, name in ipairs(args.supports or { }) do
		local id = supportId(name)
		if id then 
			local effect = data.gems[id].grantedEffect
			supports[name] = { id = id, lineage = effect.isLineage and true or nil, about = effect.description }
		 end
	end
	for _, name in ipairs(args.anoints or { }) do
		local node = anointNode(name)
		if node then anoints[name] = { socket = node.type ~= "Notable" and true or nil, taken = node.alloc and true or nil, recipe = array({ unpack(node.recipe) }) } end
	end
	local best = targets[1]
	for _, t in ipairs(targets) do if t.dps > best.dps then best = t end end
	-- poe.ninja lists the hits of the part picked in the build, with the weapons in hand.
	local listed
	if best then
		local _, restore = api.useSkill({ group = best.group, skill = best.skill })
		local ok, out = pcall(api.run, { mainSocketGroup = best.group })
		restore()
		listed = ok and tonumber(out.TotalDPS) or nil
	end
	local silent = array()
	local chosen = args.target or best
	if chosen then
		for _, w in pairs(supportWorth(chosen)) do if w.silent then silent[#silent + 1] = w.name end end
		t_sort(silent)
	end
	return {
		silent = silent, listed = listed, targets = targets, best = best and targetKey(best) or nil, worn = worn, gems = gems, mainGems = mainGems, anointed = array(anointed()),
		uniques = uniques, supports = supports, anoints = anoints, rage = best and assumed(best).multiplierRage and true or nil,
	}
end

--- args: target, kind ("unique" | "support" | "anoint"), name, everywhere (a support for the build's other skills).
function handlers.playersTry(args)
	local target = args.target
	local places
	local versions
	if args.kind == "unique" then
		local item, kinds = uniqueItem(args.name, target.name)
		if not item then error("Path of Building doesn't know it.", 0) end
		if kinds == "varies" then error("Its stats differ from one to the next.", 0) end
		places = uniquePlaces(item, target)
		if kinds == "try" and places[1] then versions = bestVersion(item, target, places[1]) end
	elseif args.kind == "support" then
		local id = supportId(args.name)
		if not id then error("Path of Building doesn't know that gem.", 0) end
		places = gemPlaces(id, target, args.everywhere)
	else
		places = anointPlaces(args.name)
	end
	if #places == 0 then error("There's no place for it in this build.", 0) end
	local result = tryPlaces(target, places)
	if versions and #versions > 0 then result.versions = array(versions) end
	return result
end

---------------------------------------------------------------------------
-- The best modifiers for a slot
---------------------------------------------------------------------------

--- An item's text without its modifiers: base, quality, runes, implicits and enchantments stay.
local function blankText(item)
	local out, implicits, seen = { }, nil, 0
	for line in (item:BuildRaw() .. "\n"):gmatch("(.-)\n") do
		if line:match("^Implicits: ") then
			implicits = tonumber(line:match("%d+")) or 0
			out[#out + 1] = line
		elseif implicits then
			if seen < implicits then
				out[#out + 1] = line
				seen = seen + 1
			end
		elseif not line:match("^Prefix:") and not line:match("^Suffix:") and not line:match("^Crafted:") then
			out[#out + 1] = line
		end
	end
	return table.concat(out, "\n")
end

local function middle(line)
	return (line:gsub("%((%-?[%d%.]+)%-(%-?[%d%.]+)%)", function(a, b)
		local v = (tonumber(a) + tonumber(b)) / 2
		return (string.format("%.1f", v):gsub("%.0$", ""))
	end))
end

--- The rune that lets an item roll another kind of modifier ("marksman"), by the tag it adds.
local influenceRunes
local function influenceRune(tag)
	if not influenceRunes then
		influenceRunes = { }
		for name, slots in pairs(data.itemMods.Runes or { }) do
			for _, mod in pairs(slots) do
				for _, line in ipairs(mod) do
					local kind = type(line) == "string" and line:match("^Can roll (%a+) modifiers")
					if kind then influenceRunes[kind:lower()] = name end
				end
			end
		end
	end
	return influenceRunes[tag]
end

local function isDesecrated(mod)
	for _, tag in ipairs(mod.modTags or { }) do
		if tag == "ulaman_mod" or tag == "amanamu_mod" or tag == "kurgal_mod" or tag == "unveiled_mod" then return true end
	end
	return false
end

--- The best tier of every stat that can roll on an item (level 82), with where it comes from when it isn't a plain roll.
local function rollable(item)
	local top = { }
	local function add(mod, from, only)
		if mod.type ~= "Prefix" and mod.type ~= "Suffix" then return end
		if (mod.level or 0) > 82 then return end
		local shape = table.concat(mod, "\n"):gsub("%([^)]*%)", "#"):gsub("%d+%.?%d*", "#")
		local key = mod.type .. "|" .. (mod.group or "") .. "|" .. shape
		if not top[key] or (mod.level or 0) > (top[key].mod.level or 0) then top[key] = { mod = mod, from = from, only = only } end
	end
	local pool = item.affixes or data.itemMods.Item
	for _, mod in pairs(pool) do
		if item:GetModSpawnWeight(mod) > 0 then add(mod) end
	end
	local own = { }
	for key in pairs(top) do own[key:match("^[^|]*|[^|]*")] = true end
	for _, mod in pairs(data.itemMods.Desecrated or { }) do
		if isDesecrated(mod) and item:GetModSpawnWeight(mod) > 0 then add(mod, "Desecrated", "desecrated") end
	end
	if (item.itemSocketCount or 0) > 0 or (item.base.socketLimit or 0) > 0 then
		local broad, kind = item:GetSocketedAugmentTypes()
		for _, tag in ipairs(data.runeInfluences and (data.runeInfluences[kind] or data.runeInfluences[broad]) or { }) do
			for _, mod in pairs(pool) do
				local has = false
				for _, k in ipairs(mod.weightKey or { }) do has = has or k == tag end
				if has and item:GetModSpawnWeight(mod, { [tag] = true }) > 0 then add(mod, influenceRune(tag) or tag, "rune:" .. tag) end
			end
		end
	end
	local list = { }
	for key, t in pairs(top) do
		t.key = key
		list[#list + 1] = t
	end
	t_sort(list, function(a, b) return a.key < b.key end)
	return list
end

--- Whether the build's items name their modifiers' tags: jewels that count items by tag read them, so modifiers tried
--- must say theirs in a build whose items do, and must not in one whose items don't.
local function tagged()
	if kept.tagged == nil then
		kept.tagged = false
		for _, item in pairs(build().itemsTab.items) do
			if item.raw and item.raw:find("{tags:", 1, true) then kept.tagged = true break end
		end
	end
	return kept.tagged
end

local function modText(entry)
	local mod, out = entry.mod, { }
	local tags = tagged() and #(mod.modTags or { }) > 0 and ("{tags:" .. table.concat(mod.modTags, ",") .. "}") or ""
	for _, line in ipairs(mod) do out[#out + 1] = tags .. middle(line) end
	return table.concat(out, "\n")
end

--- args: target, slot. What the item there gives over the same base with no modifiers, what each modifier gives on its
--- own, and the best three prefixes and three suffixes together, for each fight. Numbers are percent of the DPS with
--- the bare base.
function handlers.playersSlot(args)
	local target, slot = args.target, args.slot
	local item = wornItem(slot)
	if not item then return { empty = true } end
	if item.rarity == "UNIQUE" then return { unique = itemLabel(item) } end
	local blank = blankText(item)
	local bare = api.parseItem(blank)
	local list = rollable(bare)
	local limitP, limitS = 3, 3
	if item.prefixes and item.prefixes.limit then limitP = math.max(0, item.prefixes.limit) end
	if item.suffixes and item.suffixes.limit then limitS = math.max(0, item.suffixes.limit) end
	local result = { name = itemLabel(item), base = item.baseName }
	for _, scene in ipairs(SCENE_ORDER) do
		result[scene] = inScene(target, scene, nil, function()
			local function score(text)
				local m = measure(target, { repSlotName = slot, repItem = api.parseItem(text) })
				return m.dps, m.ehp
			end
			local bareDps, bareEhp = score(blank)
			if bareDps <= 0 then return { none = true } end
			local yours, yoursEhp = score(item:BuildRaw())
			local useful = { }
			for i, entry in ipairs(list) do
				entry.text = entry.text or modText(entry)
				local ok, dps = pcall(score, blank .. "\n" .. entry.text)
				if ok and dps > bareDps * 1.002 then useful[#useful + 1] = { entry = entry, gain = change(dps, bareDps) } end
			end
			t_sort(useful, function(a, b)
				if a.gain ~= b.gain then return a.gain > b.gain end
				return a.entry.key < b.entry.key
			end)
			-- The best one more each time; only the strongest few can win, so the rest aren't tried again.
			local text, best = blank, bareDps
			local count, groups, once, picks = { Prefix = 0, Suffix = 0 }, { }, { }, array()
			local limit = { Prefix = limitP, Suffix = limitS }
			for _ = 1, limitP + limitS do
				local pick, pickDps, tried = nil, best * 1.002, { Prefix = 0, Suffix = 0 }
				for _, u in ipairs(useful) do
					local mod, only = u.entry.mod, u.entry.only
					-- One desecrated modifier fits on an item, and the modifiers of one rune.
					local taken = only == "desecrated" and once.desecrated or only and only ~= "desecrated" and once.rune and once.rune ~= only
					if count[mod.type] < limit[mod.type] and not groups[mod.group or u.entry.key] and not taken and tried[mod.type] < 7 then
						tried[mod.type] = tried[mod.type] + 1
						local ok, dps = pcall(score, text .. "\n" .. u.entry.text)
						if ok and dps > pickDps then pick, pickDps = u, dps end
					end
				end
				if not pick then break end
				local mod = pick.entry.mod
				count[mod.type] = count[mod.type] + 1
				groups[mod.group or pick.entry.key] = true
				if pick.entry.only == "desecrated" then once.desecrated = true elseif pick.entry.only then once.rune = pick.entry.only end
				text, best = text .. "\n" .. pick.entry.text, pickDps
				picks[#picks + 1] = pick.entry.key
			end
			local lines = array()
			for i, u in ipairs(useful) do
				local picked = false
				for _, key in ipairs(picks) do picked = picked or key == u.entry.key end
				if picked or i <= 8 then
					t_insert(lines, {
						key = u.entry.key, type = u.entry.mod.type, group = u.entry.mod.group, lines = array({ unpack(u.entry.mod) }), text = u.entry.text,
						gain = u.gain, from = u.entry.from, picked = picked or nil,
					})
				end
			end
			return {
				yours = change(yours, bareDps), best = change(math.max(best, bareDps), bareDps), room = change(best, yours),
				ehp = change(yoursEhp, bareEhp), lines = lines, picks = picks,
			}
		end)
	end
	local explicit = array()
	for _, line in ipairs(item.explicitModLines or { }) do
		if line.line then t_insert(explicit, line.line) end
	end
	result.mods = explicit
	return result
end

--- The slots playersSlot can say something about, for the skill measured.
function handlers.playersSlots(args)
	local out = array()
	for _, name in ipairs(GEAR) do
		if inSet(name, args.target) and usable(name) then
			local item = wornItem(name)
			if item then t_insert(out, { slot = name, name = itemLabel(item), type = item.type, base = item.baseName, rarity = item.rarity, unique = item.rarity == "UNIQUE" or nil }) end
		end
	end
	return { slots = out }
end

end
