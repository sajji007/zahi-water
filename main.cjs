const { app, BrowserWindow, shell, ipcMain, dialog } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Internal name kept so the saved login and data paths stay the same.
app.setName('Zahi Water Management');

// ---------------------------------------------------------------------------
// Where the data lives
//  1. A file "zahi-data-path.txt" next to the EXE can point to any folder.
//  2. Portable EXE  -> "Zahi-Water-Data" folder next to the EXE.
//  3. Installed app -> D:\Zahi Water Data (or Documents\Zahi Water Data if no D drive).
// ---------------------------------------------------------------------------
const exeDir = app.isPackaged ? (process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath)) : __dirname;
const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR);

function canWrite(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); const probe = path.join(dir, '.zahi-write-test'); fs.writeFileSync(probe, 'ok'); fs.unlinkSync(probe); return true; }
  catch (error) { return false; }
}

function resolveDataRoot() {
  try {
    const pointer = path.join(exeDir, 'zahi-data-path.txt');
    if (fs.existsSync(pointer)) {
      const custom = fs.readFileSync(pointer, 'utf8').trim();
      if (custom && canWrite(custom)) return custom;
    }
  } catch (error) { /* ignore and fall back */ }
  if (!app.isPackaged) return path.join(__dirname, '.dev-data');
  if (isPortable) {
    const beside = path.join(exeDir, 'Zahi-Water-Data');
    if (canWrite(beside)) return beside;
  }
  if (process.platform === 'win32' && fs.existsSync('D:\\')) {
    const dDrive = 'D:\\Zahi Water Data';
    if (canWrite(dDrive)) return dDrive;
  }
  return path.join(app.getPath('documents'), 'Zahi Water Data');
}

const dataRoot = resolveDataRoot();
const storeDir = path.join(dataRoot, 'data');
const profileDir = path.join(dataRoot, 'app-profile');
const configFile = path.join(dataRoot, 'zahi-config.json');
fs.mkdirSync(storeDir, { recursive: true });

// Bring an old M&U portable profile along (first run only) so its data is picked up.
try {
  const oldProfile = path.join(exeDir, 'M&U-Portable-Data');
  if (!fs.existsSync(profileDir) && fs.existsSync(oldProfile)) fs.cpSync(oldProfile, profileDir, { recursive: true });
} catch (error) { console.warn('Old M&U profile copy skipped', error); }

try { fs.mkdirSync(profileDir, { recursive: true }); app.setPath('userData', profileDir); }
catch (error) { console.warn('Profile folder could not be prepared; using default.', error); }

