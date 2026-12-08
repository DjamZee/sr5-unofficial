// The system's own mark on an active effect ("prone", "cover", "noAction", "initiativeMode"…) lives in
// flags.sr5.origin. It used to live in the effect's origin field, which Foundry V14 keeps for a document UUID
// only: there a free text origin is set to null, and its text moved to flags.core.originText (measured in
// 14.371, on world actors, on the Lite's compendium and on new effects). The system's flag is read first; then the
// core's originText (V14), then an origin still in free text (V13, a world not yet migrated, a test double). An
// origin that is a real UUID is never taken for a mark.

// A status key never holds a dot, a document UUID always does ("Actor.x", "Compendium.sr5.y.Item.z")
export function isUuidOrigin(origin) {
  return typeof origin === "string" && origin.includes(".")
}

// The mark an effect carries the old way: the text V14 kept in flags.core.originText, or a free text origin
export function legacyOrigin(effect) {
  const kept = effect?.flags?.core?.originText
  if (typeof kept === "string" && kept && !isUuidOrigin(kept)) return kept
  const origin = effect?.origin
  if (typeof origin === "string" && origin && !isUuidOrigin(origin)) return origin
  return undefined
}

// The mark of an effect (a document, its source data or a plain object), or undefined
export function effectOrigin(effect) {
  const flag = effect?.flags?.sr5?.origin
  if (typeof flag === "string" && flag) return flag
  return legacyOrigin(effect)
}

// Whether an effect carries a given mark
export function hasEffectOrigin(effect, origin) {
  return !!origin && effectOrigin(effect) === origin
}

// The first effect of a list (an actor's effects collection or an array) that carries the mark
export function findEffectByOrigin(effects, origin) {
  for (const effect of effects ?? []) if (hasEffectOrigin(effect, origin)) return effect
  return undefined
}

// Every effect of a list that carries the mark
export function filterEffectsByOrigin(effects, origin) {
  return Array.from(effects ?? []).filter(effect => hasEffectOrigin(effect, origin))
}

// Writes the mark of an effect's data into flags.sr5.origin, in place, and returns the data. The free text
// origin is kept beside it: V13 and the modules that still read it see no change, V14 drops it on its own
export function withOriginFlag(data) {
  if (!data || typeof data !== "object") return data
  const origin = data.origin
  if (typeof origin !== "string" || !origin || isUuidOrigin(origin)) return data
  data.flags ??= {
  }
  data.flags.sr5 ??= {
  }
  data.flags.sr5.origin ??= origin
  return data
}

// The old-style mark of an effect being created, when its source has no flag yet: read in the raw data given to
// create, else in the source (in V14, already moved to flags.core.originText)
function missingOrigin(source, raw) {
  if (source?.flags?.sr5?.origin) return undefined
  return legacyOrigin(raw) ?? legacyOrigin(source)
}

// Copies of the effect sources with their flag, or null when none was missing. raws: the creation data, same order
function flaggedEffects(sources, raws) {
  let changed = false
  const effects = (sources ?? []).map((source, i) => {
    const raw = raws?.[i]
    const origin = missingOrigin(source, raw?._id && raw._id !== source._id ? null : raw)
    if (!origin) return source
    changed = true
    const flagged = foundry.utils.deepClone(source)
    flagged.flags ??= {
    }
    flagged.flags.sr5 = {
      ...flagged.flags.sr5, origin
    }
    return flagged
  })
  return changed ? effects : null
}

// The source update that gives the flag to a document being created and to the effects it carries (an actor imported
// with its effects and its items' effects, an item with its effects, an effect alone), or null. Applied with
// updateSource in the preCreate hooks: it costs no write of its own
export function originFlagCreateUpdate(document, data) {
  const source = document?._source
  if (!source) return null
  if (document.documentName === "ActiveEffect") {
    const origin = missingOrigin(source, data)
    return origin ? {
      flags: {
        sr5: {
          origin
        }
      }
    } : null
  }
  const update = {
  }
  const effects = flaggedEffects(source.effects, data?.effects)
  if (effects) update.effects = effects
  if (["Actor", "ActorDelta"].includes(document.documentName)) {
    let changed = false
    const items = (source.items ?? []).map((item, i) => {
      const raw = data?.items?.[i]
      const itemEffects = flaggedEffects(item.effects, raw?._id && raw._id !== item._id ? null : raw?.effects)
      if (!itemEffects) return item
      changed = true
      return {
        ...item, effects: itemEffects
      }
    })
    if (changed) update.items = items
  }
  return Object.keys(update).length ? update : null
}

// Every new actor, item or effect, embedded ones included, gets its flag as it is created: an actor imported from a
// module's compendium after the world was migrated (a Megapack spirit and its initiativeMode) is covered too
export function registerEffectOriginHooks() {
  for (const name of ["Actor", "Item", "ActiveEffect"]) {
    Hooks.on(`preCreate${name}`, (document, data) => {
      const update = originFlagCreateUpdate(document, data)
      if (update) document.updateSource(update)
    })
  }
}

// The update that copies an effect's free text origin into the flag, or null when there is nothing to do
// (no origin, a real UUID, or the flag already set). Running it again changes nothing
export function originFlagUpdate(effectSource) {
  if (effectSource?.flags?.sr5?.origin) return null
  const origin = legacyOrigin(effectSource)
  if (!origin) return null
  return {
    _id: effectSource._id, "flags.sr5.origin": origin
  }
}
