import {
  effectOrigin
} from "./effect-origin.js"

import {
  SR5_EntityHelpers 
} from "../entities/helpers.js"
import {
  SR5_SystemHelpers 
} from "./utilitySystem.js"
import {
  SR5_SocketHandler
} from "../socket.js"
import {
  backgroundCountFor
} from "./background-count.js"
import {
  clampSceneNoise, viewedScene
} from "./scene-noise.js"
import {
  noiseSpellKind, noiseSpellValue, noiseGridThreshold
} from "./noise-spells.js"
import {
  _getSRStatusEffect 
} from "../system/effectsList.js"
import {
  templateSceneId, isAreaEffectOffScene, isOrphanEnvironmentEffect
} from "./areaEffectScene.js"
import {
  SR5_ActorHelper
} from "../entities/actors/entityActor-helpers.js"
import {
  readsRoll
} from "../rolls/roll-helpers/effect-card.js"
import {
  SR5
} from "../config.js"

//Every GM runs the templates' hooks: the one the game designates alone asks and warns
// Not card-helpers' isActiveGM (N2): false here, instead of an error, before the world has its users (init)
function isActiveGM(){
  return !!game.user?.isGM && game.users?.activeGM?.id === game.user.id
}

export class SR5_EffectArea {

  /**
   * Radius, in meters, of the "Jam Signals" matrix action (SR5 p. 239): the acting device turns into an
   * area jammer and adds its hits to the noise of every matrix action taken by or targeting any device
   * within a radius of 100 meters. The page says meters, and a radius includes its own boundary, so a
   * device standing at exactly 100 m is jammed -- hence every comparison below is inclusive.
   *
   * This belongs to the ACTION and to nothing else. The physical jammer of SR5 p. 443 is a second rule,
   * not a variant of this one, and it has no constant radius. It generates noise equal to its Device
   * Rating, reduced by 1 every 5 meters in a sphere or every 20 meters in a 30-degree cone, so its reach
   * is derived from its rating rather than fixed: it stops where the noise reaches zero (a rating 6
   * sphere fades at 30 m, a rating 1 one at 5 m). Do not reuse this constant for it. That page also
   * leaves walls to the gamemaster's discretion, which is a table call and not something to code.
   */
  static JAM_SIGNALS_RADIUS_IN_METERS = 100

  //The rule itself lives in areaEffectScene.js, shared with SR5_CombatHelpers.areaEffectsOffScene
  static templateSceneId(item){
    return templateSceneId(item)
  }

  static isAreaEffectOffScene(item, sceneId){
    return isAreaEffectOffScene(item, sceneId)
  }

  //The matrix noise and the background count a template puts on an actor are added to its data when it is
  //prepared, and read later by every test: the environment rows have their own filter at roll time
  //(SR5_CombatHelpers.areaEffectsOffScene), these two are left out here. The scene is the token's own for an
  //unlinked actor, the one on the canvas for a linked one (canvasReady prepares the actor again).
  static AREA_EFFECT_PREPARED_TARGETS = ["system.matrix.noise", "system.magic.bgCount"]
  static isOrphanEnvironmentEffect(item){
    return isOrphanEnvironmentEffect(item)
  }
  static isPreparedAreaEffectOffScene(item, actor){
    //An environment row from no template (an orphan, ownerItem empty) counts in no roll: it is left out of the
    //prepared data too, so the sheet does not show it, and areaEffectsOffScene no longer subtracts it
    if (SR5_EffectArea.isOrphanEnvironmentEffect(item)) return true
    if (!Object.values(item?.system?.customEffects ?? {
    }).some(e => SR5_EffectArea.AREA_EFFECT_PREPARED_TARGETS.includes(e.target))) return false
    let sceneId = actor?.isToken ? actor.token?.parent?.id : viewedScene()?.id
    //No scene on the canvas: the template of a scene deleted or left inactive has no one standing on it (Edmond, 01/11)
    if (!sceneId && !actor?.isToken){
      const templateScene = templateSceneId(item)
      const scenes = globalThis.game?.scenes
      if (templateScene && scenes && !scenes.get(templateScene)?.active) return true
    }
    return SR5_EffectArea.isAreaEffectOffScene(item, sceneId)
  }

  // Where a token ends up: Foundry V13 makes the document's x and y follow the move animation, while the
  // source data holds the destination as soon as the update is made (same reading as jammer.js)
  static tokenPosition(token){
    return {
      x: token._source?.x ?? token.x, y: token._source?.y ?? token.y
    }
  }

  //Manage token aura
  static async tokenAura(token){
    // The token's own scene, read from the document: a token moved on a scene the GM is not looking
    // at has no placeable, and that scene's grid is the one to measure with.
    const scene = token.parent
    if (!scene) return
    for (let t of scene.tokens){
      if (t.id !== token.id) {
        // checkAuraJamming compares this to JAM_SIGNALS_RADIUS_IN_METERS, which SR5 p. 239 states in
        // meters, so the scene's own unit is converted before the comparison.
        let distance = SR5_SystemHelpers.getDistanceInMetersBetweenTwoPoint(SR5_EffectArea.tokenPosition(token), SR5_EffectArea.tokenPosition(t), scene)
        await SR5_EffectArea.checkAuraJamming(token, t, distance)
      }
    }
  }

