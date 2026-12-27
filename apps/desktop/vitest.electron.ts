import { vi } from 'vitest';

// Testit ajetaan tavallisessa Nodessa. Electron 42:sta alkaen pelkkä `import 'electron'` lataa
// Electronin binäärin (yli 100 Mt), jos sitä ei ole vielä haettu, joten moduuli korvataan tyngällä.
// Testitiedoston oma vi.mock('electron', …) ohittaa tämän.
vi.mock('electron', () => ({ Menu: {}, dialog: {}, ipcMain: {} }));
