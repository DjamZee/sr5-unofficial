import {
  SR5_EntityHelpers
} from "../entities/helpers.js"
import {
  SR5_EffectArea
} from "../system/effectArea.js"
import {
  SR5_Jammer
} from "../system/jammer.js"
import {
  SR5_GrappleHelpers
} from "../rolls/roll-helpers/grapple.js"

export async function sr5HookCreateToken(tokenDocument) {
  if (!game.user.isGM) return
  let tokenData = foundry.utils.duplicate(tokenDocument)
  tokenData = await SR5_EntityHelpers.getVisionData(tokenData, tokenDocument.actor, tokenDocument.parent)
  //The vision fields only: the whole token carried the delta of an unlinked token (see visionUpdate)
  const update = SR5_EntityHelpers.visionUpdate(tokenData)
  if (tokenDocument.texture?.src == "") update["texture.src"] = tokenDocument.actor.img
  await tokenDocument.update(update)
}

export async function sr5HookUpdateToken(tokenDocument, change) {
  // A coordinate of 0 is a move too (the left or top edge of the scene)
  if ("x" in change || "y" in change) {
    SR5_EffectArea.tokenAura(tokenDocument)
    if (game.users?.activeGM?.isSelf) SR5_EffectArea.checkIfTokenIsInTemplate(tokenDocument)
    //A physical jammer's noise depends on the distance (SR5 p. 443): measured again whoever moved
    SR5_Jammer.refreshScene(tokenDocument.parent)
  }
}

//A token gone takes its area jammer with it, and leaves the noise others gave it behind
export function sr5HookDeleteToken(tokenDocument) {
  //An unlinked token's effects go with its synthetic actor: only the others are measured again
  SR5_Jammer.refreshScene(tokenDocument.parent)
  //A fighter removed from the scene lets go of its hold, or is let go (grappling rules only)
  if (SR5_GrappleHelpers.isActive()) SR5_GrappleHelpers.onDeleteToken(tokenDocument)
}

export function sr5HookPreDeleteToken(tokenDocument, _options, _userId) {
  //No canvas (disabled, or a scene deleted from the sidebar): canvas.tokens is undefined
  let deleteToken = canvas?.tokens?.get(tokenDocument.id)
  if (!deleteToken) return
  // GSAP/TweenMax was removed in Foundry v12+; no animation cleanup needed
}
