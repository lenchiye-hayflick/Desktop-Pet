const { DEFAULT_APP_ALIASES } = require("./agent-tools.cjs");

const DEFAULT_SETTINGS = {
  general: {
    launchAtLogin: false,
    petScale: 1,
  },
  agent: {
    appAliases: DEFAULT_APP_ALIASES,
  },
  live2d: {
    selectedModelId: "hiyori",
  },
  pomodoro: {
    focusMinutes: 25,
    breakMinutes: 5,
    longBreakMinutes: 15,
    roundsBeforeLongBreak: 4,
    systemDnd: true,
  },
  appMonitor: {
    enabled: true,
    focusThresholdRatio: 0.4,
  },
  netease: {
    cookie: "",
    profile: null,
  },
  ai: {
    enabled: false,
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4o-mini",
    temperature: 0.7,
    systemPrompt:
      "你是用户桌面上的 Live2D 桌宠。回答要简短、温柔、带一点陪伴感，并帮助用户回到当前任务。",
  },
};

const DEFAULT_STATS = {
  date: getTodayKey(),
  totalSeconds: 0,
  apps: {},
  updatedAt: null,
};

async function createPersistence() {
  const { default: Store } = await import("electron-store");
  const store = new Store({
    name: "desktop-pet",
    defaults: {
      settings: DEFAULT_SETTINGS,
      stats: DEFAULT_STATS,
    },
  });

  return new DesktopPetPersistence(store);
}

class DesktopPetPersistence {
  constructor(store) {
    this.store = store;
    this.store.set("settings", normalizeSettings(this.store.get("settings")));
    this.ensureTodayStats();
  }

  getSettings() {
    return normalizeSettings(this.store.get("settings"));
  }

  updateSettings(patch) {
    const settings = normalizeSettings(deepMerge(this.getSettings(), patch ?? {}));
    this.store.set("settings", settings);

    return settings;
  }

  getTodayStats() {
    return this.ensureTodayStats();
  }

  recordAppUsage(usage) {
    const stats = this.ensureTodayStats();
    const now = Date.now();
    const seconds = Math.max(0, Math.floor(Number(usage.seconds) || 0));

    if (seconds <= 0) return stats;

    const existing = stats.apps[usage.id] ?? {
      id: usage.id,
      label: usage.label,
      category: usage.category,
      seconds: 0,
      processName: "",
      title: "",
      lastUsedAt: null,
    };

    stats.apps[usage.id] = {
      ...existing,
      label: usage.label,
      category: usage.category,
      seconds: existing.seconds + seconds,
      processName: usage.processName,
      title: usage.title,
      lastUsedAt: now,
    };
    stats.totalSeconds += seconds;
    stats.updatedAt = now;

    this.store.set("stats", stats);

    return stats;
  }

  ensureTodayStats() {
    const today = getTodayKey();
    const stats = this.store.get("stats") ?? DEFAULT_STATS;

    if (stats.date === today && stats.apps && typeof stats.apps === "object") {
      return stats;
    }

    const freshStats = {
      date: today,
      totalSeconds: 0,
      apps: {},
      updatedAt: null,
    };

    this.store.set("stats", freshStats);

    return freshStats;
  }
}

function normalizeSettings(settings) {
  const merged = deepMerge(DEFAULT_SETTINGS, settings ?? {});

  return {
    general: {
      launchAtLogin: Boolean(merged.general.launchAtLogin),
      petScale: clampNumber(merged.general.petScale, 0.5, 1.5, 1),
    },
    agent: {
      appAliases: sanitizeAppAliases(merged.agent.appAliases),
    },
    live2d: {
      selectedModelId: sanitizeId(merged.live2d.selectedModelId, "hiyori"),
    },
    pomodoro: {
      focusMinutes: clampInteger(merged.pomodoro.focusMinutes, 1, 180, 25),
      breakMinutes: clampInteger(merged.pomodoro.breakMinutes, 1, 60, 5),
      longBreakMinutes: clampInteger(merged.pomodoro.longBreakMinutes, 1, 120, 15),
      roundsBeforeLongBreak: clampInteger(
        merged.pomodoro.roundsBeforeLongBreak,
        1,
        12,
        4,
      ),
      systemDnd: Boolean(merged.pomodoro.systemDnd),
    },
    appMonitor: {
      enabled: merged.appMonitor.enabled !== false,
      focusThresholdRatio: clampNumber(
        merged.appMonitor.focusThresholdRatio,
        0.1,
        1,
        0.4,
      ),
    },
    netease: {
      cookie: sanitizeString(merged.netease.cookie, "", 10000),
      profile: sanitizeNeteaseProfile(merged.netease.profile),
    },
    ai: {
      enabled: Boolean(merged.ai.enabled),
      baseUrl: sanitizeString(merged.ai.baseUrl, "https://api.openai.com/v1", 300),
      apiKey: sanitizeString(merged.ai.apiKey, "", 2000),
      model: sanitizeString(merged.ai.model, "gpt-4o-mini", 120),
      temperature: clampNumber(merged.ai.temperature, 0, 2, 0.7),
      systemPrompt: sanitizeString(
        merged.ai.systemPrompt,
        DEFAULT_SETTINGS.ai.systemPrompt,
        2000,
      ),
    },
  };
}

function deepMerge(base, patch) {
  const result = { ...base };

  for (const [key, value] of Object.entries(patch ?? {})) {
    if (value === undefined) continue;

    if (isPlainObject(value) && isPlainObject(base[key])) {
      result[key] = deepMerge(base[key], value);
      continue;
    }

    result[key] = value;
  }

  return result;
}

function isPlainObject(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function clampInteger(value, min, max, fallback) {
  const number = Number(value);

  if (!Number.isFinite(number)) return fallback;

  return Math.min(max, Math.max(min, Math.round(number)));
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);

  if (!Number.isFinite(number)) return fallback;

  return Math.min(max, Math.max(min, number));
}

function sanitizeString(value, fallback, maxLength) {
  if (typeof value !== "string") return fallback;

  const trimmed = value.trim();
  if (!trimmed) return fallback;

  return trimmed.slice(0, maxLength);
}

function sanitizeId(value, fallback) {
  if (typeof value !== "string") return fallback;

  const normalized = value.trim().toLowerCase();

  if (!/^[a-z0-9_-]+$/.test(normalized)) return fallback;

  return normalized;
}

function sanitizeAppAliases(aliases) {
  if (!Array.isArray(aliases)) return DEFAULT_APP_ALIASES;

  const normalized = [];
  const seen = new Set();

  for (const entry of aliases) {
    const alias = sanitizeString(entry?.alias, "", 80);
    const appName = sanitizeString(entry?.appName, "", 120);
    const key = alias.toLowerCase();

    if (!alias || !appName || seen.has(key)) continue;

    seen.add(key);
    normalized.push({ alias, appName });
  }

  return normalized.slice(0, 80);
}

function sanitizeNeteaseProfile(profile) {
  if (!isPlainObject(profile)) return null;

  const nickname = sanitizeString(profile.nickname, "", 120);
  const avatarUrl = sanitizeString(profile.avatarUrl, "", 500);

  if (!nickname && !avatarUrl) return null;

  return {
    nickname,
    avatarUrl,
  };
}

function getTodayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

module.exports = {
  DEFAULT_SETTINGS,
  DEFAULT_STATS,
  DesktopPetPersistence,
  createPersistence,
  getTodayKey,
  normalizeSettings,
};
