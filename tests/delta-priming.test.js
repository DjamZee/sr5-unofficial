import {
  describe, it, expect, beforeEach, afterEach, vi
} from "vitest"
import {
  DELTA_PRIMED_FLAG, deltaIsBare, primingUpdates, sr5HookPreCreateTokenPrimeDelta, sr5HookCanvasReadyPrimeDeltas,
  sr5HookUpdateTokenPrimeDelta, sr5HookPreCreateScenePrimeDeltas, sr5HookReadyPrimeDeltas, PRIMING_PACE, nextBatchSize,
  primeScene, primeWorld, sr5HookUserConnectedPrimeDeltas
} from "../modules/system/delta-priming.js"

// No pause between batches in the tests
PRIMING_PACE.pauseMs = 0

// Foundry 14.371's server loses the first write made through the ActorDelta of an unlinked token whose delta holds
// nothing yet (measured 2026-12-10): no delta of an unlinked token is left bare.
const bareDelta = () => ({
  _id: "t1", name: null, type: null, img: null, ownership: null, system: {
  }, flags: {
  }, items: [], effects: []
})

describe("delta-priming: which deltas are bare", () => {
  it("an unlinked token named like its actor, never written", () => {
    expect(deltaIsBare({
      actorLink: false, delta: bareDelta()
    })).toBe(true)
    expect(deltaIsBare({
      actorLink: false
    })).toBe(true)
  })

  it("not a linked token, nor a delta that holds a name, a flag, a field or an item", () => {
    expect(deltaIsBare({
      actorLink: true, delta: bareDelta()
    })).toBe(false)
    expect(deltaIsBare({
      actorLink: false, delta: {
        ...bareDelta(), name: "Ganger"
      }
    })).toBe(false)
    expect(deltaIsBare({
      actorLink: false, delta: {
        ...bareDelta(), flags: {
          world: {
            x: 1
          }
        }
      }
    })).toBe(false)
    expect(deltaIsBare({
      actorLink: false, delta: {
        ...bareDelta(), system: {
          attributes: {
          }
        }
      }
    })).toBe(false)
    expect(deltaIsBare({
      actorLink: false, delta: {
        ...bareDelta(), items: [{
          _id: "i1"
        }]
      }
    })).toBe(false)
  })
})

describe("delta-priming: a token created unlinked", () => {
  it("starts with the flag in its delta", () => {
    const token = {
      _source: {
        actorLink: false, delta: bareDelta()
      }, updateSource: vi.fn()
    }
    sr5HookPreCreateTokenPrimeDelta(token)
    expect(token.updateSource).toHaveBeenCalledWith({
      delta: {
        flags: {
          sr5: {
            [DELTA_PRIMED_FLAG]: true
          }
        }
      }
    })
  })

  it("a linked token, or one whose delta holds something, is left as it is", () => {
    for (const _source of [{
      actorLink: true, delta: bareDelta()
    }, {
      actorLink: false, delta: {
        ...bareDelta(), name: "Ganger"
      }
    }]) {
      const token = {
        _source, updateSource: vi.fn()
      }
      sr5HookPreCreateTokenPrimeDelta(token)
      expect(token.updateSource).not.toHaveBeenCalled()
    }
  })
})

describe("delta-priming: the tokens already placed", () => {
  let saved
  const token = (id, actorLink, delta) => ({
    id, _source: {
      actorLink, delta
    }
  })
  const scene = () => ({
    tokens: [
      token("bare", false, bareDelta()),
      token("linked", true, bareDelta()),
      token("written", false, {
        ...bareDelta(), flags: {
          world: {
            x: 1
          }
        }
      }),
    ],
    updateEmbeddedDocuments: vi.fn(),
  })

  beforeEach(() => {
    saved = {
      users: globalThis.game.users, ready: globalThis.game.ready
    }
    globalThis.game.ready = true
  })
  afterEach(() => {
    globalThis.game.users = saved.users
    globalThis.game.ready = saved.ready
  })

  it("only the bare deltas get the flag, through the Token", () => {
    expect(primingUpdates(scene())).toEqual([{
      _id: "bare", [`delta.flags.sr5.${DELTA_PRIMED_FLAG}`]: true
    }])
  })

  it("the active GM writes them in one request; another user writes nothing", async () => {
    const s = scene()
    globalThis.game.users = {
      activeGM: {
        isSelf: true
      }
    }
    await sr5HookCanvasReadyPrimeDeltas({
      scene: s
    })
    expect(s.updateEmbeddedDocuments).toHaveBeenCalledTimes(1)
    expect(s.updateEmbeddedDocuments.mock.calls[0][1]).toHaveLength(1)

    const other = scene()
    globalThis.game.users = {
      activeGM: {
        isSelf: false
      }
    }
    await sr5HookCanvasReadyPrimeDeltas({
      scene: other
    })
    expect(other.updateEmbeddedDocuments).not.toHaveBeenCalled()
  })

  it("a scene with no bare delta sends nothing", async () => {
    const s = {
      tokens: [token("linked", true, bareDelta())], updateEmbeddedDocuments: vi.fn()
    }
    globalThis.game.users = {
      activeGM: {
        isSelf: true
      }
    }
    await sr5HookCanvasReadyPrimeDeltas({
      scene: s
    })
    expect(s.updateEmbeddedDocuments).not.toHaveBeenCalled()
  })
})

