/* Entry for the Claude artifact build (scripts/build-artifact.mjs): the same studio, without Next.js. */
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/jetbrains-mono';
import '../app/globals.css';
import '../components/SoundLab.css';
import '../components/PixelStudio.css';
import '../components/Safekeeping.css';
/* Styles of parts that are fetched later: esbuild puts them next to the part's own file, which no page links to. */
import '../components/EngineLab.css';
import '../components/TuneLab.css';
import '../components/LevelStudio.css';
import '../components/ShareSheet.css';
import '../components/AIStatus.css';
import '../components/later.css';
import { createRoot } from 'react-dom/client';
import Studio from '../components/Studio';

const root = document.getElementById('pf-root');
if (root) createRoot(root).render(<Studio />);
