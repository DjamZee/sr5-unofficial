import {
  describe, it, expect, vi
} from "vitest"
import {
  effectOrigin, findEffectByOrigin, withOriginFlag, originFlagUpdate, isUuidOrigin
} from "../modules/system/effect-origin.js"
import {
  effectOriginUpdates, migrateEffectOriginsOf, runEffectOriginMigration, EFFECT_ORIGIN_MIGRATION, migrateCompendiumTokenDelta
} from "../modules/migration-effect-origin.js"
import {
  originFlagCreateUpdate, registerEffectOriginHooks
} from "../modules/system/effect-origin.js"
import {
  afterEach
} from "vitest"

// The preCreate hooks: an actor imported after the migration (a Megapack spirit and its initiativeMode) gets its flags
describe("effect origin flag at creation", () => {
  const spirit = () => ({
    documentName: "Actor",
    _source: {
      effects: [{
        _id: "e1", origin: "initiativeMode", flags: {
          core: {
            active: true
          }
        }
      }, {
        _id: "e2", origin: "Compendium.sr5.items.Item.xyz", flags: {
        }
      }],
      items: [{
        _id: "i1", effects: [{
          _id: "e3", origin: "astralVision"
        }]
      }, {
        _id: "i2", effects: []
      }]
    }
  })

  it("flags an imported actor's effects and its items' effects, keeps UUIDs and other flags", () => {
    const actor = spirit()
    const update = originFlagCreateUpdate(actor, actor._source)
    expect(update.effects[0].flags).toEqual({
      core: {
        active: true
      }, sr5: {
        origin: "initiativeMode"
      }
    })
    expect(update.effects[1].flags.sr5).toBeUndefined()
    expect(update.items[0].effects[0].flags.sr5.origin).toBe("astralVision")
    expect(update.items[1]).toBe(actor._source.items[1])
    expect(actor._source.effects[0].flags.sr5).toBeUndefined()
  })

  it("reads the raw creation data when V14 has already emptied the source's origin", () => {
    const effect = {
      documentName: "ActiveEffect", _source: {
        origin: null, flags: {
        }
      }
    }
    expect(originFlagCreateUpdate(effect, {
      origin: "noAction"
    })).toEqual({
      flags: {
        sr5: {
          origin: "noAction"
        }
      }
    })
    const actor = {
      documentName: "Actor", _source: {
        effects: [{
          _id: "e1", origin: null
        }], items: []
      }
    }
    expect(originFlagCreateUpdate(actor, {
      effects: [{
        _id: "e1", origin: "cover"
      }]
    }).effects[0].flags.sr5.origin).toBe("cover")
  })

  it("asks nothing when every flag is there or nothing is free text", () => {
    expect(originFlagCreateUpdate({
      documentName: "ActiveEffect", _source: {
        origin: "prone", flags: {
          sr5: {
            origin: "prone"
          }
        }
      }
    }, {
      origin: "prone"
    })).toBeNull()
    expect(originFlagCreateUpdate({
      documentName: "Item", _source: {
        effects: [{
          _id: "e", origin: "Actor.a.Item.b"
        }]
      }
    }, {
    })).toBeNull()
  })

  it("the hooks write it with updateSource", () => {
    const handlers = {
    }
    const savedHooks = globalThis.Hooks
    globalThis.Hooks = {
      on: (name, fn) => {
        handlers[name] = fn
      }
    }
    try {
      registerEffectOriginHooks()
      expect(Object.keys(handlers).sort()).toEqual(["preCreateActiveEffect", "preCreateActor", "preCreateItem"])
      const updateSource = vi.fn()
      handlers.preCreateActiveEffect({
        documentName: "ActiveEffect", _source: {
          origin: "prone"
        }, updateSource
      }, {
        origin: "prone"
      })
      expect(updateSource).toHaveBeenCalledWith({
        flags: {
          sr5: {
            origin: "prone"
          }
        }
      })
    } finally {
      globalThis.Hooks = savedHooks
    }
  })
})

