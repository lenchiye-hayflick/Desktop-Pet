import QRCode from "qrcode";
import "./settings.css";

type AgentAppAlias = {
  alias: string;
  appName: string;
};

type DesktopPetSettings = {
  general: {
    launchAtLogin: boolean;
    launchAtLoginSupported?: boolean;
    launchAtLoginEffective?: boolean;
    petScale?: number;
  };
  agent?: {
    appAliases: AgentAppAlias[];
  };
  live2d: {
    selectedModelId: string;
  };
  pomodoro: {
    focusMinutes: number;
    breakMinutes: number;
    longBreakMinutes: number;
    roundsBeforeLongBreak: number;
    systemDnd: boolean;
  };
  appMonitor: {
    enabled: boolean;
    focusThresholdRatio: number;
  };
  ai: {
    enabled: boolean;
    baseUrl: string;
    apiKey: string;
    hasApiKey?: boolean;
    model: string;
    temperature: number;
    systemPrompt: string;
  };
  netease?: {
    cookie: string;
    profile: { nickname: string; avatarUrl: string } | null;
  };
};

type Live2DModelOption = {
  id: string;
  label: string;
  path: string;
};

type AiChatResponse = {
  ok: boolean;
  content?: string;
  error?: string;
  model?: string;
};

const DEFAULT_AGENT_APP_ALIASES: AgentAppAlias[] = [
  { alias: "vscode", appName: "Visual Studio Code" },
  { alias: "vs code", appName: "Visual Studio Code" },
  { alias: "代码", appName: "Visual Studio Code" },
  { alias: "编辑器", appName: "Visual Studio Code" },
  { alias: "网易云", appName: "网易云音乐" },
  { alias: "网易云音乐", appName: "网易云音乐" },
  { alias: "qq音乐", appName: "QQ音乐" },
  { alias: "浏览器", appName: "Safari" },
  { alias: "safari", appName: "Safari" },
  { alias: "chrome", appName: "Google Chrome" },
  { alias: "谷歌浏览器", appName: "Google Chrome" },
  { alias: "微信", appName: "WeChat" },
  { alias: "wechat", appName: "WeChat" },
  { alias: "qq", appName: "QQ" },
  { alias: "终端", appName: "Terminal" },
  { alias: "terminal", appName: "Terminal" },
  { alias: "访达", appName: "Finder" },
  { alias: "finder", appName: "Finder" },
  { alias: "备忘录", appName: "Notes" },
  { alias: "日历", appName: "Calendar" },
  { alias: "提醒事项", appName: "Reminders" },
];

type SettingsDesktopPetApi = {
  settings?: {
    get(): Promise<DesktopPetSettings>;
    update(patch: Partial<DesktopPetSettings>): Promise<DesktopPetSettings>;
    onUpdate(callback: (settings: DesktopPetSettings) => void): () => void;
  };
  models?: {
    list(): Promise<Live2DModelOption[]>;
    refresh(): Promise<Live2DModelOption[]>;
  };
  ai?: {
    chat(messages: Array<{ role: "user"; content: string }>): Promise<AiChatResponse>;
    openChat(): Promise<boolean>;
  };
  netease?: {
    loginQrKey(): Promise<{ ok: boolean; unikey?: string; error?: string }>;
    loginQrCheck(unikey: string): Promise<{
      ok: boolean;
      status?: "expired" | "waiting" | "scanned" | "confirmed";
      cookie?: string;
      message?: string;
      error?: string;
    }>;
    loginCellphone(
      phone: string,
      password: string,
    ): Promise<{ ok: boolean; error?: string; profile?: { nickname: string; avatarUrl: string } | null }>;
    logout(): Promise<{ ok: boolean; error?: string }>;
  };
};

const api = (window as Window & { desktopPet?: SettingsDesktopPetApi }).desktopPet;

