const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  Tray,
} = require("electron");
const path = require("node:path");
const { requestAiChat } = require("./ai-chat.cjs");
const { AppMonitor } = require("./app-monitor.cjs");
const { listLive2DModels } = require("./live2d-models.cjs");
const {
  createPersistence,
  DEFAULT_SETTINGS,
  DEFAULT_STATS,
  getTodayKey,
} = require("./persistence.cjs");
const { PomodoroTimer } = require("./pomodoro.cjs");
const { SystemDndController } = require("./system-dnd.cjs");
const {
  search,
  songUrl,
  lyric,
  playlist,
  songDetail,
  loginQrKey,
  loginQrCheck,
  loginCellphone,
  loginStatus,
  logout,
} = require("./netease-api.cjs");

let petWindow = null;
let settingsWindow = null;
let chatWindow = null;
let tray = null;
let live2dModels = [];
let pomodoroSystemDndRequested = false;
let lastSystemDndTarget = false;
let persistence = null;

const systemDnd = new SystemDndController((state) => {
  petWindow?.webContents.send("system-dnd:update", state);
});

const appMonitor = new AppMonitor({
  emitReminder: (reminder) => {
    petWindow?.webContents.send("app-monitor:reminder", reminder);

    if (reminder.level >= 2 && Notification.isSupported()) {
      new Notification({
        title: `${reminder.label} 使用提醒`,
        body: `${Math.round(reminder.seconds / 60)} 分钟了，回来一下吧。`,
      }).show();
    }
  },
  emitStatus: (status) => {
    petWindow?.webContents.send("app-monitor:status", status);
  },
  emitUsage: (usage) => {
    const stats = persistence?.recordAppUsage(usage);

    if (stats) {
      petWindow?.webContents.send("app-monitor:stats", stats);
    }
  },
});

const pomodoro = new PomodoroTimer((state) => {
  petWindow?.webContents.send("pomodoro:update", state);
  syncSystemDndWithPomodoro(state);
  appMonitor.setFocusMode(state.status === "running" && state.mode === "focus");

  if (state.message && Notification.isSupported()) {
    new Notification({
      title: "桌宠番茄钟",
      body: state.message,
    }).show();
  }
});

function createPetWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width, height } = primaryDisplay.workAreaSize;
  const windowWidth = 420;
  const windowHeight = 560;

  petWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    x: Math.max(0, width - windowWidth - 24),
    y: Math.max(0, height - windowHeight - 24),
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    movable: true,
    hasShadow: false,
    skipTaskbar: true,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  petWindow.setAlwaysOnTop(true, "screen-saver");
  petWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  petWindow.setIgnoreMouseEvents(true, { forward: true });
  petWindow.setBackgroundColor("#00000000");

  if (app.isPackaged) {
    petWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  } else {
    petWindow.loadURL("http://127.0.0.1:5173");
    if (process.env.PET_OPEN_DEVTOOLS === "1") {
      petWindow.webContents.openDevTools({ mode: "detach" });
    }
  }
}

function createSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return settingsWindow;
  }

  settingsWindow = new BrowserWindow({
    width: 860,
    height: 720,
    minWidth: 760,
    minHeight: 620,
    title: "桌宠设置",
    backgroundColor: "#f6f8fb",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });

  if (app.isPackaged) {
    settingsWindow.loadFile(path.join(__dirname, "../dist/settings.html"));
  } else {
    settingsWindow.loadURL("http://127.0.0.1:5173/settings.html");
  }

  return settingsWindow;
}

function createChatWindow() {
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.show();
    chatWindow.focus();
    return chatWindow;
  }

  const bounds = petWindow && !petWindow.isDestroyed() ? petWindow.getBounds() : null;
  const primaryDisplay = screen.getPrimaryDisplay();
  const workArea = primaryDisplay.workArea;
  const windowWidth = 360;
  const windowHeight = 460;
  const rawX = bounds
    ? Math.max(workArea.x + 12, bounds.x - windowWidth - 12)
    : Math.max(workArea.x + 12, workArea.x + workArea.width - windowWidth - 460);
  const rawY = bounds ? Math.max(workArea.y + 12, bounds.y) : workArea.y + 80;
  const x = Math.min(rawX, workArea.x + workArea.width - windowWidth - 12);
  const y = Math.min(rawY, workArea.y + workArea.height - windowHeight - 12);

  chatWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    minWidth: 320,
    minHeight: 360,
    x,
    y,
    title: "桌宠对话",
    backgroundColor: "#f4f7fb",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  chatWindow.on("closed", () => {
    chatWindow = null;
  });

  if (app.isPackaged) {
    chatWindow.loadFile(path.join(__dirname, "../dist/chat.html"));
  } else {
    chatWindow.loadURL("http://127.0.0.1:5173/chat.html");
  }

  return chatWindow;
}

