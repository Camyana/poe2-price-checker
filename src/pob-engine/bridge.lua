-- PoE2 Buddy: runs Path of Building (PoE2)'s own calculations without
-- its window, for the Trade market's Compare.
--
-- Loaded by the engine host with PoB's own LuaJIT (lua51.dll) and PoB's folder
-- as the working directory. The host sets POE2PC_DIR (this file's folder) and
-- POE2PC_USERDIR (a scratch folder, so PoB never reads or writes the user's
-- own settings) before running this file.
--
-- The start-up below follows PoB's src/HeadlessWrapper.lua (MIT licence,
-- Copyright (c) Path of Building Community contributors).
--
-- Plain Lua 5.1 only, so it runs on stock LuaJIT too (used by the tests).

local appDir = POE2PC_DIR or "."
dofile(appDir .. "/simplegraphic.lua")

local userDir = POE2PC_USERDIR or ""
function GetUserPath() return userDir end
function GetScriptPath() return "." end
function GetRuntimePath() return "." end
function GetVirtualScreenSize() return 1920, 1080 end

__callbackTable__ = { }

function runCallback(name, ...)
	if __callbackTable__[name] then
		return __callbackTable__[name](...)
	elseif __mainObject__ and __mainObject__[name] then
		return __mainObject__[name](__mainObject__, ...)
	end
end

-- PoB's downloads (lcurl) aren't needed here.
local realRequire = require
function require(name)
	if name == "lcurl.safe" then return end
	return realRequire(name)
end

package.path = "lua/?.lua;lua/?/init.lua;" .. package.path
-- PoB reads command-line arguments from "arg" (a build link to open); there are none.
arg = { }

dofile("Launch.lua")
-- Updates are PoB's own business: never check or apply them from here.
launch.CheckForUpdate = function() end
__mainObject__.continuousIntegrationMode = nil

runCallback("OnInit")
runCallback("OnFrame")

if __mainObject__.promptMsg then
	error("Path of Building didn't start: " .. tostring(__mainObject__.promptMsg))
end

local json = require("dkjson")
local build = __mainObject__.main.modes["BUILD"]

local function frame()
	runCallback("OnFrame")
	build = __mainObject__.main.modes["BUILD"]
end

---------------------------------------------------------------------------
-- Sheet stats, grouped as the app shows them
---------------------------------------------------------------------------

-- PoB's sidebar list is split into sections by empty rows; each section is
-- placed by its first stat. Sections PoB adds later land in "other".
local SECTION_GROUP = {
	ActiveMinionLimit = "offence", AverageHit = "offence", MainHand = "offence", FullDPS = "offence",
	TotalEHP = "defence", Nightguard = "defence", Life = "defence", Mana = "defence", EnergyShield = "defence",
	Ward = "defence", TotalBuildDegen = "defence", Evasion = "defence", Armour = "defence",
	EffectiveBlockChance = "defence", FireResist = "defence",
	Str = "other", Devotion = "other", Spirit = "other", Rage = "other",
	EffectiveMovementSpeedMod = "other", PresenceRadiusMetres = "other",
}

