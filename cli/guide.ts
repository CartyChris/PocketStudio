// What a terminal agent is told about the game tools (written to AGENTS.md by `pocket init`).
export const guide = (cmd: string, index: string): string => `## Console game tools

This project came from PocketStudio. You can build real ROMs, play them, look at the picture, change existing games and port games to one HTML file. The same tools exist as an MCP server ("pocket", names with _ instead of .) and as a command:

    ${cmd} help

### The loop: never skip the last two steps
1. Change one thing.
2. \`${cmd} build\`: fix the first error first.
3. \`${cmd} play '[{"wait":240},{"press":["start"]},{"wait":30},{"hold":["right"],"frames":60},{"shot":"running"}]'\`: read whether each input had an effect, and open the screenshots it names.
4. Judge the picture honestly: right sprites, readable text, nothing cut off, no flicker between two shots.

### Which job is it?
- **New game.** GBA and DS: C with \`pocket.h\` (guide \`gba\`). Atari 2600: assembly (guide \`a2600\`). Every other console: start from an example, never from an empty file: \`${cmd} examples snes\`, then \`${cmd} start snes platformer "My Game"\` (guide \`c-consoles\`).
- **Change an existing game (ROM hack).** Never edit the ROM file. Write \`<game>.mod.json\` next to it (guide \`mod-a-game\`); \`ram.search\` finds lives and money (as commands: all steps in one \`${cmd} batch\`), \`rom.find_text\`, \`rom.tiles\` and \`rom.disassemble\` find the rest, \`game.compare\` shows the difference.
- **Port to HTML.** \`${cmd} port "Title"\` gives the exact game with its emulator in one file. A rewrite in HTML5 is a different job: guide \`port-rom-to-html\`, part B.
- **Art and music.** \`${cmd} assets hero\` lists ready pixel art and songs with free licences, converted to the console's format.

### Rules
- \`rom.json\` holds the system and title. \`.pocket/\` holds builds and screenshots; do not commit it.
- Blocks marked HARDWARE IDIOM in the examples stay word for word.
- Say what you did not test. Sound cannot be heard here; DS and N64 games can be built but not played here.
- Do not add games, characters or music you have no rights to.

### Guides (\`${cmd} guide <id>\`, \`${cmd} search <words>\`)
${index}
`;
