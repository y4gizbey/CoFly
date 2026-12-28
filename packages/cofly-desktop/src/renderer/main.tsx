import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/b612-mono/400.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './styles.css';

const root = createRoot(document.getElementById('root')!);
void window.cofly.getState().then((initial) => root.render(<App initial={initial} />));
