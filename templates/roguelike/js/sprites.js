// The pictures: 8 by 8 pixels, one letter per pixel, "." is empty. Change a letter and the picture changes.
const COLORS = { k: '#120c18', w: '#f4ecd8', g: '#9aa3b2', d: '#5c6475', y: '#fbbf24', o: '#f97316', r: '#ef4444', m: '#7f1d1d', b: '#38bdf8', n: '#1e5f8a', p: '#a78bfa', v: '#5b3fa0', e: '#84cc16', f: '#3f6212', s: '#f0c39a', t: '#a16207', u: '#5a3a12' };
const ART = {
  hero:    ['..tttt..', '.ttsstt.', '.tskks..', '..ssss..', '.nbbbn.y', 'snbbbnuy', '..bnnb.y', '..u..u..'],
  rat:     ['........', '........', 'g.....gg', 'g....gkg', 'g..ggggs', '.gggggg.', '.gddddg.', '..s..s..'],
  bat:     ['........', 'v......v', 'pv.vv.vp', 'ppvppvpp', 'pppyypp.', '.p.pp.p.', '...pp...', '........'],
  slime:   ['........', '........', '..eeee..', '.ewweee.', '.eeeeee.', 'eekeekee', 'eeeeeeee', 'ffffffff'],
  spitter: ['...rr...', '..rrrr..', '.rwkkwr.', '.rrrrrr.', '.rmoomr.', '..mrrm..', '.m.mm.m.', 'm..mm..m'],
  guard:   ['.gggggg.', '.gkggkg.', '.gggggg.', 'dgddddgd', 'gdggggdg', 'g.gggg.g', '..gddg..', '.gg..gg.'],
  potion:  ['........', '...tt...', '...ww...', '..wrrw..', '.wrrrrw.', '.wrrrrw.', '..wwww..', '........'],
  bomb:    ['.....yo.', '....u...', '..dddd..', '.dkkkkd.', '.dkwkkd.', '.dkkkkd.', '..dddd..', '........'],
  blink:   ['........', '.wwwww..', '..wppw..', '..wwww..', '..wppw..', '..wwww..', '.wwwww..', '........'],
  sword:   ['......w.', '.....wg.', '....wg..', 't..wg...', '.twg....', '..tt....', '.u..t...', '........'],
  shield:  ['........', '.gggggg.', '.gwggdg.', '.ggggdg.', '.ggggdg.', '..ggdg..', '...gg...', '........'],
  heart:   ['...ee...', '....e...', '.rr.rr..', 'rrrrrrr.', 'rwrrrrr.', '.rrrrr..', '..rrr...', '...r....'],
  gold:    ['........', '........', '...yy...', '..ywyy..', '..yyyt..', '.yy.tyy.', 'ywyyywyt', '.tt..tt.'],
  stairs:  ['kkkkkkkk', 'gggkkkkk', 'dddkkkkk', 'dddggkkk', 'ddddddkk', 'dddddggk', 'dddddddd', 'kkkkkkkk'],
  ember:   ['...o....', '...oo...', '..oyo.o.', '.ooyyoo.', '.oywwyo.', '.oywwyo.', '..oyyo..', '.dddddd.']
};

const made = new Map();
/** A picture as a small canvas, ready for drawImage. */
export function sprite(name) {
  if (!made.has(name)) {
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const g = c.getContext('2d');
    ART[name].forEach((row, y) => [...row].forEach((ch, x) => { if (COLORS[ch]) { g.fillStyle = COLORS[ch]; g.fillRect(x, y, 1, 1); } }));
    made.set(name, c);
  }
  return made.get(name);
}
export const SPRITES = Object.keys(ART);
export { ART };
