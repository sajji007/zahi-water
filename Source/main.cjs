const { app, BrowserWindow, shell } = require('electron');
const fs = require('fs');
const path = require('path');

app.setName('M&U Water Management');

// Keep this Windows build truly portable: Electron normally stores login/local
// database files in the current Windows user's AppData folder. When the app
// folder is copied to another PC, that hidden AppData profile is not copied,
// which makes the other PC look like a different/empty installation. Store the
// Electron profile beside the EXE instead, so login/settings/local JSON travel
// with the portable folder.
const portableBasePath = app.isPackaged
  ? (process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath))
  : path.join(__dirname, '.portable-profile-dev');
const portableUserDataPath = path.join(portableBasePath, 'M&U-Portable-Data');
try {
  fs.mkdirSync(portableUserDataPath, { recursive: true });
  app.setPath('userData', portableUserDataPath);
} catch (error) {
  console.warn('Portable userData path could not be prepared; using default profile.', error);
}

// Some Windows systems/drivers crash Electron's GPU child process before the
// first window appears. Software rendering keeps the portable build stable
// without changing application UI or business behavior.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-compositing');
// Electron's Windows sandbox can fail during process bootstrap on some
// installations (the process exits before BrowserWindow is created).
// This is a trusted, fully local application, so disable that sandbox at the
// application level to make normal double-click startup reliable.
app.commandLine.appendSwitch('no-sandbox');

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 360,
    minHeight: 640,
    backgroundColor: '#f8fafc',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.loadFile(path.join(__dirname, 'app', 'index.html'));

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file:')) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
