import {
  seatOf, placeOfSeat, isOverVehicle, isOverSeating, isInSeat
} from "./vehicle-passengers-rules.js"

/**
 * Passengers of a vehicle token (Foundry V14): the characters the gamemaster put aboard follow the vehicle when it
 * moves or turns, and keep their place in it. Replaces the Token Attacher module (DjamZ, 09/12: "je m'en servais
 * que pour ça").
 *
 * - Aboard = a flag on the passenger's token, flags.sr5.aboard = {vehicle: <token id>, dx, dy, dRotation,
 *   dElevation}; null = on foot. Nothing is written on the vehicle: a passenger deleted or gone to another scene
 *   leaves nothing behind, and a vehicle deleted lets its passengers go.
 * - The gamemaster's gesture: drop the characters on the vehicle, right-click the vehicle, "Embarquer". Its HUD then
 *   also offers to let everybody out, and a passenger's HUD to step out alone.
 * - A passenger dragged off the vehicle steps out; dragged within it, it changes seat.
 * - The following is done by the active gamemaster, so a player who drives the vehicle carries passengers she does
 *   not own. With no gamemaster connected, the one who moved does it for the tokens she may move,
 *   and is told who stays behind; those step out at the vehicle's next move (isInSeat).
 */

const FLAG = "aboard"
const FOLLOW_OPTION = "sr5Passengers"

/** Can this token carry passengers? Vehicles and drones */
export function isVehicleToken(tokenDocument) {
  return tokenDocument?.actor?.type === "actorDrone"
}

function seatFlag(tokenDocument) {
  return tokenDocument?.getFlag?.("sr5", FLAG) ?? null
}

/** The passengers of a vehicle token, in its scene */
export function passengersOf(vehicle) {
  if (!vehicle?.parent?.tokens) return []
  return vehicle.parent.tokens.filter(t => t.id !== vehicle.id && seatFlag(t)?.vehicle === vehicle.id)
}

/** The vehicle a token rides in, if it is still in the scene */
export function vehicleOf(tokenDocument) {
  const id = seatFlag(tokenDocument)?.vehicle
  return id ? tokenDocument.parent?.tokens?.get(id) ?? null : null
}

/**
 * Center, rotation and elevation of a token, at its stored place or at the given waypoint. The stored place
 * (_source): while a move is animated, V14's moveToken hook may still read the place of a former leg (measured
 * on 2026-12-09).
 */
function poseOf(tokenDocument, waypoint) {
  const source = waypoint ?? tokenDocument._source ?? tokenDocument
  const center = tokenDocument.getCenterPoint({
    x: source.x, y: source.y, elevation: source.elevation ?? tokenDocument.elevation,
    width: source.width ?? tokenDocument.width, height: source.height ?? tokenDocument.height,
    shape: source.shape ?? tokenDocument.shape
  })
  return {
    x: center.x, y: center.y, rotation: tokenDocument._source?.rotation ?? tokenDocument.rotation ?? 0, elevation: source.elevation ?? tokenDocument.elevation ?? 0
  }
}

/** The vehicle's footprint, turned with it, in pixels */
function footprintOf(vehicle) {
  const grid = vehicle.parent?.grid
  const pose = poseOf(vehicle)
  return {
    ...pose, width: vehicle.width * (grid?.sizeX ?? grid?.size ?? 100), height: vehicle.height * (grid?.sizeY ?? grid?.size ?? 100)
  }
}

/** The top-left corner that puts a token's center on the given point */
function topLeftFor(tokenDocument, center) {
  const pivot = tokenDocument.getCenterPoint({
    x: 0, y: 0, elevation: 0, width: tokenDocument.width, height: tokenDocument.height, shape: tokenDocument.shape
  })
  return {
    x: Math.round(center.x - pivot.x), y: Math.round(center.y - pivot.y)
  }
}

/** Is it this client's job to move the passengers? The active gamemaster, or with none the one who moved */
function isFollower(user) {
  const gm = game.users?.activeGM
  return gm ? gm.isSelf : !!user?.isSelf
}

export class SR5VehiclePassengers {

  /** The moves whose driver was already told who stays behind */
  static #told = new Set()

  /** The tokens standing on the vehicle that may climb in: neither the vehicle, nor a vehicle carrying people */
  static candidates(vehicle) {
    const footprint = footprintOf(vehicle)
    return vehicle.parent.tokens.filter(t => t.id !== vehicle.id &&
      !passengersOf(t).length &&
      isOverVehicle(footprint, poseOf(t)))
  }