describe("delta-priming: a token unlinked in its configuration", () => {
  let saved
  beforeEach(() => {
    saved = globalThis.game.user
    globalThis.game.user = {
      id: "me"
    }
  })
  afterEach(() => {
    globalThis.game.user = saved
  })
  const unlinked = (delta = null) => ({
    _source: {
      actorLink: false, delta
    }, update: vi.fn()
  })

  it("the user who unlinked it gives it the flag through the Token, right after", async () => {
    const token = unlinked()
    await sr5HookUpdateTokenPrimeDelta(token, {
      actorLink: false
    }, {
    }, "me")
    expect(token.update).toHaveBeenCalledWith({
      [`delta.flags.sr5.${DELTA_PRIMED_FLAG}`]: true
    })
  })

  it("nothing from another user, for another update, or for a delta that holds something", async () => {
    const other = unlinked()
    await sr5HookUpdateTokenPrimeDelta(other, {
      actorLink: false
    }, {
    }, "someone")
    await sr5HookUpdateTokenPrimeDelta(other, {
      name: "x"
    }, {
    }, "me")
    expect(other.update).not.toHaveBeenCalled()

    const filled = unlinked({
      ...bareDelta(), name: "Ganger"
    })
    await sr5HookUpdateTokenPrimeDelta(filled, {
      actorLink: false
    }, {
    }, "me")
    expect(filled.update).not.toHaveBeenCalled()
  })
})

describe("delta-priming: a scene created with its tokens in it", () => {
  it("its unlinked tokens with a bare delta get the flag in the data it is created with", () => {
    const token = (actorLink, delta) => ({
      _source: {
        actorLink, delta
      }, updateSource: vi.fn()
    })
    const bare = token(false, null)
    const link = token(true, null)
    const written = token(false, {
      ...bareDelta(), name: "Ganger"
    })
    sr5HookPreCreateScenePrimeDeltas({
      tokens: [bare, link, written]
    })
    expect(bare.updateSource).toHaveBeenCalledWith({
      delta: {
        flags: {
          sr5: {
            [DELTA_PRIMED_FLAG]: true
          }
        }
      }
    })
    expect(link.updateSource).not.toHaveBeenCalled()
    expect(written.updateSource).not.toHaveBeenCalled()
  })
})

describe("delta-priming: every scene of the world at ready", () => {
  let saved
  beforeEach(() => {
    saved = {
      users: globalThis.game.users, scenes: globalThis.game.scenes
    }
  })
  afterEach(() => {
    globalThis.game.users = saved.users
    globalThis.game.scenes = saved.scenes
  })

  const sceneWith = (id, ...deltas) => ({
    id,
    tokens: deltas.map((delta, n) => ({
      id: `${id}-${n}`, _source: {
        actorLink: false, delta
      }
    })),
    updateEmbeddedDocuments: vi.fn(),
  })

  it("one request per scene that has bare deltas, viewed or not; none for the others; nothing for another user", async () => {
    const a = sceneWith("a", null, bareDelta())
    const b = sceneWith("b", {
      ...bareDelta(), name: "Ganger"
    })
    globalThis.game.scenes = [a, b]
    globalThis.game.users = {
      activeGM: {
        isSelf: true
      }
    }
    await sr5HookReadyPrimeDeltas()
    expect(a.updateEmbeddedDocuments).toHaveBeenCalledTimes(1)
    expect(a.updateEmbeddedDocuments.mock.calls[0][1]).toHaveLength(2)
    expect(b.updateEmbeddedDocuments).not.toHaveBeenCalled()

    const c = sceneWith("c", null)
    globalThis.game.scenes = [c]
    globalThis.game.users = {
      activeGM: {
        isSelf: false
      }
    }
    await sr5HookReadyPrimeDeltas()
    expect(c.updateEmbeddedDocuments).not.toHaveBeenCalled()
  })

  it("at load, canvasReady (before ready) leaves the scene shown to the pass: one request, not two", async () => {
    const s = sceneWith("s", null)
    globalThis.game.scenes = [s]
    globalThis.game.users = {
      activeGM: {
        isSelf: true
      }
    }
    const savedReady = globalThis.game.ready
    globalThis.game.ready = false
    vi.spyOn(console, "log").mockImplementation(() => {})
    try {
      await sr5HookCanvasReadyPrimeDeltas({
        scene: s
      })
      expect(s.updateEmbeddedDocuments).not.toHaveBeenCalled()
      globalThis.game.ready = true
      await sr5HookReadyPrimeDeltas()
    } finally {
      globalThis.game.ready = savedReady
      vi.restoreAllMocks()
    }
    expect(s.updateEmbeddedDocuments).toHaveBeenCalledTimes(1)
  })
})

