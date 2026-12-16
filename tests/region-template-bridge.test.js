import {
  describe, it, expect, vi, beforeEach, afterEach
} from "vitest"

const {
  isSR5TemplateRegion, templateDistance, patchTemplateFromRegion, templateOfRegion, moveTemplate
} = await import("../modules/system/region-template-bridge.js")

// Foundry V14 bridge for the templates (task 5a of the V14 survey)
const circle = {
  type: "circle", x: 500, y: 400, radius: 1706.67
}

function region(flags, shapes = [circle], grid = {
  size: 256, distance: 1.5
}){
  return {
    id: "r1", flags, shapes, parent: {
      grid
    }
  }
}

describe("isSR5TemplateRegion", () => {
  it("keeps only a template of the system", () => {
    expect(isSR5TemplateRegion(region({
      sr5: {
        item: "i"
      }, core: {
        MeasuredTemplate: true
      }
    }))).toBe(true)
    expect(isSR5TemplateRegion(region({
      core: {
        MeasuredTemplate: true
      }
    }))).toBe(false)
    expect(isSR5TemplateRegion(region({
      sr5: {
        item: "i"
      }
    }))).toBe(false)
    expect(isSR5TemplateRegion(null)).toBe(false)
  })
})

describe("templateDistance", () => {
  it("measures with the region's own grid, not the default one", () => {
    // 10 m on a scene of 256 px for 1.5 m
    expect(templateDistance(circle, {
      size: 256, distance: 1.5
    }, 0)).toBeCloseTo(10, 2)
    expect(templateDistance({
      type: "cone", radius: 666.67
    }, {
      size: 100, distance: 1.5
    }, 0)).toBeCloseTo(10, 2)
    expect(templateDistance({
      type: "line", length: 200
    }, {
      size: 100, distance: 1.5
    }, 0)).toBeCloseTo(3, 5)
  })
  it("keeps the given distance without a length", () => {
    expect(templateDistance({
      type: "polygon"
    }, {
      size: 100, distance: 1.5
    }, 7)).toBe(7)
    expect(templateDistance(circle, null, 7)).toBe(7)
  })
})

describe("V14", () => {
  let original
  beforeEach(() => {
    // A view built from its source, as V14 does; updateSource would loop there (14.371)
    class View {
      constructor(source, options){
        Object.assign(this, source)
        this.parent = options?.parent
      }
      static fromSource(source, options){
        return new View(source, options)
      }
      toObject(){
        return {
          id: this.id, distance: this.distance, flags: this.flags
        }
      }
      updateSource(){
        throw new Error("updateSource loops in V14")
      }
    }
    original = vi.fn(r => View.fromSource({
      id: r.id, distance: 25.6, flags: r.flags
    }, {
      parent: r.parent
    }))
    globalThis.game = {
      release: {
        generation: 14
      }
    }
    globalThis.foundry = {
      documents: {
        MeasuredTemplateDocument: {
          _fromRegion: original
        }
      }
    }
  })
  afterEach(() => {
    delete globalThis.game
    delete globalThis.foundry
  })

  it("patches the template view of a Region once, measured on its scene", () => {
    patchTemplateFromRegion()
    patchTemplateFromRegion()
    const MTD = foundry.documents.MeasuredTemplateDocument
    expect(MTD._fromRegion.sr5Patched).toBe(true)
    const template = templateOfRegion(region({
      sr5: {
        item: "i"
      }, core: {
        MeasuredTemplate: true
      }
    }))
    expect(original).toHaveBeenCalledTimes(1)
    expect(template.distance).toBeCloseTo(10, 2)
    expect(templateOfRegion(region({
      core: {
        MeasuredTemplate: true
      }
    }))).toBeNull()
  })

  it("does nothing in V13", () => {
    game.release.generation = 13
    patchTemplateFromRegion()
    expect(foundry.documents.MeasuredTemplateDocument._fromRegion).toBe(original)
  })

  it("moves a template by its Region's shapes", async () => {
    const update = vi.fn(async () => {})
    const reg = {
      shapes: [{
        type: "circle", x: 10, y: 20, radius: 5
      }], update
    }
    const template = {
      id: "r1", x: 10, y: 20, update: vi.fn(), parent: {
        regions: {
          get: id => id === "r1" ? reg : undefined
        }
      }
    }
    await moveTemplate(template, 3, -4)
    expect(template.update).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith({
      shapes: [{
        type: "circle", x: 13, y: 16, radius: 5
      }]
    })
  })

  it("updates the template itself in V13", async () => {
    game.release.generation = 13
    const template = {
      id: "r1", x: 10, y: 20, update: vi.fn(async () => {}), parent: {
      }
    }
    await moveTemplate(template, 3, -4)
    expect(template.update).toHaveBeenCalledWith({
      x: 13, y: 16
    })
  })
})