  //Check jamming aura change
  static async checkAuraJamming(active, passive, distance){
    let actor = SR5_EntityHelpers.getRealActorFromID(active.id)
    let passiveActor = SR5_EntityHelpers.getRealActorFromID(passive.id)

    if(!actor || !passiveActor) return 

    //Each jammer leaves its own signalJammed item: look for the one of the jammer at hand, not the first one
    let actorJammedEffect = actor.items.find(i => i.system.type === "signalJammed" && i.system.ownerID === passiveActor.id)
    let actorJamEffect = actor.items.find(i => i.system.type === "signalJam")
    let passiveJammedEffect = passiveActor.items.find(i => i.system.type === "signalJammed" && i.system.ownerID === actor.id)
    let passiveJamEffect = passiveActor.items.find(i => i.system.type === "signalJam")
    //passive token is jamming
    if (passiveJamEffect){
      //check distance
      if (distance > SR5_EffectArea.JAM_SIGNALS_RADIUS_IN_METERS) {
        if (actorJammedEffect){
          if (isActiveGM()) await SR5_EffectArea.removeJammedEffect(actor, actorJammedEffect)
        }
      } else {
        if (!actorJammedEffect){
          if (isActiveGM()) await SR5_EffectArea.createJammedEffect(passiveActor, actor, SR5_EffectArea.jamNoise(passiveActor, passiveJamEffect))
        }
      }
    }
    //active token is jamming
    if (actorJamEffect){
      //check distance
      if (distance <= SR5_EffectArea.JAM_SIGNALS_RADIUS_IN_METERS) {
        if (!passiveJammedEffect){
          if (isActiveGM()) await SR5_EffectArea.createJammedEffect(actor, passiveActor, SR5_EffectArea.jamNoise(actor, actorJamEffect))
        }
      } else {
        if (passiveJammedEffect){
          if (isActiveGM()) await SR5_EffectArea.removeJammedEffect(passiveActor, passiveJammedEffect)
        }
      }
    }
  }

  //Lift the noise one jammer put on an actor, and one "jammed" status icon with it. The icons carry nothing
  //that tells their jammer apart, so the last one stays as long as another jammer still jams the actor: with
  //two jammers on one target, the one that stops must not hide the other.
  static async removeJammedEffect(actor, jammedItem){
    let otherJammer = actor.items.find(i => i.id !== jammedItem.id && i.system.type === "signalJammed")
    let icons = actor.effects.filter(i => effectOrigin(i) === "signalJammed")
    await actor.deleteEmbeddedDocuments("Item", [jammedItem.id])
    if (icons.length && (!otherJammer || icons.length > 1)) await actor.deleteEmbeddedDocuments("ActiveEffect", [icons[0].id])
  }

  //Start jamming
  //The tokens standing for a jammer, with their scene : an unlinked actor by its own token, a linked
  //one on every scene it stands on. Read from the scene documents and never from the canvas, which
  //only holds the scene the GM happens to be looking at, not necessarily the jammer's.
  static getJammerTokens(actor, actorId){
    let found = []
    for (let scene of game.scenes ?? []){
      let token = actor.isToken ? scene.tokens.get(actorId) : scene.tokens.find(t => t.actorLink && t.actorId === actor.id)
      if (token) found.push({
        scene, token
      })
    }
    return found
  }

  //Start jamming
  //The noise a jammer puts on others, as the GM stands by it: the hits written on the jammer's own item (by its
  //owner, from a card she may have edited) are capped at the Jam Signals pool of its sheet and at the test's limit,
  //its Attack (SR5 p. 239). The item keeps no trace of a pushed roll, so Edge never lifts the cap: the GM raises the
  //noise by hand for a pushed roll that went past it (Anke's review). An actor with no such pool (no matrix actions
  //prepared) keeps its value
  static jamNoise(jammer, jamItem){
    const claimed = Math.max(0, Number(jamItem?.system?.value) || 0)
    const action = jammer?.system?.matrix?.actions?.jamSignals
    const pool = Number(action?.test?.dicePool)
    if (!Number.isFinite(pool)) return claimed
    const limit = Number(action?.limit?.value) || 0
    return Math.min(claimed, Math.max(0, pool), limit > 0 ? limit : Infinity)
  }

