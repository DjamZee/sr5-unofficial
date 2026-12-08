import {
  originFlagUpdate, originFlagCreateUpdate
} from "./system/effect-origin.js"
import {
  SR5_SystemHelpers
} from "./system/utilitySystem.js"

// The system marked its active effects with a free text origin ("prone", "cover", "noAction", "initiativeMode"…).
// Foundry V14 keeps the origin field for a document UUID only: it sets any other value to null and moves its text to
// flags.core.originText (measured in 14.371). This migration copies every such mark, from the origin (V13) or from
// originText (a world first opened in V14), into flags.sr5.origin, the system's own flag, read first
// (system/effect-origin.js). Best run in V13; in V14 it finds the text in originText. An origin that is a real UUID is
// left alone; the free text origin is left in place too (V13 and the modules that read it see no change). Running it
// again changes nothing. Effects created or imported later get the flag from the preCreate hooks.

// Bump to run it again on every world.
export const EFFECT_ORIGIN_MIGRATION = 1

/**
 * The updates of a list of effect sources: one per free text origin not yet copied
 * @param {object[]} effects  effect source data
 * @return {object[]}  updates for updateEmbeddedDocuments("ActiveEffect", …)
 */
export function effectOriginUpdates(effects) {
  return (effects ?? []).map(originFlagUpdate).filter(Boolean)
}

/**
 * Writes the flags on a document holding effects (an actor, an item, a token's synthetic actor) and on the items it
 * holds. Returns the number of effects written.
 * @param {Actor|Item} document
 * @param {object} [source]  the source data to read (a token's delta for a synthetic actor)
 */
export async function migrateEffectOriginsOf(document, source = document?._source) {
  let written = 0
  const own = effectOriginUpdates(source?.effects)
  if (own.length) {
    await document.updateEmbeddedDocuments("ActiveEffect", own, {
      render: false
    })
    written += own.length
  }
  for (const itemSource of source?.items ?? []) {
    const updates = effectOriginUpdates(itemSource.effects)
    if (!updates.length) continue
    const item = document.items?.get(itemSource._id)
    if (!item) continue
    await item.updateEmbeddedDocuments("ActiveEffect", updates, {
      render: false
    })
    written += updates.length
  }
  return written
}

/**
 * The delta of an unlinked token in a compendium scene, written by one update of the token. Written through the delta
 * (updateEmbeddedDocuments), the database takes it but the core then fails to redraw a token that is on no canvas
 * (measured, V13: « Cannot read properties of undefined (reading 'OBJECTS') »), which would count as a failure at
 * every load. Returns the number of effects written.
 * @param {TokenDocument} token
 */
export async function migrateCompendiumTokenDelta(token) {
  const source = token.delta?._source
  const update = originFlagCreateUpdate({
    documentName: "ActorDelta", _source: source
  }, source)
  if (!update) return 0
  //Counted before the update, which writes into the same source
  const written = effectOriginUpdates(source.effects).length + (source.items ?? []).reduce((n, i) => n + effectOriginUpdates(i.effects).length, 0)
  await token.update({
    delta: update
  }, {
    render: false
  })
  return written
}

/**
 * Runs it on the world: actors, items, the deltas of unlinked tokens, and the actors, items and scenes (unlinked
 * tokens) of the world's own compendium packs (a module's packs are fixed at their source; an Adventure is not opened).
 * @return {Promise<{effects: number, failed: number}>}
 */
export async function migrateEffectOrigins() {
  const done = {
    effects: 0, failed: 0
  }
  const run = async (label, fn) => {
    try {
      done.effects += await fn()
    } catch (err) {
      done.failed++
      console.error(`SR5 | effect origins not copied for ${label}`, err)
    }
  }
  for (const actor of game.actors) await run(`actor ${actor.name}`, () => migrateEffectOriginsOf(actor))
  for (const item of game.items) await run(`item ${item.name}`, () => migrateEffectOriginsOf(item))
  for (const scene of game.scenes) {
    for (const token of scene.tokens) {
      if (token.actorLink || !token.actor) continue
      const delta = token.delta?._source
      if (!delta?.effects?.length && !delta?.items?.some(i => i.effects?.length)) continue
      await run(`token ${token.name} (${scene.name})`, () => migrateEffectOriginsOf(token.actor, delta))
    }
  }
  for (const pack of game.packs) {
    if (!["Actor", "Item", "Scene"].includes(pack.documentName) || pack.metadata?.packageType !== "world") continue
    const wasLocked = pack.locked
    try {
      if (wasLocked) await pack.configure({
        locked: false
      })
      for (const document of await pack.getDocuments()) {
        if (pack.documentName !== "Scene") {
          await run(`${document.name} (${pack.collection})`, () => migrateEffectOriginsOf(document))
          continue
        }
        //A scene of a compendium: its unlinked tokens' deltas
        for (const token of document.tokens) {
          if (token.actorLink || !token.delta) continue
          await run(`token ${token.name} (${pack.collection})`, () => migrateCompendiumTokenDelta(token))
        }
      }
    } catch (err) {
      done.failed++
      console.error(`SR5 | effect origins not copied in pack ${pack.collection}`, err)
    } finally {
      if (wasLocked) await pack.configure({
        locked: true
      })
    }
  }
  return done
}

// Ready hook: the active GM runs it once per world. Marked done only when nothing failed, so a failure is taken up
// again at the next load (it is idempotent).
export async function runEffectOriginMigration() {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return
  if ((Number(game.settings.get("sr5", "effectOriginMigration")) || 0) >= EFFECT_ORIGIN_MIGRATION) return
  const done = await migrateEffectOrigins()
  SR5_SystemHelpers.srLog(1, `Effect origins copied into flags.sr5.origin: ${done.effects} effects, ${done.failed} failed`)
  if (done.failed) return
  await game.settings.set("sr5", "effectOriginMigration", EFFECT_ORIGIN_MIGRATION)
}
