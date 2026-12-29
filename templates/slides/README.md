# Slides from text

- `js/parse.js` turns the text into slides. Add your own kind of line in `blocks`.
- `js/themes.js` holds the colours and the look. Add a theme by copying one.
- `js/player.js` shows the slides. Its source text is pasted into the saved HTML file, so it uses nothing from outside
  itself, and it goes without `for` and `while`: the studio's preview adds a safety check to such loops, and that check
  does not exist in the saved file.
- Pictures you add are made smaller and kept with the text in this browser.
