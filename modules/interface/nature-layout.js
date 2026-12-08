/**
 * Default layout by nature — a character (actorPc) or a grunt (actorGrunt) shows only the tabs and blocks it uses
 * (DjamZ, 06/12). The default layout of its sheet, with what its nature does not need marked `hidden`: the GM shows
 * it again in the sheet configuration dialog, and saving there makes it a manual choice (customLayout).
 *
 * The nature is read on the data, never on the name:
 *  - Awakened: magicType (magician, aspectedMagician, adept, mysticalAdept), natural Magic above 0, or a magic item;
 *  - Emerged: active special attribute « resonance », natural Resonance above 0, or a complex form, echo or sprite;
 *  - critter: the sheet preference tabBiography.critterBiography (the box the compendium reads);
 *  - metahuman: not a critter, metatype human, elf, dwarf, ork or troll, or no metatype at all and no critter power
 *    (nothing stated = human, arbitrage de DjamZ du 05/11).
 * Rules:
 *  1. not Awakened: tabs Magic (sidebar) and Magician (main) hidden;
 *  2. not Emerged: tab Technomancer hidden;
 *  3. magician, aspected magician: blocks Powers, Adept powers, Power points hidden; adept: Spells, Preparations,
 *     Rituals, Summoned spirits and Powers hidden; mystical adept, Awakened without a type, Awakened critter: kept;
 *  4. actorPc metahuman: block Critter biography hidden; critter: block Biography hidden; neither readable: kept.
 * A block with something in it is never hidden; a tab to hide that holds such a block stays, its empty blocks hidden.
 */
import {
  getDefaultLayout
} from './default-layout.js'

const NATURE_SHEETS = {
  SR5ActorSheet: 'actorPc', SR5GruntSheet: 'actorGrunt'
}
const MAGIC_TYPES = ['magician', 'aspectedMagician', 'adept', 'mysticalAdept']
const METATYPES = ['human', 'elf', 'dwarf', 'ork', 'troll']
const METATYPE_WORDS = /^(humaine?|elfe|naine?|ork|orque|troll|human|elf|dwarf|orc)\b/i
// What each block lists (characterSheet.js)
export const BLOCK_ITEMS = {
  spells: ['itemSpell'], adeptPowers: ['itemAdeptPower'], summonedSpirits: ['itemSpirit'], foci: ['itemFocus'],
  preparations: ['itemPreparation'], rituals: ['itemRitual'], powers: ['itemPower'], metamagics: ['itemMetamagic'],
  complexForms: ['itemComplexForm'], spriteItems: ['itemSprite'], echoes: ['itemEcho'], adeptPowerPoint: ['itemAdeptPower'],
}
const MAGIC_ITEMS = ['itemSpell', 'itemAdeptPower', 'itemMetamagic', 'itemPreparation', 'itemRitual', 'itemSpirit',
  'itemTradition', 'itemMentorSpirit']
const RESONANCE_ITEMS = ['itemComplexForm', 'itemEcho', 'itemSprite']

const num = v => (typeof v === 'number' ? v : Number(v) || 0)

/**
 * The nature of an actor, read on its data.
 * @param {object} actor  An actor document, or plain data { type, system, items: [{ type }] }
 */
export function actorNature(actor) {
  const s = actor?.system ?? {
  }
  const counts = {
  }
  for (const i of actor?.items ?? []) if (i?.type) counts[i.type] = (counts[i.type] ?? 0) + 1
  const has = types => types.some(t => counts[t])
  const rawType = s.magic?.magicType ?? ''
  const magicType = MAGIC_TYPES.includes(rawType) ? rawType : ''
  // The source keeps natural.value at 0 (prepareData computes it from base): read the higher of the two, so that an
  // unprepared source (compendium index, import, tests) reads like the prepared actor (relecture d'Aurore#6714)
  const natural = key => Math.max(num(s.specialAttributes?.[key]?.natural?.value), num(s.specialAttributes?.[key]?.natural?.base))
  const awakened = !!magicType || natural('magic') > 0 || has(MAGIC_ITEMS)
  const emerged = rawType === 'technomancer' || s.activeSpecialAttribute === 'resonance' ||
    natural('resonance') > 0 || has(RESONANCE_ITEMS)
  const critter = s.sheetPreferences?.tabBiography?.critterBiography === true
  const metatype = s.biography?.metatype || s.biography?.characterMetatype || ''
  const metaText = String(s.biography?.metatype ?? '').trim()
  let bio = 'unknown'
  if (critter) bio = 'critter'
  else if (METATYPES.includes(metatype) || METATYPE_WORDS.test(metaText)) bio = 'metahuman'
  else if (!metatype && !counts.itemPower) bio = 'metahuman'
  return {
    counts, magicType, awakened, emerged, bio
  }
}

