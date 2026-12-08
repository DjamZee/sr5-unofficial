import {
  describe, it, expect, beforeEach, afterEach
} from "vitest"
import {
  SR5_EntityHelpers
} from "../modules/entities/helpers.js"

// Foundry V13 keeps a token's detection modes in an array of {id, enabled, range}, Foundry V14 in an object keyed by
// id. The system reads and writes both (Gaëlle's V14 survey, 08/12: ".filter is not a function" at each new token).
describe("detection modes, array (V13) and object (V14)", () => {
  it("V13: keeps the other modes and puts the vision's own", () => {
    const modes = SR5_EntityHelpers.withVisionDetectionMode([{
      id: "basicSight", enabled: true, range: 0
    }, {
      id: "ultrasound", enabled: true, range: 50
    }], "thermographic", 30)
    expect(Array.isArray(modes)).toBe(true)
    expect(modes.map(m => m.id)).toEqual(["basicSight", "thermographic"])
    expect(modes[1]).toEqual({
      id: "thermographic", enabled: true, range: 30
    })
  })

  it("V14: keeps the object shape, switches the other vision off and the vision's own on", () => {
    const modes = SR5_EntityHelpers.withVisionDetectionMode({
      basicSight: {
        enabled: true, range: 0
      }, ultrasound: {
        enabled: true, range: 50
      }
    }, "thermographic", 30)
    expect(Array.isArray(modes)).toBe(false)
    expect(modes.basicSight).toEqual({
      enabled: true, range: 0
    })
    expect(modes.ultrasound.enabled).toBe(false)
    expect(modes.thermographic).toEqual({
      enabled: true, range: 30
    })
  })

  it("lists both shapes alike", () => {
    expect(SR5_EntityHelpers.detectionModeList({
      basicSight: {
        enabled: true, range: 0
      }
    })).toEqual([{
      id: "basicSight", enabled: true, range: 0
    }])
    expect(SR5_EntityHelpers.detectionModeList(undefined)).toEqual([])
  })

  describe("placed tokens, range in the V14 object", () => {
    let saved
    beforeEach(() => {
      saved = {
        get: globalThis.game.settings.get, isNumeric: Number.isNumeric
      }
      globalThis.game.settings.get = (_system, key) => ({
        sr5VisionRangeUltrasound: 50
      })[key] ?? 0
      Number.isNumeric ??= (n) => Number.isFinite(Number(n))
    })
    afterEach(() => {
      globalThis.game.settings.get = saved.get
      Number.isNumeric = saved.isNumeric
    })

    it("writes only the range of the vision's mode", () => {
      const updates = SR5_EntityHelpers.visionRangeUpdatesOfScene({
        grid: {
          units: "ft"
        }, tokens: [{
          id: "u", sight: {
            visionMode: "ultrasound", range: 50
          }, detectionModes: {
            ultrasound: {
              enabled: true, range: 50
            }, basicSight: {
              enabled: true, range: 0
            }
          }
        }]
      })
      expect(updates).toHaveLength(1)
      expect(updates[0]["detectionModes.ultrasound.range"]).toBeCloseTo(164.04, 2)
      expect(updates[0].detectionModes).toBeUndefined()
    })
  })
})
