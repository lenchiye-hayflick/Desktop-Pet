const { execFile } = require("node:child_process");

const POLL_INTERVAL_MS = Number(process.env.DESKTOP_PET_MONITOR_INTERVAL_MS || 5000);

const WIN_ACTIVE_WINDOW_SCRIPT = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class WinAPI {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
}
"@
$hwnd = [WinAPI]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder(256)
[WinAPI]::GetWindowText($hwnd, $sb, 256)
$pid = 0
[WinAPI]::GetWindowThreadProcessId($hwnd, [ref]$pid)
$process = Get-Process -Id $pid -ErrorAction SilentlyContinue
Write-Output "$($sb.ToString())|$($process.ProcessName)"
`;

const DEFAULT_RULES = [
  {
    id: "wechat",
    label: "微信",
    category: "聊天",
    process: /WeChat|微信/i,
    thresholdSeconds: 15 * 60,
  },
  {
    id: "qq",
    label: "QQ",
    category: "聊天",
    process: /QQ|TIM/i,
    thresholdSeconds: 15 * 60,
  },
  {
    id: "douyin",
    label: "抖音",
    category: "短视频",
    process: /Douyin|抖音|TikTok/i,
    title: /抖音|TikTok/i,
    thresholdSeconds: 10 * 60,
  },
  {
    id: "bilibili",
    label: "B站",
    category: "视频",
    title: /哔哩哔哩|bilibili|B站/i,
    thresholdSeconds: 30 * 60,
  },
  {
    id: "zhihu",
    label: "知乎",
    category: "信息流",
    title: /知乎|zhihu/i,
    thresholdSeconds: 30 * 60,
  },
  {
    id: "youtube",
    label: "YouTube",
    category: "视频",
    title: /YouTube/i,
    thresholdSeconds: 20 * 60,
  },
  {
    id: "weibo",
    label: "微博",
    category: "信息流",
    title: /微博|weibo/i,
    thresholdSeconds: 20 * 60,
  },
];

class AppUsageTracker {
  constructor(rules = DEFAULT_RULES, options = {}) {
    this.rules = rules;
    this.focusThresholdRatio = options.focusThresholdRatio ?? 0.4;
    this.entries = new Map();
  }

  setFocusThresholdRatio(ratio) {
    const value = Number(ratio);

    if (Number.isFinite(value) && value > 0 && value <= 1) {
      this.focusThresholdRatio = value;
    }
  }

  record(activeWindow, deltaSeconds, context = {}) {
    if (!activeWindow) return null;

    const rule = this.findRule(activeWindow);
    if (!rule) return null;

    const entry = this.getEntry(rule.id);
    entry.seconds += deltaSeconds;

    const threshold = Math.max(
      30,
      Math.floor(
        rule.thresholdSeconds * (context.focusMode ? this.focusThresholdRatio : 1),
      ),
    );

    const level = getReminderLevel(entry.seconds, threshold);

    if (level === 0) return null;

    const shouldRepeatStrong =
      level === 3 && entry.seconds - entry.lastReminderAt >= Math.max(threshold, 5 * 60);

    if (level <= entry.lastLevel && !shouldRepeatStrong) {
      return null;
    }

    entry.lastLevel = Math.max(entry.lastLevel, level);
    entry.lastReminderAt = entry.seconds;

    return {
      id: rule.id,
      label: rule.label,
      category: rule.category,
      level,
      levelName: getLevelName(level),
      seconds: entry.seconds,
      thresholdSeconds: threshold,
      processName: activeWindow.processName,
      title: activeWindow.title,
      focusMode: Boolean(context.focusMode),
      triggeredAt: Date.now(),
    };
  }

  findRule(activeWindow) {
    return this.rules.find((rule) => {
      const processMatched = rule.process?.test(activeWindow.processName ?? "");
      const titleMatched = rule.title?.test(activeWindow.title ?? "");

      return Boolean(processMatched || titleMatched);
    });
  }

  getEntry(id) {
    const existing = this.entries.get(id);
    if (existing) return existing;

    const entry = {
      seconds: 0,
      lastLevel: 0,
      lastReminderAt: 0,
    };

    this.entries.set(id, entry);
    return entry;
  }
}

class AppMonitor {
  constructor(options = {}) {
    this.tracker = options.tracker ?? new AppUsageTracker(options.rules);
    this.pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS;
    this.emitReminder = options.emitReminder ?? (() => {});
    this.emitStatus = options.emitStatus ?? (() => {});
    this.emitUsage = options.emitUsage ?? (() => {});
    this.enabled = options.enabled ?? true;
    this.focusMode = false;
    this.timer = null;
    this.lastPollAt = 0;
    this.lastErrorMessage = "";
  }

  start() {
    if (this.timer) return;

    this.lastPollAt = Date.now();
    this.timer = setInterval(() => {
      void this.poll();
    }, this.pollIntervalMs);
  }

  stop() {
    if (!this.timer) return;

    clearInterval(this.timer);
    this.timer = null;
  }

  setFocusMode(focusMode) {
    this.focusMode = Boolean(focusMode);
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  setFocusThresholdRatio(ratio) {
    this.tracker.setFocusThresholdRatio(ratio);
  }

  async poll() {
    if (!this.enabled) return;

    const now = Date.now();
    const deltaSeconds = Math.max(1, Math.round((now - this.lastPollAt) / 1000));
    this.lastPollAt = now;

    try {
      const activeWindow = await getActiveWindow();
      const rule = activeWindow ? this.tracker.findRule(activeWindow) : null;

      if (rule) {
        this.emitUsage({
          id: rule.id,
          label: rule.label,
          category: rule.category,
          seconds: deltaSeconds,
          processName: activeWindow.processName,
          title: activeWindow.title,
          focusMode: this.focusMode,
          recordedAt: now,
        });
      }

      const reminder = this.tracker.record(activeWindow, deltaSeconds, {
        focusMode: this.focusMode,
      });

      if (reminder) {
        this.emitReminder(reminder);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (message !== this.lastErrorMessage) {
        this.lastErrorMessage = message;
        this.emitStatus({
          ok: false,
          message,
          platform: process.platform,
        });
      }
    }
  }
}

async function getActiveWindow() {
  if (process.platform === "win32") {
    return getActiveWindowWindows();
  }

  return null;
}

function getActiveWindowWindows() {
  return new Promise((resolve, reject) => {
    execFile(
      "powershell",
      ["-NoProfile", "-Command", WIN_ACTIVE_WINDOW_SCRIPT],
      {
        timeout: 5000,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          error.message = stderr?.trim() || error.message;
          reject(error);
          return;
        }

        const raw = stdout.trimEnd();
        const pipeIndex = raw.lastIndexOf("|");

        if (pipeIndex === -1) {
          resolve({
            processName: raw,
            title: "",
          });
          return;
        }

        const title = raw.slice(0, pipeIndex);
        const processName = raw.slice(pipeIndex + 1);

        resolve({
          processName,
          title,
        });
      },
    );
  });
}

function getReminderLevel(seconds, thresholdSeconds) {
  if (seconds >= thresholdSeconds * 3) return 3;
  if (seconds >= thresholdSeconds * 2) return 2;
  if (seconds >= thresholdSeconds) return 1;

  return 0;
}

function getLevelName(level) {
  switch (level) {
    case 1:
      return "gentle";
    case 2:
      return "serious";
    case 3:
      return "strong";
    default:
      return "none";
  }
}

module.exports = {
  AppMonitor,
  AppUsageTracker,
  DEFAULT_RULES,
  getActiveWindow,
  getReminderLevel,
};
