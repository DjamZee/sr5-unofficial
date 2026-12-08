import {
  describe, it, expect
} from 'vitest'
import {
  getNatureLayout, actorNature, hiddenKeys, migrateScriptLayout
} from '../modules/interface/nature-layout.js'
import {
  getDefaultLayout
} from '../modules/interface/default-layout.js'
import {
  computeLayout
} from '../modules/interface/compute-layout.js'

// Panels shown only what the nature of an actor uses (DjamZ, 06/12)
function actor({
  type = 'actorPc', magicType = '', magic = 0, resonance = 0, active = 'magic', metatype = 'human', critter = false, items = []
} = {
}) {
  return {
    type,
    system: {
      magic: {
        magicType
      },
      activeSpecialAttribute: active,
      specialAttributes: {
        magic: {
          natural: {
            value: magic
          }
        }, resonance: {
          natural: {
            value: resonance
          }
        }
      },
      biography: {
        metatype
      },
      sheetPreferences: {
        tabBiography: {
          critterBiography: critter
        }
      },
    },
    items: items.map(t => ({
      type: t
    })),
  }
}
const sheetOf = a => (a.type === 'actorGrunt' ? 'SR5GruntSheet' : 'SR5ActorSheet')
const hidden = a => hiddenKeys(getNatureLayout(sheetOf(a), a)).split(' ').filter(Boolean)

describe('layout by nature', () => {
  it('a mundane hides both Magic tabs, the Technomancer tab and the critter biography', () => {
    expect(hidden(actor())).toEqual(['B:critterBiography', 'T:Magic@SIDEBAR', 'T:Magician@MAIN', 'T:Technomancer@MAIN'])
  })
  it('a magician keeps Magic, hides Powers, Adept powers and Power points', () => {
    expect(hidden(actor({
      magicType: 'magician', magic: 6, items: ['itemSpell']
    }))).toEqual(['B:adeptPowerPoint', 'B:adeptPowers', 'B:critterBiography', 'B:powers', 'T:Technomancer@MAIN'])
  })
  it('an adept hides spells and spirits only while they are empty', () => {
    expect(hidden(actor({
      magicType: 'adept', magic: 5, items: ['itemAdeptPower']
    }))).toEqual(['B:critterBiography', 'B:powers', 'B:preparations', 'B:rituals', 'B:spells', 'B:summonedSpirits', 'T:Technomancer@MAIN'])
    expect(hidden(actor({
      magicType: 'adept', magic: 5, items: ['itemSpell']
    }))).not.toContain('B:spells')
  })
  it('a mystical adept keeps all its magic', () => {
    expect(hidden(actor({
      magicType: 'mysticalAdept', magic: 5
    }))).toEqual(['B:critterBiography', 'T:Technomancer@MAIN'])
  })
  it('a technomancer keeps its tab, hides Magic', () => {
    expect(hidden(actor({
      active: 'resonance', resonance: 5, items: ['itemComplexForm']
    }))).toEqual(['B:critterBiography', 'T:Magic@SIDEBAR', 'T:Magician@MAIN'])
  })
  it('an Awakened critter keeps all its magic, even typed magician, and hides the biography', () => {
    expect(hidden(actor({
      critter: true, magicType: 'magician', magic: 8, metatype: '', items: ['itemPower']
    }))).toEqual(['B:biography', 'T:Technomancer@MAIN'])
  })
  it('a mundane critter with powers keeps the Magician tab with its Powers only', () => {
    const a = actor({
      critter: true, metatype: '', items: ['itemPower']
    })
    const keys = hidden(a)
    expect(keys).toContain('T:Magic@SIDEBAR')
    expect(keys).not.toContain('T:Magician@MAIN')
    expect(keys).not.toContain('B:powers')
    expect(keys).toContain('B:spells')
    expect(keys).toContain('T:Technomancer@MAIN')
  })
  it('a block with something in it is never hidden', () => {
    expect(hidden(actor({
      magicType: 'magician', magic: 6, items: ['itemPower', 'itemAdeptPower']
    }))).not.toEqual(expect.arrayContaining(['B:powers']))
    expect(hidden(actor({
      items: ['itemFocus']
    }))).not.toContain('T:Magician@MAIN')
  })
  it('no metatype and critter powers: the biographies stay (doubtful)', () => {
    const keys = hidden(actor({
      metatype: '', magic: 3, items: ['itemPower']
    }))
    expect(keys).not.toContain('B:biography')
    expect(keys).not.toContain('B:critterBiography')
  })
  it('no metatype, no power: human by default', () => {
    expect(actorNature(actor({
      metatype: ''
    })).bio).toBe('metahuman')
  })
  it('a grunt hides the magic and technomancer tabs, its Bio tab has no biography block', () => {
    expect(hidden(actor({
      type: 'actorGrunt'
    }))).toEqual(['T:Magic@SIDEBAR', 'T:Magician@MAIN', 'T:Technomancer@MAIN'])
  })
  it('Magic or Resonance only in natural.base (unprepared source, value 0): Awakened or Emerged all the same', () => {
    const src = actor({
      metatype: '', critter: true
    })
    src.system.specialAttributes.magic.natural = {
      value: 0, base: 7
    }
    expect(actorNature(src).awakened).toBe(true)
    expect(hidden(src)).not.toContain('T:Magic@SIDEBAR')
    const tech = actor()
    tech.system.specialAttributes.resonance.natural = {
      value: 0, base: 5
    }
    expect(actorNature(tech).emerged).toBe(true)
  })
  it('other sheets and no actor: the plain default layout', () => {
    expect(getNatureLayout('SR5SpiritSheet', actor({
      type: 'actorSpirit'
    }))).toEqual(getDefaultLayout('SR5SpiritSheet'))
    expect(getNatureLayout('SR5ActorSheet')).toEqual(getDefaultLayout('SR5ActorSheet'))
  })
  it('computeLayout: a custom layout wins over the nature', () => {
    const custom = getDefaultLayout('SR5ActorSheet')
    const shown = l => l.panels.flatMap(p => p.tabs.map(t => t.label))
    expect(shown(computeLayout('SR5ActorSheet', {
      customLayout: custom
    }, actor()))).toContain('Magician')
    expect(shown(computeLayout('SR5ActorSheet', {
    }, actor()))).not.toContain('Magician')
  })
})

