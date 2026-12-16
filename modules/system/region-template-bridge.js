// Foundry V14 bridge for the measured templates (V14 survey, task 5a). V14 merges MeasuredTemplate into Region: a
// template the system places becomes a Region with the same id, its flags kept and flags.core.MeasuredTemplate set,
// and only the Region hooks are called. Each Region hook is passed on to the template hook of the system, with the
// template view V14 builds of the Region (same id, uuid Scene.x.MeasuredTemplate.y, x, y, distance, flags), so the
// area effects, the jammer and the cleanup on deletion keep working. The full port to the Regions (5b) is apart.
export const isV14 = () => (globalThis.game?.release?.generation ?? 13) >= 14

// A Region that stands for one of the system's templates
export function isSR5TemplateRegion(region){
  return !!(region?.flags?.sr5 && region.flags.core?.MeasuredTemplate)
}

// Pixels per scene unit of the grid V14 measures a shape with (a gridless copy for a shape not bound to the grid)
function pixelsPerUnit(grid){
  return grid?.size && grid?.distance ? grid.size / grid.distance : null
}

// The template's distance, in the units of the Region's own scene. V14's _fromRegion reads `this.parent`, which is
// the class there, so it measures with the default grid of the system (100 px for 1.5 m): on a scene of 256 px per
// square a 10 m circle came out at 25.6 m. Null when the shape gives no length (a polygon)
export function templateDistance(shape, grid, fallback){
  const ppu = pixelsPerUnit(grid)
  if (!shape || !ppu) return fallback
  if (shape.type === "circle" || shape.type === "cone") return shape.radius / ppu
  if (shape.type === "line") return shape.length / ppu
  if (shape.type === "rectangle") return Math.hypot(shape.width, shape.height) / ppu
  return fallback
}

// Install once, at init, in V14: the template view of a Region measured on its scene's grid
export function patchTemplateFromRegion(){
  const MTD = foundry.documents?.MeasuredTemplateDocument
  if (!isV14() || typeof MTD?._fromRegion !== "function" || MTD._fromRegion.sr5Patched) return
  const original = MTD._fromRegion
  const patched = function(region){
    const template = original.call(this, region)
    const distance = templateDistance(region.shapes?.at?.(0) ?? region.shapes?.[0], region.parent?.grid, template.distance)
    if (!Number.isFinite(distance) || distance === template.distance) return template
    // Built again from its source: updateSource on this view goes back through _fromRegion in 14.371 and never ends
    // (measured on the V14 bench, 08/12)
    return template.constructor.fromSource({
      ...template.toObject(), distance
    }, {
      parent: template.parent
    })
  }
  patched.sr5Patched = true
  MTD._fromRegion = patched
}

// The template view of a Region (null for a Region that is not one of the system's templates)
export function templateOfRegion(region){
  if (!isSR5TemplateRegion(region)) return null
  return foundry.documents.MeasuredTemplateDocument._fromRegion(region)
}

// Move a template by an offset in pixels. In V14, MeasuredTemplateDocument.updateDocuments skips every Region that IS a
// template (its test is the wrong way round in 14.371), so a template.update() does nothing: the Region's shapes are
// moved instead. Returns the promise of the update
export function moveTemplate(template, dx, dy){
  const region = isV14() ? template.parent?.regions?.get(template.id) : null
  if (!region) return template.update({
    x: template.x + dx, y: template.y + dy
  })
  const shapes = region.shapes.map(s => {
    const data = s.toObject ? s.toObject() : {
      ...s
    }
    return {
      ...data, x: data.x + dx, y: data.y + dy
    }
  })
  return region.update({
    shapes
  })
}
