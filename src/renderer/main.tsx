import React from 'react';
import { createRoot } from 'react-dom/client';
import PetWindow from './pet/PetWindow';
import SettingsWindow from './settings/SettingsWindow';
import './global.css';

const view = new URLSearchParams(location.search).get('view') ?? (location.hash.includes('settings') ? 'settings' : 'pet');
document.documentElement.dataset.view = view;
createRoot(document.getElementById('root')!).render(view === 'settings' ? <SettingsWindow /> : <PetWindow />);