describe('migration of the layouts written by the panneaux-fiches script', () => {
  const scripted = a => {
    const layout = getNatureLayout(sheetOf(a), a)
    a.system.sheetPreferences.customLayout = layout
    a.flags = {
      sr5: {
        panneauxAuto: {
          version: 1, masques: hiddenKeys(layout)
        }
      }
    }
    return a
  }
  it('an untouched copy goes back to automatic, flag removed', () => {
    const a = scripted(actor())
    expect(migrateScriptLayout(a)).toBe(true)
    expect(a.system.sheetPreferences.customLayout).toEqual({
    })
    expect(a.flags.sr5.panneauxAuto).toBeUndefined()
  })
  it('the flag as an array (Megapack, Lite) is recognised the same, in any order', () => {
    const a = scripted(actor())
    a.flags.sr5.panneauxAuto.masques = a.flags.sr5.panneauxAuto.masques.split(' ').reverse()
    expect(migrateScriptLayout(a)).toBe(true)
    expect(a.system.sheetPreferences.customLayout).toEqual({
    })
  })
  it('an array flag whose layout changed by hand stays', () => {
    const a = scripted(actor())
    a.flags.sr5.panneauxAuto.masques = a.flags.sr5.panneauxAuto.masques.split(' ')
    a.system.sheetPreferences.customLayout.panels[1].tabs[0].hidden = true
    migrateScriptLayout(a)
    expect(a.system.sheetPreferences.customLayout.panels.length).toBeGreaterThan(0)
    expect(a.flags.sr5.panneauxAuto).toBeUndefined()
  })
  it('a copy whose hidden blocks changed by hand stays', () => {
    const a = scripted(actor())
    a.system.sheetPreferences.customLayout.panels[0].tabs[0].hidden = true
    migrateScriptLayout(a)
    expect(a.system.sheetPreferences.customLayout.panels.length).toBeGreaterThan(0)
  })
  it('a copy saved again by the dialog (blocks carry a uid) stays', () => {
    const a = scripted(actor())
    for (const p of a.system.sheetPreferences.customLayout.panels) for (const t of p.tabs) for (const b of t.blocks) b.uid = 'x'
    migrateScriptLayout(a)
    expect(a.system.sheetPreferences.customLayout.panels.length).toBeGreaterThan(0)
  })
  it('a manual layout without the flag never moves', () => {
    const a = actor()
    a.system.sheetPreferences.customLayout = getDefaultLayout('SR5ActorSheet')
    expect(migrateScriptLayout(a)).toBe(false)
    expect(a.system.sheetPreferences.customLayout.panels.length).toBeGreaterThan(0)
  })
  it('a partial source (update without system) is left alone', () => {
    const src = {
      flags: {
        sr5: {
          panneauxAuto: {
            version: 1, masques: 'T:Magic@SIDEBAR'
          }
        }
      }
    }
    expect(migrateScriptLayout(src)).toBe(false)
    expect(src.flags.sr5.panneauxAuto).toBeDefined()
  })
})