/** What the rules want hidden: « T:<tab>@<panel> » and « B:<block> » keys. */
export function natureHidden(actorType, nature) {
  const want = new Set()
  if (!nature.awakened) {
    want.add('T:Magic@SIDEBAR'); want.add('T:Magician@MAIN')
  }
  if (!nature.emerged) want.add('T:Technomancer@MAIN')
  // An Awakened critter keeps all its magic (Élise)
  const magicKept = nature.bio === 'critter' && nature.awakened
  if (!magicKept && ['magician', 'aspectedMagician'].includes(nature.magicType)) ['adeptPowers', 'powers', 'adeptPowerPoint'].forEach(b => want.add('B:' + b))
  if (!magicKept && nature.magicType === 'adept') ['spells', 'preparations', 'rituals', 'summonedSpirits', 'powers'].forEach(b => want.add('B:' + b))
  if (actorType === 'actorPc') {
    if (nature.bio === 'metahuman') want.add('B:critterBiography')
    if (nature.bio === 'critter') want.add('B:biography')
  }
  return want
}

const blockFull = (id, nature) => (BLOCK_ITEMS[id] ?? []).some(t => nature.counts[t])

/**
 * The default layout of a sheet, with what the nature of the actor does not use marked hidden.
 * Without an actor, or for a sheet other than the character's and the grunt's: the plain default layout.
 * @param {string} sheetName  Sheet class name (SR5ActorSheet, SR5GruntSheet…)
 * @param {object} [actor]
 */
export function getNatureLayout(sheetName, actor) {
  const layout = getDefaultLayout(sheetName)
  const actorType = NATURE_SHEETS[sheetName]
  if (!actor || !actorType || actor.type !== actorType) return layout
  const nature = actorNature(actor)
  const want = natureHidden(actorType, nature)
  for (const panel of layout.panels) for (const tab of panel.tabs) {
    if (want.has(`T:${tab.label}@${panel.label}`)) {
      // The Powers of the Technomancer tab are also those of the Magician tab, which stays as soon as they are not
      // empty: they do not hold the Technomancer tab
      const full = tab.blocks.filter(b => blockFull(b.id, nature) && !(tab.label === 'Technomancer' && b.id === 'powers'))
      if (!full.length) tab.hidden = true
      else for (const b of tab.blocks) if (!blockFull(b.id, nature)) b.hidden = true
    }
    for (const b of tab.blocks) if (want.has('B:' + b.id) && !blockFull(b.id, nature)) b.hidden = true
  }
  return layout
}

/** Hidden keys of a layout, as written in the flag panneauxAuto. */
export function hiddenKeys(layout) {
  const keys = new Set()
  for (const panel of layout?.panels ?? []) {
    if (panel.hidden) keys.add('P:' + panel.label)
    for (const tab of panel.tabs ?? []) {
      if (tab.hidden) keys.add(`T:${tab.label}@${panel.label}`)
      for (const b of tab.blocks ?? []) if (b.hidden) keys.add('B:' + b.id)
    }
  }
  return [...keys].sort().join(' ')
}

/**
 * The customLayout written by the « panneaux-fiches » script of the modules (Ludivine, 06/12) goes back to the
 * layout by nature: recognised by its flag flags.sr5.panneauxAuto, and only while its hidden keys are still exactly
 * those of the flag, its panels and tabs the default ones and no block carries the uid the dialog gives on saving.
 * Anything else is a manual choice and stays. In place, on the raw source of an actor (Actor.migrateData).
 * @returns {boolean} true when the source was changed
 */
export function migrateScriptLayout(source) {
  const flag = source?.flags?.sr5?.panneauxAuto
  if (!flag) return false
  const layout = source.system?.sheetPreferences?.customLayout
  const isDefault = entry => /^default-\d+$/.test(entry?.id ?? '')
  // The hidden keys: a string joined by spaces (adventures and campaigns) or an array (Megapack, whose Lite refuses
  // a text of more than 120 characters, verify-lite)
  const masques = Array.isArray(flag.masques) ? [...flag.masques].map(String).sort().join(' ') : flag.masques
  const untouched = flag.version === 1 && layout?.panels?.length &&
    layout.panels.every(p => isDefault(p) && (p.tabs ?? []).every(t => isDefault(t) && (t.blocks ?? []).every(b => !b.uid))) &&
    hiddenKeys(layout) === masques
  if (untouched) source.system.sheetPreferences.customLayout = {
  }
  // The flag only served to recognise the copy: a copy changed by hand keeps no mark either
  if (layout?.panels?.length || untouched) {
    delete source.flags.sr5.panneauxAuto
    return true
  }
  return false
}