  //The active GM alone: with two GMs connected, each laid its own signalJammed on every target (noise counted twice),
  //and the end of the jam lifted only one of them (Marta's measure)
  static async onJamCreation(actorId){
    if (!isActiveGM()) return
    let activeActor = SR5_EntityHelpers.getRealActorFromID(actorId)
    if (!activeActor) return
    let jamEffect =  activeActor.items.find(i => i.system.type === "signalJam" && i.system.ownerID === activeActor.id)
    if (!jamEffect) return

    for (let found of SR5_EffectArea.getJammerTokens(activeActor, actorId)){
      let scene = found.scene, activeToken = found.token
      for (let token of scene.tokens){
        if (token.id === activeToken.id) continue
        let tokenActor = token.actor
        if (!tokenActor || tokenActor === activeActor) continue
        // The result is compared to JAM_SIGNALS_RADIUS_IN_METERS just below, which SR5 p. 239 states in
        // meters, so the unit of the jammer's scene is converted first.
        let distance = SR5_SystemHelpers.getDistanceInMetersBetweenTwoPoint(SR5_EffectArea.tokenPosition(activeToken), SR5_EffectArea.tokenPosition(token), scene)
        let jammedEffect = tokenActor.items.find(i => i.system.type === "signalJammed" && i.system.ownerID === activeActor.id)
        if (distance <= SR5_EffectArea.JAM_SIGNALS_RADIUS_IN_METERS && !jammedEffect){
          await SR5_EffectArea.createJammedEffect(activeActor, tokenActor, SR5_EffectArea.jamNoise(activeActor, jamEffect))
        }
      }
    }
  }

  //End jamming : lift the noise this jammer put on anyone, on every scene
  static async onJamEnd(actorId){
    if (!isActiveGM()) return
    let cleared = new Set()
    for (let scene of game.scenes ?? []){
      for (let token of scene.tokens){
        let tokenActor = token.actor
        if (!tokenActor || cleared.has(tokenActor.uuid)) continue
        cleared.add(tokenActor.uuid)
        let jammedEffect = tokenActor.items.find(i => i.system.type === "signalJammed" && i.system.ownerID === actorId)
        if (!jammedEffect) continue
        await SR5_EffectArea.removeJammedEffect(tokenActor, jammedEffect)
      }
    }
  }

  //Create jammed effect on target based on jammer
  static async createJammedEffect(jammer, jammed, value){
    let effect = {
      name: game.i18n.localize("SR5.EffectSignalJammed"),
      type: "itemEffect",
      "system.type": "signalJammed",
      "system.ownerID": jammer.id,
      "system.ownerName": jammer.name,
      "system.durationType": "permanent",
      "system.target": game.i18n.localize("SR5.MatrixNoise"),
      "system.value": value,
      "system.customEffects": {
        "0": {
          "category": "matrixAttributes",
          "target": "system.matrix.noise",
          "type": "value",
          "value": value,
          "forceAdd": true,
        }
      },
    }
        
    let statusEffect = await _getSRStatusEffect("signalJammed", value)
    await jammed.createEmbeddedDocuments("Item", [effect])
    await jammed.createEmbeddedDocuments('ActiveEffect', [statusEffect])
  }    

  //The calls running for one token and one template, by "token.template"
  static #templateEffectRuns = new Map()

