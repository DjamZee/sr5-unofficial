// Psychometry metamagic (Street Grimoire p. 146-147). Pure rules, no Foundry.
// Test: Assensing + Intuition + initiate grade [Astral], modified by the Psychometry Table (p. 146)

function normalized(name){
  return String(name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim()
}

// Recognised by its name in French or in English, like the blood metamagics (blood-magic-rules.js): the items
// copied into a world carry no system key
const NAMES = ["psychometrie", "psychometry"]

export function isPsychometry(item){
  if (item?.type !== "itemMetamagic") return false
  return [item?.name, item?.flags?.sr5?.nameVO].map(normalized).some(n => NAMES.includes(n))
}

export function knowsPsychometry(actor){
  return !!actor?.items?.some?.(i => isPsychometry(i))
}

// Time since the imprint (p. 146): each further decade beyond the first adds -2
export const PSYCHOMETRY_TIMES = {
  day: 0, week: -2, month: -4, year: -6, decade: -8,
}
export const PSYCHOMETRY_PER_EXTRA_DECADE = -2

// The boxes of the table (p. 146)
export const PSYCHOMETRY_BOXES = {
  strongLink: 2,          // the object is by nature strongly linked to the imprint
  initiateConnection: 2,  // the initiate had a strong connection to the object when the imprint was formed
  violence: 3,            // the imprint recorded violence or strong emotions
  violentDeath: 4,        // the imprint recorded a violent death
  largePlace: -2,         // the object is a place over 500 km²
  signatureErased: -1,    // the astral signature was erased (SR5 p. 315)
}
export const PSYCHOMETRY_PER_EXTRA_IMPRINT = -1
export const PSYCHOMETRY_PER_ATTEMPT = -2

const count = v => Math.max(0, Math.floor(Number(v) || 0))

/**
 * The dice pool modifiers of the Psychometry Table, one entry per line that applies.
 * state: { time, extraDecades, boxes: {key: bool}, focus: {checked, rating}, purification: {checked, force},
 *          extraImprints, attempts }
 * Returns [{key, value, count?}]
 */
export function psychometryModifiers(state = {
}){
  const mods = []
  const time = PSYCHOMETRY_TIMES[state.time] !== undefined ? state.time : "day"
  if (PSYCHOMETRY_TIMES[time]) mods.push({
    key: `time_${time}`, value: PSYCHOMETRY_TIMES[time]
  })
  //"Per additional decade" only follows the decade line
  const decades = time === "decade" ? count(state.extraDecades) : 0
  if (decades) mods.push({
    key: "extraDecades", value: decades * PSYCHOMETRY_PER_EXTRA_DECADE, count: decades
  })
  for (const [key, value] of Object.entries(PSYCHOMETRY_BOXES)) if (state.boxes?.[key]) mods.push({
    key, value
  })
  //A bonded focus: + its rating, the highest one for several foci (only for the imprints of its owner, note **)
  const focus = count(state.focus?.rating)
  if (state.focus?.checked && focus) mods.push({
    key: "focus", value: focus
  })
  //Purification used (Purification ritual, p. 134): - its Force
  const force = count(state.purification?.force)
  if (state.purification?.checked && force) mods.push({
    key: "purification", value: -force
  })
  const imprints = count(state.extraImprints)
  if (imprints) mods.push({
    key: "extraImprints", value: imprints * PSYCHOMETRY_PER_EXTRA_IMPRINT, count: imprints
  })
  const attempts = count(state.attempts)
  if (attempts) mods.push({
    key: "attempts", value: attempts * PSYCHOMETRY_PER_ATTEMPT, count: attempts
  })
  return mods
}

export function psychometryTotal(state){
  return psychometryModifiers(state).reduce((t, m) => t + m.value, 0)
}

// Information obtained (p. 146): 0, 1, 2, 3, 4+ hits
export function psychometryInfoLevel(hits){
  return Math.min(4, count(hits))
}
