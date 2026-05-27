const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopPet", {
  setIgnoreMouse(ignore) {
    ipcRenderer.send("pet:set-ignore-mouse", Boolean(ignore));
  },

  moveBy(dx, dy) {
    ipcRenderer.send("pet:move-by", { dx, dy });
  },

  quit() {
    ipcRenderer.send("pet:quit");
  },

  app: {
    openSettings() {
      return ipcRenderer.invoke("settings:open");
    },

    closeWindow() {
      return ipcRenderer.invoke("window:close");
    },

    getLaunchAtLogin() {
      return ipcRenderer.invoke("app:get-launch-at-login");
    },

    setLaunchAtLogin(enabled) {
      return ipcRenderer.invoke("app:set-launch-at-login", Boolean(enabled));
    },
  },

  settings: {
    get() {
      return ipcRenderer.invoke("settings:get");
    },

    update(patch) {
      return ipcRenderer.invoke("settings:update", patch);
    },

    onUpdate(callback) {
      const listener = (_event, settings) => {
        callback(settings);
      };

      ipcRenderer.on("settings:update", listener);

      return () => {
        ipcRenderer.removeListener("settings:update", listener);
      };
    },
  },

  models: {
    list() {
      return ipcRenderer.invoke("models:list");
    },

    refresh() {
      return ipcRenderer.invoke("models:refresh");
    },

    switch(modelId) {
      return ipcRenderer.invoke("models:switch", modelId);
    },
  },

  ai: {
    chat(messages) {
      return ipcRenderer.invoke("ai:chat", messages);
    },

    openChat() {
      return ipcRenderer.invoke("ai:open-chat");
    },

    onOpenChat(callback) {
      const listener = () => {
        callback();
      };

      ipcRenderer.on("ai-chat:open", listener);

      return () => {
        ipcRenderer.removeListener("ai-chat:open", listener);
      };
    },
  },

  agent: {
    chat(messages) {
      return ipcRenderer.invoke("agent:chat", messages);
    },

    applyFileEdit(proposalId) {
      return ipcRenderer.invoke("agent:apply-file-edit", proposalId);
    },
  },

  pet: {
    onSay(callback) {
      const listener = (_event, payload) => {
        const text =
          typeof payload === "string"
            ? payload
            : typeof payload?.text === "string"
              ? payload.text
              : "";

        if (text) {
          callback(text);
        }
      };

      ipcRenderer.on("pet:say", listener);

      return () => {
        ipcRenderer.removeListener("pet:say", listener);
      };
    },
  },

  netease: {
    search(keywords, type = 1, limit = 20, offset = 0) {
      return ipcRenderer.invoke("netease:search", keywords, type, limit, offset);
    },

    songUrl(songId, br = 320000) {
      return ipcRenderer.invoke("netease:song-url", songId, br);
    },

    lyric(songId) {
      return ipcRenderer.invoke("netease:lyric", songId);
    },

    playlist(playlistId) {
      return ipcRenderer.invoke("netease:playlist", playlistId);
    },

    songDetail(songId) {
      return ipcRenderer.invoke("netease:song-detail", songId);
    },

    loginQrKey() {
      return ipcRenderer.invoke("netease:login-qr-key");
    },

    loginQrCheck(unikey) {
      return ipcRenderer.invoke("netease:login-qr-check", unikey);
    },

    loginCellphone(phone, password) {
      return ipcRenderer.invoke("netease:login-cellphone", phone, password);
    },

    loginStatus() {
      return ipcRenderer.invoke("netease:login-status");
    },

    logout() {
      return ipcRenderer.invoke("netease:logout");
    },
  },

  pomodoro: {
    start(options) {
      return ipcRenderer.invoke("pomodoro:start", options);
    },

    stop() {
      return ipcRenderer.invoke("pomodoro:stop");
    },

    getState() {
      return ipcRenderer.invoke("pomodoro:get-state");
    },

    onUpdate(callback) {
      const listener = (_event, state) => {
        callback(state);
      };

      ipcRenderer.on("pomodoro:update", listener);

      return () => {
        ipcRenderer.removeListener("pomodoro:update", listener);
      };
    },
  },

  systemDnd: {
    enable() {
      return ipcRenderer.invoke("system-dnd:enable");
    },

    disable() {
      return ipcRenderer.invoke("system-dnd:disable");
    },

    getState() {
      return ipcRenderer.invoke("system-dnd:get-state");
    },

    onUpdate(callback) {
      const listener = (_event, state) => {
        callback(state);
      };

      ipcRenderer.on("system-dnd:update", listener);

      return () => {
        ipcRenderer.removeListener("system-dnd:update", listener);
      };
    },
  },

  appMonitor: {
    getStats() {
      return ipcRenderer.invoke("app-monitor:get-stats");
    },

    getSettings() {
      return ipcRenderer.invoke("app-monitor:get-settings");
    },

    updateSettings(patch) {
      return ipcRenderer.invoke("app-monitor:update-settings", patch);
    },

    onReminder(callback) {
      const listener = (_event, reminder) => {
        callback(reminder);
      };

      ipcRenderer.on("app-monitor:reminder", listener);

      return () => {
        ipcRenderer.removeListener("app-monitor:reminder", listener);
      };
    },

    onStatus(callback) {
      const listener = (_event, status) => {
        callback(status);
      };

      ipcRenderer.on("app-monitor:status", listener);

      return () => {
        ipcRenderer.removeListener("app-monitor:status", listener);
      };
    },

    onStats(callback) {
      const listener = (_event, stats) => {
        callback(stats);
      };

      ipcRenderer.on("app-monitor:stats", listener);

      return () => {
        ipcRenderer.removeListener("app-monitor:stats", listener);
      };
    },
  },
});
