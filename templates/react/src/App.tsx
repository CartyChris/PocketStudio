import { useEffect, useMemo, useState, type FormEvent } from 'react';
import confetti from 'canvas-confetti';
import { HabitRow } from './HabitRow';
import type { Habit } from './types';

const KEY = 'streaks.v1';
const today = () => new Date().toISOString().slice(0, 10);

function load(): Habit[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '') as Habit[]; }
  catch { return [{ id: 1, name: 'Drink water', days: [] }, { id: 2, name: 'Walk 20 minutes', days: [] }]; }
}

export function App() {
  const [habits, setHabits] = useState<Habit[]>(load);
  const [name, setName] = useState('');
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(habits)); }, [habits]);

  const doneToday = useMemo(() => habits.filter((h) => h.days.includes(today())).length, [habits]);

  function toggle(id: number) {
    setHabits((hs) => hs.map((h) => {
      if (h.id !== id) return h;
      const on = h.days.includes(today());
      if (!on) confetti({ particleCount: 60, spread: 70, origin: { y: 0.8 } });
      return { ...h, days: on ? h.days.filter((d) => d !== today()) : [...h.days, today()] };
    }));
  }
  function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    setHabits((hs) => [...hs, { id: Date.now(), name: n, days: [] }]);
    setName('');
  }

  return (
    <main className="wrap">
      <header>
        <h1>Streaks</h1>
        <p className="muted">{doneToday} of {habits.length} done today</p>
        <div className="bar"><span style={{ width: habits.length ? (100 * doneToday) / habits.length + '%' : 0 }} /></div>
      </header>
      <ul className="list">
        {habits.map((h) => (
          <HabitRow key={h.id} habit={h} today={today()} onToggle={() => toggle(h.id)}
            onDelete={() => setHabits((hs) => hs.filter((x) => x.id !== h.id))} />
        ))}
      </ul>
      <form onSubmit={add} className="add">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New habit" aria-label="New habit" />
        <button type="submit">Add</button>
      </form>
    </main>
  );
}
