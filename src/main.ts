import './styles.css';
import { App } from './app';
import { defaultState } from './state/defaults';
import { stateFromHash } from './state/serialize';
import { mountUI } from './ui/layout';

const app = new App(stateFromHash(location.hash) ?? defaultState());
mountUI(document.getElementById('app')!, app);

if (import.meta.env.DEV) (window as unknown as { app: App }).app = app;