app.whenReady().then(async () => {
  await initializePersistence();
  refreshLive2DModels();
  applyLaunchAtLogin(getSafeSettings().general.launchAtLogin);
  createPetWindow();
  createTray();
  appMonitor.start();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createPetWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  appMonitor.stop();

  if (lastSystemDndTarget) {
    void systemDnd.disable();
  }
});

function syncSystemDndWithPomodoro(state) {
  const shouldEnable =
    pomodoroSystemDndRequested && state.status === "running" && state.mode === "focus";

  if (shouldEnable === lastSystemDndTarget) return;

  lastSystemDndTarget = shouldEnable;
  void systemDnd.setEnabled(shouldEnable);
}

async function initializePersistence() {
  try {
    persistence = await createPersistence();

    const settings = persistence.getSettings();
    appMonitor.setEnabled(settings.appMonitor.enabled);
    appMonitor.setFocusThresholdRatio(settings.appMonitor.focusThresholdRatio);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("Persistence is unavailable:", message);
  }
}

function getSafeSettings() {
  return persistence?.getSettings() ?? DEFAULT_SETTINGS;
}

function getRendererSettings() {
  const settings = getSafeSettings();

  return {
    ...settings,
    general: {
      ...settings.general,
      launchAtLoginSupported: isLaunchAtLoginSupported(),
      launchAtLoginEffective: getLaunchAtLoginState(),
    },
    ai: {
      ...settings.ai,
      apiKey: "",
      hasApiKey: Boolean(settings.ai.apiKey),
    },
  };
}

function getSafeTodayStats() {
  return (
    persistence?.getTodayStats() ?? {
      ...DEFAULT_STATS,
      date: getTodayKey(),
      apps: {},
    }
  );
}

function refreshLive2DModels() {
  const modelsRoot = app.isPackaged
    ? path.join(__dirname, "../dist/models")
    : path.join(__dirname, "../public/models");

  live2dModels = listLive2DModels(modelsRoot);
  return live2dModels;
}

function updateSettings(patch) {
  const settings = persistence?.updateSettings(patch) ?? getSafeSettings();

  appMonitor.setEnabled(settings.appMonitor.enabled);
  appMonitor.setFocusThresholdRatio(settings.appMonitor.focusThresholdRatio);
  applyLaunchAtLogin(settings.general.launchAtLogin);
  broadcast("settings:update", getRendererSettings());
  rebuildTrayMenu();

  return getRendererSettings();
}

function switchLive2DModel(modelId) {
  const model = live2dModels.find((item) => item.id === modelId);

  if (!model) {
    return {
      ok: false,
      error: "没有找到这个 Live2D 模型。",
    };
  }

  const settings = updateSettings({
    live2d: {
      selectedModelId: model.id,
    },
  });

  return {
    ok: true,
    model,
    settings,
  };
}