  //Add effect on a token moving inside a template. The template hook and the token hook can ask at the same moment
  //(a template changed while a token moves): the calls for one token and one template run one after the other, so
  //the second one finds the effect the first one created instead of creating it again (M1 D-M1-2)
  static async createTemplateEffect(token, template){
    const key = `${token?.id}.${template?.id}`
    const previous = SR5_EffectArea.#templateEffectRuns.get(key) ?? Promise.resolve()
    const run = previous.catch(() => {}).then(() => SR5_EffectArea._createTemplateEffect(token, template))
    SR5_EffectArea.#templateEffectRuns.set(key, run)
    try {
      return await run
    } finally {
      if (SR5_EffectArea.#templateEffectRuns.get(key) === run) SR5_EffectArea.#templateEffectRuns.delete(key)
    }
  }

  static async _createTemplateEffect(token, template){
    let actor = await SR5_EntityHelpers.getRealActorFromID(token.id),
      templateData = template.flags.sr5,
      effect, customEffect, hasItem, sourceItem

    if (!actor) return
    let sourceName = game.i18n.localize("SR5.AreaEffect")
    if (templateData.itemUuid) sourceItem = await fromUuid(templateData.itemUuid)
    if (sourceItem) sourceName = sourceItem.name
    //A template a player placed: its light, noise and background count are worked out from its item, not read
    templateData = SR5_EffectArea.trustedTemplateData(template, sourceItem)
    //The effect this template already gave for one target: a template changed while the token is inside must give
    //its new value (or none) without the token having to step out and back in
    const existingEffect = (target) => actor.items.find(i => i.type === "itemEffect" && i.system.ownerID === template.id && i.system.customEffects?.find(e => e.target === target))
    const staleEffect = async (target, value) => {
      let current = existingEffect(target)
      if (!current) return false
      if (current.system.customEffects.find(e => e.target === target)?.value == value) return true
      await current.delete()
      return false
    }

    //environmental effects
    if (templateData.environmentalModifiers){
      for (let [key, value] of Object.entries(templateData.environmentalModifiers)){
        value = parseInt(value)
        let target = `system.itemsProperties.environmentalMod.${key}`
        if (!value){
          await existingEffect(target)?.delete()
          continue
        }
        let effectTarget = 'SR5.EnvironmentalMod'+(key[0].toUpperCase() + key.slice(1))
        effect = await SR5_EntityHelpers.generateItemEffect(sourceName, "areaEffect", template, game.i18n.localize(effectTarget), value, 0, "permanent")
        customEffect = await SR5_EntityHelpers.generateCustomEffect("environmentalModifiers", target, "value", value, true)
        effect.system.customEffects.push(customEffect)
        hasItem = await staleEffect(target, value)
        if (!hasItem) await actor.createEmbeddedDocuments("Item", [effect])
      }
    }
    //matrix noise effect
    //A spam or static zone adds its rating to the Noise (SR5 p. 232). system.matrix.noise holds that rating as a
    //positive number, turned into a malus when a matrix test reads it, like the jam of SR5 p. 239 : a negative
    //value here gave every device inside the template bonus dice.
    //Increase / Decrease Noise (Street Grimoire p. 113-114): the net hits of the cast over the threshold of the grid
    //chosen raise or lower the Noise in the area. Added to the template's own, which a player's template never has
    let matrixNoise = clampSceneNoise(templateData.matrixNoise)
    const noiseKind = noiseSpellKind(sourceItem)
    if (noiseKind) matrixNoise += await SR5_EffectArea.noiseSpellRating(sourceItem, noiseKind, templateData, template, actor)
    if (!matrixNoise) await existingEffect("system.matrix.noise")?.delete()
    else {
      let noise = matrixNoise
      effect = await SR5_EntityHelpers.generateItemEffect(sourceName, "areaEffect", template, `${game.i18n.localize("SR5.MatrixNoise")}`, noise, 0, "permanent")
      customEffect = await SR5_EntityHelpers.generateCustomEffect("matrixAttributes", "system.matrix.noise", "value", noise, true)
      //A Noise lowered by Decrease Noise is negative on purpose: the migration of the old negative noise leaves it
      if (noiseKind) customEffect.noiseSpell = noiseKind
      effect.system.customEffects.push(customEffect)
      if (effect && effect.system.customEffects.length) {
        hasItem = await staleEffect("system.matrix.noise", noise)
        if (!hasItem) await actor.createEmbeddedDocuments("Item", [effect])
      }
    }
    //Background count
    if (!parseInt(templateData.backgroundCountValue)) await existingEffect("system.magic.bgCount")?.delete()
    else {
      sourceName = game.i18n.localize("SR5.SceneBackgroundCount")
      //Aetherologie p. 34: a negative count (ebb) is a penalty for everyone, not a bonus for the non-aligned
      let effectValue = backgroundCountFor(templateData.backgroundCountValue, templateData.backgroundCountAlignement, actor.system.magic?.tradition)
      effect = await SR5_EntityHelpers.generateItemEffect(sourceName, "areaEffect", template, `${game.i18n.localize("SR5.Magic")}`, effectValue, 0, "permanent")
      effect.system.customEffects.push(await SR5_EntityHelpers.generateCustomEffect("astralValues", "system.magic.bgCount", "value", effectValue, true))
      if (effect && effect.system.customEffects.length) {
        hasItem = await staleEffect("system.magic.bgCount", effectValue)
        if (!hasItem) await actor.createEmbeddedDocuments("Item", [effect])
      }
    }
    //Other effects
    if (templateData.itemHasEffect){
      hasItem = actor.items.find(i => i.type === "itemEffect" && i.system.ownerItem === templateData.itemUuid)
      //Check if effect is not already on
      if (!hasItem){
        //Build necessary data to apply effect
        let data = {
          owner: {
            itemUuid: templateData.itemUuid,
            actorId : template.id,
            ownerName: sourceItem.actor.name,
          },
          roll: {
            hits: sourceItem.system.hits
          },
          //Built here by the GM, never read from a card: one decision on the sheet's definition for the whole template
          areaTemplate: true,
          castMessageId: templateData.messageId ?? "",
        }
        //A player's spell on an actor she does not own: what its sheet defines, shown in the window of the hits
        const review = await SR5_ActorHelper.definitionReview(sourceItem, actor, "customEffects", data)
        //An effect whose value reads the hits: the hits written on the caster's item are his owner's to change.
        //Counted again on the cast's card, as for a card applied by hand (checkEffectCard)
        if (readsRoll(sourceItem.system.customEffects)) {
          const roll = await SR5_EffectArea.templateRoll(sourceItem, templateData, template, actor, review)
          if (!roll) return
          data.roll = roll
        }
        //If effect is not resisted, apply effect to actor
        if (!sourceItem.system.resisted) await actor.applyExternalEffect(data, "customEffects", review)
        else {
          //The cast this template comes from, when it says so; else the spell's card, as before
          let message = (templateData.messageId && game.messages.get(templateData.messageId)) ||
            game.messages.find(m => m.flags.sr5data?.test.type === "spell" && m.flags.sr5data?.owner.itemUuid === templateData.itemUuid)
          if (!message) return
          let messageData = message.flags.sr5data
          //One request per actor, spell and cast while it waits: a move inside the area gives no other one
          let pending = SR5_EffectArea.pendingResistanceKey(actor, templateData.itemUuid, message.id)
          if (SR5_EffectArea.PENDING_RESISTANCES.has(pending)) return
          if (messageData) {
            SR5_EffectArea.PENDING_RESISTANCES.add(pending)
            messageData.owner.messageId = message.id
            //Its resistance card, applied later, keeps the decision taken for the template (M5 D6)
            if (review) SR5_ActorHelper.AREA_REVIEW_KEYS.set(SR5_ActorHelper.areaReviewKey(actor, templateData.itemUuid, message.id), review.key)
            if (actor.hasPlayerOwner){
              let user = SR5_EntityHelpers.getUserOwner(actor)
              if (user.isGM) actor.rollTest("spellResistance", null, messageData)
              else {
                await SR5_SocketHandler.emitForPlayer("actorRoll", {
                  actorId: token.id,
                  rollType: "spellResistance",
                  rollKey: null,
                  chatData: messageData,
                }, user.id)
              }
            } else actor.rollTest("spellResistance", null, messageData)
          }
        }
      }
    }
  }

  //The Noise an Increase or Decrease Noise template gives: the hits of its cast (counted again on the card for a
  //player's caster, as for any effect that reads the hits), less the threshold of the grid chosen at casting. 0 when
  //the cast is not found or the GM declines it
  static async noiseSpellRating(sourceItem, kind, templateData, template, actor){
    const message = (templateData.messageId && game.messages.get(templateData.messageId)) ||
      [...(game.messages?.contents ?? [])].reverse().find(m => m.flags?.sr5data?.test?.type === "spell" && m.flags.sr5data.owner?.itemUuid === templateData.itemUuid)
    const cast = message?.flags?.sr5data
    if (!cast) return 0
    //The grid's threshold at least: a card from before the grid was asked has none
    const threshold = Math.max(Number(cast.threshold?.value) || 0, noiseGridThreshold(cast.magic?.noiseSpell?.grid))
    //A cast the GM rolled stands as written (he may roll for a player's character); a player's is counted again
    const roll = message.author?.isGM ? {
      hits: cast.roll?.hits
    } : await SR5_EffectArea.templateRoll(sourceItem, {
      ...templateData, messageId: message.id
    }, template, actor)
    if (!roll) return 0
    return noiseSpellValue(kind, roll.hits, threshold)
  }

  //The flags of a template are its author's to write (the template's form, the console). A GM's are kept. A
  //player's keep only the identity of their item: the environment modifiers are the ones its effects give (as
  //AbilityTemplate.fromItem sets them), and no item gives a noise or a background count. The GM is told once
  //per template when something written on it is left out
  static WARNED_TEMPLATES = new Set()
  static trustedTemplateData(template, sourceItem){
    const flags = template.flags?.sr5 ?? {
    }
    const author = template.author ?? game.users?.get?.(template.user)
    if (author?.isGM) return flags
    let environmentalModifiers
    //Only what fromItem sets: a grenade or a launcher. A spell's environment passes by its effect (itemHasEffect),
    //and set here too it was applied twice, left behind by the template, and NaN for a hits effect
    const sys = sourceItem?.system
    const thrown = sys?.category === "grenade" || sys?.type === "grenadeLauncher" || sys?.type === "missileLauncher"
    //Every GM viewing the scene runs this: one copy only, from the designated GM
    for (const e of Object.values(thrown && isActiveGM() ? sys.customEffects ?? {
    } : {
    })){
      if (!e?.transfer || e.category !== "environmentalModifiers") continue
      const key = (e.target ?? "").replace("system.itemsProperties.environmentalMod.", "")
      if (key in (SR5.environmentalModifiers ?? {
      })) environmentalModifiers = {
        ...environmentalModifiers, [key]: e.value
      }
    }
    const trusted = {
      ...flags, environmentalModifiers, matrixNoise: 0, backgroundCountValue: 0, backgroundCountAlignement: undefined
    }
    const written = Object.entries(flags.environmentalModifiers ?? {
    }).some(([k, v]) => (parseInt(v) || 0) !== (parseInt(environmentalModifiers?.[k]) || 0)) ||
      (parseInt(flags.matrixNoise) || 0) !== 0 || (Number(flags.backgroundCountValue) || 0) !== 0
    if (written && !SR5_EffectArea.WARNED_TEMPLATES.has(template.id) && isActiveGM()) {
      SR5_EffectArea.WARNED_TEMPLATES.add(template.id)
      ChatMessage.create({
        whisper: game.users.filter(u => u.isGM).map(u => u.id),
        content: `<p>${game.i18n.format("SR5.TemplateFlagsIgnored", {
          user: author?.name ?? "?", item: sourceItem?.name ?? game.i18n.localize("SR5.AreaEffect")
        })}</p>`,
      })
    }
    return trusted
  }

  //The hits of a cast, counted again once per template and cast, on the GM's client only (he alone applies the
  //templates' effects). null when the effect must not apply (refused, declined)
  static TEMPLATE_ROLLS = new Map()
  //`review` (definitionReview): the sheet's definition, shown in the same window as the hits
  static async templateRoll(sourceItem, templateData, template, actor, review = null){
    const caster = sourceItem.actor
    const players = game.users?.filter(u => !u.isGM && caster?.testUserPermission?.(u, "OWNER")) ?? []
    const itemRoll = {
      hits: sourceItem.system.hits, netHits: sourceItem.system.hits
    }
    //A caster no player owns: the item is the GM's. A target his player owns too: nothing she could not do herself
    if (!players.length || players.some(u => actor.testUserPermission?.(u, "OWNER"))) return itemRoll
    //One window, at the designated GM's: another GM leaves the effect to him
    if (!isActiveGM()) return null
    //The cast this template comes from: only its identity is read off the template, the dice are on the card
    const message = (templateData.messageId && game.messages.get(templateData.messageId)) ||
      [...(game.messages?.contents ?? [])].reverse().find(m => m.flags?.sr5data?.test?.type === "spell" && m.flags.sr5data.owner?.itemUuid === templateData.itemUuid)
    const key = `${template.id}|${message?.id}`
    if (SR5_EffectArea.TEMPLATE_ROLLS.has(key)) return SR5_EffectArea.TEMPLATE_ROLLS.get(key)
    //Kept before the window opens: the tokens that come meanwhile wait for the same answer instead of asking again
    const pending = SR5_EffectArea.#countTemplateRoll(sourceItem, templateData, players, message, review)
    SR5_EffectArea.TEMPLATE_ROLLS.set(key, pending)
    return pending
  }

  static async #countTemplateRoll(sourceItem, templateData, players, message, review){
    let roll = null
    const cast = message?.flags?.sr5data
    //A cast of this item: the GM's stands as written (he may roll for a player's character, as noiseSpellRating),
    //a player's is counted again by checkEffectCard
    if (cast && message.author && cast.owner?.itemUuid === templateData.itemUuid) {
      //A cast card has no net hits of its own (nothing opposes the spell yet): they are its hits
      roll = await SR5_ActorHelper.checkEffectCard({
        ...cast, roll: {
          ...cast.roll, netHits: cast.roll?.netHits ?? cast.roll?.hits
        }, owner: {
          ...cast.owner, messageId: message.id
        }
      }, sourceItem, review)
      //The item says otherwise: the GM sees it
      if (roll && Number(sourceItem.system.hits) !== roll.hits) ui.notifications?.warn(game.i18n.format("SR5.EffectCardItemMismatch", {
        item: sourceItem.name, written: sourceItem.system.hits, hits: roll.hits
      }))
    } else {
      await ChatMessage.create({
        whisper: game.users.filter(u => u.isGM).map(u => u.id),
        content: `<p>${game.i18n.format("SR5.EffectCardRejected", {
          user: players.map(u => u.name).join(", "), item: sourceItem.name
        })}</p>`,
      })
    }
    return roll
  }

