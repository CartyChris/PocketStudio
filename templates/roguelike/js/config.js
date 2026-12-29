// Everything you may want to change, in one place.

export const FLOORS = 6;              // the Ember lies on the last one
export const MAP = { w: 34, h: 24, rooms: 9, roomMin: 4, roomMax: 8 };
export const SIGHT = 7;               // how far the lantern reaches

export const HERO = { hp: 20, attack: 3, armour: 0, potions: 1, bombs: 1, blinks: 0 };

// How each monster behaves is in js/monsters.js. "from" is the first floor it appears on, "weight" how common it is.
export const MONSTERS = {
  rat:     { name: 'Cellar rat',  hp: 5,  attack: 3, gold: 2,  from: 1, weight: 5, tip: 'Runs straight at you.' },
  bat:     { name: 'Dusk bat',    hp: 4,  attack: 2, gold: 3,  from: 1, weight: 3, tip: 'Two moves a turn, half of them random.' },
  slime:   { name: 'Moss slime',  hp: 9,  attack: 3, gold: 4,  from: 2, weight: 3, tip: 'Splits in two when hit. Fight it in a corridor.' },
  spitter: { name: 'Spitter',     hp: 6,  attack: 6, gold: 6,  from: 2, weight: 3, tip: 'Takes aim for one turn. Step off the red line.' },
  guard:   { name: 'Stone guard', hp: 16, attack: 9, gold: 10, from: 3, weight: 2, tip: 'Hits hard but moves every second turn. Hit, step back, repeat.' }
};

export const ITEMS = {
  potion: { name: 'Potion',       text: 'Heals 10.' },
  bomb:   { name: 'Bomb',         text: 'Hurts everything within 2 steps, not you. Breaks walls.' },
  blink:  { name: 'Blink scroll', text: 'Takes you somewhere far from here.' },
  sword:  { name: 'Whetstone',    text: 'Attack +1 for the whole run.' },
  shield: { name: 'Iron plate',   text: 'Armour +1 for the whole run.' },
  heart:  { name: 'Red fruit',    text: 'Full health and +4 to its limit.' },
  gold:   { name: 'Gold',         text: 'Counts for your score.' }
};
export const HEAL = 10, BOMB_DAMAGE = 10, BOMB_REACH = 2;
export const FOES_PER_FLOOR = (floor) => 4 + Math.round(floor * 1.6);
// Monsters get stronger on the way down. These are added to the numbers above.
export const EXTRA_HP = (floor) => Math.floor((floor - 1) * 0.8);
export const EXTRA_ATTACK = (floor) => Math.floor((floor - 1) * 0.6);
export const UPGRADES_PER_FLOOR = 2;  // better blade, iron plate or red fruit

// Colours of the walls and the ground, one pair per floor.
export const PALETTE = [['#5b4a6b', '#241c30'], ['#4a5f6b', '#1b262e'], ['#4f6b4a', '#1c2a1c'], ['#6b5a3f', '#2b2318'], ['#6b4347', '#2c191c'], ['#7a4a2a', '#30190d']];
