import type { Habit } from './types';

/** Counts consecutive days ending today (or yesterday, so a streak survives until midnight). */
export function streak(days: string[], today: string): number {
  const set = new Set(days);
  const d = new Date(today + 'T12:00:00Z');
  if (!set.has(today)) d.setUTCDate(d.getUTCDate() - 1);
  let n = 0;
  while (set.has(d.toISOString().slice(0, 10))) { n++; d.setUTCDate(d.getUTCDate() - 1); }
  return n;
}

export function HabitRow({ habit, today, onToggle, onDelete }: { habit: Habit; today: string; onToggle(): void; onDelete(): void }) {
  const done = habit.days.includes(today);
  const s = streak(habit.days, today);
  return (
    <li className={done ? 'row done' : 'row'}>
      <button className="check" onClick={onToggle} aria-pressed={done} aria-label={(done ? 'Undo ' : 'Complete ') + habit.name}>
        {done ? '✓' : ''}
      </button>
      <div className="name">
        <strong>{habit.name}</strong>
        <span className="muted">{s ? `🔥 ${s} day${s === 1 ? '' : 's'}` : 'Start a streak'}</span>
      </div>
      <button className="del" onClick={onDelete} aria-label={'Delete ' + habit.name}>×</button>
    </li>
  );
}
