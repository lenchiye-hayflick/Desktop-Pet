const { app, BrowserWindow } = require("electron");

const targetUrl = process.argv[2] || "http://127.0.0.1:5173/chat.html";

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 360,
    height: 460,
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
        hasChatRoot: Boolean(document.querySelector("#ai-chat")),
        hasMessageList: Boolean(document.querySelector("#ai-chat-messages")),
        hasInput: Boolean(document.querySelector("#ai-chat-input")),
        hasSendButton: Boolean(document.querySelector("#ai-chat-send")),
        buttonText: document.querySelector("#ai-chat-send")?.textContent?.trim()
      })`,
      true,
    );

    console.log(JSON.stringify({ targetUrl, result }, null, 2));

    if (
      result.title !== "桌宠对话" ||
      !result.hasChatRoot ||
      !result.hasMessageList ||
      !result.hasInput ||
      !result.hasSendButton ||
      result.buttonText !== "发送"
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
