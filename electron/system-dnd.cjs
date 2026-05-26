const { execFile } = require("node:child_process");

const REG_BIN = "reg";

class SystemDndController {
  constructor(emit) {
    this.emit = emit;
    this.state = {
      supported: process.platform === "win32",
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

    if (this.state.enabled === enabled && !this.state.pending) {
      return this.update({
        targetEnabled: enabled,
        ok: true,
        message: enabled ? "系统通知已静音。" : "系统通知已恢复。",
        shortcutName: "Windows 通知设置",
      });
    }

    this.update({
      pending: true,
      targetEnabled: enabled,
      ok: true,
      message: enabled ? "正在静音系统通知..." : "正在恢复系统通知...",
      shortcutName: "Windows 通知设置",
    });

    try {
      await setNotificationsEnabled(!enabled);

      return this.update({
        enabled,
        pending: false,
        targetEnabled: enabled,
        ok: true,
        message: enabled ? "系统通知已静音。" : "系统通知已恢复。",
        shortcutName: "Windows 通知设置",
      });
    } catch (error) {
      return this.update({
        pending: false,
        targetEnabled: enabled,
        ok: false,
        message:
          "无法切换通知状态。请确认注册表项可写，或以管理员身份运行桌宠。",
        shortcutName: "Windows 通知设置",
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

function setNotificationsEnabled(enabled) {
  return new Promise((resolve, reject) => {
    const value = enabled ? "1" : "0";

    const psScript = [
      `$path="HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings"`,
      `if(-not(Test-Path $path)){New-Item -Path $path -Force | Out-Null}`,
      `Set-ItemProperty -Path $path -Name NOC_GLOBAL_SETTING_TOASTS_ENABLED -Value ${value} -Type DWord -Force`,
    ].join(";");

    const ps = execFile(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", psScript],
      { timeout: 15000 },
      (psError, psStdout, psStderr) => {
        if (!psError) {
          resolve({ method: "powershell" });
          return;
        }

        // PowerShell failed, fall back to reg add
        const reg = execFile(
          REG_BIN,
          [
            "add",
            "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings",
            "/v", "NOC_GLOBAL_SETTING_TOASTS_ENABLED",
            "/t", "REG_DWORD",
            "/d", value,
            "/f",
          ],
          { timeout: 10000 },
          (regError, regStdout, regStderr) => {
            if (regError) {
              regError.stdout = regStdout;
              regError.stderr = regStderr;
              reject(regError);
              return;
            }
            resolve({ method: "reg" });
          },
        );

        reg.on("error", reject);
      },
    );

    ps.on("error", () => {
      // execFile error on PowerShell itself, try reg fallback
      const reg = execFile(
        REG_BIN,
        [
          "add",
          "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings",
          "/v", "NOC_GLOBAL_SETTING_TOASTS_ENABLED",
          "/t", "REG_DWORD",
          "/d", value,
          "/f",
        ],
        { timeout: 10000 },
        (regError, regStdout, regStderr) => {
          if (regError) {
            regError.stdout = regStdout;
            regError.stderr = regStderr;
            reject(regError);
            return;
          }
          resolve({ method: "reg" });
        },
      );

      reg.on("error", reject);
    });
  });
}

module.exports = {
  SystemDndController,
};
