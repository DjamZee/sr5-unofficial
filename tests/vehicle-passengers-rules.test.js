import {
  describe, it, expect
} from 'vitest'
import {
  normalizeRotation, rotateVector, seatOf, placeOfSeat, isOverVehicle, isOverSeating, isInSeat
} from '../modules/system/vehicle-passengers-rules.js'

const close = (a, b) => expect(a).toBeCloseTo(b, 6)

describe('vehicle passengers: rotation', () => {
  it('brings any rotation between 0 and 360', () => {
    expect(normalizeRotation(370)).toBe(10)
    expect(normalizeRotation(-90)).toBe(270)
    expect(normalizeRotation(undefined)).toBe(0)
  })

  it('turns a vector clockwise on screen (y down)', () => {
    const v = rotateVector({
      x: 1, y: 0
    }, 90)
    close(v.x, 0)
    close(v.y, 1)
  })
})

describe('vehicle passengers: seat', () => {
  const vehicle = {
    x: 500, y: 500, rotation: 0, elevation: 0
  }

  it('keeps the offset, rotation and elevation from the vehicle', () => {
    const seat = seatOf(vehicle, {
      x: 450, y: 520, rotation: 30, elevation: 2
    })
    expect(seat).toEqual({
      dx: -50, dy: 20, dRotation: 30, dElevation: 2
    })
  })

  it('follows the vehicle when it moves, at the same place in it', () => {
    const seat = seatOf(vehicle, {
      x: 450, y: 520, rotation: 0, elevation: 0
    })
    const place = placeOfSeat({
      x: 1500, y: 800, rotation: 0, elevation: 0
    }, seat)
    expect(place).toEqual({
      x: 1450, y: 820, rotation: 0, elevation: 0
    })
  })

  it('turns around the vehicle center when the vehicle turns', () => {
    const seat = seatOf(vehicle, {
      x: 600, y: 500, rotation: 0, elevation: 0
    })
    const place = placeOfSeat({
      ...vehicle, rotation: 90
    }, seat)
    close(place.x, 500)
    close(place.y, 600)
    expect(place.rotation).toBe(90)
  })

  it('finds its seat again whatever the vehicle rotation it was taken at', () => {
    const turned = {
      x: 300, y: 300, rotation: 135, elevation: 10
    }
    const passenger = {
      x: 340, y: 260, rotation: 200, elevation: 10
    }
    const place = placeOfSeat(turned, seatOf(turned, passenger))
    //The seat is kept to the hundredth of a pixel
    expect(place.x).toBeCloseTo(340, 1)
    expect(place.y).toBeCloseTo(260, 1)
    expect(place.rotation).toBe(200)
    expect(place.elevation).toBe(10)
  })

  it('carries the elevation: a flying vehicle lifts its passengers', () => {
    const seat = seatOf(vehicle, {
      x: 500, y: 500, rotation: 0, elevation: 0
    })
    expect(placeOfSeat({
      ...vehicle, elevation: 30
    }, seat).elevation).toBe(30)
  })
})

describe('vehicle passengers: footprint', () => {
  const car = {
    x: 500, y: 500, rotation: 0, width: 300, height: 150
  }

  it('is the token rectangle', () => {
    expect(isOverVehicle(car, {
      x: 640, y: 560
    })).toBe(true)
    expect(isOverVehicle(car, {
      x: 500, y: 600
    })).toBe(false)
  })

  it('turns with the vehicle', () => {
    const turned = {
      ...car, rotation: 90
    }
    expect(isOverVehicle(turned, {
      x: 500, y: 640
    })).toBe(true)
    expect(isOverVehicle(turned, {
      x: 640, y: 500
    })).toBe(false)
  })
})

describe('vehicle passengers: still in its seat before the move', () => {
  const center = {
    x: 500, y: 500
  }
  const seat = {
    dx: 100, dy: 50
  }

  it('is in its seat whatever the vehicle rotation was', () => {
    for (const rotation of [0, 45, 90, 180, 270]) {
      const place = placeOfSeat({
        ...center, rotation, elevation: 0
      }, seat)
      expect(isInSeat(center, seat, place)).toBe(true)
    }
  })

  it('takes a place rounded to the pixel', () => {
    expect(isInSeat(center, seat, {
      x: 600.6, y: 549.4
    })).toBe(true)
  })

  it('is not when left behind by a vehicle that drove away (no gamemaster then)', () => {
    //The vehicle drove 900 px while the passenger stayed at its former seat
    const left = placeOfSeat({
      x: 500, y: 500, rotation: 0, elevation: 0
    }, seat)
    expect(isInSeat({
      x: 1400, y: 500
    }, seat, left)).toBe(false)
  })

  it('is not when a step away from its seat', () => {
    expect(isInSeat(center, seat, {
      x: 640, y: 560
    })).toBe(false)
  })
})

describe('vehicle passengers: Places (SR5 p. 465)', () => {
  it('warns only above the Places, the driver included', () => {
    expect(isOverSeating(4, 4)).toBe(false)
    expect(isOverSeating(4, 5)).toBe(true)
  })

  it('says nothing for a vehicle without Places (most drones)', () => {
    expect(isOverSeating(0, 2)).toBe(false)
    expect(isOverSeating(undefined, 2)).toBe(false)
  })
})
