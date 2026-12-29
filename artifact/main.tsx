/* Entry for the Claude artifact build (scripts/build-artifact.mjs): the same studio, without Next.js. */
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/jetbrains-mono';
import '../app/globals.css';
import '../components/SoundLab.css';
import '../components/PixelStudio.css';
import '../components/Safekeeping.css';
import { createRoot } from 'react-dom/client';
import Studio from '../components/Studio';

const root = document.getElementById('pf-root');
if (root) createRoot(root).render(<Studio />);
