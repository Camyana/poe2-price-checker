-- PoE2 Buddy: the build's gems, for the Path of Building page's Skills tab.
--
-- Loaded by bridge.lua, which hands over its call table and helpers:
--
--   gemData    every gem that can be picked, with what the picker shows of it
--   gemGroups  the loaded build's skills with their gems (load answers with it too)
--   gemEdit    one change, made to the loaded build with PoB's own rules; answers
--              with PoB's <Skills> section, which the app puts in the build's XML
--              and loads (the app keeps the edited build, nothing is undone here)
--   gemFits    which gems can go in a place, and the DPS numbers are measured on
--   gemRank    that DPS with each of a few gems tried in the place
--   gemTip     PoB's own gem tooltip, line by line
--
-- Plain Lua 5.1 only, like bridge.lua.

local handlers, api = ...

local gemTooltip
--- id -> whether PoB leaves part of the gem out of its numbers.
local partlyCounted = { }

local function build() return api.build() end

local function object(t)
	return setmetatable(t, { __jsontype = "object" })
end

local COLOURS = { "str", "dex", "int" }

local function effectOf(gem)
	return gem.gemData and gem.gemData.grantedEffect or gem.grantedEffect
end

local function familyOf(gemData)
	return gemData.gemFamily
end

--- An ascendancy's skill (Dart Traps): PoB has it as a gem, but no gem of it drops.
local function fromAscendancy(id)
	return id and id:find("Ascendancy", 1, true) and true or false
end

--- Gems the game gives as gems: not an item's, the tree's or a unique's own skill, and not one only Standard has.
local function pickable(id, gemData)
	local e = gemData.grantedEffect
	return e and not e.fromItem and not e.fromTree and not e.hideFromSideBar and not e.hidden and not e.legacy
		and not gemData.uniqueTriggered and not fromAscendancy(id) and gemData.name ~= ""
end

local function requirementOf(effect, level)
	local l = effect.levels and (effect.levels[level] or effect.levels[1])
	return l and l.levelRequirement or 1
end

--- The highest level of a skill gem the character can use, up to the gem's own top level.
local function usableLevel(gemData)
	local effect, top = gemData.grantedEffect, gemData.naturalMaxLevel or 20
	if effect.support then return 1 end
	for level = top, 1, -1 do
		if effect.levels[level] and requirementOf(effect, level) <= (build().characterLevel or 1) then return level end
	end
	return 1
end

function handlers.gemData()
	local list = { }
	for id, g in pairs(data.gems) do
		if pickable(id, g) then
			local e = g.grantedEffect
			list[#list + 1] = {
				id = id,
				name = g.name,
				support = e.support and true or false,
				lineage = e.isLineage and true or nil,
				icon = api.iconOf(e),
				colour = COLOURS[e.color] or api.gemColour(g),
				type = g.gemType,
				tags = g.tagString ~= "" and g.tagString or nil,
				description = e.description,
				family = familyOf(g),
				tier = g.Tier,
				weapon = g.weaponRequirements,
				maxLevel = g.naturalMaxLevel,
				level = requirementOf(e, 1),
				spirit = e.levels and e.levels[1] and e.levels[1].spiritReservationFlat or nil,
			}
		end
	end
	table.sort(list, function(a, b)
		if a.name ~= b.name then return a.name < b.name end
		return a.id < b.id
	end)
	return { gems = list }
end

---------------------------------------------------------------------------
-- The build's skills
---------------------------------------------------------------------------

--- Where a group comes from when it isn't the player's own gem: an item, the passive tree, the weapon's basic attack.
local function sourceOf(group)
	local s = group.source
	if not s then return nil end
	local item = s:match("^Item:%-?%d+:(.*)$")
	if item then return { kind = "item", name = item } end
	if s:match("^Tree:") then
		local node = build().spec and build().spec.nodes[tonumber(s:match("^Tree:(%d+)") or "") or -1]
		return { kind = "tree", name = node and node.dn or nil }
	end
	return { kind = "other", name = s }
