/**
 * Passengers of a vehicle token, the pure part (no Foundry): where a passenger sits in the vehicle, and where
 * that seat is once the vehicle has moved or turned. Replaces the Token Attacher module, which the table only
 * used to carry characters in their vehicle. The canvas side is vehicle-passengers.js.
 *
 * A seat is kept in the vehicle's own frame: the offset of the passenger's center from the vehicle's center,
 * turned back by the vehicle's rotation, so that turning the vehicle turns its passengers around its center.
 * Foundry's rotation is in degrees, clockwise on screen (y points down).
 */

const RAD = Math.PI / 180

/** A rotation brought back between 0 and 360 */
export function normalizeRotation(degrees) {
  const r = (Number(degrees) || 0) % 360
  return r < 0 ? r + 360 : r
}

/** A vector turned by the given degrees, clockwise on screen */
export function rotateVector({
  x, y
}, degrees) {
  const a = (Number(degrees) || 0) * RAD
  const cos = Math.cos(a), sin = Math.sin(a)
  return {
    x: x * cos - y * sin, y: x * sin + y * cos
  }
}

/**
 * The seat of a passenger: its place, rotation and elevation in the vehicle's frame.
 * @param {{x:number, y:number, rotation:number, elevation:number}} vehicle    The vehicle's center, rotation, elevation
 * @param {{x:number, y:number, rotation:number, elevation:number}} passenger  The passenger's center, rotation, elevation
 */
export function seatOf(vehicle, passenger) {
  const local = rotateVector({
    x: passenger.x - vehicle.x, y: passenger.y - vehicle.y
  }, -(vehicle.rotation ?? 0))
  return {
    dx: Math.round(local.x * 100) / 100,
    dy: Math.round(local.y * 100) / 100,
    dRotation: normalizeRotation((passenger.rotation ?? 0) - (vehicle.rotation ?? 0)),
    dElevation: (Number(passenger.elevation) || 0) - (Number(vehicle.elevation) || 0)
  }
}

/**
 * Where a seat is when the vehicle stands at the given center, rotation and elevation.
 * @returns {{x:number, y:number, rotation:number, elevation:number}}  The passenger's center, rotation, elevation
 */
export function placeOfSeat(vehicle, seat) {
  const offset = rotateVector({
    x: seat.dx ?? 0, y: seat.dy ?? 0
  }, vehicle.rotation ?? 0)
  return {
    x: vehicle.x + offset.x,
    y: vehicle.y + offset.y,
    rotation: normalizeRotation((vehicle.rotation ?? 0) + (seat.dRotation ?? 0)),
    elevation: (Number(vehicle.elevation) || 0) + (seat.dElevation ?? 0)
  }
}

/**
 * Is a point over the vehicle? Its footprint is the token's rectangle, turned with it.
 * @param {{x:number, y:number, rotation:number, width:number, height:number}} vehicle  Center, rotation, size in pixels
 */
export function isOverVehicle(vehicle, point) {
  const local = rotateVector({
    x: point.x - vehicle.x, y: point.y - vehicle.y
  }, -(vehicle.rotation ?? 0))
  return Math.abs(local.x) <= vehicle.width / 2 && Math.abs(local.y) <= vehicle.height / 2
}

/**
 * Is the passenger still in its seat, around the vehicle's center where it stood before this move? Its distance to
 * the center must be its seat's, whatever the rotation (so a turn on the spot, or an auto-rotated move whose former
 * rotation is gone, needs nothing more). A passenger left behind while no gamemaster was connected is not: it steps
 * out where it stands, rather than crossing the map and its walls to its seat (relecture de Camille#7395, 09/12).
 * @param {{x:number, y:number}} vehicleCenter  The vehicle's center before the move
 * @param {{dx:number, dy:number}} seat         The passenger's seat
 * @param {{x:number, y:number}} point          The passenger's center
 * @param {number} tolerance                    In pixels: places are rounded to the pixel when tokens move
 */
export function isInSeat(vehicleCenter, seat, point, tolerance = 2) {
  const distance = Math.hypot(point.x - vehicleCenter.x, point.y - vehicleCenter.y)
  return Math.abs(distance - Math.hypot(seat.dx ?? 0, seat.dy ?? 0)) <= tolerance
}

/**
 * More people aboard than the vehicle's Places (Seating), the driver included (the "Places" attribute, SR5 p. 465;
 * Rigger 5.0 p. 73 counts "un conducteur et un artilleur" as two places). A warning only: the
 * gamemaster may cram people in a trunk. A Places of 0 or unknown (most drones) says nothing.
 */
export function isOverSeating(seating, count) {
  const places = Number(seating) || 0
  return places > 0 && count > places
}
