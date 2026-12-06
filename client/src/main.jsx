import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { initI18n } from './i18n/index.js';
import { applyTextSize, readTextSize } from './components/prefs/TextSizeToggle.jsx';
import { installChunkReload } from './app/chunkReload.js';
import { RootErrorBoundary } from './app/RootErrorBoundary.jsx';
import './index.css';

installChunkReload();
applyTextSize(readTextSize());

initI18n().then(() => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <RootErrorBoundary>
        <App />
      </RootErrorBoundary>
    </StrictMode>,
  );
});