  //Delete an effect applied by a template on actor
  static async deleteTemplateEffect(actor, effectID){
    let ids = actor.items.filter(item => item.type === "itemEffect" && item.system.ownerItem === effectID).map(item => item.id)
    await SR5_EffectArea.deleteStillThere(actor, ids)
  }

  //Two removals of the same effects at once (the template deleted while the token moves, a player who takes the
  //effect off her sheet meanwhile) asked for an item already gone, and Foundry threw "does not exist": only what is
  //still there is deleted, and an error is passed on only if one of them is still there afterwards
  static async deleteStillThere(actor, ids){
    let live = ids.filter(id => !actor.items.get || actor.items.get(id))
    if (!live.length) return
    try {
      await actor.deleteEmbeddedDocuments("Item", live)
    } catch (error) {
      if (live.some(id => actor.items.get?.(id))) throw error
    }
  }

  //Check if given actor already have given effect
  static async checkIfHasEffect(actor, effectID){
    return await actor.items.find(i => i.type === "itemEffect" && i.system.ownerItem === effectID)
  }

  //Test if a template contains a given token
  static async checkIfTemplateContainsToken(template, token){
    // Both sides are in the scene's own unit here -- a MeasuredTemplate's distance is expressed in scene
    // units, not in meters -- so this one is deliberately NOT converted.
    // The token's destination: in the move hook, its x and y are still those of the animation (the square it leaves)
    let distance = SR5_SystemHelpers.getDistanceBetweenTwoPoint({
      x: template.x, y: template.y
    }, SR5_EffectArea.tokenPosition(token))
    if (distance <= template.distance) return true
    else return false
  }

