// The race without the picture: speed, bends, traffic, laps and the ghost. step() moves everything a moment on.
import { LAPS, TOP_SPEED, FEEL, CARS, TRACKS, TRAFFIC_COLORS } from './config.js';
import { buildTrack, pieceAt, wrap, ahead } from './track.js';

export const CAR_WIDTH = .32, CAR_LENGTH = 420, SAMPLE = .1;   // the road goes from -1 to 1; a ghost remembers ten places a second

export function newRace(trackId, carId, ghost = null) {
  const def = TRACKS[trackId], track = buildTrack(def.road);
  // Traffic is spread evenly over the lap, in a lane each, and leaves the start free.
  const traffic = Array.from({ length: def.cars }, (_, i) => ({ z: 6000 + ((track.length - 9000) * i) / def.cars, x: [-.66, 0, .66][(i * 7 + (i >> 2)) % 3], speed: TOP_SPEED * (.34 + ((i * 5) % 7) * .03), color: TRAFFIC_COLORS[i % TRAFFIC_COLORS.length] }));
  return { trackId, carId, track, traffic, car: CARS[carId], z: 0, x: 0, speed: 0, steer: 0, lap: 1, lapTime: 0, time: 0, laps: [], path: [], ghost, best: ghost?.time ?? null, newBest: null, over: false, bump: 0, slip: false };
}

/** want: { steer: -1..1, gas, brake }. Returns what happened: 'bump', 'lap', 'finish'. */
export function step(r, want, dt) {
  const events = [], { car, track } = r, top = TOP_SPEED * car.top, piece = pieceAt(track, r.z);
  for (const t of r.traffic) t.z = wrap(t.z + t.speed * dt, track.length);
  if (!r.over) r.time += dt;
  // Speed: pulls hard at first and less near the top. Close behind another car the air is thinner.
  const pace = r.speed / TOP_SPEED, grass = Math.abs(r.x) > 1;
  r.slip = r.speed > top * .6 && r.traffic.some((t) => { const d = ahead(r.z, t.z, track.length); return d > CAR_LENGTH && d < 3200 && Math.abs(t.x - r.x) < .25; });
  const limit = top * (r.slip ? FEEL.slipstream : 1);
  if (want.brake) r.speed -= TOP_SPEED * FEEL.brake * dt * .55;
  else if (want.gas && !r.over) r.speed += r.speed < limit ? TOP_SPEED * .42 * car.power * (1.06 - r.speed / limit) * dt : -(r.speed - limit) * dt;
  else r.speed -= TOP_SPEED * FEEL.coast * dt;
  if (grass && r.speed > TOP_SPEED * FEEL.grassTop) r.speed -= TOP_SPEED * FEEL.grass * dt * .5;
  r.speed = Math.max(0, r.speed);
  // Sideways: you steer in, the bend pushes out, and it pushes with the square of your speed.
  r.steer += (Math.max(-1, Math.min(1, want.steer)) - r.steer) * Math.min(1, dt * 10);
  r.x += r.steer * FEEL.steer * Math.min(1, pace * 1.6) * dt * .75 - (piece.bend * FEEL.pull * pace * pace * 1.6 * dt) / car.grip;
  r.x = Math.max(-1.9, Math.min(1.9, r.x));
  // Bumping into a slower car costs speed, never the race.
  r.bump = Math.max(0, r.bump - dt);
  for (const t of r.traffic) {
    const d = ahead(r.z, t.z, track.length);
    if (d > 0 && d < CAR_LENGTH && Math.abs(t.x - r.x) < CAR_WIDTH && r.speed > t.speed) { r.speed = t.speed * .75; r.z = wrap(t.z - CAR_LENGTH, track.length); if (!r.bump) events.push('bump'); r.bump = .5; break; }
  }
  r.z += r.speed * dt; r.lapTime += dt;
  if (r.over) { r.z = wrap(r.z, track.length); return events; }
  if (r.lapTime >= r.path.length * SAMPLE) r.path.push([Math.round(r.z), Math.round(r.x * 100) / 100]);
  if (r.z >= track.length) {
    // The line was crossed a little earlier than this moment: take that bit off, and give it to the next lap.
    r.z -= track.length; const late = r.z / Math.max(1, r.speed), time = r.lapTime - late;
    r.laps.push(time); events.push('lap');
    if (r.best === null || time < r.best) { r.best = time; r.ghost = r.newBest = { time, path: [...r.path, [track.length, r.x]] }; }
    r.lapTime = late; r.path = []; r.lap++;
    if (r.lap > LAPS) { r.over = true; r.time -= late; events.push('finish'); }
  }
  return events;
}
/** Where the ghost is after so many seconds of its lap, or null when it is already home. */
export function ghostAt(ghost, t) {
  if (!ghost || t >= ghost.time) return null;
  const i = Math.min(ghost.path.length - 2, Math.floor(t / SAMPLE)), a = ghost.path[i], b = ghost.path[i + 1]; if (!a || !b) return null;
  const last = i === ghost.path.length - 2, k = Math.min(1, (t - i * SAMPLE) / (last ? Math.max(.001, ghost.time - i * SAMPLE) : SAMPLE));
  return { z: a[0] + (b[0] - a[0]) * k, x: a[1] + (b[1] - a[1]) * k };
}
/** The ghost's lap time when it passed this place: the difference to yours is how far ahead or behind you are. */
export function ghostTime(ghost, z) {
  const p = ghost.path; let i = 0; while (i < p.length - 2 && p[i + 1][0] <= z) i++;
  const span = i === p.length - 2 ? ghost.time - i * SAMPLE : SAMPLE;
  return i * SAMPLE + span * Math.max(0, Math.min(1, (z - p[i][0]) / Math.max(1, p[i + 1][0] - p[i][0])));
}
export const isGhost = (g) => !!g && g.time > 5 && Array.isArray(g.path) && g.path.length > 10 && g.path.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
/** 0 gold, 1 silver, 2 bronze, -1 none. */
export const medal = (trackId, time) => TRACKS[trackId].medals.findIndex((m) => time <= m);
export const clock = (s) => (s == null ? '-:--.--' : Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0')).replace(/:60\.00$/, ':59.99');

/** Drives by itself: used in the tests and behind the title. skill 0..1 */
export function autopilot(r, skill = 1) {
  const pace = r.speed / TOP_SPEED, look = pieceAt(r.track, r.z + r.speed * .55), here = pieceAt(r.track, r.z);
  let goal = Math.max(-.5, Math.min(.5, look.bend * .12)) * skill;
  for (const t of r.traffic) { const d = ahead(r.z, t.z, r.track.length); if (d > 0 && d < 500 + (r.speed - t.speed) * 1.3 && Math.abs(t.x - goal) < .45) goal = [t.x - .6, t.x + .6].filter((x) => Math.abs(x) < .95).sort((a, b) => Math.abs(a - r.x) - Math.abs(b - r.x))[0] ?? goal; }
  const push = (here.bend * FEEL.pull * pace * 1.6) / r.car.grip / (FEEL.steer * .75), sharp = (Math.abs(look.bend) * FEEL.pull * 1.6 * pace) / r.car.grip / (FEEL.steer * .75);
  return { steer: push * Math.min(1, pace / Math.min(1, pace * 1.6 || 1) * 1.6) + (goal - r.x) * 4, gas: sharp < .95 + (1 - skill) * -.2, brake: sharp > 1.12 };
}