const form = getNode<HTMLFormElement>("#settings-form");
const status = getNode<HTMLElement>("#settings-status");
const launchAtLogin = getNode<HTMLInputElement>("#launch-at-login");
const launchAtLoginStatus = getNode<HTMLElement>("#launch-at-login-status");
const live2dModel = getNode<HTMLSelectElement>("#live2d-model");
const petScale = getNode<HTMLInputElement>("#pet-scale");
const petScaleLabel = getNode<HTMLElement>("#pet-scale-label");
const focusMinutes = getNode<HTMLInputElement>("#focus-minutes");
const breakMinutes = getNode<HTMLInputElement>("#break-minutes");
const longBreakMinutes = getNode<HTMLInputElement>("#long-break-minutes");
const systemDnd = getNode<HTMLInputElement>("#system-dnd");
const appMonitorEnabled = getNode<HTMLInputElement>("#app-monitor-enabled");
const focusThresholdRatio = getNode<HTMLInputElement>("#focus-threshold-ratio");
const aiEnabled = getNode<HTMLInputElement>("#ai-enabled");
const aiBaseUrl = getNode<HTMLInputElement>("#ai-base-url");
const aiModel = getNode<HTMLInputElement>("#ai-model");
const aiTemperature = getNode<HTMLInputElement>("#ai-temperature");
const aiApiKey = getNode<HTMLInputElement>("#ai-api-key");
const aiKeyStatus = getNode<HTMLElement>("#ai-key-status");
const aiSystemPrompt = getNode<HTMLTextAreaElement>("#ai-system-prompt");
const aiTestInput = getNode<HTMLInputElement>("#ai-test-input");
const aiTestResult = getNode<HTMLElement>("#ai-test-result");
const testAi = getNode<HTMLButtonElement>("#test-ai");
const refreshModels = getNode<HTMLButtonElement>("#refresh-models");
const openAiChat = getNode<HTMLButtonElement>("#open-ai-chat");
const agentAppAliases = getNode<HTMLElement>("#agent-app-aliases");
const addAgentAppAlias = getNode<HTMLButtonElement>("#add-agent-app-alias");
const resetAgentAppAliases = getNode<HTMLButtonElement>("#reset-agent-app-aliases");
const ncmStatus = getNode<HTMLElement>("#ncm-status");
const ncmQrSection = getNode<HTMLElement>("#ncm-qr-section");
const ncmQrCanvas = getNode<HTMLCanvasElement>("#ncm-qr-canvas");
const ncmQrStatus = getNode<HTMLElement>("#ncm-qr-status");
const ncmQrButton = getNode<HTMLButtonElement>("#ncm-qr-btn");
const ncmPhoneFallback = getNode<HTMLElement>("#ncm-phone-fallback");
const ncmPhone = getNode<HTMLInputElement>("#ncm-phone");
const ncmPassword = getNode<HTMLInputElement>("#ncm-password");
const ncmLoginButton = getNode<HTMLButtonElement>("#ncm-login-btn");
const ncmLogoutButton = getNode<HTMLButtonElement>("#ncm-logout-btn");

let modelOptions: Live2DModelOption[] = [];
let qrPollTimer = 0;

void initialize();

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void saveSettings();
});

refreshModels.addEventListener("click", () => {
  void refreshModelOptions();
});

testAi.addEventListener("click", () => {
  void testAiConnection();
});

openAiChat.addEventListener("click", () => {
  void api?.ai?.openChat();
});

petScale.addEventListener("input", () => {
  petScaleLabel.textContent = `${Math.round(toNumber(petScale.value, 1) * 100)}%`;
});

addAgentAppAlias.addEventListener("click", () => {
  appendAgentAliasRow({ alias: "", appName: "" });
});

resetAgentAppAliases.addEventListener("click", () => {
  renderAgentAppAliases(DEFAULT_AGENT_APP_ALIASES);
  setStatus("应用别名已恢复默认，保存后生效。");
});

ncmQrButton.addEventListener("click", () => {
  void startNeteaseQrLogin();
});