// An unlinked token of a compendium scene: one token update, nothing when already done
describe("migrateCompendiumTokenDelta", () => {
  it("writes the delta's effects and its items' effects in one token update", async () => {
    const update = vi.fn()
    const token = {
      update, delta: {
        _source: {
          effects: [{
            _id: "e1", origin: "cover", flags: {
            }
          }, {
            _id: "e2", origin: "Actor.a"
          }], items: [{
            _id: "i1", effects: [{
              _id: "e3", origin: "noAction"
            }]
          }]
        }
      }
    }
    expect(await migrateCompendiumTokenDelta(token)).toBe(2)
    const [data, options] = update.mock.calls[0]
    expect(options).toEqual({
      render: false
    })
    expect(data.delta.effects[0].flags.sr5.origin).toBe("cover")
    expect(data.delta.effects[1].flags).toBeUndefined()
    expect(data.delta.items[0].effects[0].flags.sr5.origin).toBe("noAction")
  })

  it("does nothing on a delta already flagged", async () => {
    const update = vi.fn()
    expect(await migrateCompendiumTokenDelta({
      update, delta: {
        _source: {
          effects: [{
            _id: "e1", origin: "cover", flags: {
              sr5: {
                origin: "cover"
              }
            }
          }]
        }
      }
    })).toBe(0)
    expect(update).not.toHaveBeenCalled()
  })
})