function readConfig() {
  try { return JSON.parse(fs.readFileSync(configFile, 'utf8')); } catch (error) { return {}; }
}
function writeConfig(patch) {
  const next = { ...readConfig(), ...patch };
  fs.writeFileSync(configFile, JSON.stringify(next, null, 2));
  return next;
}
function backupDir() {
  const configured = readConfig().backupDir;
  const dir = configured && canWrite(configured) ? configured : path.join(dataRoot, 'Backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ---------------------------------------------------------------------------
// V1.2 one-time fresh start (asked by owner): old test data + Master Admin are
// moved aside into Backups (never deleted) and the app starts clean once.
// ---------------------------------------------------------------------------
try {
  if (!readConfig().freshStartV12) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const hasOldData = fs.readdirSync(storeDir).some((name) => name.endsWith('.json'));
    if (hasOldData) {
      const keepDir = path.join(backupDir(), `Before-V1.2-Fresh-Start-${stamp}`);
      fs.mkdirSync(keepDir, { recursive: true });
      try { fs.renameSync(storeDir, path.join(keepDir, 'data')); }
      catch (error) { fs.cpSync(storeDir, path.join(keepDir, 'data'), { recursive: true }); fs.rmSync(storeDir, { recursive: true, force: true }); }
      fs.mkdirSync(storeDir, { recursive: true });
    }
    // Marks the store as ready so old browser data is not pulled back in.
    fs.writeFileSync(path.join(storeDir, '__zahi_store_ready.json'), `fresh-v1.2-${stamp}`);
    writeConfig({ freshStartV12: new Date().toISOString() });
  }
} catch (error) { console.error('V1.2 fresh start failed', error); }

// ---------------------------------------------------------------------------
// Disk store: one file per data group, written atomically (temp file + rename).
// ---------------------------------------------------------------------------
const encodeKey = (key) => String(key).replace(/[^a-zA-Z0-9_.-]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
const decodeKey = (name) => name.replace(/%([0-9a-f]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
const fileFor = (key) => path.join(storeDir, encodeKey(key) + '.json');

const pending = new Map(); // key -> string | null (null = delete)
let flushTimer = null;

function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}
function flushNow() {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  for (const [key, value] of pending) {
    try {
      if (value === null) { if (fs.existsSync(fileFor(key))) fs.unlinkSync(fileFor(key)); }
      else writeAtomic(fileFor(key), value);
    } catch (error) { console.error('Zahi store write failed for', key, error); continue; }
    pending.delete(key);
  }
}
function scheduleFlush() {
  if (!flushTimer) flushTimer = setTimeout(flushNow, 150);
}

ipcMain.on('zstore:loadAll', (event) => {
  const result = {};
  try {
    for (const name of fs.readdirSync(storeDir)) {
      if (!name.endsWith('.json')) continue;
      try { result[decodeKey(name.slice(0, -5))] = fs.readFileSync(path.join(storeDir, name), 'utf8'); }
      catch (error) { console.error('Zahi store read failed', name, error); }
    }
  } catch (error) { console.error('Zahi store folder read failed', error); }
  for (const [key, value] of pending) { if (value === null) delete result[key]; else result[key] = value; }
  event.returnValue = result;
});
ipcMain.on('zstore:set', (event, key, value) => { pending.set(String(key), String(value)); scheduleFlush(); });
ipcMain.on('zstore:remove', (event, key) => { pending.set(String(key), null); scheduleFlush(); });
ipcMain.on('zstore:clear', () => {
  try { for (const name of fs.readdirSync(storeDir)) if (name.endsWith('.json')) pending.set(decodeKey(name.slice(0, -5)), null); } catch (error) { /* ignore */ }
  scheduleFlush();
});

// ---------------------------------------------------------------------------
// Backups
// ---------------------------------------------------------------------------
const KEEP_AUTO_BACKUPS = 30;
function listBackups(dir) {
  try {
    return fs.readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.zip'))
      .map((name) => { const st = fs.statSync(path.join(dir, name)); return { name, size: st.size, mtime: st.mtimeMs }; })
      .sort((a, b) => b.mtime - a.mtime);
  } catch (error) { return []; }
}
function pruneAutoBackups(dir) {
  const autos = listBackups(dir).filter((file) => file.name.startsWith('Zahi-Water-AutoBackup-'));
  autos.slice(KEEP_AUTO_BACKUPS).forEach((file) => { try { fs.unlinkSync(path.join(dir, file.name)); } catch (error) { /* ignore */ } });
}

ipcMain.handle('zbackup:save', async (event, name, bytes) => {
  try {
    flushNow();
    const dir = backupDir();
    const safeName = path.basename(String(name)).replace(/[<>:"/\\|?*]/g, '-');
    const target = path.join(dir, safeName);
    writeAtomic(target, Buffer.from(bytes));
    pruneAutoBackups(dir);
    writeConfig({ lastAutoBackup: new Date().toISOString(), lastAutoBackupFile: target });
    return { ok: true, path: target };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
});
ipcMain.handle('zbackup:saveAs', async (event, name, bytes) => {
  try {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showSaveDialog(win, {
      title: 'Backup kahan save karna hai?',
      defaultPath: path.join(backupDir(), path.basename(String(name))),
      filters: [{ name: 'Zahi Backup', extensions: ['zip'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, cancelled: true };
    writeAtomic(result.filePath, Buffer.from(bytes));
    return { ok: true, path: result.filePath };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
});
ipcMain.handle('zbackup:info', async () => {
  const dir = backupDir();
  const files = listBackups(dir);
  return { backupDir: dir, dataDir: dataRoot, files: files.slice(0, 10), total: files.length };
});
ipcMain.handle('zbackup:openFolder', async () => { await shell.openPath(backupDir()); return { ok: true }; });
ipcMain.handle('zbackup:chooseFolder', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, { title: 'Backup folder chunein (D drive ya USB behtar hai)', properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled || !result.filePaths[0]) return { ok: false, cancelled: true };
  const chosen = result.filePaths[0];
  if (!canWrite(chosen)) return { ok: false, error: 'Is folder mein likha nahi ja sakta.' };
  writeConfig({ backupDir: chosen });
  return { ok: true, path: chosen };
});

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------
// Some Windows PCs crash Electron's GPU process; software rendering keeps it stable.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-compositing');

let mainWindow = null;
let allowClose = false;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 360,
    minHeight: 640,
    backgroundColor: '#0c4a6e',
    autoHideMenuBar: true,
    title: 'Zahi Water',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      preload: path.join(__dirname, 'preload.cjs')
    }
  });
  mainWindow.maximize();
  mainWindow.loadFile(path.join(__dirname, 'app', 'index.html'));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file:')) { event.preventDefault(); shell.openExternal(url); }
  });

  // On close: let the app refresh today's backup first (max 8 seconds).
  mainWindow.on('close', (event) => {
    if (allowClose) return;
    event.preventDefault();
    mainWindow.webContents.send('zahi:before-close');
    setTimeout(() => { allowClose = true; flushNow(); if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close(); }, 8000);
  });
}

ipcMain.on('zahi:close-now', () => {
  allowClose = true;
  flushNow();
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
  app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}

app.on('before-quit', flushNow);
app.on('window-all-closed', () => { flushNow(); if (process.platform !== 'darwin') app.quit(); });
process.on('exit', flushNow);