  //The tokens that stand for the same actor on the token's scene: all the tokens of a linked actor, whose effects
  //are shared, or the token alone
  static actorTokens(tokenDocument){
    if (!tokenDocument.actorLink || !tokenDocument.actorId) return [tokenDocument]
    let tokens = Array.from(tokenDocument.parent?.tokens ?? []).filter(t => t.actorLink && t.actorId === tokenDocument.actorId)
    return tokens.length ? tokens : [tokenDocument]
  }

  //Is the token's actor in the template: a linked actor is while any of its tokens is
  static async templateCoversActor(template, tokenDocument){
    for (let t of SR5_EffectArea.actorTokens(tokenDocument)){
      if (await this.checkIfTemplateContainsToken(template, t)) return true
    }
    return false
  }

  //Calls on one actor and one spell run one after the other: the hooks that start them are not awaited, and two
  //templates entered or drawn at once each found no effect yet and each gave one
  static SPELL_EFFECT_QUEUES = new Map()

  //Resistance requests of a resisted area spell, sent and not yet answered by an effect (actor|spell|cast). A
  //request stays until the effect is on, or the token has left every template of the spell
  static PENDING_RESISTANCES = new Set()
  static pendingResistanceKey(actor, itemUuid, messageId){
    return `${actor.uuid ?? actor.id}|${itemUuid}|${messageId}`
  }
  static clearPendingResistances(actor, itemUuid){
    SR5_EffectArea.dropPendingResistance(actor.uuid ?? actor.id, itemUuid)
  }
  static dropPendingResistance(actorUuid, itemUuid){
    const prefix = `${actorUuid}|${itemUuid}|`
    for (const key of SR5_EffectArea.PENDING_RESISTANCES) if (key.startsWith(prefix)) SR5_EffectArea.PENDING_RESISTANCES.delete(key)
  }
  //A player closed the resistance window of an area spell (roll-test-helper.js): the request is no longer waiting.
  //Only the active GM holds the requests; dropping one only lets the next move inside the area ask again
  static _socketResistanceDeclined(message){
    if (game.users?.activeGM && game.users.activeGM.id !== game.user?.id) return
    const {
      actorUuid, itemUuid
    } = message?.data ?? {
    }
    if (typeof actorUuid !== "string" || typeof itemUuid !== "string" || !actorUuid || !itemUuid) return
    SR5_EffectArea.dropPendingResistance(actorUuid, itemUuid)
  }
  static runForSpell(actor, itemUuid, fn){
    const key = `${actor.uuid ?? actor.id}|${itemUuid}`
    const next = (SR5_EffectArea.SPELL_EFFECT_QUEUES.get(key) ?? Promise.resolve()).catch(() => {}).then(fn)
    SR5_EffectArea.SPELL_EFFECT_QUEUES.set(key, next)
    const clear = () => {
      if (SR5_EffectArea.SPELL_EFFECT_QUEUES.get(key) === next) SR5_EffectArea.SPELL_EFFECT_QUEUES.delete(key)
    }
    next.then(clear, clear)
    return next
  }

