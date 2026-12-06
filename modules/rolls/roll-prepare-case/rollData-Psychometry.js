import {
  SR5_PrepareRollHelper
} from "../roll-prepare-helpers.js"
import {
  PSYCHOMETRY_TIMES, PSYCHOMETRY_BOXES
} from "../../system/psychometry-rules.js"

// Psychometry (Street Grimoire p. 147): Assensing + Intuition + initiate grade [Astral], the Psychometry Table
// (p. 146) in the dialog. Assensing + Intuition and the penalties are those of astral tracking (same pool), without
// the effects aimed at astral tracking alone
export default function psychometry(rollData, actor){
  rollData.test.title = game.i18n.localize("SR5.PsychometryTest")

  const tracking = actor.system.magic.astralTracking.modifiers
  rollData.dicePool.composition = tracking.filter(mod => (mod.type === "skillRating" || mod.type === "linkedAttribute" || mod.type === "skillGroup"))
  const grade = actor.system.magic.initiationGrade || 0
  if (grade) rollData.dicePool.composition.push({
    source: game.i18n.localize("SR5.InitiationGrade").trim(), type: "initiationGrade", value: grade
  })
  rollData.dicePool.base = SR5_PrepareRollHelper.getBaseDicepool(rollData)
  rollData.dicePool.modifiers = SR5_PrepareRollHelper.getDicepoolModifiers(rollData, tracking.filter(mod => String(mod.type).startsWith("penalty")))

  rollData.limit.base = SR5_PrepareRollHelper.getBaseLimit(actor.system.limits.astralLimit.value, actor.system.limits.astralLimit.modifiers)
  rollData.limit.modifiers = SR5_PrepareRollHelper.getLimitModifiers(rollData, actor.system.limits.astralLimit.modifiers)

  rollData.test.type = "psychometry"
  rollData.limit.type = "astralLimit"
  rollData.dialogSwitch.psychometry = true
  rollData.lists = rollData.lists || {
  }
  rollData.lists.psychometryTimes = Object.fromEntries(Object.entries(PSYCHOMETRY_TIMES).map(([key, value]) => [
    key, `${game.i18n.localize(`SR5.PsychometryTime_${key}`)} (${value >= 0 ? "+" : ""}${value})`
  ]))
  rollData.lists.psychometryBoxes = Object.fromEntries(Object.entries(PSYCHOMETRY_BOXES).map(([key, value]) => [
    key, `${game.i18n.localize(`SR5.Psychometry_${key}`)} (${value >= 0 ? "+" : ""}${value})`
  ]))

  if (actor.system.magic.bgCount.value > 0){
    rollData = SR5_PrepareRollHelper.addBackgroundCountLimitModifiers(rollData, actor)
  }

  return rollData
}
