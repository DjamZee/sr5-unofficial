import {
  describe, it, expect
} from "vitest"
import {
  readFileSync
} from "node:fs"
import {
  isPsychometry, knowsPsychometry, psychometryModifiers, psychometryTotal, psychometryInfoLevel, PSYCHOMETRY_TIMES, PSYCHOMETRY_BOXES
} from "../modules/system/psychometry-rules.js"

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")

// Street Grimoire p. 146: Psychometry Table
describe("Psychometry Table (Street Grimoire p. 146)", () => {
  it("time since the imprint: 1 day +0 to 1 decade -8", () => {
    expect(PSYCHOMETRY_TIMES).toEqual({
      day: 0, week: -2, month: -4, year: -6, decade: -8
    })
    expect(psychometryTotal({
      time: "day"
    })).toBe(0)
    expect(psychometryTotal({
      time: "month"
    })).toBe(-4)
    expect(psychometryTotal({
    })).toBe(0)
    expect(psychometryTotal({
      time: "unknown"
    })).toBe(0)
  })

  it("each additional decade -2, only after the decade line", () => {
    expect(psychometryTotal({
      time: "decade", extraDecades: 3
    })).toBe(-14)
    expect(psychometryTotal({
      time: "year", extraDecades: 3
    })).toBe(-6)
  })

  it("the boxes of the table", () => {
    expect(PSYCHOMETRY_BOXES).toEqual({
      strongLink: 2, initiateConnection: 2, violence: 3, violentDeath: 4, largePlace: -2, signatureErased: -1
    })
    expect(psychometryTotal({
      boxes: {
        strongLink: true, violence: true, signatureErased: true, largePlace: false
      }
    })).toBe(4)
  })

  it("bonded focus + rating, Purification - Force, only when ticked", () => {
    expect(psychometryTotal({
      focus: {
        checked: true, rating: 3
      }
    })).toBe(3)
    expect(psychometryTotal({
      focus: {
        checked: false, rating: 3
      }
    })).toBe(0)
    expect(psychometryTotal({
      purification: {
        checked: true, force: "5"
      }
    })).toBe(-5)
  })

  it("additional imprints -1 each, previous attempts -2 each, never negative counts", () => {
    expect(psychometryTotal({
      extraImprints: 2, attempts: 1
    })).toBe(-4)
    expect(psychometryTotal({
      extraImprints: -3, attempts: "x"
    })).toBe(0)
  })

  it("one modifier per line, with the counts", () => {
    expect(psychometryModifiers({
      time: "week", violentDeath: true, boxes: {
        violentDeath: true
      }, attempts: 2
    })).toEqual([
      {
        key: "time_week", value: -2
      },
      {
        key: "violentDeath", value: 4
      },
      {
        key: "attempts", value: -4, count: 2
      },
    ])
  })
})

describe("Psychometry information and recognition", () => {
  it("information levels 0, 1, 2, 3, 4+", () => {
    expect([0, 1, 2, 3, 4, 7, undefined].map(psychometryInfoLevel)).toEqual([0, 1, 2, 3, 4, 4, 0])
  })

  it("recognised by its French or English name, metamagic only", () => {
    expect(isPsychometry({
      type: "itemMetamagic", name: "Psychométrie"
    })).toBe(true)
    expect(isPsychometry({
      type: "itemMetamagic", name: "Psychometry"
    })).toBe(true)
    expect(isPsychometry({
      type: "itemMetamagic", name: "Autre", flags: {
        sr5: {
          nameVO: "Psychometry"
        }
      }
    })).toBe(true)
    expect(isPsychometry({
      type: "itemSpell", name: "Psychométrie"
    })).toBe(false)
    expect(knowsPsychometry({
      items: [{
        type: "itemMetamagic", name: "Centrage"
      }, {
        type: "itemMetamagic", name: "Psychométrie"
      }]
    })).toBe(true)
  })

  it("every label used has its French and English key", () => {
    const fr = JSON.parse(read("lang/fr.json")), en = JSON.parse(read("lang/en.json"))
    const keys = ["SR5.PsychometryTest", "SR5.PsychometryRead", "SR5.PsychometryReminder", "SR5.PsychometryInfo",
      ...Object.keys(PSYCHOMETRY_TIMES).map(k => `SR5.PsychometryTime_${k}`),
      ...[...Object.keys(PSYCHOMETRY_BOXES), "extraDecades", "focus", "purification", "extraImprints", "attempts"].map(k => `SR5.Psychometry_${k}`),
      ...[0, 1, 2, 3, 4].map(n => `SR5.PsychometryInfo_${n}`)]
    for (const k of keys) {
      expect(fr[k], k).toBeTruthy()
      expect(en[k], k).toBeTruthy()
    }
  })
})