  //The copies of a spell's effect that its templates on this scene gave: a template's own (its id as ownerID, or the
  //cast it was placed from), and the resistance card of a cast one of them was placed from (flags.sr5.castMessageId).
  //An effect made before that flag existed, and not given by a template of another scene, counts as before
  static areaEffectsOf(effects, templates, excludedTemplateId){
    const ids = new Set(templates.map(t => t.id))
    if (excludedTemplateId) ids.add(excludedTemplateId)
    const casts = new Set(templates.map(t => t.flags?.sr5?.messageId).filter(Boolean))
    return effects.filter(effect => {
      if (ids.has(effect.system.ownerID)) return true
      const cast = effect.flags?.sr5?.castMessageId
      if (cast) return casts.has(cast)
      return !game.scenes?.some(s => s.templates?.get(effect.system.ownerID))
    })
  }

  //A spell's effect on a token, whatever the number of its templates: a token covered by at least one template of
  //the spell keeps exactly one copy, and loses it only when it leaves the last one. A copy is never lifted while
  //the token stays covered, so a resisted spell is not resisted again. One copy is the itemEffects one apply gives
  //(one per custom effect), all with the template that gave them as ownerID.
  //Only the copies a template of this scene gave are lifted (areaEffectsOf): the same spell cast by card, or through a
  //template on another scene (a linked actor), keeps its effect.
  //excluded: a template being deleted (its document, or its id), which may still be listed on its scene
  static async syncSpellEffect(tokenDocument, itemUuid, excluded){
    let actor = await SR5_EntityHelpers.getRealActorFromID(tokenDocument.id)
    if (!actor) return
    const excludedTemplateId = typeof excluded === "string" ? excluded : excluded?.id
    return SR5_EffectArea.runForSpell(actor, itemUuid, async () => {
      let covering
      const templates = []
      for (let template of Array.from(tokenDocument.parent?.templates ?? [])){
        if (!template.flags?.sr5?.itemHasEffect || template.flags.sr5.itemUuid !== itemUuid) continue
        templates.push(template)
        if (covering || template.id === excludedTemplateId) continue
        if (await this.templateCoversActor(template, tokenDocument)) covering = template
      }
      if (excluded && typeof excluded !== "string" && !templates.some(t => t.id === excluded.id)) templates.push(excluded)
      let effects = actor.items.filter(i => i.type === "itemEffect" && i.system.ownerItem === itemUuid)
      let managed = SR5_EffectArea.areaEffectsOf(effects, templates, excludedTemplateId)
      if (!covering){
        //Out of every template: a resistance asked for is dropped, coming back in asks again
        SR5_EffectArea.clearPendingResistances(actor, itemUuid)
        if (managed.length) await SR5_EffectArea.deleteStillThere(actor, managed.map(i => i.id))
        return
      }
      if (!effects.length) return await this.createTemplateEffect(tokenDocument, covering)
      SR5_EffectArea.clearPendingResistances(actor, itemUuid)
      if (!managed.length) return
      let kept = managed[0].system.ownerID
      let extra = managed.filter(i => i.system.ownerID !== kept)
      if (extra.length) await SR5_EffectArea.deleteStillThere(actor, extra.map(i => i.id))
    })
  }