ncmLoginButton.addEventListener("click", () => {
  void loginNeteaseWithPhone();
});

ncmLogoutButton.addEventListener("click", () => {
  void logoutNetease();
});

api?.settings?.onUpdate((settings) => {
  applySettings(settings);
});

async function initialize() {
  if (!api?.settings || !api.models) {
    setStatus("当前不在 Electron 环境中。");
    return;
  }

  modelOptions = await api.models.list();
  renderModelOptions();
  applySettings(await api.settings.get());
}

async function refreshModelOptions() {
  if (!api?.models) return;

  modelOptions = await api.models.refresh();
  renderModelOptions();
  setStatus("模型列表已刷新。");
}

function renderModelOptions() {
  live2dModel.replaceChildren(
    ...modelOptions.map((model) => {
      const option = document.createElement("option");
      option.value = model.id;
      option.textContent = model.label;
      return option;
    }),
  );
}

function applySettings(settings: DesktopPetSettings) {
  launchAtLogin.checked = settings.general.launchAtLogin;
  launchAtLogin.disabled = settings.general.launchAtLoginSupported === false;
  launchAtLoginStatus.textContent =
    settings.general.launchAtLoginSupported === false
      ? "开发模式不会写入 macOS 登录项，打包成 .app 后生效。"
      : settings.general.launchAtLoginEffective
        ? "已注册为系统登录项。"
        : "登录系统后自动启动桌宠。";
  live2dModel.value = settings.live2d.selectedModelId;
  const scale = settings.general.petScale ?? 1;
  petScale.value = String(scale);
  petScaleLabel.textContent = `${Math.round(scale * 100)}%`;
  focusMinutes.value = String(settings.pomodoro.focusMinutes);
  breakMinutes.value = String(settings.pomodoro.breakMinutes);
  longBreakMinutes.value = String(settings.pomodoro.longBreakMinutes);
  systemDnd.checked = settings.pomodoro.systemDnd;
  appMonitorEnabled.checked = settings.appMonitor.enabled;
  focusThresholdRatio.value = String(settings.appMonitor.focusThresholdRatio);
  aiEnabled.checked = settings.ai.enabled;
  aiBaseUrl.value = settings.ai.baseUrl;
  aiModel.value = settings.ai.model;
  aiTemperature.value = String(settings.ai.temperature);
  aiSystemPrompt.value = settings.ai.systemPrompt;
  aiKeyStatus.textContent = settings.ai.hasApiKey ? "已保存密钥，留空不修改。" : "未保存密钥。";
  renderAgentAppAliases(settings.agent?.appAliases ?? DEFAULT_AGENT_APP_ALIASES);
  applyNeteaseSettings(settings);
}

async function saveSettings() {
  if (!api?.settings) return;

  const patch: Partial<DesktopPetSettings> = {
    general: {
      launchAtLogin: launchAtLogin.checked,
      petScale: toNumber(petScale.value, 1),
    },
    live2d: {
      selectedModelId: live2dModel.value,
    },
    pomodoro: {
      focusMinutes: toNumber(focusMinutes.value, 25),
      breakMinutes: toNumber(breakMinutes.value, 5),
      longBreakMinutes: toNumber(longBreakMinutes.value, 15),
      roundsBeforeLongBreak: 4,
      systemDnd: systemDnd.checked,
    },
    appMonitor: {
      enabled: appMonitorEnabled.checked,
      focusThresholdRatio: toNumber(focusThresholdRatio.value, 0.4),
    },
    agent: {
      appAliases: collectAgentAppAliases(),
    },
    ai: {
      enabled: aiEnabled.checked,
      baseUrl: aiBaseUrl.value,
      apiKey: aiApiKey.value || undefined,
      model: aiModel.value,
      temperature: toNumber(aiTemperature.value, 0.7),
      systemPrompt: aiSystemPrompt.value,
    } as DesktopPetSettings["ai"],
  };

  const settings = await api.settings.update(patch);
  aiApiKey.value = "";
  applySettings(settings);
  setStatus("设置已保存。");
}

