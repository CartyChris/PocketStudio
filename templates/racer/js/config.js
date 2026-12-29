// Cars, tracks and feel. Change a number, press Run, drive.
export const LAPS = 3;
export const SEGMENT = 200;            // length of one piece of road
export const TOP_SPEED = 12000;        // road units a second; the speedometer shows 1/45 of it
export const FEEL = { steer: 2.1, pull: .32, brake: 1.5, coast: .28, grass: 1.7, grassTop: .3, slipstream: 1.07 };
//  steer: how fast the car moves sideways   pull: how hard a bend pushes you out   grass: how fast grass slows you

export const CARS = {
  swift: { name: 'Swift', text: 'Does everything well.', color: '#ef4444', dark: '#991b1b', top: 1, power: 1, grip: 1 },
  anvil: { name: 'Anvil', text: 'Fastest on a straight, slides wide in bends.', color: '#3b82f6', dark: '#1e3a8a', top: 1.08, power: .9, grip: .94 },
  wisp:  { name: 'Wisp', text: 'Holds any bend, runs out of breath.', color: '#facc15', dark: '#a16207', top: .94, power: 1.2, grip: 1.12 }
};

// A track is a list of parts: [pieces of road, bend, climb]. Bend: minus is left, plus is right, 2 is gentle, 6 is sharp.
// Climb: height at the end compared with the start of the part. The last part always leads back to the start.
export const TRACKS = {
  harbour: {
    name: 'Harbour Loop', text: 'Wide bends beside the water.', cars: 34, medals: [33, 35, 39], scenery: 'city',
    road: [[140, 0, 0], [110, 2, 12], [80, 0, 18], [120, -3, -10], [90, 0, -20], [110, 4, 0], [70, -2, 14], [150, 0, 26], [120, 3, -30], [60, -4.5, 0], [110, 0, 10], [130, -2, -14], [90, 5, 0], [120, 0, 8], [110, -3, -14], [140, 0, 0]]
  },
  ridge: {
    name: 'Ridge Road', text: 'Steep, narrow in the mind, sharp bends.', cars: 26, medals: [34.5, 37, 41], scenery: 'forest',
    road: [[110, 0, 10], [90, -4, 34], [70, 3, 20], [100, 0, -24], [80, 5.5, -30], [60, -5.5, 10], [110, 0, 48], [100, 2, 0], [80, -3, -46], [70, 6, -10], [130, 0, 30], [90, -5, 24], [60, 4, -10], [90, -4, -36], [110, 0, -20], [80, 5, 0], [120, -2, 0], [100, 0, 0]]
  }
};
export const TRAFFIC_COLORS = ['#e5e7eb', '#14b8a6', '#a855f7', '#f97316', '#84cc16'];

// Day, dusk and night. The race fades through them, one after the other.
export const LIGHT = [
  { sky: ['#2f80d0', '#bfe3f7'], hill: '#6f93a8', grass: ['#4f9a4a', '#489043'], road: ['#6b6f76', '#666a71'], line: '#f3f4f6', edge: ['#d64545', '#f3f4f6'], fog: '#bfe3f7', dark: 0 },
  { sky: ['#312e81', '#fb8b5a'], hill: '#5a3a63', grass: ['#5a5a3a', '#525234'], road: ['#55505c', '#504b57'], line: '#fde8cf', edge: ['#b83246', '#f5dcc4'], fog: '#e58560', dark: .25 },
  { sky: ['#05060f', '#1b2350'], hill: '#10142e', grass: ['#12241f', '#10201c'], road: ['#2b2d38', '#282a34'], line: '#cbd5e1', edge: ['#7f1d3a', '#94a3b8'], fog: '#141a3a', dark: .8 }
];
