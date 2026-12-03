// Placement of a ramp's 3D pieces (sloped glass deck + solid wedge underneath), kept free of
// three.js so it can be unit-tested against the walking height the sim uses.
//
// three.js conventions this relies on:
//  - Euler order 'XYZ' builds R = Rx · Ry · Rz, so for a mesh with rotation (0, ry, rz) the
//    Z tilt is applied in the mesh's own frame first, then the Y turn.
//  - Ry(+90°) turns local +x to world -z; Ry(-90°) turns local +x to world +z and local +z to world -x.

import { FLOOR_Y } from '../game/constants';
import { lowEdge, rampHigh, rampLow } from '../game/levels';
import type { Ramp } from '../game/types';

export interface RampPose {
  run: number;
  rise: number;
  y0: number;
  width: number;
  /** Glass deck: a box `length` long on its local x, centred at `pos`. */
  deck: { length: number; pos: [number, number, number]; rotY: number; rotZ: number };
  /** Wedge: shape (0,0)-(run,0)-(run,rise) extruded `depth` along local +z. */
  wedge: { depth: number; pos: [number, number, number]; rotY: number; scaleX: number };
}

export function rampPose(r: Ramp): RampPose {
  const ax = r.axis === 'x';
  const halfLen = ax ? r.hw : r.hd;
  const width = (ax ? r.hd : r.hw) * 2;
  const run = halfLen * 2 - 0.5; // the last 0.5 m overlaps the deck above
  const low = lowEdge(r);
  const y0 = FLOOR_Y[rampLow(r)];
  const rise = FLOOR_Y[rampHigh(r)] - y0;
  const slope = Math.atan2(rise, run);
  const mid = low - r.dir * (run / 2);
  const depth = width * 0.9;
  if (ax) {
    // local +x is world +x; a positive Z tilt lifts the +x end, and the high end is at -dir
    return {
      run,
      rise,
      y0,
      width,
      deck: { length: Math.hypot(run, rise), pos: [mid, y0 + rise / 2, r.z], rotY: 0, rotZ: -r.dir * slope },
      wedge: { depth, pos: [low, y0, r.z - depth / 2], rotY: 0, scaleX: -r.dir },
    };
  }
  // Along z: turn the deck +90° (local +x -> world -z). A positive Z tilt lifts local +x,
  // i.e. the world -z end, which must be the high end when the low end is at +z (dir = +1).
  // The wedge turns -90° (local +x -> world +z, extrusion +z -> world -x), so it starts at
  // r.x + depth/2 and extrudes back across the ramp's width.
  return {
    run,
    rise,
    y0,
    width,
    deck: { length: Math.hypot(run, rise), pos: [r.x, y0 + rise / 2, mid], rotY: Math.PI / 2, rotZ: r.dir * slope },
    wedge: { depth, pos: [r.x + depth / 2, y0, low], rotY: -Math.PI / 2, scaleX: -r.dir },
  };
}
