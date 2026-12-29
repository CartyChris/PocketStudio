// Patterns, drums and sounds. "x" is a hit, "o" a soft one, "." nothing. A tune is 16 notes, "-" is a rest.
export const DRUMS = [{ id: 'kick', name: 'Kick', color: '#fb7185' }, { id: 'snare', name: 'Snare', color: '#fbbf24' }, { id: 'hat', name: 'Hat', color: '#34d399' }, { id: 'clap', name: 'Clap', color: '#a78bfa' }];
export const TUNE_COLOR = '#38bdf8';
export const START = [
  { bpm: 112, swing: 0, kick: 'x...x...x...x...', snare: '....x.......x..o', hat: '..x...x...x...xo', clap: '............x...', tune: 'A2 - A2 C3 - A2 - E3 - A2 G2 - A2 - C3 D3' },
  { bpm: 92, swing: 35, kick: 'x.....x..x......', snare: '....x..o.o..x...', hat: 'x.xox.x.x.xox.xx', clap: '................', tune: 'D3 - - F3 - A3 - - C4 - A3 - G3 - F3 -' },
  { bpm: 140, swing: 0, kick: 'x..x..x...x.x...', snare: '........x.......', hat: 'x.x.x.xxx.x.xxxx', clap: '........x.....o.', tune: 'E2 - - E2 - - G2 - B2 - - A2 - G2 - -' },
  { bpm: 112, swing: 0, kick: '', snare: '', hat: '', clap: '', tune: '' }
];
// The four knobs, 0 to 100. Each sound is a wave and a place for every knob.
export const KNOBS = [{ id: 'tone', name: 'Tone', text: 'dark to bright' }, { id: 'bite', name: 'Bite', text: 'smooth to sharp' }, { id: 'length', name: 'Length', text: 'short to long' }, { id: 'space', name: 'Space', text: 'dry to echo' }];
export const SOUNDS = {
  bass:  { name: 'Bass',  wave: 'sawtooth', tone: 34, bite: 45, length: 25, space: 8 },
  bell:  { name: 'Bell',  wave: 'sine',     tone: 85, bite: 5,  length: 70, space: 45 },
  lead:  { name: 'Lead',  wave: 'square',   tone: 60, bite: 35, length: 35, space: 30 },
  cloud: { name: 'Cloud', wave: 'triangle', tone: 55, bite: 10, length: 90, space: 65 }
};
export const MAX_RECORDING = 180;   // seconds