  /** Put aboard the tokens standing on the vehicle (the gamemaster) */
  static async embark(vehicle) {
    if (!game.user?.isGM || !isVehicleToken(vehicle)) return
    const tokens = SR5VehiclePassengers.candidates(vehicle)
    if (!tokens.length) {
      ui.notifications?.warn(game.i18n.localize("SR5.PASSENGERS_NoneOnVehicle"))
      return
    }
    const pose = poseOf(vehicle)
    const updates = tokens.map(t => ({
      _id: t.id, [`flags.sr5.${FLAG}`]: {
        vehicle: vehicle.id, ...seatOf(pose, poseOf(t))
      }
    }))
    await vehicle.parent.updateEmbeddedDocuments("Token", updates, {
      [FOLLOW_OPTION]: true
    })
    const count = passengersOf(vehicle).length
    ui.notifications?.info(game.i18n.format("SR5.PASSENGERS_Embarked", {
      count, vehicle: vehicle.name
    }))
    //Places with its modifications (a seat added or taken out, Rigger 5.0)
    const seating = vehicle.actor?.system?.attributes?.seating?.augmented?.value
    if (isOverSeating(seating, count)) {
      ui.notifications?.warn(game.i18n.format("SR5.PASSENGERS_OverSeating", {
        vehicle: vehicle.name, count, seating
      }))
    }
  }

  /** Let tokens out of their vehicle: they stay where they are */
  static async disembark(tokens) {
    const aboard = (tokens ?? []).filter(t => seatFlag(t))
    if (!aboard.length) return
    const byScene = new Map()
    for (const t of aboard) {
      if (!byScene.has(t.parent)) byScene.set(t.parent, [])
      byScene.get(t.parent).push({
        _id: t.id, [`flags.sr5.${FLAG}`]: null
      })
    }
    for (const [scene, updates] of byScene) await scene.updateEmbeddedDocuments("Token", updates, {
      [FOLLOW_OPTION]: true
    })
  }