end

--- The gem a source gives can't be changed (PoB's isGeneratedSourceGem).
local function granted(group, index)
	return index == 1 and (group.source or group.sourceItem or group.sourceNode) and true or false
end

--- What's wrong with a support where it sits, in PoB's words for it.
local function supportProblem(group, gem)
	if gem.enabled == false or group.enabled == false then return nil end
	local shown = gem.displayEffect
	if shown and shown.superseded then return "superseded" end
	local skills = group.displaySkillList or { }
	if #skills == 0 or (shown and shown.isSupporting and next(shown.isSupporting)) then return nil end
	-- One that brings a skill of its own (Living Lightning) does its part without supporting another.
	for _, activeSkill in ipairs(skills) do
		if activeSkill.activeEffect and activeSkill.activeEffect.srcInstance == gem then return nil end
	end
	return "unused"
end

function handlers.gemGroups()
	local b = build()
	local groups = { }
	for gi, group in ipairs(b.skillsTab.socketGroupList) do
		local gems = { }
		for i, gem in ipairs(group.gemList or { }) do
			local effect = effectOf(gem)
			local d = gem.gemData
			local support = effect and effect.support and true or false
			gems[#gems + 1] = {
				index = i,
				id = gem.gemId,
				name = (d and d.name) or (effect and effect.name) or gem.nameSpec or "?",
				support = support,
				lineage = effect and effect.isLineage and true or nil,
				family = d and familyOf(d) or nil,
				icon = api.iconOf(effect),
				colour = effect and COLOURS[effect.color] or api.gemColour(d),
				level = gem.level,
				-- The level it works at with the gear's and tree's bonuses.
				total = not support and gem.displayEffect and gem.displayEffect.level or nil,
				maxLevel = d and d.naturalMaxLevel or nil,
				quality = gem.quality or 0,
				enabled = gem.enabled ~= false,
				corruptLevel = gem.corruptLevel or 0,
				granted = granted(group, i) or nil,
				problem = (not effect and "unknown") or (support and supportProblem(group, gem)) or nil,
			}
		end
		local disabled
		for _, activeSkill in ipairs(group.displaySkillList or { }) do
			if activeSkill.disableReason then
				disabled = disabled or activeSkill.disableReason
			else
				-- One skill of the group works: its others (a mirage's copy) may not, as in game.
				disabled = false
				break
			end
		end
		groups[#groups + 1] = {
			index = gi,
			name = group.displayLabel or group.label or "",
			enabled = group.enabled ~= false,
			main = b.mainSocketGroup == gi,
			source = sourceOf(group),
			slot = group.slot,
			weaponSets = api.weaponSetsOf(group),
			problem = disabled or nil,
			gems = gems,
		}
	end
	local env = b.calcsTab.mainEnv
	local used = 0
	for _, g in ipairs(groups) do
		if g.enabled and not g.source and g.gems[1] and not fromAscendancy(g.gems[1].id) then used = used + 1 end
	end
	return {
		groups = groups,
		slotsUsed = used,
		slotsMax = env and env.modDB:Sum("BASE", nil, "SkillSlots") or nil,
		lineageMax = env and env.modDB:Sum("BASE", nil, "MaxLineageCount") or nil,
	}
end

---------------------------------------------------------------------------
-- One change
---------------------------------------------------------------------------

local function newGem(id)
	local gemData = data.gems[id]
	if not gemData then error("Path of Building doesn't know that gem.", 0) end
	return {
		gemId = id, gemData = gemData, nameSpec = gemData.name, skillId = gemData.grantedEffectId,
		level = usableLevel(gemData), quality = 0, count = 1, enabled = true, enableGlobal1 = true, enableGlobal2 = true,
		corrupted = false, corruptLevel = 0,
	}, gemData
end

api.newGem = newGem

local function groupAt(index)
	local group = build().skillsTab.socketGroupList[tonumber(index) or -1]
	if not group then error("That skill isn't in the build any more.", 0) end
	return group
end

local function gemAt(group, index)
	local gem = group.gemList[tonumber(index) or -1]
	if not gem then error("That gem isn't in the build any more.", 0) end
	return gem
end

local function clamp(value, low, high)
	value = math.floor(tonumber(value) or low)
	return math.max(low, math.min(high, value))
end

local function dropGroup(index)
	local b = build()
	local group = groupAt(index)
	if group.source then error("That skill comes with your " .. (sourceOf(group).name or "gear") .. ", so it can't be taken out.", 0) end
	table.remove(b.skillsTab.socketGroupList, index)
	if (b.mainSocketGroup or 1) > index then b.mainSocketGroup = b.mainSocketGroup - 1 end
	local calcs = b.calcsTab.input
	if (calcs.skill_number or 1) > index then calcs.skill_number = calcs.skill_number - 1 end
	b.mainSocketGroup = math.max(1, math.min(b.mainSocketGroup or 1, #b.skillsTab.socketGroupList))
end

local edits = { }

--- A gem in place of another. A skill gem keeps the level and quality of the one it replaces.
function edits.swap(e)
	local group = groupAt(e.group)
	local old = gemAt(group, e.gem)
	if granted(group, e.gem) then error("That skill comes with your gear or passives, so it can't be swapped.", 0) end
	local gem, gemData = newGem(e.id)
	local was = effectOf(old)
	if was and not was.support and not gemData.grantedEffect.support then
		gem.level = math.max(1, math.min(old.level or gem.level, gemData.naturalMaxLevel or 20))
		gem.quality = old.quality or 0
		gem.corrupted, gem.corruptLevel = old.corrupted, old.corruptLevel
	end
	gem.enabled = old.enabled
	group.gemList[e.gem] = gem
	if not gemData.grantedEffect.support then group.mainActiveSkill, group.mainActiveSkillCalcs = 1, 1 end
	return group
end

function edits.add(e)
	local group = groupAt(e.group)
	group.gemList[#group.gemList + 1] = (newGem(e.id))
	return group
end

function edits.remove(e)
	local group = groupAt(e.group)
	gemAt(group, e.gem)
	if granted(group, e.gem) then error("That skill comes with your gear or passives, so it can't be taken out.", 0) end
	table.remove(group.gemList, e.gem)
	group.mainActiveSkill, group.mainActiveSkillCalcs = 1, 1
	if #group.gemList == 0 then
		dropGroup(e.group)
		return nil
	end
	return group
end

--- Level, quality, corruption (+1, 0 or -1 level), on or off.
function edits.set(e)
	local group = groupAt(e.group)
	local gem = gemAt(group, e.gem)
	local effect = effectOf(gem)
	if effect and not effect.support and not granted(group, e.gem) then
		if e.level ~= nil then gem.level = clamp(e.level, 1, gem.gemData and gem.gemData.naturalMaxLevel or 20) end
		if e.quality ~= nil then gem.quality = clamp(e.quality, 0, 23) end
		if e.corruptLevel ~= nil then
			gem.corruptLevel = clamp(e.corruptLevel, -1, 1)
			gem.corrupted = gem.corruptLevel ~= 0 or nil
		end
	end
	if e.enabled ~= nil then gem.enabled = e.enabled and true or false end
	return group
end

function edits.addSkill(e)
	local gem = newGem(e.id)
	local group = { label = "", enabled = true, includeInFullDPS = false, gemList = { gem }, mainActiveSkill = 1, mainActiveSkillCalcs = 1 }
	table.insert(build().skillsTab.socketGroupList, group)
	return group
end

function edits.removeSkill(e)
	dropGroup(tonumber(e.group) or -1)
	return nil
end

function edits.enableSkill(e)
	local group = groupAt(e.group)
	group.enabled = e.enabled and true or false
	return group
end

--- The skill PoB's side panel is about.
function edits.main(e)
	groupAt(e.group)
	build().mainSocketGroup = tonumber(e.group)
	return nil
end

--- Makes one change to the loaded build and answers with PoB's <Skills> section after it, and the main skill's group.
--- PoB hasn't worked anything out with it yet: the app loads the build again with that section in it.
function handlers.gemEdit(args)
	local edit = args.edit or { }
	local make = edits[edit.op]
	if not make then error("Unknown gem change: " .. tostring(edit.op), 0) end
	local tab = build().skillsTab
	local group = make(edit)
	if group then tab:ProcessSocketGroup(group) end
	local node = { elem = "Skills" }
	tab:Save(node)
	-- PoB reads "nil" back as no number, but a build that never had a default quality shouldn't gain the word.
	if node.attrib.defaultGemQuality == "nil" then node.attrib.defaultGemQuality = "0" end
	local xml, err = common.xml.ComposeXML(node)
	if not xml then error("Path of Building couldn't save the gems: " .. tostring(err), 0) end
	return { skills = (xml:gsub("^%s*<%?xml[^>]*%?>%s*", "")), main = build().mainSocketGroup or 1 }
end

---------------------------------------------------------------------------
-- What fits, and what it does
---------------------------------------------------------------------------

--- The number the gems are ranked by: PoB's combined DPS of the skill (its minions' when they do the damage).
local function dpsOf(out)
	if not out then return 0 end
	local own = tonumber(out.CombinedDPS) or tonumber(out.TotalDPS) or 0
	local minion = out.Minion and (tonumber(out.Minion.CombinedDPS) or tonumber(out.Minion.TotalDPS)) or 0
	return math.max(own, minion)
end

--- The skills of a group with their parts, each with its DPS now.
local function dpsTargets(groupIndex)
	local group = build().skillsTab.socketGroupList[groupIndex]
	local out = { }
	if not group or group.enabled == false then return out end
	for si, activeSkill in ipairs(group.displaySkillList or { }) do
		local effect = activeSkill.activeEffect
		local sets = effect and effect.grantedEffect and effect.grantedEffect.statSets or { }
		for set = 1, math.max(1, #sets) do
			local pick = { group = groupIndex, skill = si, statSet = #sets > 1 and set or nil }
			local ok, output = pcall(api.runPick, pick)
			local dps = ok and dpsOf(output) or 0
			if dps > 0 then
				local label = #sets > 1 and sets[set].label or nil
				local name = api.skillName(activeSkill)
				if label == "" or label == name then label = nil end
				out[#out + 1] = { group = groupIndex, skill = si, statSet = pick.statSet, name = name, part = label, dps = dps }
			end
		end
	end
	return out
end

--- Weapon types in hand, both weapon sets ("Bow", "One Handed Mace"...).
local function weaponsWorn()
	local tab, worn = build().itemsTab, { }
	for name, slot in pairs(tab.slots) do
		if name:match("^Weapon %d") and not name:match("Abyssal") then
			local item = tab.items[slot.selItemId or 0]
			if item and item.base then worn[item.base.type] = true end
		end
	end
	return worn
end

--- args: group (nil for a new skill), kind ("support" | "skill"). Supports: the ids of those that can support a skill
--- of the group, and what their DPS change is measured on: the group's own skills that do damage, else the build's
--- main skill (a curse's or a buff's supports show there). Skills: the ids of those the weapons worn can use.
function handlers.gemFits(args)
	local ids = { }
	if args.kind == "skill" then
		local worn = weaponsWorn()
		for id, g in pairs(data.gems) do
			if pickable(id, g) and not g.grantedEffect.support then
				local types, ok = g.grantedEffect.weaponTypes, true
				if types and next(types) then
					ok = types["None"] and not next(worn) or false
					for t in pairs(worn) do
						if types[t] then ok = true end
					end
				end
				if ok then ids[#ids + 1] = id end
			end
		end
		return { ids = ids, targets = { } }
	end
	local index = tonumber(args.group) or -1
	local group = groupAt(index)
	local skills = group.displaySkillList or { }
	for id, g in pairs(data.gems) do
		if g.grantedEffect.support and pickable(id, g) then
			for _, activeSkill in ipairs(skills) do
				if calcLib.canGrantedEffectSupportActiveSkill(g.grantedEffect, activeSkill) then
					ids[#ids + 1] = id
					break
				end
			end
		end
	end
	local targets, own = dpsTargets(index), true
	if #targets == 0 then
		targets, own = dpsTargets(build().mainSocketGroup or 1), false
	end
	return { ids = ids, targets = targets, own = own }
end

--- PoB's gem tooltip lines for a gem ({ text, size } or { rule = true }).
local function tipLines(gem)
	local lines = { }
	local tip = { maxWidth = 600 }
	function tip:AddLine(size, text)
		-- The game's own line breaks are for its narrower tooltip: the page breaks lines itself.
		lines[#lines + 1] = { text = (tostring(text or ""):gsub("%s*\n%s*", " ")), size = size }
	end
	function tip:AddSeparator()
		if #lines > 0 and not lines[#lines].rule then lines[#lines + 1] = { rule = true } end
	end
	setmetatable(tip, { __index = function() return function() end end })
	gemTooltip = gemTooltip or LoadModule("Classes/GemTooltip")
	gemTooltip.AddGemTooltip(tip, build(), gem)
	return lines
end

--- Whether PoB leaves out part of what a gem does (it marks those lines in its tooltip): its number then isn't the whole
--- story, a drawback such as "requires 50 Glory" included.
local function partly(id)
	if partlyCounted[id] == nil then
		local ok, lines = pcall(tipLines, (newGem(id)))
		local found = false
		for _, l in ipairs(ok and lines or { }) do
			if l.text and l.text:find(colorCodes.UNSUPPORTED, 1, true) == 1 then found = true break end
		end
		partlyCounted[id] = found
	end
	return partlyCounted[id]
end

--- args: group, gem (the place; one past the last for a new gem), ids, target ({ group, skill, statSet }). The target's
--- DPS with each gem tried in the place ("dps" keyed by id), as PoB's own "sort by DPS" works it out, and the ids of
--- those PoB counts only in part.
function handlers.gemRank(args)
	local index = tonumber(args.group) or -1
	local group = groupAt(index)
	local place = math.min(tonumber(args.gem) or #group.gemList + 1, #group.gemList + 1)
	local list, shown, skillList = group.gemList, group.displayGemList, group.displaySkillList
	local old = list[place]
	local dps, part = object({ }), { }
	local ok, err = pcall(function()
		for _, id in ipairs(args.ids or { }) do
			if data.gems[id] then
				list[place] = (newGem(id))
				local okRun, output = pcall(api.runPick, args.target)
				if okRun then dps[id] = dpsOf(output) end
				if partly(id) then part[#part + 1] = id end
			end
		end
	end)
	list[place] = old
	group.displayGemList, group.displaySkillList = shown, skillList
	if not ok then error(err, 0) end
	return { dps = dps, partly = part }
end

---------------------------------------------------------------------------
-- The tooltip
---------------------------------------------------------------------------

--- PoB's gem tooltip as text: { text (with PoB's ^ colour codes), size } per line, { rule = true } for a line across.
--- args: id with level and quality, or group and gem for one in the build (with its bonuses).
function handlers.gemTip(args)
	local gem
	if args.group then
		gem = gemAt(groupAt(args.group), args.gem)
		if not gem.gemData then return { lines = { } } end
	else
		gem = newGem(args.id)
		if args.level then gem.level = clamp(args.level, 1, gem.gemData.naturalMaxLevel or 20) end
	end
	return { lines = tipLines(gem) }
end
