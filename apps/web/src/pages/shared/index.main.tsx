import './NotFoundApp.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installAppFullscreen, registerServiceWorker } from '../../shared/pwa';
import { NotFoundApp } from './NotFoundApp';

// Register offline worker if available
registerServiceWorker();
installAppFullscreen();

const el = document.getElementById('root');
if (el) {
    createRoot(el).render(
        <StrictMode>
            <NotFoundApp />
        </StrictMode>
    );
}
