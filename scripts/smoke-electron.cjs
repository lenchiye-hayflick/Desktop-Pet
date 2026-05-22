const { app, BrowserWindow } = require("electron");

const targetUrl = process.argv[2] || "http://127.0.0.1:5173/";

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForPetDebug(win) {
  const deadline = Date.now() + 15000;

  while (Date.now() < deadline) {
    const debug = await win.webContents.executeJavaScript("window.__petDebug", true);

    if (debug?.live2dLoaded || debug?.error) {
      return debug;
    }

    await wait(250);
  }

  return win.webContents.executeJavaScript("window.__petDebug", true);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 420,
    height: 560,
    show: false,
    transparent: true,
    webPreferences: {
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const consoleMessages = [];

  win.webContents.on("console-message", (_event, level, message) => {
    consoleMessages.push({ level, message });
  });

  try {
    await win.loadURL(targetUrl);
    const debug = await waitForPetDebug(win);

    console.log(JSON.stringify({ targetUrl, debug, consoleMessages }, null, 2));

    if (!debug?.live2dLoaded) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    win.destroy();
    app.quit();
  }
});
