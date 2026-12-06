/**
 * The Traveler lifestyle (Run Faster p. 212): its points are rolled every month, 1D6 + 2, and the gamemaster
 * provides its Assets and Services, which add nothing to its cost. Its points go to Comforts and Security only.
 */
export const TRAVELER_POINTS_FORMULA = "1d6 + 2"

/** The option types the establishment provides to a Traveler: they cost neither nuyen nor points. */
export const TRAVELER_PROVIDED_TYPES = ["asset", "service"]

/** Services that follow the character rather than the place, paid on a Traveler too (Run Faster p. 218). */
export const TRAVELER_NOT_PROVIDED = ["discreetCleaningService"]

/** Whether an option of this type and name, on this lifestyle, is provided rather than bought. */
export function providedByTraveler(lifestyleType, optionType, optionName) {
  return lifestyleType === "traveler" && TRAVELER_PROVIDED_TYPES.includes(optionType) &&
    !TRAVELER_NOT_PROVIDED.includes(optionName)
}

/**
 * Rolls the month's points of a Traveler lifestyle, shows the roll in the chat and writes the result as the
 * lifestyle's base points.
 */
export async function rollTravelerPoints(item) {
  if (item?.system?.type !== "traveler") return null
  const roll = await new Roll(TRAVELER_POINTS_FORMULA).evaluate()
  await roll.toMessage({
    speaker: ChatMessage.getSpeaker({
      actor: item.actor
    }),
    flavor: game.i18n.format("SR5.LifestyleTravelerPointsRoll", {
      name: item.name
    }),
  })
  await item.update({
    "system.point.base": roll.total
  })
  return roll.total
}
