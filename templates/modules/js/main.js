import { loadPlanets } from './data.js';
import { renderCards, explode } from './ui/cards.js';

const status = document.getElementById('status');
const input = document.getElementById('q');
let planets = [];

function update() {
  const q = input.value.trim().toLowerCase();
  const shown = planets.filter((p) => !q || (p.name + ' ' + p.kind + ' ' + p.note).toLowerCase().includes(q));
  renderCards(document.getElementById('cards'), shown);
  status.textContent = 'Showing ' + shown.length + ' of ' + planets.length + ' planets';
}

loadPlanets()
  .then((list) => { planets = list; update(); })
  .catch((err) => { status.textContent = 'Could not load planets: ' + err.message; });

input.addEventListener('input', update);
document.getElementById('boom').addEventListener('click', explode);