describe("delta-priming: the pace of the pass over the world", () => {
  let saved
  beforeEach(() => {
    saved = {
      users: globalThis.game.users, scenes: globalThis.game.scenes, canvas: globalThis.canvas
    }
    globalThis.game.users = {
      activeGM: {
        isSelf: true
      }
    }
  })
  afterEach(() => {
    globalThis.game.users = saved.users
    globalThis.game.scenes = saved.scenes
    globalThis.canvas = saved.canvas
    vi.restoreAllMocks()
  })

  const bareScene = (id, count, update = vi.fn(async () => {})) => ({
    id, name: id,
    tokens: Array.from({
      length: count
    }, (_, n) => ({
      id: `${id}-${n}`, _source: {
        actorLink: false, delta: null
      }
    })),
    updateEmbeddedDocuments: update,
  })

  it("the next batch is sized after the time of the last one, between 1 and the most", () => {
    expect(nextBatchSize(4, 400)).toBe(2)
    expect(nextBatchSize(4, 100)).toBe(8)
    expect(nextBatchSize(20, 10)).toBe(PRIMING_PACE.maxBatch)
    expect(nextBatchSize(1, 5000)).toBe(1)
    expect(nextBatchSize(6, 0)).toBe(6)
  })

  it("a scene goes in batches, the first one small", async () => {
    const s = bareScene("s", 30)
    expect(await primeScene(s)).toBe(30)
    const sizes = s.updateEmbeddedDocuments.mock.calls.map(call => call[1].length)
    expect(sizes[0]).toBe(PRIMING_PACE.firstBatch)
    expect(sizes.every(n => n <= PRIMING_PACE.maxBatch)).toBe(true)
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(30)
  })

  it("the active scene goes first, then the scene the GM shows, then the others one at a time", async () => {
    const order = []
    const scene = (id) => bareScene(id, 1, vi.fn(async () => {
      order.push(id)
    }))
    const a = scene("a"), b = scene("b"), c = scene("c"), d = scene("d")
    d.active = true
    globalThis.game.scenes = [a, b, c, d]
    globalThis.canvas = {
      scene: c
    }
    vi.spyOn(console, "log").mockImplementation(() => {})
    expect(await primeWorld()).toBe(4)
    expect(order).toEqual(["d", "c", "a", "b"])

    //The GM shows the active scene: it goes once
    const e = scene("e"), f = scene("f")
    e.active = true
    globalThis.game.scenes = [f, e]
    globalThis.canvas = {
      scene: e
    }
    order.length = 0
    await primeWorld()
    expect(order).toEqual(["e", "f"])
  })

  it("a token deleted while its scene is primed is left out of the next batch", async () => {
    const s = bareScene("s", 10)
    s.updateEmbeddedDocuments = vi.fn(async () => {
      //The first batch sent, a token of the next one is deleted
      if (s.updateEmbeddedDocuments.mock.calls.length === 1) s.tokens = s.tokens.filter(t => t.id !== "s-5")
    })
    globalThis.game.scenes = [s]
    expect(await primeScene(s)).toBe(9)
    const sent = s.updateEmbeddedDocuments.mock.calls.flatMap(call => call[1].map(u => u._id))
    expect(sent).not.toContain("s-5")
    expect(sent).toHaveLength(9)
  })

  it("a batch that fails is told in the console and the next batch of the scene goes", async () => {
    const s = bareScene("s", 10)
    s.updateEmbeddedDocuments = vi.fn(async () => {
      if (s.updateEmbeddedDocuments.mock.calls.length === 1) throw new Error("refused")
    })
    globalThis.game.scenes = [s]
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await primeScene(s)).toBe(10 - PRIMING_PACE.firstBatch)
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0][0])).toMatch(/^SR5 \| amorçage/)
  })

  it("a scene deleted during the pass is skipped without an error, and the next scenes go", async () => {
    const world = []
    const scenes = {
      get: (id) => world.find(s => s.id === id), [Symbol.iterator]: () => world[Symbol.iterator]()
    }
    const doomed = bareScene("doomed", 10)
    doomed.updateEmbeddedDocuments = vi.fn(async () => {
      world.splice(world.indexOf(doomed), 1)
      throw new Error("scene gone")
    })
    const next = bareScene("next", 2)
    world.push(doomed, next)
    globalThis.game.scenes = scenes
    globalThis.canvas = {
      scene: null
    }
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {})
    vi.spyOn(console, "log").mockImplementation(() => {})
    await primeWorld()
    expect(error).not.toHaveBeenCalled()
    expect(debug).toHaveBeenCalledTimes(1)
    expect(doomed.updateEmbeddedDocuments).toHaveBeenCalledTimes(1)
    expect(next.updateEmbeddedDocuments).toHaveBeenCalledTimes(1)
  })

  it("a GM who loses the hand stops between two batches of the same scene", async () => {
    const s = bareScene("s", 10, vi.fn(async () => {
      globalThis.game.users = {
        activeGM: {
          isSelf: false
        }
      }
    }))
    globalThis.game.scenes = [s]
    expect(await primeScene(s)).toBe(PRIMING_PACE.firstBatch)
    expect(s.updateEmbeddedDocuments).toHaveBeenCalledTimes(1)
  })

  it("a scene that fails is told in the console and the next ones are primed all the same", async () => {
    const broken = bareScene("broken", 2, vi.fn(async () => {
      throw new Error("refused")
    }))
    const fine = bareScene("fine", 2)
    globalThis.game.scenes = [broken, fine]
    globalThis.canvas = {
      scene: null
    }
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(console, "log").mockImplementation(() => {})
    expect(await primeWorld()).toBe(2)
    expect(error).toHaveBeenCalledTimes(1)
    expect(fine.updateEmbeddedDocuments).toHaveBeenCalledTimes(1)
  })

  it("a GM who stops being the active one stops; the new active one runs the pass again", async () => {
    let calls = 0
    const a = bareScene("a", 1, vi.fn(async () => {
      //Another GM becomes the active one while this one primes its first scene
      if (++calls === 1) globalThis.game.users = {
        activeGM: {
          isSelf: false
        }
      }
    }))
    const b = bareScene("b", 1)
    globalThis.game.scenes = [a, b]
    globalThis.canvas = {
      scene: null
    }
    vi.spyOn(console, "log").mockImplementation(() => {})
    await primeWorld()
    expect(calls).toBe(1)
    expect(b.updateEmbeddedDocuments).not.toHaveBeenCalled()

    globalThis.game.users = {
      activeGM: {
        isSelf: true
      }
    }
    await sr5HookUserConnectedPrimeDeltas()
    expect(b.updateEmbeddedDocuments).toHaveBeenCalledTimes(1)
  })

  it("a second pass while one runs sends nothing", async () => {
    let release
    const s = bareScene("s", 1, vi.fn(() => new Promise(r => {
      release = r
    })))
    globalThis.game.scenes = [s]
    globalThis.canvas = {
      scene: null
    }
    vi.spyOn(console, "log").mockImplementation(() => {})
    const first = primeWorld()
    expect(await primeWorld()).toBe(0)
    await vi.waitFor(() => expect(release).toBeTypeOf("function"))
    release()
    await first
    expect(s.updateEmbeddedDocuments).toHaveBeenCalledTimes(1)
  })

  // A mock that applies the flag to the sources, as Foundry does: a later run reads the deltas primed
  const applying = (scene, before) => vi.fn(async (_type, batch) => {
    await before?.()
    for (const update of batch) {
      const token = scene.tokens.find(t => t.id === update._id)
      if (token) token._source.delta = {
        flags: {
          sr5: {
            [DELTA_PRIMED_FLAG]: true
          }
        }
      }
    }
  })

  it("ready and canvasReady crossed: one stream at a time, the active scene before the scene shown", async () => {
    const sent = []
    let releaseA
    const a = bareScene("a", 6)
    a.active = true
    a.updateEmbeddedDocuments = applying(a, () => {
      sent.push("a")
      if (!releaseA) return new Promise(r => {
        releaseA = r
      })
    })
    const b = bareScene("b", 6)
    b.updateEmbeddedDocuments = applying(b, () => {
      sent.push("b")
    })
    globalThis.game.scenes = [a, b]
    globalThis.game.ready = true
    globalThis.canvas = {
      scene: b
    }
    vi.spyOn(console, "log").mockImplementation(() => {})
    const pass = primeWorld()
    await vi.waitFor(() => expect(releaseA).toBeTypeOf("function"))
    //The GM shows b while the pass is on a: nothing is sent for b beside it
    await sr5HookCanvasReadyPrimeDeltas({
      scene: b
    })
    expect(b.updateEmbeddedDocuments).not.toHaveBeenCalled()
    releaseA()
    await pass
    expect(sent.indexOf("b")).toBeGreaterThan(sent.lastIndexOf("a"))
    expect(primingUpdates(a)).toHaveLength(0)
    expect(primingUpdates(b)).toHaveLength(0)
  })

  it("canvasReady first, then a pass: the pass waits for the end of that scene and does not send it again", async () => {
    let releaseB
    const sent = []
    const b = bareScene("b", 3)
    b.updateEmbeddedDocuments = applying(b, () => {
      sent.push("b")
      return new Promise(r => {
        releaseB = r
      })
    })
    const a = bareScene("a", 3)
    a.updateEmbeddedDocuments = applying(a, () => {
      sent.push("a")
    })
    globalThis.game.scenes = [a, b]
    globalThis.game.ready = true
    globalThis.canvas = {
      scene: b
    }
    vi.spyOn(console, "log").mockImplementation(() => {})
    const shown = sr5HookCanvasReadyPrimeDeltas({
      scene: b
    })
    await vi.waitFor(() => expect(releaseB).toBeTypeOf("function"))
    const pass = primeWorld()
    await Promise.resolve()
    expect(a.updateEmbeddedDocuments).not.toHaveBeenCalled()
    releaseB()
    await Promise.all([shown, pass])
    expect(sent).toEqual(["b", "a"])
    expect(b.updateEmbeddedDocuments).toHaveBeenCalledTimes(1)
  })

  it("the end line counts what the pass sent out of what it announced, and says when it stopped", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {})
    const a = bareScene("a", 3)
    a.updateEmbeddedDocuments = applying(a)
    globalThis.game.scenes = [a]
    globalThis.canvas = {
      scene: null
    }
    await primeWorld()
    expect(log.mock.calls.map(c => c[0])).toEqual([
      "SR5 | amorçage de 3 jetons sur 1 scènes", expect.stringMatching(/^SR5 \| amorçage terminé : 3 jetons sur 3, en /)
    ])

    log.mockClear()
    const b = bareScene("b", 10)
    b.updateEmbeddedDocuments = applying(b, () => {
      globalThis.game.users = {
        activeGM: {
          isSelf: false
        }
      }
    })
    globalThis.game.scenes = [b]
    await primeWorld()
    expect(log.mock.calls[1][0]).toMatch(/^SR5 \| amorçage interrompu : 4 jetons sur 10, en /)
  })

  it("after a refused batch the size is kept, not set after the time of the failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const s = bareScene("s", 12)
    let calls = 0
    s.updateEmbeddedDocuments = vi.fn(async () => {
      if (++calls === 1) {
        await new Promise(r => setTimeout(r, 30))
        throw new Error("refused")
      }
    })
    globalThis.game.scenes = [s]
    await primeScene(s)
    const sizes = s.updateEmbeddedDocuments.mock.calls.map(call => call[1].length)
    expect(sizes[0]).toBe(PRIMING_PACE.firstBatch)
    expect(sizes[1]).toBe(PRIMING_PACE.firstBatch)
  })

  it("the active scene is read from the world's accessor, game.scenes.active", async () => {
    const order = []
    const scene = (id) => bareScene(id, 1, vi.fn(async () => {
      order.push(id)
    }))
    const a = scene("a"), b = scene("b")
    const world = [a, b]
    globalThis.game.scenes = {
      get active() {
        return b
      }, get: (id) => world.find(s => s.id === id), [Symbol.iterator]: () => world[Symbol.iterator]()
    }
    globalThis.canvas = {
      scene: null
    }
    vi.spyOn(console, "log").mockImplementation(() => {})
    await primeWorld()
    expect(order).toEqual(["b", "a"])
  })

  it("a scene deleted before its turn is skipped at the top of the loop, without a request", async () => {
    const gone = bareScene("gone", 3)
    globalThis.game.scenes = {
      get: () => undefined, [Symbol.iterator]: () => [][Symbol.iterator]()
    }
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {})
    expect(await primeScene(gone)).toBe(0)
    expect(gone.updateEmbeddedDocuments).not.toHaveBeenCalled()
    expect(debug).toHaveBeenCalledTimes(1)
  })
})