function renderAgentAppAliases(aliases: AgentAppAlias[]) {
  agentAppAliases.replaceChildren();

  const normalizedAliases = sanitizeAgentAliases(aliases);

  if (normalizedAliases.length === 0) {
    const empty = document.createElement("p");

    empty.className = "agent-alias-empty";
    empty.textContent = "还没有应用别名。";
    agentAppAliases.append(empty);
    return;
  }

  normalizedAliases.forEach((alias) => {
    appendAgentAliasRow(alias);
  });
}

function appendAgentAliasRow(alias: AgentAppAlias) {
  agentAppAliases.querySelector(".agent-alias-empty")?.remove();

  const row = document.createElement("div");
  const aliasLabel = document.createElement("label");
  const appLabel = document.createElement("label");
  const aliasText = document.createElement("span");
  const appText = document.createElement("span");
  const aliasInput = document.createElement("input");
  const appInput = document.createElement("input");
  const removeButton = document.createElement("button");

  row.className = "agent-alias-row";
  aliasText.textContent = "用户说";
  appText.textContent = "实际打开";
  aliasInput.type = "text";
  aliasInput.placeholder = "vscode";
  aliasInput.value = alias.alias;
  aliasInput.dataset.agentAliasField = "alias";
  appInput.type = "text";
  appInput.placeholder = "Visual Studio Code";
  appInput.value = alias.appName;
  appInput.dataset.agentAliasField = "appName";
  removeButton.type = "button";
  removeButton.className = "agent-alias-remove";
  removeButton.setAttribute("aria-label", "删除应用别名");
  removeButton.title = "删除";
  removeButton.textContent = "×";

  removeButton.addEventListener("click", () => {
    row.remove();

    if (!agentAppAliases.querySelector(".agent-alias-row")) {
      renderAgentAppAliases([]);
    }
  });

  aliasLabel.append(aliasText, aliasInput);
  appLabel.append(appText, appInput);
  row.append(aliasLabel, appLabel, removeButton);
  agentAppAliases.append(row);
}

function collectAgentAppAliases() {
  const aliases: AgentAppAlias[] = [];

  agentAppAliases.querySelectorAll<HTMLElement>(".agent-alias-row").forEach((row) => {
    const alias = row.querySelector<HTMLInputElement>('[data-agent-alias-field="alias"]')?.value ?? "";
    const appName = row.querySelector<HTMLInputElement>('[data-agent-alias-field="appName"]')?.value ?? "";

    aliases.push({ alias, appName });
  });

  return sanitizeAgentAliases(aliases);
}

function sanitizeAgentAliases(aliases: AgentAppAlias[]) {
  const result: AgentAppAlias[] = [];
  const seen = new Set<string>();

  aliases.forEach((entry) => {
    const alias = entry.alias.trim().slice(0, 80);
    const appName = entry.appName.trim().slice(0, 120);
    const key = alias.toLowerCase();

    if (!alias || !appName || seen.has(key)) return;

    seen.add(key);
    result.push({ alias, appName });
  });

  return result;
}

async function testAiConnection() {
  if (!api?.ai || !api.settings) return;

  await saveSettings();

  const content = aiTestInput.value.trim() || "用一句话告诉我你已经准备好了。";
  testAi.disabled = true;
  aiTestResult.textContent = "测试中...";

  try {
    const response = await api.ai.chat([{ role: "user", content }]);
    aiTestResult.textContent = response.ok
      ? `模型：${response.model ?? "未知"}\n\n${response.content}`
      : response.error ?? "测试失败。";
  } finally {
    testAi.disabled = false;
  }
}

