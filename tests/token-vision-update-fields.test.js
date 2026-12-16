import {
  describe, it, expect, beforeEach, afterEach, vi
} from "vitest"
import {
  sr5HookCreateToken
} from "../modules/hooks/token.js"
import {
  SR5_CharacterUtility
} from "../modules/entities/actors/utilityActor.js"
import {
  SR5_EntityHelpers
} from "../modules/entities/helpers.js"

// The vision given to a token was written by sending the whole token back, the delta of an unlinked token
// included: on a token just created, Foundry V14 answered with `delta: null`. Only the vision fields are sent.
describe("Token vision: the update carries the vision fields only", () => {
  let saved
  const actor = {
    id: "a1", token: null, img: "actor.webp", type: "actorGrunt", system: {
      visions: {
      }
    }
  }
  const tokenDoc = (src) => ({
    id: "t1", actorId: "a1", actorLink: false, actor, parent: {
      grid: {
        units: "m"
      }
    },
    texture: {
      src
    },
    sight: {
      enabled: false
    },
    detectionModes: [],
    delta: {
      _id: "t1", flags: {
        world: {
          x: 1
        }
      }
    },
    update: vi.fn(),
  })

  beforeEach(() => {
    saved = {
      user: globalThis.game.user, get: globalThis.game.settings.get, scenes: globalThis.game.scenes
    }
    globalThis.game.user = {
      isGM: true
    }
    globalThis.game.settings.get = () => 0
  })

  afterEach(() => {
    globalThis.game.user = saved.user
    globalThis.game.settings.get = saved.get
    globalThis.game.scenes = saved.scenes
    vi.restoreAllMocks()
  })

  it("a token just created gets its sight and detection modes, never its delta", async () => {
    const token = tokenDoc("token.webp")
    await sr5HookCreateToken(token)
    expect(token.update).toHaveBeenCalledTimes(1)
    const data = token.update.mock.calls[0][0]
    expect(Object.keys(data).sort()).toEqual(["detectionModes", "sight"])
    expect(data.sight.enabled).toBe(true)
  })

  it("a token without a picture takes its actor's", async () => {
    const token = tokenDoc("")
    await sr5HookCreateToken(token)
    expect(token.update.mock.calls[0][0]["texture.src"]).toBe("actor.webp")
  })

  it("the vision served again to the tokens of an actor leaves their delta alone", async () => {
    const token = tokenDoc("token.webp")
    const synthetic = {
      ...actor, token
    }
    await SR5_CharacterUtility.applyVisionToToken(synthetic)
    const data = token.update.mock.calls[0][0]
    expect(data).not.toHaveProperty("delta")
    expect(data).toEqual(SR5_EntityHelpers.visionUpdate(data))
  })
})
