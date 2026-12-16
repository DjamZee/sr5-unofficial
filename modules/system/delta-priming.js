/*
 * WORKAROUND for a bug of the Foundry V14 server (build 14.371, measured on 2026-12-10).
 *
 * An unlinked token whose delta is null on the server (a token placed from its actor and named like it, a token unlinked
 * in its configuration, a scene created with such tokens in it) loses the FIRST write made to its delta through the
 * ActorDelta (synthetic actor update, setFlag, token.delta.update): the server sends it back to the browsers, then drops
 * it at the next write. The browsers keep it, the database does not: a flag "removed" later stays on screen until
 * reload (the server answers the removal with an empty diff), a first damage or attribute written on the token is gone
 * after a reload. Linked actors are not touched, nor is a delta that exists (even empty, measured after a restart), nor
 * a write made through the Token itself. An empty delta is primed too: a browser was measured holding an empty delta
 * where the server held null.
 *
 * So no delta is left bare. With no request of their own: a token created unlinked starts with a flag in its delta
 * (preCreateToken), so do the unlinked tokens of a scene created with its tokens in it (preCreateScene: compendium,
 * adventure, duplicate). A token unlinked in its configuration gets it right after, from the user who unlinked it
 * (updateToken). The tokens already placed with a bare delta get it through a Token update (that path keeps it), by
 * the active GM, in small paced batches (PRIMING_PACE): every scene at ready and when a GM becomes the active one
 * (userConnected), the scene shown at canvasReady. The flag means nothing else and is read by nobody.
 *
 * Known limit, accepted: a token the pass has not reached yet keeps the bug until it is primed. It happens once per
 * world, at its first load in V14 with this code; the active scene (the players') goes first to keep that short.
 *
 * To remove once Foundry fixes the server: delete this file and its six hooks in sr5.js. The flag left in the deltas is
 * harmless. Test: tests/delta-priming.test.js.
 */

export const DELTA_PRIMED_FLAG = "deltaPrimed"

const empty = (value) => value === undefined || value === null || (typeof value === "object" && !Object.keys(value).length)

/** Whether a token's source is unlinked with a delta that holds nothing yet: the delta the server mishandles. */
export function deltaIsBare(tokenSource) {
  if (!tokenSource || tokenSource.actorLink) return false
  const delta = tokenSource.delta
  if (empty(delta)) return true
  for (const key of ["name", "type", "img", "ownership"]) if (!empty(delta[key])) return false
  return empty(delta.system) && empty(delta.flags) && empty(delta.items) && empty(delta.effects)
}

/** preCreateToken: an unlinked token is created with a delta that already holds the flag (whoever creates it). */
export function sr5HookPreCreateTokenPrimeDelta(tokenDocument) {
  try {
    if (deltaIsBare(tokenDocument?._source)) tokenDocument.updateSource(PRIMED_DELTA())
  } catch (err) {
    //The token is created all the same, unprimed: the next pass over the world primes it
    console.error("SR5 | amorçage : jeton créé", err)
  }
}

const PRIMED_DELTA = () => ({
  delta: {
    flags: {
      sr5: {
        [DELTA_PRIMED_FLAG]: true
      }
    }
  }
})

/**
 * updateToken: a token unlinked in its configuration keeps the delta it had while linked, null. The user who unlinked
 * it gives it the flag through the Token, right after. Not in the update that unlinks it: measured, a delta written in
 * that same update is not applied at all (as a nested object the client wants a whole delta, which the server then
 * refuses as a partial diff; in dotted form the whole update, link included, is dropped without an error).
 */
export async function sr5HookUpdateTokenPrimeDelta(tokenDocument, changes, _options, userId) {
  if (changes?.actorLink !== false || userId !== game.user?.id) return
  if (!deltaIsBare(tokenDocument?._source)) return
  try {
    await tokenDocument.update({
      [`delta.flags.sr5.${DELTA_PRIMED_FLAG}`]: true
    })
  } catch (err) {
    console.error("SR5 | amorçage : jeton délié", err)
  }
}

/**
 * preCreateScene: a scene created with its tokens in it (imported from a compendium or an adventure, duplicated,
 * Scene.create) sends no preCreateToken: its unlinked tokens are given the flag in the data it is created with.
 */
export function sr5HookPreCreateScenePrimeDeltas(scene) {
  for (const token of scene?.tokens ?? []) {
    try {
      if (deltaIsBare(token._source)) token.updateSource(PRIMED_DELTA())
    } catch (err) {
      console.error("SR5 | amorçage : scène créée", err)
    }
  }
}

/** The Token updates that give the flag to the bare deltas of a scene, or none. */
export function primingUpdates(scene) {
  return Array.from(scene?.tokens ?? []).filter(token => deltaIsBare(token._source)).map(token => ({
    _id: token.id, [`delta.flags.sr5.${DELTA_PRIMED_FLAG}`]: true
  }))
}

/**
 * The pace of the priming: a Token update costs every browser some 55 ms per token (measured on a world of 992 bare
 * tokens: 60 to 75 s of stutter when each scene went in one request). The tokens go in batches sized after the last
 * one so that a batch stays near `targetMs`, with a pause between two batches and between two scenes.
 */
export const PRIMING_PACE = {
  targetMs: 200, firstBatch: 4, maxBatch: 20, pauseMs: 400
}

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/** The size of the next batch, from the size and the time of the last one. */
export function nextBatchSize(size, ms) {
  if (!(ms > 0)) return size
  return Math.max(1, Math.min(PRIMING_PACE.maxBatch, Math.floor(size * PRIMING_PACE.targetMs / ms)))
}

