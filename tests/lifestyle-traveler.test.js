import {
  describe, it, expect, vi, afterEach
} from "vitest"
import {
  providedByTraveler, rollTravelerPoints, TRAVELER_POINTS_FORMULA
} from "../modules/entities/items/lifestyle-traveler.js"

// Run Faster p. 212: 1D6 + 2 points a month; the establishment provides the Assets and Services
describe("the Traveler lifestyle (Run Faster p. 212)", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("is given its Assets and Services, not its other options", () => {
    expect(providedByTraveler("traveler", "asset")).toBe(true)
    expect(providedByTraveler("traveler", "service")).toBe(true)
    expect(providedByTraveler("traveler", "outing")).toBe(false)
    expect(providedByTraveler("traveler", "positiveOption")).toBe(false)
    expect(providedByTraveler("low", "asset")).toBe(false)
  })

  it("keeps the discreet cleaning service, which follows the character (Run Faster p. 218)", () => {
    expect(providedByTraveler("traveler", "service", "discreetCleaningService")).toBe(false)
    expect(providedByTraveler("traveler", "service", "discreetDeliveryman")).toBe(true)
  })

  it("rolls 1D6 + 2, shows it in the chat and writes it as the base points", async () => {
    const toMessage = vi.fn()
    const formulas = []
    vi.stubGlobal("Roll", class {
      constructor(formula) { formulas.push(formula) }
      async evaluate() { this.total = 6; return this }
      toMessage(...args) { return toMessage(...args) }
    })
    vi.stubGlobal("ChatMessage", {
      getSpeaker: () => ({
        alias: "Pete"
      })
    })
    vi.stubGlobal("game", {
      i18n: {
        format: (key, data) => `${key} ${data.name}`
      }
    })
    const update = vi.fn()
    const item = {
      name: "Motels", system: {
        type: "traveler"
      }, update
    }
    expect(await rollTravelerPoints(item)).toBe(6)
    expect(formulas).toEqual([TRAVELER_POINTS_FORMULA])
    expect(TRAVELER_POINTS_FORMULA).toBe("1d6 + 2")
    expect(toMessage).toHaveBeenCalledOnce()
    expect(toMessage.mock.calls[0][0].flavor).toBe("SR5.LifestyleTravelerPointsRoll Motels")
    expect(update).toHaveBeenCalledWith({
      "system.point.base": 6
    })
  })

  it("rolls nothing for another lifestyle", async () => {
    const update = vi.fn()
    expect(await rollTravelerPoints({
      system: {
        type: "low"
      }, update
    })).toBeNull()
    expect(update).not.toHaveBeenCalled()
  })
})