async function startNeteaseQrLogin() {
  if (!api?.netease) {
    setStatus("网易云音乐服务没有接上。");
    return;
  }

  stopQrPolling();
  ncmQrButton.disabled = true;
  ncmQrStatus.textContent = "正在生成二维码...";

  const keyResult = await api.netease.loginQrKey();

  if (!keyResult.ok || !keyResult.unikey) {
    ncmQrStatus.textContent = keyResult.error ?? "二维码生成失败。";
    ncmQrButton.disabled = false;
    return;
  }

  const qrUrl = `https://music.163.com/login?codekey=${keyResult.unikey}`;

  try {
    await QRCode.toCanvas(ncmQrCanvas, qrUrl, { width: 180, margin: 1 });
  } catch {
    ncmQrStatus.textContent = "二维码渲染失败。";
    ncmQrButton.disabled = false;
    return;
  }

  ncmQrButton.disabled = false;
  ncmQrButton.textContent = "重新生成";
  ncmQrStatus.textContent = "请用网易云音乐 App 扫码。";

  qrPollTimer = window.setInterval(async () => {
    const check = await api.netease!.loginQrCheck(keyResult.unikey!);

    if (!check.ok) {
      ncmQrStatus.textContent = check.error ?? "登录检查失败。";
      stopQrPolling();
      return;
    }

    ncmQrStatus.textContent = check.message ?? "";

    if (check.status === "expired") {
      stopQrPolling();
      ncmQrButton.textContent = "生成二维码";
      return;
    }

    if (check.status === "confirmed") {
      stopQrPolling();
      setStatus("网易云登录成功。");
      const settings = await api.settings?.get();
      if (settings) applySettings(settings);
    }
  }, 2000);
}

async function loginNeteaseWithPhone() {
  const phone = ncmPhone.value.trim();
  const password = ncmPassword.value;

  if (!api?.netease || !phone || !password) {
    setStatus("请输入手机号和密码。");
    return;
  }

  ncmLoginButton.disabled = true;
  ncmStatus.textContent = "登录中...";

  const result = await api.netease.loginCellphone(phone, password);

  if (!result.ok) {
    ncmStatus.textContent = `登录失败：${result.error ?? "未知错误"}`;
    ncmLoginButton.disabled = false;
    return;
  }

  setStatus("网易云登录成功。");
  const settings = await api.settings?.get();
  if (settings) applySettings(settings);
}

async function logoutNetease() {
  if (!api?.netease) return;

  ncmLogoutButton.disabled = true;
  await api.netease.logout();
  const settings = await api.settings?.get();
  if (settings) applySettings(settings);
  ncmLogoutButton.disabled = false;
  setStatus("已退出网易云登录。");
}

function applyNeteaseSettings(settings: DesktopPetSettings) {
  const profile = settings.netease?.profile;

  if (profile?.nickname) {
    ncmStatus.textContent = `已登录：${profile.nickname}`;
    ncmStatus.classList.add("is-logged-in");
    ncmQrSection.hidden = true;
    ncmPhoneFallback.hidden = true;
    ncmLogoutButton.hidden = false;
    ncmPhone.value = "";
    ncmPassword.value = "";
    stopQrPolling();
    return;
  }

  ncmStatus.textContent = "未登录。未登录也可试听部分歌曲，扫码后可使用账号权限。";
  ncmStatus.classList.remove("is-logged-in");
  ncmQrSection.hidden = false;
  ncmPhoneFallback.hidden = false;
  ncmLogoutButton.hidden = true;
  ncmQrButton.textContent = "生成二维码";
  ncmQrStatus.textContent = "点击「生成二维码」开始";
}

function stopQrPolling() {
  if (!qrPollTimer) return;

  window.clearInterval(qrPollTimer);
  qrPollTimer = 0;
}

function setStatus(message: string) {
  status.textContent = message;
}

function toNumber(value: string, fallback: number) {
  const number = Number(value);

  return Number.isFinite(number) ? number : fallback;
}

function getNode<T extends HTMLElement>(selector: string) {
  const node = document.querySelector<T>(selector);

  if (!node) {
    throw new Error(`Missing settings node: ${selector}`);
  }

  return node;
}
