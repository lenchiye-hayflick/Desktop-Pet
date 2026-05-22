const { execFile } = require("node:child_process");

const SHORTCUTS_BIN = "/usr/bin/shortcuts";
const DEFAULT_ENABLE_SHORTCUT = "桌宠开启勿扰";
const DEFAULT_DISABLE_SHORTCUT = "桌宠关闭勿扰";

class SystemDndController {
  constructor(emit) {
    this.emit = emit;
    this.state = {
      supported: process.platform === "darwin",
      enabled: false,
      pending: false,
      targetEnabled: false,
      ok: true,
      message: "",
      shortcutName: "",
    };
  }

  getState() {
    return { ...this.state };
  }

  async enable() {
    return this.setEnabled(true);
  }

  async disable() {
    return this.setEnabled(false);
  }

  async setEnabled(enabled) {
    if (!this.state.supported) {
      return this.update({
        enabled: false,
        pending: false,
        targetEnabled: enabled,
        ok: false,
        message: "当前系统暂不支持自动切换勿扰模式。",
        shortcutName: "",
      });
    }

    const shortcutName = enabled ? getEnableShortcutName() : getDisableShortcutName();

    if (this.state.enabled === enabled && !this.state.pending) {
      return this.update({
        targetEnabled: enabled,
        ok: true,
        message: enabled ? "系统勿扰已开启。" : "系统勿扰已关闭。",
        shortcutName,
      });
    }

    this.update({
      pending: true,
      targetEnabled: enabled,
      ok: true,
      message: enabled ? "正在开启系统勿扰..." : "正在关闭系统勿扰...",
      shortcutName,
    });

    try {
      await runShortcut(shortcutName);

      return this.update({
        enabled,
        pending: false,
        targetEnabled: enabled,
        ok: true,
        message: enabled ? "系统勿扰已开启。" : "系统勿扰已关闭。",
        shortcutName,
      });
    } catch (error) {
      return this.update({
        pending: false,
        targetEnabled: enabled,
        ok: false,
        message:
          `无法运行快捷指令“${shortcutName}”。请在“快捷指令”App 中创建它，` +
          "并允许终端/Electron 运行快捷指令。",
        shortcutName,
      });
    }
  }

  update(patch) {
    this.state = {
      ...this.state,
      ...patch,
    };

    this.emit(this.getState());
    return this.getState();
  }
}

function getEnableShortcutName() {
  return process.env.DESKTOP_PET_DND_ON_SHORTCUT || DEFAULT_ENABLE_SHORTCUT;
}

function getDisableShortcutName() {
  return process.env.DESKTOP_PET_DND_OFF_SHORTCUT || DEFAULT_DISABLE_SHORTCUT;
}

function runShortcut(name) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      SHORTCUTS_BIN,
      ["run", name],
      {
        timeout: 15000,
      },
      (error, stdout, stderr) => {
        if (error) {
          error.stdout = stdout;
          error.stderr = stderr;
          reject(error);
          return;
        }

        resolve({ stdout, stderr });
      },
    );

    child.on("error", reject);
  });
}

module.exports = {
  SystemDndController,
};
