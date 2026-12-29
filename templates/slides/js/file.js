// Makes the one HTML file: slides, looks and the player in one page that needs nothing else.
import { slideHtml } from './parse.js';
import { DECK_CSS, themeVars } from './themes.js';
import { player, fitSlide } from './player.js';

/** sizes: how much each slide had to shrink, measured by the page, so that paper gets it right too. */
export function deckFile(slides, theme, title, sizes = []) {
  const name = String(title || 'Slides').replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';');
  return '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + name + '</title>\n<style>\n' +
    'html, body { margin: 0; height: 100%; background: #000; }\n#deck { height: 100%; display: grid; place-items: center; touch-action: pan-y; }\n#deck .frame { width: min(100vw, 177.78vh); }\n[hidden] { display: none; }\n' + DECK_CSS +
    '@page { size: 13.333in 7.5in; margin: 0; }\n@media print { html, body, #deck { height: auto; display: block; background: none; } #deck .frame, #deck .frame[hidden] { display: block; width: 13.333in; height: 7.5in; break-after: page; } .slide .hidden { visibility: visible; } }\n' +
    '</style>\n</head>\n<body>\n<main id="deck" style="' + themeVars(theme) + '">\n' + slides.map((s, i) => slideHtml(s, i, slides.length, sizes[i])).join('\n') + '\n</main>\n' +
    '<script>\n(' + player.toString() + ')(document.getElementById("deck"), { fit: ' + fitSlide.toString() + ' });\n<\/script>\n</body>\n</html>\n';
}
