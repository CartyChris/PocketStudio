// How slides look. Sizes are in "cqw": one hundredth of the slide's width, so a slide looks the same at any size.
export const THEMES = {
  paper:  { name: 'Paper',  bg: '#fbf7ef', text: '#2b2621', strong: '#b3261e', soft: '#655c52', box: '#f0e8d9', ink: '#ffffff', font: 'Georgia, "Times New Roman", serif' },
  night:  { name: 'Night',  bg: '#0f172a', text: '#e8eefc', strong: '#7dd3fc', soft: '#a9b8d4', box: '#1e293b', ink: '#0f172a', font: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
  mint:   { name: 'Mint',   bg: '#ecfdf5', text: '#0f2f26', strong: '#047857', soft: '#3f6458', box: '#d1f5e4', ink: '#ffffff', font: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
  sunset: { name: 'Sunset', bg: 'linear-gradient(140deg, #4c1d95, #9d174d 60%, #9a3412)', text: '#fff7ed', strong: '#fde68a', soft: '#fbe0d0', box: 'rgba(0, 0, 0, .28)', ink: '#3b0764', font: '"Trebuchet MS", system-ui, sans-serif' },
  plain:  { name: 'Plain',  bg: '#ffffff', text: '#111111', strong: '#111111', soft: '#555555', box: '#f1f1f1', ink: '#ffffff', font: 'Helvetica, Arial, sans-serif' }
};
export const themeVars = (id) => { const t = THEMES[id] || THEMES.paper; return '--s-bg:' + t.bg + ';--s-text:' + t.text + ';--s-strong:' + t.strong + ';--s-soft:' + t.soft + ';--s-ink:' + t.ink + ';--s-box:' + t.box + ';--s-font:' + t.font.replace(/"/g, "'"); };
export const DECK_CSS = `
.frame { container-type: inline-size; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; }
.slide { position: relative; box-sizing: border-box; width: 100cqw; height: 56.25cqw; padding: 5cqw 7cqw; display: flex; overflow: hidden; background: var(--s-bg); color: var(--s-text); font-family: var(--s-font); font-size: calc(2.7cqw * var(--fit, 1)); line-height: 1.4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.slide * { box-sizing: border-box; }
.slide .body { margin: auto 0; width: 100%; min-width: 0; overflow-wrap: break-word; }
.slide h1, .slide h2, .slide h3 { margin: 0 0 .5em; line-height: 1.12; color: var(--s-strong); text-wrap: balance; }
.slide h1 { font-size: 2em; } .slide h2 { font-size: 1.6em; } .slide h3 { font-size: 1.2em; }
.slide p { margin: 0 0 .7em; } .slide ul, .slide ol { margin: 0 0 .7em; padding-left: 1.3em; } .slide li { margin: .28em 0; } .slide li::marker { color: var(--s-strong); } .slide li ul, .slide li ol { font-size: .88em; margin-bottom: 0; }
.slide .body > :last-child, .slide .cols > div > :last-child { margin-bottom: 0; }
.slide.lead { text-align: center; } .slide.lead h1 { font-size: 3em; } .slide.lead p, .slide.lead h2, .slide.lead h3 { color: var(--s-soft); font-size: 1.25em; font-weight: 400; }
.slide .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 4cqw; align-items: center; } .slide .cols > div { min-width: 0; }
.slide figure { margin: 0 0 .7em; text-align: center; } .slide img { max-width: 100%; max-height: 38cqw; border-radius: 1cqw; } .slide h1 ~ figure img, .slide h2 ~ figure img { max-height: 32cqw; }
.slide blockquote { margin: 0 0 .7em; padding: .2em 0 .2em 1em; border-left: .5cqw solid var(--s-strong); font-size: 1.25em; font-style: italic; }
.slide pre { margin: 0 0 .7em; background: var(--s-box); border-radius: 1cqw; padding: .9em 1.1em; font-size: .78em; white-space: pre-wrap; } .slide code { font-family: ui-monospace, Menlo, Consolas, monospace; } .slide :not(pre) > code { background: var(--s-box); border-radius: .3em; padding: .05em .3em; font-size: .9em; }
.slide mark { background: var(--s-strong); color: var(--s-ink); border-radius: .2em; padding: 0 .2em; } .slide a { color: inherit; text-decoration-color: var(--s-strong); text-underline-offset: .15em; }
.slide table { border-collapse: collapse; width: 100%; margin-bottom: .7em; } .slide th, .slide td { text-align: left; padding: .35em .6em; border-bottom: .15cqw solid var(--s-soft); } .slide th { color: var(--s-strong); }
.slide .missing { color: var(--s-soft); font-style: italic; } .slide .page { position: absolute; right: 2.5cqw; bottom: 1.8cqw; font-size: 1.5cqw; color: var(--s-soft); }
.slide .hidden { visibility: hidden; }
`;
