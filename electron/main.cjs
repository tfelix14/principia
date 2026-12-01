const { app, BrowserWindow, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const bridge = require('./bridge.cjs');

app.setName('Principia');
if (typeof app.setDesktopName === 'function') {
  app.setDesktopName('principia.desktop');
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'principia.png');
  const mainWindow = new BrowserWindow({
    title: 'Principia',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    width: 1460,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#F5F5F7',
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximized-changed', false);
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else if (fs.existsSync(distIndex)) {
    mainWindow.loadFile(distIndex);
  } else {
    mainWindow.loadURL('http://localhost:5174');
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

ipcMain.on('window:minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.minimize();
});

ipcMain.on('window:toggle-maximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  }
});

ipcMain.on('window:close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.close();
});

ipcMain.handle('window:is-maximized', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return Boolean(win && win.isMaximized());
});

ipcMain.handle('file:read', async (_event, filePath) => {
  try {
    if (fs.existsSync(filePath)) {
      const buffer = await fs.promises.readFile(filePath);
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    }
  } catch (err) {
    console.error('Failed to read file:', filePath, err);
  }
  return null;
});

ipcMain.handle('file:read-image', async (_event, filePath) => {
  return bridge.readLocalImageAsDataUrl(filePath);
});

ipcMain.handle('books:scan', async (_event, dirs) => {
  return bridge.scanBookDirectories(dirs);
});

ipcMain.handle('state:load', async (_event, customRoot) => {
  return bridge.loadAppState(customRoot);
});

ipcMain.handle('state:save', async (_event, state) => {
  return bridge.saveAppState(state);
});

ipcMain.handle('agy:run', async (_event, payload) => {
  return bridge.runAgyPrompt(payload);
});

ipcMain.handle('agy:usage', async () => {
  return bridge.getAgyUsage();
});

ipcMain.handle('paper:save', async (event, payload) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const root = payload.outputRootDir || bridge.DEFAULT_OUTPUT_ROOT;
  const defaultDir = path.join(root, 'ShowcasePaper');
  bridge.ensureDir(defaultDir);
  const baseName = bridge.sanitizeSegment(payload.paperTitle || 'Exercise-Paper');
  const defaultPdfPath = path.join(defaultDir, `${baseName}.pdf`);

  const saveDialogRes = await dialog.showSaveDialog(win, {
    title: 'Save Paper as PDF',
    defaultPath: defaultPdfPath,
    filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
  });

  if (saveDialogRes.canceled || !saveDialogRes.filePath) {
    return { ok: false, canceled: true, directory: '' };
  }

  const chosenPdfPath = saveDialogRes.filePath.toLowerCase().endsWith('.pdf')
    ? saveDialogRes.filePath
    : `${saveDialogRes.filePath}.pdf`;
  const chosenDir = path.dirname(chosenPdfPath);
  bridge.ensureDir(chosenDir);

  if (!payload.htmlSource) {
    return { ok: false, directory: chosenDir, error: 'Missing HTML source for PDF export' };
  }

  const tmpHtmlPath = path.join(
    os.tmpdir(),
    `principia-paper-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`
  );
  let pdfWin = null;
  try {
    fs.writeFileSync(tmpHtmlPath, payload.htmlSource, 'utf-8');
    pdfWin = new BrowserWindow({
      width: 900,
      height: 1200,
      show: false,
      webPreferences: { contextIsolation: true },
    });
    await pdfWin.loadFile(tmpHtmlPath);
    await new Promise((r) => setTimeout(r, 650));
    const pdfBuffer = await pdfWin.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 },
    });
    fs.writeFileSync(chosenPdfPath, pdfBuffer);
    return {
      ok: true,
      directory: chosenDir,
      pdfPath: chosenPdfPath,
    };
  } catch (pdfErr) {
    console.error('PDF generation error:', pdfErr);
    return {
      ok: false,
      directory: chosenDir,
      error: pdfErr?.message || String(pdfErr),
    };
  } finally {
    if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy();
    try {
      if (fs.existsSync(tmpHtmlPath)) fs.unlinkSync(tmpHtmlPath);
    } catch {
      // ignore temp cleanup error
    }
  }
});

ipcMain.handle('folder:pick', async (event, defaultPath) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    defaultPath: defaultPath || '/home/felix/Math',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('file:pick-pdf', async (event, defaultPath) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    defaultPath: defaultPath || '/home/felix/Book',
    properties: ['openFile'],
    filters: [{ name: 'PDF Books', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('folder:open-in-os', async (_event, targetPath) => {
  if (targetPath && fs.existsSync(targetPath)) {
    shell.openPath(targetPath);
    return true;
  }
  return false;
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