// The ready hook: the active GM alone, once, and marked done only when nothing failed
describe("runEffectOriginMigration", () => {
  let saved
  const setup = ({
    isGM = true, active = true, stored = 0, actors = []
  } = {
  }) => {
    saved = {
      user: game.user, users: game.users, actors: game.actors, items: game.items, scenes: game.scenes, packs: game.packs,
      get: game.settings.get, set: game.settings.set
    }
    const set = vi.fn()
    Object.assign(game, {
      user: {
        id: "me", isGM
      }, users: {
        activeGM: {
          id: active ? "me" : "other"
        }
      }, actors, items: [], scenes: [], packs: []
    })
    game.settings.get = () => stored
    game.settings.set = set
    return set
  }
  afterEach(() => {
    Object.assign(game, {
      user: saved.user, users: saved.users, actors: saved.actors, items: saved.items, scenes: saved.scenes, packs: saved.packs
    })
    game.settings.get = saved.get
    game.settings.set = saved.set
  })

  it("does nothing for a player or a GM who is not the active one", async () => {
    const update = vi.fn()
    const actor = {
      name: "A", updateEmbeddedDocuments: update, items: new Map(), _source: {
        effects: [{
          _id: "e", origin: "prone"
        }]
      }
    }
    let set = setup({
      isGM: false, actors: [actor]
    })
    await runEffectOriginMigration()
    expect(update).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
    game.settings.get = saved.get
    game.settings.set = saved.set
    Object.assign(game, {
      user: saved.user, users: saved.users, actors: saved.actors
    })
    set = setup({
      active: false, actors: [actor]
    })
    await runEffectOriginMigration()
    expect(update).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
  })

  it("marks the world done when everything was written", async () => {
    const update = vi.fn()
    const set = setup({
      actors: [{
        name: "A", updateEmbeddedDocuments: update, items: new Map(), _source: {
          effects: [{
            _id: "e", origin: "prone"
          }]
        }
      }]
    })
    await runEffectOriginMigration()
    expect(update).toHaveBeenCalledOnce()
    expect(set).toHaveBeenCalledWith("sr5", "effectOriginMigration", EFFECT_ORIGIN_MIGRATION)
  })

  it("leaves the setting at 0 after a failure, to try again at the next load", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const set = setup({
      actors: [{
        name: "A", updateEmbeddedDocuments: () => {
          throw new Error("refused")
        }, items: new Map(), _source: {
          effects: [{
            _id: "e", origin: "prone"
          }]
        }
      }]
    })
    await runEffectOriginMigration()
    expect(set).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it("does not run again once done", async () => {
    const update = vi.fn()
    const set = setup({
      stored: EFFECT_ORIGIN_MIGRATION, actors: [{
        name: "A", updateEmbeddedDocuments: update, items: new Map(), _source: {
          effects: [{
            _id: "e", origin: "prone"
          }]
        }
      }]
    })
    await runEffectOriginMigration()
    expect(update).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
  })
})

// Foundry V14 sets a free text origin to null: the system's marks live in flags.sr5.origin, and the migration copies
// the old origin there while the world is still opened in V13.
describe("effect origin read from the flag", () => {
  it("reads the flag first, then a free text origin", () => {
    expect(effectOrigin({
      origin: null, flags: {
        sr5: {
          origin: "prone"
        }
      }
    })).toBe("prone")
    expect(effectOrigin({
      origin: "cover"
    })).toBe("cover")
    expect(effectOrigin({
      origin: "cover", flags: {
        sr5: {
          origin: "coverFull"
        }
      }
    })).toBe("coverFull")
  })

  it("reads the text V14 keeps in flags.core.originText", () => {
    const v14 = {
      origin: null, flags: {
        core: {
          originText: "initiativeMode"
        }
      }
    }
    expect(effectOrigin(v14)).toBe("initiativeMode")
    expect(originFlagUpdate({
      _id: "e", ...v14
    })).toEqual({
      _id: "e", "flags.sr5.origin": "initiativeMode"
    })
    expect(originFlagCreateUpdate({
      documentName: "ActiveEffect", _source: v14
    }, v14)).toEqual({
      flags: {
        sr5: {
          origin: "initiativeMode"
        }
      }
    })
    expect(effectOrigin({
      origin: null, flags: {
        core: {
          originText: "Actor.a.Item.b"
        }
      }
    })).toBeUndefined()
  })

  it("never takes a UUID for a mark", () => {
    expect(isUuidOrigin("Actor.abc.Item.def")).toBe(true)
    expect(effectOrigin({
      origin: "Actor.abc.Item.def"
    })).toBeUndefined()
    expect(effectOrigin({
      origin: "Compendium.sr5.items.Item.xyz"
    })).toBeUndefined()
  })

  it("finds an effect V14 has emptied, by its flag", () => {
    const effects = [{
      id: "a", origin: null, flags: {
      }
    }, {
      id: "b", origin: null, flags: {
        sr5: {
          origin: "initiativeMode"
        }
      }
    }]
    expect(findEffectByOrigin(effects, "initiativeMode")?.id).toBe("b")
    expect(findEffectByOrigin(effects, "noAction")).toBeUndefined()
  })

  it("writes the flag on new effect data and keeps the old origin beside it", () => {
    const data = withOriginFlag({
      origin: "noAction", flags: {
        core: {
          overlay: true
        }
      }
    })
    expect(data.flags.sr5.origin).toBe("noAction")
    expect(data.flags.core.overlay).toBe(true)
    expect(data.origin).toBe("noAction")
    expect(withOriginFlag({
      origin: "Actor.x"
    }).flags).toBeUndefined()
  })
})

describe("effect origin migration", () => {
  const prone = {
    _id: "e1", origin: "prone", flags: {
    }
  }
  const fromItem = {
    _id: "e2", origin: "Actor.abc.Item.def", flags: {
    }
  }
  const done = {
    _id: "e3", origin: "cover", flags: {
      sr5: {
        origin: "cover"
      }
    }
  }

  it("copies a free text origin into the flag", () => {
    expect(originFlagUpdate(prone)).toEqual({
      _id: "e1", "flags.sr5.origin": "prone"
    })
  })

  it("leaves a real UUID origin intact", () => {
    expect(originFlagUpdate(fromItem)).toBeNull()
    expect(effectOriginUpdates([fromItem])).toEqual([])
  })

  it("changes nothing when run again", () => {
    expect(originFlagUpdate(done)).toBeNull()
    expect(effectOriginUpdates([prone, fromItem, done])).toEqual([{
      _id: "e1", "flags.sr5.origin": "prone"
    }])
    const migrated = {
      ...prone, flags: {
        sr5: {
          origin: "prone"
        }
      }
    }
    expect(effectOriginUpdates([migrated, fromItem, done])).toEqual([])
  })

  it("writes the actor's effects and those of its items, nothing when already done", async () => {
    const itemUpdate = vi.fn()
    const actor = {
      updateEmbeddedDocuments: vi.fn(),
      items: new Map([["i1", {
        updateEmbeddedDocuments: itemUpdate
      }]]),
      _source: {
        effects: [prone, fromItem], items: [{
          _id: "i1", effects: [{
            _id: "e4", origin: "noAction"
          }]
        }]
      }
    }
    expect(await migrateEffectOriginsOf(actor)).toBe(2)
    expect(actor.updateEmbeddedDocuments).toHaveBeenCalledWith("ActiveEffect", [{
      _id: "e1", "flags.sr5.origin": "prone"
    }], {
      render: false
    })
    expect(itemUpdate).toHaveBeenCalledWith("ActiveEffect", [{
      _id: "e4", "flags.sr5.origin": "noAction"
    }], {
      render: false
    })

    const again = {
      updateEmbeddedDocuments: vi.fn(), items: new Map(), _source: {
        effects: [done, fromItem]
      }
    }
    expect(await migrateEffectOriginsOf(again)).toBe(0)
    expect(again.updateEmbeddedDocuments).not.toHaveBeenCalled()
  })
})
