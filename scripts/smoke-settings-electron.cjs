const { app, BrowserWindow } = require("electron");

const targetUrl = process.argv[2] || "http://127.0.0.1:5173/settings.html";

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 860,
    height: 720,
    show: false,
    webPreferences: {
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  try {
    await win.loadURL(targetUrl);
    const result = await win.webContents.executeJavaScript(
      `({
        title: document.title,
        hasSettingsForm: Boolean(document.querySelector("#settings-form")),
        hasLive2DModel: Boolean(document.querySelector("#live2d-model")),
        hasAiSection: document.body.innerText.includes("AI 对话"),
        hasSaveButton: document.body.innerText.includes("保存设置")
      })`,
      true,
    );

    console.log(JSON.stringify({ targetUrl, result }, null, 2));

    if (
      result.title !== "桌宠设置" ||
      !result.hasSettingsForm ||
      !result.hasLive2DModel ||
      !result.hasAiSection ||
      !result.hasSaveButton
    ) {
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