function applyLaunchAtLogin(openAtLogin) {
  if (!isLaunchAtLoginSupported()) {
    return {
      ok: false,
      supported: false,
      reason: "当前环境暂不支持设置开机自启动。",
    };
  }

  try {
    const options = {
      openAtLogin: Boolean(openAtLogin),
    };

    app.setLoginItemSettings(options);

    return {
      ok: true,
      supported: true,
      enabled: getLaunchAtLoginState(),
    };
  } catch (error) {
    console.warn("Failed to update launch-at-login:", error);

    return {
      ok: false,
      supported: true,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

function getLaunchAtLoginState() {
  if (!isLaunchAtLoginSupported()) {
    return getSafeSettings().general.launchAtLogin;
  }

  try {
    return app.getLoginItemSettings().openAtLogin;
  } catch {
    return getSafeSettings().general.launchAtLogin;
  }
}

function isLaunchAtLoginSupported() {
  return process.platform === "win32" || app.isPackaged;
}

function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function createTray() {
  if (tray) return;

  tray = new Tray(createTrayIcon());
  tray.setToolTip("Live2D 桌宠");
  tray.on("click", () => {
    togglePetWindow();
  });
  rebuildTrayMenu();
}

function createTrayIcon() {
  const svg = encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">
      <path fill="#111827" d="M9 2.2c3.8 0 6.7 2.8 6.7 6.4 0 3.9-2.9 6.9-6.7 6.9s-6.7-3-6.7-6.9C2.3 5 5.2 2.2 9 2.2Z"/>
      <path fill="#fff" d="M6.2 7.3c.8 0 1.4.7 1.4 1.6s-.6 1.6-1.4 1.6-1.4-.7-1.4-1.6.6-1.6 1.4-1.6Zm5.6 0c.8 0 1.4.7 1.4 1.6s-.6 1.6-1.4 1.6-1.4-.7-1.4-1.6.6-1.6 1.4-1.6Z"/>
      <path fill="#fff" d="M6 12.3c1.6 1 4.4 1 6 0-.8 1.1-1.8 1.6-3 1.6s-2.2-.5-3-1.6Z"/>
    </svg>
  `);
  const image = nativeImage.createFromDataURL(`data:image/svg+xml;charset=utf-8,${svg}`);

  image.setTemplateImage(true);

  return image;
}

function rebuildTrayMenu() {
  if (!tray) return;

  const settings = getSafeSettings();
  const modelItems = live2dModels.map((model) => ({
    label: model.label,
    type: "radio",
    checked: settings.live2d.selectedModelId === model.id,
    click: () => {
      switchLive2DModel(model.id);
    },
  }));

  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: petWindow?.isVisible() ? "隐藏桌宠" : "显示桌宠",
        click: togglePetWindow,
      },
      {
        label: "对话",
        click: openAiChat,
      },
      {
        label: "设置",
        click: createSettingsWindow,
      },
      { type: "separator" },
      {
        label: "Live2D 模型",
        submenu: modelItems.length > 0 ? modelItems : [{ label: "未找到模型", enabled: false }],
      },
      {
        label: isLaunchAtLoginSupported() ? "开机自启动" : "开机自启动（打包后生效）",
        type: "checkbox",
        checked: settings.general.launchAtLogin,
        enabled: isLaunchAtLoginSupported(),
        click: (menuItem) => {
          updateSettings({
            general: {
              launchAtLogin: menuItem.checked,
            },
          });
        },
      },
      { type: "separator" },
      {
        label: "退出",
        click: () => app.quit(),
      },
    ]),
  );
}

function togglePetWindow() {
  if (!petWindow || petWindow.isDestroyed()) {
    createPetWindow();
    return;
  }

  if (petWindow.isVisible()) {
    petWindow.hide();
    rebuildTrayMenu();
    return;
  }

  petWindow.show();
  petWindow.focus();
  rebuildTrayMenu();
}

function openAiChat() {
  createChatWindow();
  rebuildTrayMenu();
}

ipcMain.on("pet:set-ignore-mouse", (_event, ignore) => {
  if (!petWindow || petWindow.isDestroyed()) return;
  petWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
});

ipcMain.on("pet:move-by", (_event, delta) => {
  if (!petWindow || petWindow.isDestroyed()) return;

  const dx = Number(delta?.dx ?? 0);
  const dy = Number(delta?.dy ?? 0);
  const [x, y] = petWindow.getPosition();

  petWindow.setPosition(Math.round(x + dx), Math.round(y + dy), false);
});

ipcMain.on("pet:quit", () => {
  app.quit();
});

ipcMain.handle("pomodoro:start", (_event, options = {}) => {
  pomodoroSystemDndRequested = options.systemDnd !== false;

  if (persistence) {
    const focusMinutes = Math.round(Number(options.focusSeconds || 0) / 60);

    persistence.updateSettings({
      pomodoro: {
        ...(focusMinutes > 0 ? { focusMinutes } : {}),
        systemDnd: pomodoroSystemDndRequested,
      },
    });
  }

  return pomodoro.start(options);
});

ipcMain.handle("pomodoro:stop", () => {
  pomodoroSystemDndRequested = false;
  return pomodoro.stop();
});

ipcMain.handle("pomodoro:get-state", () => {
  return pomodoro.getState();
});

ipcMain.handle("system-dnd:enable", () => {
  return systemDnd.enable();
});

ipcMain.handle("system-dnd:disable", () => {
  return systemDnd.disable();
});

ipcMain.handle("system-dnd:get-state", () => {
  return systemDnd.getState();
});

ipcMain.handle("app-monitor:get-stats", () => {
  return getSafeTodayStats();
});

ipcMain.handle("app-monitor:get-settings", () => {
  return getRendererSettings();
});

ipcMain.handle("app-monitor:update-settings", (_event, patch) => {
  return updateSettings(patch);
});

ipcMain.handle("settings:get", () => {
  return getRendererSettings();
});

ipcMain.handle("settings:update", (_event, patch) => {
  return updateSettings(patch);
});

ipcMain.handle("settings:open", () => {
  createSettingsWindow();
  return true;
});

ipcMain.handle("window:close", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);

  if (win && !win.isDestroyed()) {
    win.close();
  }

  return true;
});

ipcMain.handle("models:list", () => {
  return live2dModels;
});

ipcMain.handle("models:refresh", () => {
  refreshLive2DModels();
  rebuildTrayMenu();
  return live2dModels;
});

ipcMain.handle("models:switch", (_event, modelId) => {
  return switchLive2DModel(modelId);
});

ipcMain.handle("app:get-launch-at-login", () => {
  return getLaunchAtLoginState();
});

ipcMain.handle("app:set-launch-at-login", (_event, enabled) => {
  const settings = updateSettings({
    general: {
      launchAtLogin: Boolean(enabled),
    },
  });

  return {
    settings,
    loginItem: {
      supported: isLaunchAtLoginSupported(),
      enabled: getLaunchAtLoginState(),
    },
  };
});

ipcMain.handle("ai:chat", (_event, messages) => {
  return requestAiChat(getSafeSettings(), messages);
});

ipcMain.handle("ai:open-chat", () => {
  openAiChat();
  return true;
});

function getNeteaseCookie() {
  return getSafeSettings().netease?.cookie ?? "";
}

ipcMain.handle("netease:search", (_event, keywords, type, limit, offset) => {
  return search(keywords, type, limit, offset, getNeteaseCookie());
});

ipcMain.handle("netease:song-url", (_event, songId, br) => {
  return songUrl(songId, br, getNeteaseCookie());
});

ipcMain.handle("netease:lyric", (_event, songId) => {
  return lyric(songId, getNeteaseCookie());
});

ipcMain.handle("netease:playlist", (_event, playlistId) => {
  return playlist(playlistId, getNeteaseCookie());
});

ipcMain.handle("netease:song-detail", (_event, songId) => {
  return songDetail(songId, getNeteaseCookie());
});

ipcMain.handle("netease:login-qr-key", () => {
  return loginQrKey();
});

ipcMain.handle("netease:login-qr-check", (_event, unikey) => {
  return loginQrCheck(unikey).then(async (result) => {
    if (result.ok && result.status === "confirmed" && result.cookie) {
      const status = await loginStatus(result.cookie);
      updateSettings({
        netease: {
          cookie: result.cookie,
          profile: status.profile || null,
        },
      });
    }
    return result;
  });
});

ipcMain.handle("netease:login-cellphone", (_event, phone, password) => {
  return loginCellphone(phone, password).then((result) => {
    if (result.ok && result.cookie) {
      updateSettings({
        netease: {
          cookie: result.cookie,
          profile: result.profile,
        },
      });
    }
    return result;
  });
});

ipcMain.handle("netease:login-status", () => {
  return loginStatus(getNeteaseCookie());
});

ipcMain.handle("netease:logout", () => {
  return logout(getNeteaseCookie()).then((result) => {
    updateSettings({
      netease: { cookie: "", profile: null },
    });
    return result;
  });
});

ipcMain.handle("pet:set-scale", (_event, scale) => {
  const s = Math.min(1.5, Math.max(0.5, Number(scale) || 1));
  updateSettings({ general: { petScale: s } });
  resizePetWindow(s);
  return { ok: true, scale: s };
});

function resizePetWindow(scale) {
  if (!petWindow || petWindow.isDestroyed()) return;
  const baseW = 420;
  const baseH = 560;
  petWindow.setSize(Math.round(baseW * scale), Math.round(baseH * scale));
}