  //Iterate through canvas template to check if current token is inside
  static async checkIfTokenIsInTemplate(tokenDocument){
    let spells = new Set()
    for (let templateDocument of tokenDocument.parent.templates){
      if (templateDocument.flags.sr5?.itemHasEffect){
        spells.add(templateDocument.flags.sr5.itemUuid)
        continue
      }
      if (templateDocument.flags.sr5?.environmentalModifiers){
        //A linked actor with two tokens keeps the effect while one of them is still inside
        let isInTemplate = await this.templateCoversActor(templateDocument, tokenDocument)
        let actor = await SR5_EntityHelpers.getRealActorFromID(tokenDocument.id)
        let effectID = templateDocument.uuid
        let hasEffect = await this.checkIfHasEffect(actor, effectID)
        //createTemplateEffect checks each effect on its own (light, noise, background count...): an effect set later
        //in the template's form, the Spam after the light, must be added although the token has the first one
        if (isInTemplate) await this.createTemplateEffect(tokenDocument, templateDocument)
        else {
          if (hasEffect) await this.deleteTemplateEffect(actor, effectID)
        }
      }
    }
    //A spell is checked once against all its templates, not template by template: leaving one while inside
    //another lifted the effect (and gave it back, resisted again, in the other order)
    for (let itemUuid of spells) await this.syncSpellEffect(tokenDocument, itemUuid)
  }

  //Add effect on a token when a template is created
  static async initiateTemplateEffect(template){
    let templateDocument = template.document
    //The preview a player drags before placing the template is drawn too, with no id: it is no template yet, and
    //an effect from it would have no template (nor scene) to belong to, nor anything to lift it
    if (!templateDocument.id) return
    if (!templateDocument.flags.sr5?.environmentalModifiers && !templateDocument.flags.sr5?.itemHasEffect) return
    for (let t of templateDocument.parent.tokens){
      if (templateDocument.flags.sr5.itemHasEffect){
        await this.syncSpellEffect(t, templateDocument.flags.sr5.itemUuid)
        continue
      }
      let isInTemplate = await this.checkIfTemplateContainsToken(templateDocument, t)
      if (isInTemplate) await this.createTemplateEffect(t, templateDocument)
    }
    //A grenade thrown out of range has its template removed at once (rollData-Weapon, "target too far"), while
    //the effects above were still being created: removeTemplateEffect found none to lift, and they stayed on
    //every token inside. Lift them here once the template is gone.
    let templates = templateDocument.parent.templates
    if (templates && !templates.get(templateDocument.id)) await this.removeTemplateEffect(templateDocument)
  }

  //Remove effect on tokens when template is deleted
  static async removeTemplateEffect(templateDocument){
    if (!templateDocument.flags.sr5?.environmentalModifiers && !templateDocument.flags.sr5?.itemHasEffect) return
    for (let t of templateDocument.parent.tokens){
      //A spell's effect stays while another template of the spell still covers the token
      if (templateDocument.flags.sr5.itemHasEffect){
        await this.syncSpellEffect(t, templateDocument.flags.sr5.itemUuid, templateDocument)
        continue
      }
      let actor = await SR5_EntityHelpers.getRealActorFromID(t.id)
      //A token with no actor leaves the next ones to clear
      if (!actor) continue
      await this.deleteTemplateEffect(actor, templateDocument.uuid)
    }
  }

  static async checkUpdatedTemplateEffect(templateDocument){
    if (!templateDocument.flags.sr5?.environmentalModifiers && !templateDocument.flags.sr5?.itemHasEffect) return
    for (let t of templateDocument.parent.tokens){
      SR5_EffectArea.checkIfTokenIsInTemplate(t)
    }
  }
}