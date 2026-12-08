import React from 'react';
import { createRoot } from 'react-dom/client';
import { Toasts } from './components/Toasts.jsx';
import { App } from './App.jsx';
import './style.css';
import './desktop.css';
import './profile-table.css';
import './flightdeck.css';
import './premium.css';
import './calm.css';
import './compact.css';
import './team.css';
import './proxy-premium.css';

createRoot(document.getElementById('root')).render(<Toasts><App /></Toasts>);
