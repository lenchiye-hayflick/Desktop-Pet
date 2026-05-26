import QRCode from "qrcode";
import "./settings.css";

type DesktopPetSettings = {
  general: {
    launchAtLogin: boolean;
    launchAtLoginSupported?: boolean;
    launchAtLoginEffective?: boolean;
    petScale?: number;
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
    loginQrCheck(unikey: string): Promise<{ ok: boolean; status?: string; cookie?: string; message?: string; error?: string }>;
    loginCellphone(phone: string, password: string): Promise<{ ok: boolean; error?: string; profile?: { nickname: string; avatarUrl: string } | null }>;
    loginStatus(): Promise<{ ok: boolean; isLoggedIn: boolean; profile?: { nickname: string; avatarUrl: string } | null }>;
    logout(): Promise<{ ok: boolean }>;
  };
  setPetScale?: (scale: number) => Promise<{ ok: boolean; scale: number }>;
};

const api = (window as Window & { desktopPet?: SettingsDesktopPetApi }).desktopPet;

const form = getNode<HTMLFormElement>("#settings-form");
const status = getNode<HTMLElement>("#settings-status");
const launchAtLogin = getNode<HTMLInputElement>("#launch-at-login");
const launchAtLoginStatus = getNode<HTMLElement>("#launch-at-login-status");
const live2dModel = getNode<HTMLSelectElement>("#live2d-model");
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
const petScale = getNode<HTMLInputElement>("#pet-scale");
const petScaleLabel = getNode<HTMLElement>("#pet-scale-label");
const ncmPhone = getNode<HTMLInputElement>("#ncm-phone");
const ncmPassword = getNode<HTMLInputElement>("#ncm-password");
const ncmLoginBtn = getNode<HTMLButtonElement>("#ncm-login-btn");
const ncmLogoutBtn = getNode<HTMLButtonElement>("#ncm-logout-btn");
const ncmStatus = getNode<HTMLElement>("#ncm-status");
const ncmQrSection = getNode<HTMLElement>("#ncm-qr-section");
const ncmQrCanvas = getNode<HTMLCanvasElement>("#ncm-qr-canvas");
const ncmQrStatus = getNode<HTMLElement>("#ncm-qr-status");
const ncmQrBtn = getNode<HTMLButtonElement>("#ncm-qr-btn");
const ncmPhoneFallback = getNode<HTMLElement>("#ncm-phone-fallback");

let modelOptions: Live2DModelOption[] = [];
let ncmLoggedIn = false;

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
  const s = Number(petScale.value);
  petScaleLabel.textContent = `${Math.round(s * 100)}%`;
});

petScale.addEventListener("change", () => {
  const s = Number(petScale.value);
  void api?.setPetScale?.(s).then((r) => {
    if (r?.ok) {
      petScaleLabel.textContent = `${Math.round(r.scale * 100)}%`;
      setStatus(`桌宠大小已设置为 ${Math.round(r.scale * 100)}%。`);
    }
  });
});

ncmLoginBtn.addEventListener("click", () => {
  void handleNcmLogin();
});

ncmLogoutBtn.addEventListener("click", () => {
  void handleNcmLogout();
});

let qrPollTimer: ReturnType<typeof setInterval> | null = null;

ncmQrBtn.addEventListener("click", () => {
  void startQrLogin();
});

async function startQrLogin() {
  if (!api?.netease) return;

  ncmQrBtn.disabled = true;
  ncmQrStatus.textContent = "正在获取二维码...";

  const keyResult = await api.netease.loginQrKey();
  if (!keyResult.ok || !keyResult.unikey) {
    ncmQrStatus.textContent = keyResult.error ?? "获取二维码失败";
    ncmQrBtn.disabled = false;
    return;
  }

  const unikey = keyResult.unikey;
  const qrUrl = `https://music.163.com/login?codekey=${unikey}`;

  try {
    await QRCode.toCanvas(ncmQrCanvas, qrUrl, { width: 200 });
  } catch {
    ncmQrStatus.textContent = "生成二维码图片失败";
    ncmQrBtn.disabled = false;
    return;
  }

  ncmQrStatus.textContent = "请使用网易云音乐 App 扫码";
  ncmQrBtn.textContent = "重新生成";
  ncmQrBtn.disabled = false;
  ncmPhoneFallback.hidden = true;

  if (qrPollTimer) clearInterval(qrPollTimer);

  qrPollTimer = setInterval(async () => {
    const check = await api.netease!.loginQrCheck!(unikey);
    if (!check.ok) {
      ncmQrStatus.textContent = check.error ?? "检查失败";
      clearInterval(qrPollTimer!);
      qrPollTimer = null;
      return;
    }

    ncmQrStatus.textContent = check.message ?? check.status ?? "";

    if (check.status === "expired") {
      clearInterval(qrPollTimer!);
      qrPollTimer = null;
      ncmQrBtn.textContent = "生成二维码";
    } else if (check.status === "confirmed" && check.cookie) {
      clearInterval(qrPollTimer!);
      qrPollTimer = null;
      setStatus("网易云登录成功！");
      const settings = await api?.settings?.get();
      if (settings) applySettings(settings);
    }
  }, 2000);
}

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
      ? "开发模式不会写入 Windows 启动项，打包成 .exe 后生效。"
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

  const profile = settings.netease?.profile;
  if (profile?.nickname) {
    ncmLoggedIn = true;
    ncmStatus.textContent = `已登录：${profile.nickname}`;
    ncmStatus.classList.add("is-logged-in");
    ncmQrSection.hidden = true;
    ncmPhoneFallback.hidden = true;
    ncmLogoutBtn.hidden = false;
    ncmPhone.value = "";
    ncmPassword.value = "";
    if (qrPollTimer) { clearInterval(qrPollTimer); qrPollTimer = null; }
  } else {
    ncmLoggedIn = false;
    ncmStatus.textContent = "未登录 — 扫码登录后可收听VIP歌曲";
    ncmStatus.classList.remove("is-logged-in");
    ncmQrSection.hidden = false;
    ncmPhoneFallback.hidden = false;
    ncmLoginBtn.disabled = false;
    ncmLogoutBtn.hidden = true;
    ncmQrBtn.textContent = "生成二维码";
    ncmQrStatus.textContent = "点击「生成二维码」开始";
  }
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

async function handleNcmLogin() {
  const phone = ncmPhone.value.trim();
  const password = ncmPassword.value;
  if (!phone || !password) {
    setStatus("请输入手机号和密码。");
    return;
  }

  ncmLoginBtn.disabled = true;
  ncmStatus.textContent = "登录中...";

  try {
    const result = await api?.netease?.loginCellphone(phone, password);
    if (result?.ok) {
      setStatus("网易云登录成功！");
      const settings = await api?.settings?.get();
      if (settings) applySettings(settings);
    } else {
      ncmStatus.textContent = `登录失败：${result?.error || "未知错误"}`;
      setStatus("网易云登录失败。");
      ncmLoginBtn.disabled = false;
    }
  } catch {
    ncmStatus.textContent = "登录出错";
    ncmLoginBtn.disabled = false;
  }
}

async function handleNcmLogout() {
  ncmLogoutBtn.disabled = true;
  try {
    await api?.netease?.logout();
    setStatus("已退出网易云登录。");
    const settings = await api?.settings?.get();
    if (settings) applySettings(settings);
  } catch {
    ncmLogoutBtn.disabled = false;
  }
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