  /**
   * Move the passengers of a vehicle along the path it just took (moveToken hook, one segment at a time), each
   * at its seat; or, with no path (a turn on the spot), straight to their seat.
   * @param {object} [origin]      Where the vehicle stood before this move (movement.origin); none: where it stands
   * @param {string} [movementId]  The move, so that the driver is told only once of who stays behind
   */
  static async follow(vehicle, waypoints, origin = null, movementId = null) {
    const scene = vehicle.parent
    const before = poseOf(vehicle, origin ?? undefined)
    let passengers = passengersOf(vehicle)
    //Left behind earlier (no gamemaster then): on foot where it stands, never sent across the map to its seat
    const strays = passengers.filter(t => !isInSeat(before, seatFlag(t), poseOf(t)))
    passengers = passengers.filter(t => !strays.includes(t))
    const mayUpdate = t => t.canUserModify(game.user, "update")
    if (strays.some(mayUpdate)) await SR5VehiclePassengers.disembark(strays.filter(mayUpdate))
    //No gamemaster connected: the driver carries only her own tokens, and is told once who stays behind
    if (!game.users?.activeGM) {
      const behind = passengers.filter(t => !mayUpdate(t))
      passengers = passengers.filter(mayUpdate)
      if (behind.length && !(movementId && SR5VehiclePassengers.#told.has(movementId))) {
        if (movementId) SR5VehiclePassengers.#told.add(movementId)
        ui.notifications?.warn(game.i18n.format("SR5.PASSENGERS_LeftBehind", {
          names: behind.map(t => t.name).join(", ")
        }))
      }
    }
    if (!passengers.length) return
    const path = waypoints?.length ? waypoints : [null]
    const instructions = {
    }
    const rotations = []
    for (const passenger of passengers) {
      const seat = seatFlag(passenger)
      const steps = path.map(w => {
        const place = placeOfSeat(poseOf(vehicle, w), seat)
        return {
          ...topLeftFor(passenger, place), elevation: place.elevation, ...(w?.level ? {
            level: w.level
          } : {
          }),
          ...(w?.action ? {
            action: w.action
          } : {
          })
        }
      })
      instructions[passenger.id] = {
        waypoints: steps
      }
      const rotation = placeOfSeat(poseOf(vehicle), seat).rotation
      if (rotation !== passenger.rotation) rotations.push({
        _id: passenger.id, rotation
      })
    }
    const options = {
      [FOLLOW_OPTION]: true, autoRotate: false, showRuler: false,
      constrainOptions: {
        ignoreWalls: true, ignoreCost: true
      }
    }
    if (rotations.length) await scene.updateEmbeddedDocuments("Token", rotations, {
      [FOLLOW_OPTION]: true
    })
    await scene.moveTokens(instructions, options)
  }

  /** moveToken hook: a vehicle carries its passengers; a passenger moved on its own changes seat or steps out */
  static async onMoveToken(tokenDocument, movement, operation, user) {
    if (operation?.[FOLLOW_OPTION] || !isFollower(user)) return
    if (isVehicleToken(tokenDocument) && passengersOf(tokenDocument).length) {
      await SR5VehiclePassengers.follow(tokenDocument, movement?.passed?.waypoints, movement?.origin, movement?.id)
    }
    if (seatFlag(tokenDocument)) await SR5VehiclePassengers.reseat(tokenDocument)
  }

  /** updateToken hook: a vehicle turned on the spot turns its passengers around its center */
  static async onUpdateToken(tokenDocument, changes, options, userId) {
    if (options?.[FOLLOW_OPTION] || !("rotation" in (changes ?? {
    }))) return
    //A move carries them in onMoveToken, with this new rotation
    if (["x", "y", "elevation", "width", "height", "shape", "level"].some(k => k in changes)) return
    if (!isFollower(game.users?.get(userId)) || !isVehicleToken(tokenDocument)) return
    await SR5VehiclePassengers.follow(tokenDocument, null)
  }

  /** A passenger moved by hand: still over its vehicle, a new seat; off it, on foot */
  static async reseat(passenger) {
    const vehicle = vehicleOf(passenger)
    if (!vehicle || !isOverVehicle(footprintOf(vehicle), poseOf(passenger))) {
      await passenger.update({
        [`flags.sr5.${FLAG}`]: null
      }, {
        [FOLLOW_OPTION]: true
      })
      return
    }
    await passenger.update({
      [`flags.sr5.${FLAG}`]: {
        vehicle: vehicle.id, ...seatOf(poseOf(vehicle), poseOf(passenger))
      }
    }, {
      [FOLLOW_OPTION]: true
    })
  }

  /** A token pasted, or brought to another scene, starts on foot: its old vehicle is not there */
  static onPreCreateToken(tokenDocument) {
    if (seatFlag(tokenDocument)) tokenDocument.updateSource({
      [`flags.sr5.${FLAG}`]: null
    })
  }

  /** A vehicle deleted lets its passengers go */
  static async onDeleteToken(tokenDocument) {
    if (!game.users?.activeGM?.isSelf || !isVehicleToken(tokenDocument)) return
    await SR5VehiclePassengers.disembark(passengersOf(tokenDocument))
  }

  /** The buttons of the token HUD, for the gamemaster */
  static addHudButtons(hud) {
    if (!game.user?.isGM) return
    const tokenDocument = hud.document
    const column = hud.element?.querySelector(".col.left")
    if (!column || column.querySelector(".sr-hud-passengers")) return
    const add = (tooltip, icon, onClick, extraClass = "") => {
      const button = document.createElement("button")
      button.type = "button"
      button.className = `control-icon sr-hud-passengers ${extraClass}`.trim()
      button.dataset.tooltip = game.i18n.localize(tooltip)
      button.setAttribute("aria-label", button.dataset.tooltip)
      button.innerHTML = `<i class="fas ${icon}"></i>`
      button.addEventListener("click", event => {
        event.preventDefault()
        event.stopPropagation()
        onClick()
        hud.close()
      })
      column.appendChild(button)
    }
    if (isVehicleToken(tokenDocument)) {
      add("SR5.PASSENGERS_Embark", "fa-car-side", () => SR5VehiclePassengers.embark(tokenDocument))
      const aboard = passengersOf(tokenDocument)
      if (aboard.length) add("SR5.PASSENGERS_DisembarkAll", "fa-person-walking-arrow-right", () => SR5VehiclePassengers.disembark(aboard), "active")
    }
    if (seatFlag(tokenDocument)) {
      add("SR5.PASSENGERS_Disembark", "fa-person-walking-arrow-right", () => SR5VehiclePassengers.disembark([tokenDocument]), "active")
    }
  }
}
