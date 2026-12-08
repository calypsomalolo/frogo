import './index.css';
import './lib/leaflet-setup';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from 'next-themes';

import App from './App.tsx';
import { GenesisRoot } from './lib/genesis.tsx';
import { GenesisAuth } from './lib/genesis-auth';
import { setupThemeBridge } from './lib/theme-bridge';
import { setupPWA } from './lib/pwa';

setupThemeBridge();
setupPWA();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GenesisRoot>
      <GenesisAuth>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
          <App />
        </ThemeProvider>
      </GenesisAuth>
    </GenesisRoot>
  </StrictMode>,
);
