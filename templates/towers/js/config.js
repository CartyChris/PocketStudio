// The whole game in tables. Change something, press Run, see what happens.
export const GRID = { w: 9, h: 11 };

// THE PATH: corners as [column, row]. Monsters walk from the first to the last. Neighbours must share a column or a row.
export const PATH = [[-1, 1], [7, 1], [7, 3], [1, 3], [1, 6], [4, 6], [4, 5], [7, 5], [7, 8], [2, 8], [2, 10], [6, 10]];

export const START = { gold: 160, lives: 15 };
export const SELL = .7;                                  // part of the money you get back

// Each tower has three levels. range is in squares, every is the seconds between shots.
export const TOWERS = {
  sling:  { name: 'Slingshot', text: 'Cheap and quick. One target.', color: '#b45309', levels: [{ price: 50, damage: 7, every: .55, range: 2.3 }, { price: 45, damage: 12, every: .48, range: 2.5 }, { price: 95, damage: 20, every: .38, range: 2.8 }] },
  mortar: { name: 'Mortar', text: 'Hits a whole group, slowly.', color: '#475569', levels: [{ price: 95, damage: 17, every: 1.7, range: 3, blast: 1 }, { price: 85, damage: 30, every: 1.6, range: 3.2, blast: 1.1 }, { price: 150, damage: 52, every: 1.45, range: 3.5, blast: 1.35 }] },
  frost:  { name: 'Frost well', text: 'Slows everything near it.', color: '#0284c7', levels: [{ price: 70, damage: 2, every: 1, range: 1.7, slow: .35 }, { price: 60, damage: 4, every: 1, range: 1.9, slow: .45 }, { price: 110, damage: 8, every: .9, range: 2.2, slow: .55 }] },
  lens:   { name: 'Sun lens', text: 'Its beam gets hotter the longer it holds. Melts armour.', color: '#ca8a04', levels: [{ price: 120, damage: 14, range: 2.6, heat: 3 }, { price: 110, damage: 24, range: 2.8, heat: 3.5 }, { price: 190, damage: 42, range: 3.1, heat: 4 }] }
};

// speed is squares a second. armour is taken off every single hit, so many small hits do little. cost: lives lost when it gets through.
export const FOES = {
  walker: { name: 'Walker', hp: 26, speed: 1, gold: 5, size: .3, color: '#dc2626' },
  runner: { name: 'Runner', hp: 17, speed: 1.9, gold: 5, size: .24, color: '#db2777' },
  swarm:  { name: 'Mites', hp: 11, speed: 1.35, gold: 2, size: .17, color: '#7c3aed' },
  shell:  { name: 'Shell', hp: 48, speed: .75, gold: 11, size: .34, color: '#57534e', armour: 5 },
  mender: { name: 'Mender', hp: 60, speed: .9, gold: 14, size: .3, color: '#16a34a', heals: 7 },
  giant:  { name: 'Giant', hp: 900, speed: .5, gold: 90, size: .44, color: '#7f1d1d', armour: 3, cost: 8 }
};
// A wave is a list of groups: [monster, how many, seconds between them, seconds to wait before the group].
export const WAVES = [
  [['walker', 7, 1.1, 0]],
  [['walker', 6, .9, 0], ['runner', 5, .7, 2]],
  [['swarm', 22, .28, 0], ['walker', 5, .8, 2]],
  [['shell', 5, 1.4, 0], ['runner', 9, .5, 2]],
  [['mender', 3, 1.2, 0], ['walker', 16, .55, .5], ['swarm', 16, .22, 3]],
  [['runner', 22, .35, 0], ['shell', 7, 1, 2]],
  [['shell', 10, .9, 0], ['mender', 5, 1, 1], ['swarm', 30, .16, 2]],
  [['giant', 1, 1, 0], ['walker', 20, .5, 3]],
  [['runner', 30, .25, 0], ['shell', 14, .7, 1], ['mender', 6, .8, 1]],
  [['giant', 2, 6, 0], ['swarm', 50, .13, 2], ['shell', 14, .6, 1], ['giant', 1, 1, 3]]
];
export const GROWTH = (wave) => 1 + (wave - 1) * .38;     // health grows with every wave
export const BONUS = (wave) => 20 + wave * 3;            // gold for a finished wave