// One stream of updates at a time: the pass (ready, userConnected) and canvasReady go through this queue, so the
// batches of two scenes never alternate (which doubled the pace), and each run reads the deltas the former one primed
let queue = Promise.resolve()
function serial(task) {
  const run = queue.then(task)
  queue = run.catch(() => {})
  return run
}

const isActiveGM = () => !!game.users?.activeGM?.isSelf
// A scene deleted while it is primed: it is no longer in the world's collection
const sceneGone = (scene) => (typeof game.scenes?.get === "function" ? !game.scenes.get(scene.id) : false)
const tokenIds = (scene) => new Set(Array.from(scene?.tokens ?? []).map(token => token.id))

/**
 * The bare deltas of a scene, primed batch after batch: {done, failed, stopped}. Each batch is sent with the tokens
 * still on the scene (a token deleted meanwhile would fail the whole batch); a batch that fails all the same is told in
 * the console and the next one goes, at the same size. A scene deleted meanwhile is skipped; a GM who is no longer the
 * active one stops (stopped).
 */
async function primeSceneNow(scene) {
  const result = {
    done: 0, failed: 0, stopped: false
  }
  if (!scene) return result
  const updates = primingUpdates(scene)
  let next = 0
  let size = PRIMING_PACE.firstBatch
  while (next < updates.length) {
    if (!isActiveGM()) {
      result.stopped = true
      break
    }
    if (sceneGone(scene)) break
    const present = tokenIds(scene)
    const batch = updates.slice(next, next + size).filter(update => present.has(update._id))
    next += size
    if (!batch.length) continue
    const start = performance.now()
    try {
      await scene.updateEmbeddedDocuments("Token", batch)
      result.done += batch.length
      size = nextBatchSize(size, performance.now() - start)
    } catch (err) {
      if (sceneGone(scene)) break
      result.failed += batch.length
      console.error(`SR5 | amorçage : scène ${scene.name ?? scene.id}, paquet de ${batch.length} jetons non envoyé`, err)
    }
    if (next < updates.length) await wait(PRIMING_PACE.pauseMs)
  }
  if (updates.length && sceneGone(scene)) console.debug(`SR5 | amorçage : scène ${scene.name ?? scene.id} supprimée pendant la passe, sautée`)
  return result
}

/** The bare deltas of a scene, in the single stream; returns how many were sent. */
export async function primeScene(scene) {
  return (await serial(() => primeSceneNow(scene))).done
}

let passRunning = false

/** The order of the pass: the active scene (the players'), the scene the GM shows if it is another one, the rest. */
export function passOrder() {
  const all = Array.from(game.scenes ?? [])
  const active = game.scenes?.active ?? all.find(scene => scene.active)
  const shown = globalThis.canvas?.scene
  const first = [active, shown].filter((scene, n, list) => scene && list.indexOf(scene) === n)
  return [...first, ...all.filter(scene => !first.includes(scene))]
}

/**
 * The active GM primes the bare deltas of every scene of the world, viewed or not, one scene at a time (passOrder).
 * Once primed a delta is no longer bare: a pass over a primed world sends nothing. A GM who is no longer the active one
 * stops between two batches; the new one runs the pass again (userConnected).
 */
export async function primeWorld() {
  if (passRunning || !isActiveGM()) return 0
  passRunning = true
  try {
    return await serial(passNow)
  } catch (err) {
    console.error("SR5 | amorçage", err)
    return 0
  } finally {
    passRunning = false
  }
}

// The pass itself, in the single stream: the count is read when its turn comes, nobody else sends meanwhile
async function passNow() {
  const todo = passOrder().map(scene => [scene, primingUpdates(scene).length]).filter(([, count]) => count)
  if (!todo.length) return 0
  const total = todo.reduce((sum, [, count]) => sum + count, 0)
  const start = performance.now()
  console.log(`SR5 | amorçage de ${total} jetons sur ${todo.length} scènes`)
  let done = 0
  let failed = 0
  let stopped = false
  for (const [scene] of todo) {
    if (!isActiveGM()) {
      stopped = true
      break
    }
    const result = await primeSceneNow(scene)
    done += result.done
    failed += result.failed
    if (result.stopped) {
      stopped = true
      break
    }
    if (result.done) await wait(PRIMING_PACE.pauseMs)
  }
  const seconds = Math.round((performance.now() - start) / 100) / 10
  const failures = failed ? `, ${failed} en échec` : ""
  console.log(`SR5 | amorçage ${stopped ? "interrompu" : "terminé"} : ${done} jetons sur ${total}${failures}, en ${seconds} s`)
  return done
}

/** ready: the pass over the world. */
export function sr5HookReadyPrimeDeltas() {
  return primeWorld()
}

/** userConnected: a GM who becomes the active one (the former one left) runs the pass; nothing to do if all is primed. */
export function sr5HookUserConnectedPrimeDeltas() {
  return primeWorld()
}

/**
 * canvasReady: the scene the active GM shows, should a bare delta have come back since. Not before ready (the pass
 * that follows primes the active scene first, then this one), nor while a pass runs (it reaches every scene).
 */
export async function sr5HookCanvasReadyPrimeDeltas(canvas) {
  if (!isActiveGM() || !game.ready || passRunning) return
  await primeScene(canvas?.scene)
}
