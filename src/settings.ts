import "./settings.css";

type DesktopPetSettings = {
  general: {
    launchAtLogin: boolean;
    launchAtLoginSupported?: boolean;
    launchAtLoginEffective?: boolean;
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

let modelOptions: Live2DModelOption[] = [];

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
}

async function saveSettings() {
  if (!api?.settings) return;

  const patch: Partial<DesktopPetSettings> = {
    general: {
      launchAtLogin: launchAtLogin.checked,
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
