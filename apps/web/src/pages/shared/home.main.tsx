import './home.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HomeApp } from './HomeApp';
import { installAppFullscreen } from '../../shared/pwa';

installAppFullscreen();

// Public landing page: no auth guard (every visitor may see it).
const el = document.getElementById('root');
if (el) createRoot(el).render(<StrictMode><HomeApp /></StrictMode>);
