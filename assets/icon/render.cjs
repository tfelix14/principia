const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, 'principia.svg'), 'utf8');
  const sizes = [512, 256, 128, 64, 48, 32, 16];
  const win = new BrowserWindow({ show: false, transparent: true, frame: false, width: 512, height: 512, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<html><body style="margin:0;background:transparent"><canvas id=c></canvas></body></html>`));
  for (const s of sizes) {
    const b64 = await win.webContents.executeJavaScript(`new Promise(r=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=c.height=${s};const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(i,0,0,${s},${s});r(c.toDataURL('image/png').split(',')[1]);};i.src='data:image/svg+xml;base64,'+${JSON.stringify(Buffer.from(svg).toString('base64'))};})`);
    fs.writeFileSync(path.join(__dirname, `principia-${s}.png`), Buffer.from(b64, 'base64'));
  }
  app.quit();
});