local function displayStats()
	local list, group = { }, nil
	local stats = build.displayStats or { }
	for _, s in ipairs(stats) do
		if not s.stat and not s.label then
			group = nil
		else
			if not group then
				group = SECTION_GROUP[s.stat or ""] or (s.stat and s.stat:match("DPS$") and "offence") or "other"
			end
			if s.stat and s.stat ~= "SkillDPS" and not s.childStat then
				list[#list + 1] = { data = s, group = group }
			end
		end
	end
	return list
end

local function shown(s, value, output)
	if not s.condFunc then return true end
	local ok, res = pcall(s.condFunc, value, output)
	return ok and res and true or false
end

local function flagged(s, flags)
	if not s.flag then return true end
	return flags and flags[s.flag] and true or false
end

--- Rows for one group: every stat PoB would show for either output.
local function rows(group, before, after, flags, keep)
	local out = { }
	for _, entry in ipairs(displayStats()) do
		local s = entry.data
		if entry.group == group and flagged(s, flags) and not s.hideStat then
			local b = tonumber(before[s.stat]) or 0
			local a = tonumber(after[s.stat]) or 0
			local changed = math.abs(a - b) > 0.001
			if (changed or keep) and (shown(s, b, before) or shown(s, a, after)) and (changed or b ~= 0) then
				out[#out + 1] = {
					stat = s.stat,
					label = s.label,
					before = b,
					after = a,
					fmt = s.fmt,
					scale = (s.pc or s.mod) and 100 or 1,
					offset = s.mod and -100 or 0,
					lowerIsBetter = s.lowerIsBetter and true or false,
					percent = s.compPercent and true or false,
					overCapBefore = s.overCapStat and tonumber(before[s.overCapStat]) or nil,
					overCapAfter = s.overCapStat and tonumber(after[s.overCapStat]) or nil,
				}
			end
		end
	end
	return out
end

---------------------------------------------------------------------------
-- Skills
---------------------------------------------------------------------------

local function skillName(activeSkill)
	local ok, name = pcall(build.calcsTab.calcs.getActiveSkillDisplayName, activeSkill)
	if ok and name then return name end
	local effect = activeSkill.activeEffect
	return effect and effect.grantedEffect and effect.grantedEffect.name or "Skill"
end

local function statSetOf(effect)
	local src = effect.srcInstance
	local id = effect.grantedEffect.id
	return src and src.statSet and src.statSet[id] or 1
end

-- The gem's colour as the game draws it: its main attribute.
local function gemColour(gemData)
	if not gemData then return nil end
	local s, d, i = gemData.reqStr or 0, gemData.reqDex or 0, gemData.reqInt or 0
	if s + d + i == 0 then return nil end
	if s >= d and s >= i then return "str" elseif d >= i then return "dex" end
	return "int"
end

local function iconOf(effect)
	local icon = effect and effect.icon
	if type(icon) == "string" and icon ~= "" then return icon end
	return nil
end

-- The gems of a skill's group as the game's skill panel shows them: the skill's own gem first, then the rest.
local function gemsOf(group, activeSkill)
	local src = activeSkill.activeEffect and activeSkill.activeEffect.srcInstance
	local active, rest = nil, { }
	for _, gem in ipairs(group.gemList or { }) do
		local data = gem.gemData
		local effect = (data and data.grantedEffect) or gem.grantedEffect
		if gem.enabled ~= false and effect then
			local info = {
				name = (data and data.name) or gem.nameSpec or effect.name or "",
				icon = iconOf(effect),
				level = gem.level,
				quality = gem.quality,
				colour = gemColour(data),
				support = effect.support and true or false,
			}
			if gem == src then active = info else rest[#rest + 1] = info end
		end
	end
	local effect = activeSkill.activeEffect
	active = active or { name = skillName(activeSkill), support = false }
	active.icon = iconOf(effect and effect.grantedEffect) or active.icon
	active.level = (effect and effect.level) or active.level
	active.active = true
	table.insert(rest, 1, active)
	return rest
end

--- The weapon sets a skill group can be used with, when that's not all of them.
local function weaponSetsOf(group)
	local count = build.itemsTab:GetWeaponSetCount()
	local sets, all = { }, true
	for set = 1, count do
		if group["set" .. set] ~= false then sets[#sets + 1] = set else all = false end
	end
	if all then return nil end
	return sets
end

local function skillList()
	local list = { }
	for gi, group in ipairs(build.skillsTab.socketGroupList) do
		if group.enabled ~= false and group.displaySkillList then
			for si, activeSkill in ipairs(group.displaySkillList) do
				local effect = activeSkill.activeEffect
				if effect and effect.grantedEffect then
					local sets = { }
					for i, set in ipairs(effect.grantedEffect.statSets or { }) do
						sets[#sets + 1] = { index = i, label = set.label or ("Set " .. i) }
					end
					local current = (build.mainSocketGroup == gi) and ((group.mainActiveSkill or 1) == si)
					list[#list + 1] = {
						group = gi,
						skill = si,
						name = skillName(activeSkill),
						groupLabel = group.displayLabel or group.label or "",
						statSets = sets,
						statSet = statSetOf(effect),
						main = current and true or false,
						fullDps = group.includeInFullDPS and true or false,
						slot = group.slot,
						gems = gemsOf(group, activeSkill),
						weaponSets = weaponSetsOf(group),
					}
				end
			end
		end
	end
	return list
end

---------------------------------------------------------------------------
-- Calls
---------------------------------------------------------------------------

local handlers = { }

--- The totals PoB saves in a build file (PlayerStat), as it works them out now: the side panel reads them once the
--- build's gems or items were changed in the app (the saved ones are the build's from before).
local function totals(out)
	local list = setmetatable({ }, { __jsontype = "object" })
	local function add(stat, value)
		if stat and type(value) == "number" and value == value and math.abs(value) < math.huge then list[stat] = value end
	end
	for _, s in ipairs(build.displayStats or { }) do
		if s.stat and not s.childStat then add(s.stat, out[s.stat]) end
	end
	for _, stat in ipairs(build.extraSaveStats or { }) do add(stat, out[stat]) end
	return list
end

--- The build's own numbers for the passive tree's before → after, kept until the next build loads.
local beforeCache = { }

function handlers.version()
	return { pob = launch.versionNumber, branch = launch.versionBranch, platform = launch.versionPlatform }
end

function handlers.load(args)
	if type(args.xml) ~= "string" or not args.xml:find("<PathOfBuilding") then
		error("That isn't a Path of Building build.")
	end
	if GlobalCache and GlobalCache.cachedData and wipeGlobalCache then wipeGlobalCache() end
	beforeCache = { }
	__mainObject__.main:SetMode("BUILD", false, args.name or "Build", args.xml)
	frame()
	if __mainObject__.promptMsg then
		local msg = tostring(__mainObject__.promptMsg)
		__mainObject__.promptMsg = nil
		error(msg)
	end
	local out = build.calcsTab.mainOutput or { }
	return {
		skills = skillList(),
		-- The skills with every gem, for the Skills tab (gems.lua).
		groups = handlers.gemGroups(),
		totals = totals(out),
		level = build.characterLevel,
		className = build.spec and build.spec.curClassName,
		ascendancy = build.spec and build.spec.curAscendClassName,
		treeVersion = build.spec and build.spec.treeVersion,
		mainDps = tonumber(out.CombinedDPS) or tonumber(out.TotalDPS) or 0,
	}
end

function handlers.skills()
	return skillList()
end

--- Parses an item the way PoB's "Create custom" box does.
local function parseItem(text)
	local item = new("Item"):Item(text)
	if not item.base then
		error("Path of Building couldn't read that item.")
	end
	item:BuildModList()
	return item
end

--- Sets which skill the next calculations treat as the main one; returns a function that puts it back.
local function useSkill(pick)
	local group = build.skillsTab.socketGroupList[pick.group]
	if not group or not group.displaySkillList then error("That skill isn't in the build any more.") end
	local activeSkill = group.displaySkillList[pick.skill or 1]
	if not activeSkill then error("That skill isn't in the build any more.") end
	local oldMain = group.mainActiveSkill
	group.mainActiveSkill = pick.skill or 1
	local src = activeSkill.activeEffect.srcInstance
	local id = activeSkill.activeEffect.grantedEffect.id
	local oldSets, oldSet
	if src and pick.statSet then
		oldSets = src.statSet
		oldSet = src.statSet and src.statSet[id]
		src.statSet = src.statSet or { }
		src.statSet[id] = pick.statSet
	end
	return activeSkill, function()
		group.mainActiveSkill = oldMain
		if src and pick.statSet then
			if oldSets then oldSets[id] = oldSet else src.statSet = nil end
		end
	end
end

--- One full calculation, as PoB's comparison tooltips do it; returns the
--- output and the main skill's flags (which sheet rows apply to it).
local function run(override)
	local calcs = build.calcsTab.calcs
	local env = calcs.initEnv(build, "CALCULATOR", override or { })
	env.triggerSourceCache = { }
	calcs.perform(env)
	local skill = env.player.mainSkill
	local effect = skill and skill.activeEffect
	local flags = effect and effect.statSet and effect.statSet.skillFlags or skill and skill.skillFlags or { }
	return env.player.output, flags, env
end

--- The weapon set a slot belongs to ("Weapon 1 Swap" is set 2); nil outside the weapon sets.
local function slotWeaponSet(slot)
	local s = slot and build.itemsTab.slots[slot]
	return s and s.weaponSet or nil
end

--- The weapon set a skill is worked out with: the new weapon's set when the
--- skill can be used with it (a weapon swap is about firing the skill with
--- that weapon), else the set PoB would use (the active one, or the one the
--- skill is tied to).
local function skillWeaponSet(groupIndex, itemSet)
	local group = build.skillsTab.socketGroupList[groupIndex]
	if itemSet and group and group["set" .. itemSet] ~= false then return itemSet end
	return group and build.skillsTab:GetSocketGroupWeaponSet(group) or nil
end

function handlers.compare(args)
	local item = args.item and parseItem(args.item) or nil
	local slot = args.slot
	if item and type(slot) ~= "string" then error("No slot to compare in.") end
	local itemSet = slotWeaponSet(slot)

	local result = { offence = { }, itemSet = itemSet, activeSet = build.itemsTab.activeItemSet.weaponSet }
	-- Defence and other stats come from the build's own main skill, with the
	-- new weapon's set in hand when it's a weapon.
	local baseOut, flags = run({ weaponSet = itemSet })
	local newOut = item and run({ repSlotName = slot, repItem = item, weaponSet = itemSet }) or baseOut
	result.defence = rows("defence", baseOut, newOut, flags, true)
	result.other = rows("other", baseOut, newOut, flags, false)

	for _, pick in ipairs(args.skills or { }) do
		local ok, err = pcall(function()
			local activeSkill, restore = useSkill(pick)
			local okRun, res = pcall(function()
				local set = skillWeaponSet(pick.group, itemSet)
				local before, skillFlags = run({ mainSocketGroup = pick.group, weaponSet = set })
				local after = item and run({ mainSocketGroup = pick.group, repSlotName = slot, repItem = item, weaponSet = set }) or before
				return {
					group = pick.group,
					skill = pick.skill or 1,
					statSet = pick.statSet,
					weaponSet = set,
					name = skillName(activeSkill),
					rows = rows("offence", before, after, skillFlags, true),
				}
			end)
			restore()
			if not okRun then error(res, 0) end
			result.offence[#result.offence + 1] = res
		end)
		if not ok then
			result.offence[#result.offence + 1] = { group = pick.group, skill = pick.skill or 1, statSet = pick.statSet, error = tostring(err) }
		end
	end
	if item then
		result.item = { name = item.name, base = item.baseName, rarity = item.rarity }
	end
	return result
end

---------------------------------------------------------------------------
-- Passive tree edits (the Path of Building page's tree)
---------------------------------------------------------------------------
--
-- The app keeps the edited passives itself (as a list of nodes with their
-- weapon sets and picks) and sends them with each call: the build's own
-- passives are put back at the end of every call, so Compare and everything
-- else always see the build as it was loaded. Taking and dropping passives
-- is PoB's own (AllocNode, DeallocNode), so paths, weapon set rules and
-- attribute picks are as in PoB.

local ATTRIBUTE_NAMES = { str = "Strength", dex = "Dexterity", int = "Intelligence" }
local ATTRIBUTE_KEYS = { Strength = "str", Dexterity = "dex", Intelligence = "int" }

local function object(t)
	return setmetatable(t, { __jsontype = "object" })
end

--- The spec's passives as the app keeps them.
local function specState(spec)
	local nodes, sets, attributes, variants = { }, object({ }), object({ }), object({ })
	for id, node in pairs(spec.allocNodes) do
		nodes[#nodes + 1] = id
		if node.allocMode and node.allocMode ~= 0 then sets[tostring(id)] = node.allocMode end
	end
	table.sort(nodes)
	for id, o in pairs(spec.hashOverrides or { }) do
		if spec.allocNodes[id] then
			if o.isAttribute and o.dn then
				attributes[tostring(id)] = ATTRIBUTE_KEYS[o.dn] or o.dn
			elseif o.isMultipleChoiceVariant and o.variantEffectId then
				variants[tostring(id)] = o.variantEffectId
			end
		end
	end
	return { nodes = nodes, weaponSets = sets, attributes = attributes, variants = variants }
end

--- Puts passives the app kept on the spec, as PassiveSpec:Load does.
local function applyState(spec, s)
	local hashList, sets, variants = { }, { }, { }
	for _, id in ipairs(s.nodes or { }) do hashList[#hashList + 1] = tonumber(id) end
	for id, set in pairs(s.weaponSets or { }) do sets[tonumber(id)] = tonumber(set) end
	for id, effect in pairs(s.variants or { }) do
		local nodeId = tonumber(id)
		if nodeId and spec:SwitchVariantNode(nodeId, tonumber(effect)) then variants[nodeId] = spec.hashOverrides[nodeId] end
	end
	local masteries = { }
	for k, v in pairs(spec.masterySelections or { }) do masteries[k] = v end
	spec:ImportFromNodeList(nil, spec.curClassId, spec.curAscendClassId, spec.secondaryAscendClassId, hashList, sets, variants, masteries)
	for id, name in pairs(s.attributes or { }) do
		local nodeId = tonumber(id)
		local index = nodeId and spec:GetAttributeIndexForNodeId(nodeId, ATTRIBUTE_NAMES[name] or name) or 0
		if index > 0 then spec:SwitchAttributeNode(nodeId, index) end
	end
	spec:BuildAllDependsAndPaths()
end

--- Where each passive not taken would be reached from (the next passive on its way to the taken ones),
--- what drops with each taken one, and the weapon set passives a tree point taken through them moves
--- onto the tree (PoB's GetEffectiveAllocationPath): the tree's path preview.
local function pathHints(spec)
	local nextOf, depends, promotes = object({ }), object({ }), object({ })
	for id, node in pairs(spec.nodes) do
		if node.alloc then
			if node.depends and #node.depends > 1 then
				local list = { }
				for _, dep in ipairs(node.depends) do
					if dep ~= node then list[#list + 1] = dep.id end
				end
				depends[tostring(id)] = list
			end
		elseif node.path and #node.path > 0 then
			local step = node.path[2] or node.pathRoot
			nextOf[tostring(id)] = (step and step ~= node) and step.id or 0
			local root = node.pathRoot
			local key = root and tostring(root.id)
			if root and root ~= node and root.alloc and (root.allocMode or 0) ~= 0 and not promotes[key] then
				local rootPath = spec:GetAllocationPath(root, root.allocMode, true, root) or { root }
				local list = { }
				for _, n in ipairs(rootPath) do list[#list + 1] = n.id end
				promotes[key] = list
			end
		end
	end
	return nextOf, depends, promotes
end

--- Points used and how many there are, as PoB's top bar counts them.
local function pointsOf(spec)
	local used, ascUsed, _, _, set1, set2, set3 = spec:CountAllocNodes()
	local out = build.calcsTab.mainOutput or { }
	local sets = { set1 or 0, set2 or 0, set3 or 0 }
	local count = math.max(build.itemsTab:GetWeaponSetCount(), (set3 or 0) > 0 and 3 or 2)
	-- A weapon set passive is paid for once for a node in every set: only the most used set costs points.
	local shared, most = 0, 0
	for set = 1, count do
		shared = shared + sets[set]
		most = math.max(most, sets[set])
	end
	shared = shared - most
	local maxSets = build.maxWeaponSets or 24
	return {
		used = used - shared,
		max = 99 + maxSets + (tonumber(out.ExtraPoints) or 0),
		ascendancy = ascUsed,
		ascendancyMax = 8,
		weaponSet1 = sets[1],
		weaponSet2 = sets[2],
		weaponSetMax = maxSets + (tonumber(out.PassivePointsToWeaponSetPoints) or 0),
	}
end

--- Puts jewels in sockets for a calculation ({ [socket node id] = item text, or "" for none}); returns a function that puts the build's own back.
local function placeJewels(placements)
	local itemsTab = build.itemsTab
	local spec = build.spec
	local undo, nextId = { }, 1000000
	for id in pairs(itemsTab.items) do nextId = math.max(nextId, id + 1) end
	for key, text in pairs(placements or { }) do
		local nodeId = tonumber(key)
		local slot = nodeId and itemsTab.slots["Jewel " .. nodeId]
		if slot then
			local item
			if type(text) == "string" and text ~= "" then
				item = parseItem(text)
				if item.type ~= "Jewel" then error("That isn't a jewel: " .. tostring(item.name), 0) end
				item.id = nextId
				itemsTab.items[nextId] = item
				nextId = nextId + 1
			end
			undo[#undo + 1] = { slot = slot, nodeId = nodeId, selItemId = slot.selItemId, jewel = spec.jewels[nodeId], item = item }
			slot.selItemId = item and item.id or 0
			spec.jewels[nodeId] = item and item.id or nil
		end
	end
	return function()
		for i = #undo, 1, -1 do
			local u = undo[i]
			u.slot.selItemId = u.selItemId
			spec.jewels[u.nodeId] = u.jewel
			if u.item then itemsTab.items[u.item.id] = nil end
		end
	end
end

--- One skill (or the build as it is, without a pick): its output, worked out with the set it's used with.
local function runPick(pick)
	if not pick then return run({ }) end
	local _, restore = useSkill(pick)
	local ok, out, flags = pcall(run, { mainSocketGroup = pick.group, weaponSet = skillWeaponSet(pick.group, nil) })
	restore()
	if not ok then error(out, 0) end
	return out, flags
end

local function cachedBefore(key, pick)
	local hit = beforeCache[key]
	if not hit then
		local ok, out, flags = pcall(runPick, pick)
		hit = ok and { out = out, flags = flags } or { error = tostring(out) }
		beforeCache[key] = hit
	end
	if hit.error then error(hit.error, 0) end
	return hit.out, hit.flags
end

--- The passive tree's calculations, the spec already edited: before (the build as loaded) and after.
local function treeSheet(args, before)
	local result = { offence = { } }
	local restoreJewels = placeJewels(args.jewels)
	local ok, err = pcall(function()
		local baseOut, flags = before.base.out, before.base.flags
		local newOut = run({ })
		result.defence = rows("defence", baseOut, newOut, flags, true)
		result.other = rows("other", baseOut, newOut, flags, false)
		for _, pick in ipairs(args.skills or { }) do
			local entry = before.skills[#result.offence + 1]
			local okPick, res = pcall(function()
				if entry.error then error(entry.error, 0) end
				local after = runPick(pick)
				local group = build.skillsTab.socketGroupList[pick.group]
				local activeSkill = group and group.displaySkillList and group.displaySkillList[pick.skill or 1]
				return {
					group = pick.group,
					skill = pick.skill or 1,
					statSet = pick.statSet,
					weaponSet = skillWeaponSet(pick.group, nil),
					name = activeSkill and skillName(activeSkill) or nil,
					rows = rows("offence", entry.out, after, entry.flags, true),
				}
			end)
			result.offence[#result.offence + 1] = okPick and res or { group = pick.group, skill = pick.skill or 1, statSet = pick.statSet, error = tostring(res) }
		end
	end)
	restoreJewels()
	if not ok then error(err, 0) end
	return result
end

--- The build's own numbers (before any edit), for each pick.
local function treeBefore(args)
	local before = { skills = { } }
	local out, flags = cachedBefore("base")
	before.base = { out = out, flags = flags }
	for _, pick in ipairs(args.skills or { }) do
		local key = string.format("%d:%d:%s", pick.group or 0, pick.skill or 1, tostring(pick.statSet or ""))
		local ok, o, f = pcall(cachedBefore, key, pick)
		before.skills[#before.skills + 1] = ok and { out = o, flags = f } or { error = tostring(o) }
	end
	return before
end

--- args: draft (passives as the app keeps them; the build's own when left out), edit
--- ({ op = "alloc" | "dealloc" | "attribute", node, mode = 0 | 1 | 2, attribute = "str" | "dex" | "int" }),
--- hints (the path preview, default on), calc (work out before → after: skills, jewels).
function handlers.passives(args)
	local spec = build.spec
	if not spec then error("This build has no passive tree.", 0) end
	local undo = spec:CreateUndoState()
	local oldMode, oldAttribute = spec.allocMode, spec.attributeIndex
	local result = { }
	local ok, err = pcall(function()
		local before = args.calc and treeBefore(args) or nil
		if args.draft then applyState(spec, args.draft) end
		local edit = args.edit
		if edit then
			local node = spec.nodes[tonumber(edit.node) or -1]
			if not node then error("That passive isn't on this tree.", 0) end
			if edit.op == "alloc" then
				if not node.alloc then
					spec.allocMode = tonumber(edit.mode) or 0
					-- The path's attribute passives get the attribute picked (PoB's default is Strength);
					-- every attribute passive lists Strength, Dexterity, Intelligence first.
					spec.attributeIndex = ({ str = 1, dex = 2, int = 3 })[edit.attribute] or 1
					spec:AllocNode(node)
					result.taken = node.alloc and true or false
				end
			elseif edit.op == "dealloc" then
				if node.alloc and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then spec:DeallocNode(node) end
			elseif edit.op == "attribute" then
				if node.alloc and node.isAttribute then
					local index = spec:GetAttributeIndexForNodeId(node.id, ATTRIBUTE_NAMES[edit.attribute] or tostring(edit.attribute))
					if index > 0 then
						spec:SwitchAttributeNode(node.id, index)
						spec:BuildAllDependsAndPaths()
					end
				end
			else
				error("Unknown edit: " .. tostring(edit.op), 0)
			end
		end
		result.state = specState(spec)
		result.points = pointsOf(spec)
		if args.hints ~= false then result.next, result.depends, result.promotes = pathHints(spec) end
		if before then result.sheet = treeSheet(args, before) end
	end)
	spec.allocMode, spec.attributeIndex = oldMode, oldAttribute
	spec:RestoreUndoState(undo)
	if not ok then error(err, 0) end
	return result
end

---------------------------------------------------------------------------
-- Changes to the build's gems and items: the build as imported against the build as changed
---------------------------------------------------------------------------
--
-- PoB has one build loaded at a time, and the changed build is a build of its
-- own (its XML with the changes in it). So the imported build's numbers are
-- kept here under a key while it's loaded (snapshot), and the changed one is
-- compared with them once that is loaded (versus).

--- key -> { base = { out, flags }, picks = { ["group:skill:statSet"] = { out, flags } or { error } } }
local snapshots, snapshotOrder = { }, { }
local SNAPSHOTS_MAX = 3

local function pickKey(pick)
	return string.format("%d:%d:%s", pick.group or 0, pick.skill or 1, tostring(pick.statSet or ""))
end

--- args: key, skills (picks). Keeps the loaded build's numbers under the key.
function handlers.snapshot(args)
	local snap = snapshots[args.key]
	if not snap then
		snap = { picks = { } }
		snapshots[args.key] = snap
		snapshotOrder[#snapshotOrder + 1] = args.key
		if #snapshotOrder > SNAPSHOTS_MAX then snapshots[table.remove(snapshotOrder, 1)] = nil end
	end
	if not snap.base then
		local out, flags = runPick(nil)
		snap.base = { out = out, flags = flags }
	end
	for _, pick in ipairs(args.skills or { }) do
		local key = pickKey(pick)
		if not snap.picks[key] then
			local ok, out, flags = pcall(runPick, pick)
			snap.picks[key] = ok and { out = out, flags = flags } or { error = tostring(out) }
		end
	end
	return { kept = true }
end

--- args: key (a snapshot's), pairs ({ before = pick or nil for a skill the build didn't have, after = pick }).
--- The sheet of the loaded build against the snapshot, as compare answers it.
function handlers.versus(args)
	local snap = snapshots[args.key]
	if not snap then error("The build's own numbers are gone.", 0) end
	local newOut, newFlags = runPick(nil)
	local flags = { }
	for k, v in pairs(snap.base.flags or { }) do flags[k] = v end
	for k, v in pairs(newFlags or { }) do flags[k] = flags[k] or v end
	local result = { offence = { } }
	result.defence = rows("defence", snap.base.out, newOut, flags, true)
	result.other = rows("other", snap.base.out, newOut, flags, false)
	for _, pair in ipairs(args.pairs or { }) do
		local pick = pair.after
		local ok, res = pcall(function()
			local was = pair.before and snap.picks[pickKey(pair.before)] or nil
			if was and was.error then was = nil end
			local after, afterFlags = runPick(pick)
			local group = build.skillsTab.socketGroupList[pick.group]
			local activeSkill = group and group.displaySkillList and group.displaySkillList[pick.skill or 1]
			local both = { }
			for k, v in pairs(was and was.flags or { }) do both[k] = v end
			for k, v in pairs(afterFlags or { }) do both[k] = both[k] or v end
			return {
				group = pick.group,
				skill = pick.skill or 1,
				statSet = pick.statSet,
				weaponSet = skillWeaponSet(pick.group, nil),
				name = activeSkill and skillName(activeSkill) or nil,
				rows = rows("offence", was and was.out or { }, after, both, true),
			}
		end)
		result.offence[#result.offence + 1] = ok and res or { group = pick.group, skill = pick.skill or 1, statSet = pick.statSet, error = tostring(res) }
	end
	return result
end

-- The Skills tab's gems have their own file.
local shared = {
	build = function() return build end,
	iconOf = iconOf,
	gemColour = gemColour,
	skillName = skillName,
	weaponSetsOf = weaponSetsOf,
	runPick = runPick,
	run = run,
	useSkill = useSkill,
	parseItem = parseItem,
	placeJewels = placeJewels,
}
assert(loadfile(appDir .. "/gems.lua"))(handlers, shared)

-- So have the "Players like you" tab's numbers (it uses gems.lua's newGem too).
dofile(appDir .. "/players.lua")(handlers, shared)

---------------------------------------------------------------------------
-- Jewel maker: PoB's jewel bases, the mods each can roll, the unique jewels
---------------------------------------------------------------------------

-- A jewel line with its ranges set to their top roll and its tags taken off, for asking PoB whether it understands it.
local function sampleLine(line)
	line = line:gsub("{[^}]*}", "")
	line = line:gsub("%((%-?[%d%.]+)%-(%-?[%d%.]+)%)", "%2")
	return line
end

-- Whether PoB's mod parser understands the whole line (it then counts it in its numbers).
local function understood(line)
	local mods, extra = modLib.parseMod(sampleLine(line))
	return mods ~= nil and not extra
end

--- What the jewel maker offers: every jewel base, the modifiers jewels roll (with the bases they roll on), corruption
--- implicits, the unique jewels as PoB keeps them (raw text with variants), and the Affinities some of them grant.
--- Each modifier says whether PoB understands it, so the maker can say which lines count in the numbers.
function handlers.jewelData()
	local bases, mods, corrupted, uniques, affinities = { }, { }, { }, { }, setmetatable({ }, { __jsontype = "object" })
	for name, base in pairs(data.itemBases) do
		if base.type == "Jewel" then
			local tags = { }
			for tag, on in pairs(base.tags or { }) do
				if on then tags[#tags + 1] = tag end
			end
			table.sort(tags)
			bases[#bases + 1] = { name = base.name or name, tags = tags, radius = base.subType == "Radius" or nil }
		end
	end
	table.sort(bases, function(a, b) return a.name < b.name end)
	local function weighted(mod)
		local keys = { }
		for i, key in ipairs(mod.weightKey or { }) do
			if (mod.weightVal and mod.weightVal[i] or 0) > 0 then keys[#keys + 1] = key end
		end
		return keys
	end
	local function linesOf(mod)
		local lines, ok = { }, true
		for _, line in ipairs(mod) do
			lines[#lines + 1] = line
			ok = ok and understood(line)
		end
		return lines, ok
	end
	for id, mod in pairs(data.itemMods.Jewel or { }) do
		local keys = weighted(mod)
		if #keys > 0 and (mod.type == "Prefix" or mod.type == "Suffix") then
			local lines, ok = linesOf(mod)
			mods[#mods + 1] = { id = id, type = mod.type, affix = mod.affix, lines = lines, ok = ok, group = mod.group, level = mod.level, keys = keys, tags = mod.modTags }
		end
	end
	table.sort(mods, function(a, b) return a.id < b.id end)
	for id, mod in pairs(data.itemMods.Corruption or { }) do
		local keys = weighted(mod)
		local forJewels = false
		for _, key in ipairs(keys) do
			if key:match("jewel") then forJewels = true end
		end
		if forJewels then
			local lines, ok = linesOf(mod)
			corrupted[#corrupted + 1] = { id = id, lines = lines, ok = ok, group = mod.group, keys = keys, tags = mod.modTags }
		end
	end
	table.sort(corrupted, function(a, b) return a.id < b.id end)
	local flavours = { }
	for _, entry in pairs(data.flavourText or { }) do
		if type(entry) == "table" and entry.name and type(entry.text) == "table" and not flavours[entry.name] then
			flavours[entry.name] = table.concat(entry.text, "\n")
		end
	end
	-- PoB's jewel list, then the jewels PoB builds from game data (Megalomaniac, Prism of Belief...).
	local jewelBases, raws = { }, { }
	for _, b in ipairs(bases) do jewelBases[b.name] = true end
	for _, raw in ipairs(data.uniques.jewel or { }) do raws[#raws + 1] = raw end
	for _, raw in ipairs(data.uniques.generated or { }) do
		local baseName = raw:match("^%s*[^\n]+\n%s*([^\n]-)%s*\n")
		if baseName and jewelBases[baseName] then raws[#raws + 1] = raw end
	end
	for _, raw in ipairs(raws) do
		local name = raw:match("^%s*([^\n]+)")
		for line in raw:gmatch("[^\n]+") do
			local affinity = line:gsub("{[^}]*}", ""):lower():match("^grants (.+ affinity)$")
			if affinity and data.affinities[affinity] and not affinities[affinity] then
				local a = data.affinities[affinity]
				local lines = { }
				for _, l in ipairs(a) do
					if l ~= "" then lines[#lines + 1] = { text = l, ok = understood(l) } end
				end
				affinities[affinity] = { tag = a.tag, lines = lines }
			end
		end
		uniques[#uniques + 1] = { raw = raw, flavour = name and flavours[name] or nil }
	end
	return { bases = bases, mods = mods, corrupted = corrupted, uniques = uniques, affinities = affinities }
end

--- A jewel as PoB reads it: {text} -> its name, base, radius and limit, and each modifier line with whether PoB
--- understands it (a line it doesn't changes none of its numbers; one it reads but that only describes the item, such
--- as "Historic", counts as understood). Lines spread over two rows come back as one.
function handlers.jewelCheck(args)
	local text = type(args.text) == "string" and args.text or ""
	local item = new("Item"):Item(text)
	if not item.base or item.base.type ~= "Jewel" then error("That isn't a jewel.", 0) end
	local lines = { }
	local function add(list, place)
		for _, modLine in ipairs(list or { }) do
			if modLine.line and modLine.line ~= "" then
				lines[#lines + 1] = { text = modLine.line, place = place, ok = not modLine.extra }
			end
		end
	end
	add(item.enchantModLines, "implicit")
	add(item.implicitModLines, "implicit")
	add(item.explicitModLines, "explicit")
	local radius = item.jewelRadiusIndex and data.jewelRadius[item.jewelRadiusIndex]
	return {
		name = item.title or item.name, base = item.baseName, rarity = item.rarity, corrupted = item.corrupted or nil,
		radius = radius and radius.label or item.jewelRadiusLabel, limit = item.limit, lines = lines,
	}
end

---------------------------------------------------------------------------
-- Item maker: item-maker.lua adds itemData and itemCheck
---------------------------------------------------------------------------

dofile(appDir .. "/item-maker.lua")(handlers, { understood = understood, build = function() return build end })

--- Entry point for the host: op name and JSON arguments in, JSON out.
function POE2PC_CALL(op, argsJson)
	local handler = handlers[op]
	if not handler then
		return json.encode({ ok = false, error = "Unknown call: " .. tostring(op) })
	end
	local args = { }
	if argsJson and argsJson ~= "" then
		local decoded, _, err = json.decode(argsJson)
		if err then return json.encode({ ok = false, error = "Bad arguments: " .. tostring(err) }) end
		args = decoded or { }
	end
	local ok, res = xpcall(function() return handler(args) end, function(e)
		return { message = tostring(e), trace = debug.traceback("", 2) }
	end)
	if ok then
		return json.encode({ ok = true, result = res })
	end
	return json.encode({ ok = false, error = res.message, trace = res.trace })
end
