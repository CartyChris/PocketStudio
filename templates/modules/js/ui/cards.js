export function renderCards(box, list) {
  box.replaceChildren(...list.map((p) => {
    const card = document.createElement('article');
    card.className = 'card';
    const kind = document.createElement('div');
    kind.className = 'kind';
    kind.textContent = p.kind;
    const title = document.createElement('h2');
    title.textContent = p.name;
    const note = document.createElement('p');
    note.textContent = p.note;
    card.append(kind, title, note);
    return card;
  }));
}

// Press "Throw a test error" in the preview, then tap the file:line link
// in the console to jump straight here.
export function explode() {
  const settings = null;
  return settings.volume;
}
