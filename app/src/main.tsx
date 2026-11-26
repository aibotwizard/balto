import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './design_system';
import './app.css';
import { App } from './App';

const root = document.getElementById('root');
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>);
