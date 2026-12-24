// fetch() of a project path works in the preview and in exported files.
export async function loadPlanets() {
  const res = await fetch('data/planets.json');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  return data.planets;
}
