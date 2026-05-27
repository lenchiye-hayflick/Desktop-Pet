import * as PIXI from "pixi.js";
import { Live2DModel } from "pixi-live2d-display/cubism4";
import type { AiChatMessage } from "./components/AiChat";
import {
  createPomodoroPanel,
  formatDuration,
  getModeLabel,
  type PomodoroOptions,
  type PomodoroState,
  type SystemDndState,
} from "./components/PomodoroPanel";
import { createMusicPlayer } from "./components/MusicPlayer";
import { SpeechBubble } from "./components/SpeechBubble";
import { AlphaHitTester } from "./input/AlphaHitTester";
import "./styles.css";

declare global {
  interface Window {
    PIXI: typeof PIXI;
    desktopPet?: {
      setIgnoreMouse(ignore: boolean): void;
      moveBy(dx: number, dy: number): void;
      quit(): void;
      pet?: {
        onSay(callback: (text: string) => void): () => void;
      };
      app?: {
        openSettings(): Promise<boolean>;
      };
      settings?: {
        get(): Promise<DesktopPetSettings>;
        update(patch: Partial<DesktopPetSettings>): Promise<DesktopPetSettings>;
        onUpdate(callback: (settings: DesktopPetSettings) => void): () => void;
      };
      models?: {
        list(): Promise<Live2DModelOption[]>;
        refresh(): Promise<Live2DModelOption[]>;
        switch(modelId: string): Promise<{ ok: boolean; error?: string; model?: Live2DModelOption }>;
      };
      ai?: {
        chat(messages: AiChatMessage[]): Promise<AiChatResponse>;
        openChat(): Promise<boolean>;
        onOpenChat(callback: () => void): () => void;
      };
      pomodoro?: {
        start(options?: PomodoroOptions): Promise<PomodoroState>;
        stop(): Promise<PomodoroState>;
        getState(): Promise<PomodoroState>;
        onUpdate(callback: (state: PomodoroState) => void): () => void;
      };
      systemDnd?: {
        enable(): Promise<SystemDndState>;
        disable(): Promise<SystemDndState>;
        getState(): Promise<SystemDndState>;
        onUpdate(callback: (state: SystemDndState) => void): () => void;
      };
      appMonitor?: {
        getStats(): Promise<AppMonitorStats>;
        getSettings(): Promise<DesktopPetSettings>;
        updateSettings(patch: Partial<DesktopPetSettings>): Promise<DesktopPetSettings>;
        onReminder(callback: (reminder: AppMonitorReminder) => void): () => void;
        onStatus(callback: (status: AppMonitorStatus) => void): () => void;
        onStats(callback: (stats: AppMonitorStats) => void): () => void;
      };
      netease?: {
        search(
          keywords: string,
          type?: number,
          limit?: number,
          offset?: number,
        ): Promise<{
          ok: boolean;
          data?: NeteaseTrack[];
          error?: string;
        }>;
        songUrl(
          songId: string,
          br?: number,
        ): Promise<{ ok: boolean; url?: string; sourceUrl?: string; format?: string; error?: string }>;
        lyric(songId: string): Promise<{ ok: boolean; lrc?: string; tlyric?: string; error?: string }>;
        playlist(songId: string): Promise<{ ok: boolean; tracks?: NeteaseTrack[]; error?: string }>;
        songDetail(songId: string): Promise<{ ok: boolean; song?: NeteaseTrack; error?: string }>;
      };
    };
    __petDebug: {
      modelPath: string;
      live2dLoaded: boolean;
      fallbackVisible: boolean;
      motionGroups: string[];
      mouseIgnoring: boolean;
      pointerInsidePet: boolean;
      lastHitReason: string;
      error: string | null;
    };
    petSay?: (text: string) => void;
    petPomodoroStart?: (options?: PomodoroOptions) => Promise<PomodoroState | undefined>;
    petPomodoroStop?: () => Promise<PomodoroState | undefined>;
  }
}

window.PIXI = PIXI;

const WINDOW_WIDTH = 420;
const WINDOW_HEIGHT = 560;
const DEFAULT_MODEL_PATH = "/models/hiyori/Hiyori.model3.json";
const DEFAULT_MODEL_ID = "hiyori";
const DRAG_START_THRESHOLD = 5;

const canvasNode = document.querySelector<HTMLCanvasElement>("#pet-canvas");
const bubbleNode = document.querySelector<HTMLDivElement>("#speech-bubble");
const fallbackPetNode = document.querySelector<HTMLDivElement>("#fallback-pet");
const quickActionsNode = document.querySelector<HTMLElement>("#pet-quick-actions");
const openSettingsButtonNode = document.querySelector<HTMLButtonElement>("#open-settings");
const openAiChatButtonNode = document.querySelector<HTMLButtonElement>("#open-ai-chat");
const toggleMusicButtonNode = document.querySelector<HTMLButtonElement>("#toggle-music");
const togglePomodoroButtonNode = document.querySelector<HTMLButtonElement>("#toggle-pomodoro");
const pomodoroPanelNode = document.querySelector<HTMLElement>("#pomodoro-panel");
const musicPlayerNode = document.querySelector<HTMLElement>("#music-player");
const appMonitorStatusNode = document.querySelector<HTMLElement>("#app-monitor-status");
const appRootNode = document.querySelector<HTMLElement>("#app");

if (
  !canvasNode ||
  !bubbleNode ||
  !fallbackPetNode ||
  !quickActionsNode ||
  !openSettingsButtonNode ||
  !openAiChatButtonNode ||
  !toggleMusicButtonNode ||
  !togglePomodoroButtonNode ||
  !pomodoroPanelNode ||
  !musicPlayerNode ||
  !appMonitorStatusNode ||
  !appRootNode
) {
  throw new Error("Desktop pet root nodes are missing.");
}

const appRoot = appRootNode;
const canvas = canvasNode;
const fallbackPet = fallbackPetNode;
const quickActionsElement = quickActionsNode;
const openSettingsButton = openSettingsButtonNode;
const openAiChatButton = openAiChatButtonNode;
const toggleMusicButton = toggleMusicButtonNode;
const togglePomodoroButton = togglePomodoroButtonNode;
const pomodoroPanelElement = pomodoroPanelNode;
const musicPlayerElement = musicPlayerNode;
const appMonitorStatus = appMonitorStatusNode;
const speechBubble = new SpeechBubble(bubbleNode);
const desktopPet = window.desktopPet ?? {
  setIgnoreMouse: () => {},
  moveBy: () => {},
  quit: () => {},
};

const pixiApp = new PIXI.Application({
  view: canvas,
  width: WINDOW_WIDTH,
  height: WINDOW_HEIGHT,
  backgroundAlpha: 0,
  antialias: true,
  autoDensity: true,
  resolution: window.devicePixelRatio || 1,
});

type AppMonitorReminderLevel = 1 | 2 | 3;

type AppMonitorReminder = {
  id: string;
  label: string;
  category: string;
  level: AppMonitorReminderLevel;
  levelName: "gentle" | "serious" | "strong";
  seconds: number;
  thresholdSeconds: number;
  processName: string;
  title: string;
  focusMode: boolean;
  triggeredAt: number;
};

type AppMonitorStatus = {
  ok: boolean;
  message: string;
  platform: string;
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

type NeteaseTrack = {
  id: string;
  name: string;
  artists: string;
  album: string;
  picUrl: string;
  duration?: number;
};

type AppMonitorStatsApp = {
  id: string;
  label: string;
  category: string;
  seconds: number;
  processName: string;
  title: string;
  lastUsedAt: number | null;
};

type AppMonitorStats = {
  date: string;
  totalSeconds: number;
  apps: Record<string, AppMonitorStatsApp>;
  updatedAt: number | null;
};

type DesktopPetSettings = {
  general: {
    launchAtLogin: boolean;
    petScale?: number;
  };
  agent?: {
    appAliases: Array<{ alias: string; appName: string }>;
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

window.__petDebug = {
  modelPath: DEFAULT_MODEL_PATH,
  live2dLoaded: false,
  fallbackVisible: false,
  motionGroups: [],
  mouseIgnoring: true,
  pointerInsidePet: false,
  lastHitReason: "none",
  error: null,
};

type PetState = {
  model: Live2DModel | null;
  dragging: boolean;
  dragMoved: boolean;
  dragStartScreenX: number;
  dragStartScreenY: number;
  lastScreenX: number;
  lastScreenY: number;
  pointerInsidePet: boolean;
  mouseIgnoring: boolean;
  lastHitReason: string;
  pomodoro: PomodoroState | null;
  distractionMode: boolean;
  lastSystemDndMessage: string;
  lastMonitorStatusMessage: string;
  currentModelId: string;
  currentModelPath: string;
  availableModels: Live2DModelOption[];
};

const state: PetState = {
  model: null,
  dragging: false,
  dragMoved: false,
  dragStartScreenX: 0,
  dragStartScreenY: 0,
  lastScreenX: 0,
  lastScreenY: 0,
  pointerInsidePet: false,
  mouseIgnoring: true,
  lastHitReason: "none",
  pomodoro: null,
  distractionMode: false,
  lastSystemDndMessage: "",
  lastMonitorStatusMessage: "",
  currentModelId: DEFAULT_MODEL_ID,
  currentModelPath: DEFAULT_MODEL_PATH,
  availableModels: [],
};

const alphaHitTester = new AlphaHitTester(pixiApp);

window.petSay = (text: string) => {
  speechBubble.say(text);
};

window.petPomodoroStart = (options?: PomodoroOptions) => {
  return Promise.resolve(desktopPet.pomodoro?.start(options));
};

window.petPomodoroStop = () => {
  return Promise.resolve(desktopPet.pomodoro?.stop());
};

function setMousePassthrough(ignore: boolean, force = false) {
  if (!force && state.mouseIgnoring === ignore) return;

  state.mouseIgnoring = ignore;
  syncDebugState();
  desktopPet.setIgnoreMouse(ignore);
}

setMousePassthrough(true, true);

function getCanvasPoint(event: PointerEvent | MouseEvent) {
  const rect = canvas.getBoundingClientRect();
  const { width, height } = getStageSize();

  return {
    x: ((event.clientX - rect.left) / Math.max(rect.width, 1)) * width,
    y: ((event.clientY - rect.top) / Math.max(rect.height, 1)) * height,
  };
}

function getStageSize() {
  return {
    width: pixiApp.screen.width || WINDOW_WIDTH,
    height: pixiApp.screen.height || WINDOW_HEIGHT,
  };
}

function isPointOnPet(event: PointerEvent | MouseEvent) {
  if (isPointOnControlSurface(event)) {
    state.lastHitReason = "control-surface";
    return true;
  }

  const point = getCanvasPoint(event);

  if (state.model) {
    const bounds = state.model.getBounds();

    if (!bounds.contains(point.x, point.y)) {
      state.lastHitReason = "outside-bounds";
      return false;
    }

    const hitAreas = state.model.hitTest(point.x, point.y);

    if (hitAreas.length > 0) {
      state.lastHitReason = `live2d:${hitAreas.join(",")}`;
      return true;
    }

    if (alphaHitTester.hitTest(point.x, point.y)) {
      state.lastHitReason = "alpha";
      return true;
    }

    if (isPointInBodyFallback(point, bounds)) {
      state.lastHitReason = "fallback-body";
      return true;
    }

    state.lastHitReason = "transparent";
    return false;
  }

  const fallbackRect = fallbackPet.getBoundingClientRect();
  const onFallback =
    event.clientX >= fallbackRect.left &&
    event.clientX <= fallbackRect.right &&
    event.clientY >= fallbackRect.top &&
    event.clientY <= fallbackRect.bottom;

  state.lastHitReason = onFallback ? "fallback-pet" : "none";
  return onFallback;
}

function isPointOnControlSurface(event: PointerEvent | MouseEvent) {
  return [quickActionsElement, pomodoroPanelElement, musicPlayerElement].some((element) => {
    if (element.hidden) return false;

    const rect = element.getBoundingClientRect();

    return (
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    );
  });
}

function isPointInBodyFallback(point: { x: number; y: number }, bounds: PIXI.Rectangle) {
  const left = bounds.x + bounds.width * 0.22;
  const right = bounds.x + bounds.width * 0.78;
  const top = bounds.y + bounds.height * 0.18;
  const bottom = bounds.y + bounds.height * 0.96;

  return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
}

function getMotionGroups() {
  const settings = state.model?.internalModel?.settings as
    | { motions?: Record<string, unknown> }
    | undefined;

  return Object.keys(settings?.motions ?? {});
}

function syncDebugState(error: unknown = null) {
  window.__petDebug = {
    modelPath: state.currentModelPath,
    live2dLoaded: Boolean(state.model),
    fallbackVisible: !fallbackPet.hidden,
    motionGroups: getMotionGroups(),
    mouseIgnoring: state.mouseIgnoring,
    pointerInsidePet: state.pointerInsidePet,
    lastHitReason: state.lastHitReason,
    error: error instanceof Error ? error.message : error ? String(error) : null,
  };
}

function handlePomodoroUpdate(pomodoro: PomodoroState) {
  state.pomodoro = pomodoro;

  if (pomodoro.message) {
    const text =
      pomodoro.status === "running"
        ? `${pomodoro.message}\n${getModeLabel(pomodoro.mode)} ${formatDuration(
            pomodoro.remainingSeconds,
          )}`
        : pomodoro.message;

    speechBubble.say(text, { duration: pomodoro.status === "running" ? 4200 : 2800 });
  }
}

function handleDistractionModeChange(enabled: boolean, pomodoro: PomodoroState | null) {
  const wasEnabled = state.distractionMode;

  state.distractionMode = enabled;
  document.body.classList.toggle("is-distraction-mode", enabled);

  if (enabled && !wasEnabled && pomodoro?.mode === "focus") {
    speechBubble.say("防干扰模式开启。\n这段时间我帮你守住注意力。", { duration: 4200 });
  }

  if (!enabled && wasEnabled) {
    speechBubble.say("防干扰模式已关闭。");
  }
}

function handleSystemDndUpdate(systemDnd: SystemDndState) {
  pomodoroPanel.updateSystemDnd(systemDnd);

  if (systemDnd.ok || !systemDnd.targetEnabled || state.lastSystemDndMessage === systemDnd.message) {
    return;
  }

  state.lastSystemDndMessage = systemDnd.message;
  speechBubble.say("系统勿扰没有打开。\n需要先创建快捷指令。", { duration: 5200 });
}

function handleAppMonitorReminder(reminder: AppMonitorReminder) {
  speechBubble.say(getAppMonitorReminderText(reminder), {
    duration: reminder.level === 3 ? 6200 : 4600,
  });

  void performAppMonitorReminderAction(reminder);
}

function handleAppMonitorStatus(status: AppMonitorStatus) {
  if (status.ok || status.message === state.lastMonitorStatusMessage) return;

  state.lastMonitorStatusMessage = status.message;
  speechBubble.say(
    "应用监控需要系统权限。\n请给终端或 Electron 开启辅助功能权限。",
    { duration: 6200 },
  );
}

function handleAppMonitorStats(stats: AppMonitorStats) {
  const topApp = Object.values(stats.apps).sort((a, b) => b.seconds - a.seconds)[0];
  const total = formatMonitorDuration(stats.totalSeconds);

  appMonitorStatus.textContent = topApp
    ? `今日摸鱼 ${total} · ${topApp.label} ${formatMonitorDuration(topApp.seconds)}`
    : `今日摸鱼 ${total}`;
  appMonitorStatus.title = topApp
    ? `今日累计 ${total}，最多是 ${topApp.label} ${formatMonitorDuration(topApp.seconds)}`
    : `今日累计 ${total}`;
}

function formatMonitorDuration(seconds: number) {
  const minutes = Math.max(0, Math.round(seconds / 60));

  if (minutes < 60) {
    return `${minutes} 分钟`;
  }

  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;

  return restMinutes > 0 ? `${hours} 小时 ${restMinutes} 分钟` : `${hours} 小时`;
}

function getAppMonitorReminderText(reminder: AppMonitorReminder) {
  const minutes = Math.max(1, Math.round(reminder.seconds / 60));

  if (reminder.focusMode) {
    if (reminder.level === 1) {
      return `${reminder.label} 已经 ${minutes} 分钟了。\n先把这一口收住。`;
    }

    if (reminder.level === 2) {
      return `专注时间里还在 ${reminder.label}。\n我认真盯着你了。`;
    }

    return `强提醒：离开 ${reminder.label}。\n现在回到任务。`;
  }

  if (reminder.level === 1) {
    return `你在 ${reminder.label} 待了 ${minutes} 分钟啦。\n看完这一点就回来？`;
  }

  if (reminder.level === 2) {
    return `${reminder.label} 已经有点久了。\n我们该把注意力拿回来了。`;
  }

  return `强提醒：${reminder.label} 时间过长。\n我先把警报拉满。`;
}

async function performAppMonitorReminderAction(reminder: AppMonitorReminder) {
  const actionClass =
    reminder.level === 1
      ? "pet-action-gentle"
      : reminder.level === 2
        ? "pet-action-serious"
        : "pet-action-strong";

  appRoot.classList.remove("pet-action-gentle", "pet-action-serious", "pet-action-strong");
  void appRoot.offsetWidth;
  appRoot.classList.add(actionClass);

  window.setTimeout(() => {
    appRoot.classList.remove(actionClass);
  }, reminder.level === 3 ? 1400 : 1100);

  if (reminder.level === 1) {
    await playFirstAvailableMotion(["TapBody", "TouchBody", "Idle"]);
    return;
  }

  if (reminder.level === 2) {
    await playFirstAvailableMotion(["TapBody", "TouchBody", "FlickBody", "Idle"]);
    return;
  }

  await playFirstAvailableMotion(["TapBody", "FlickBody", "TouchBody", "Idle"]);
}

async function togglePomodoro() {
  await pomodoroPanel.toggle();
}

async function handleSettingsUpdate(settings: DesktopPetSettings) {
  const selectedModelId = settings.live2d.selectedModelId || DEFAULT_MODEL_ID;

  if (selectedModelId !== state.currentModelId) {
    await loadLive2DModel(resolveModelPath(selectedModelId), selectedModelId);
  }

  applyScale(settings.general.petScale ?? 1);
}

let currentScale = 1;

function applyScale(scale: number) {
  const safeScale = Math.min(1.5, Math.max(0.5, Number(scale) || 1));

  if (Math.abs(currentScale - safeScale) < 0.001) return;

  currentScale = safeScale;
  const width = Math.round(WINDOW_WIDTH * safeScale);
  const height = Math.round(WINDOW_HEIGHT * safeScale);

  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  appRoot.style.width = `${width}px`;
  appRoot.style.height = `${height}px`;
  pixiApp.renderer.resize(width, height);

  if (state.model) {
    fitModelToWindow(state.model);
    alphaHitTester.refresh(true);
  }
}

const pomodoroPanel = createPomodoroPanel({
  api: desktopPet.pomodoro,
  onUpdate: handlePomodoroUpdate,
  onDistractionModeChange: handleDistractionModeChange,
});

openSettingsButton.addEventListener("click", (event) => {
  event.stopPropagation();
  void desktopPet.app?.openSettings();
  speechBubble.say("设置页打开啦。", { duration: 2200 });
});

openAiChatButton.addEventListener("click", (event) => {
  event.stopPropagation();
  void desktopPet.ai?.openChat();
  speechBubble.say("对话窗口打开啦。", { duration: 2400 });
});

toggleMusicButton.addEventListener("click", (event) => {
  event.stopPropagation();
  const willShow = Boolean(musicPlayerElement.hidden);

  musicPlayerElement.hidden = !willShow;
  toggleMusicButton.classList.toggle("is-active", willShow);

  if (willShow) {
    speechBubble.say("音乐面板打开啦。", { duration: 2200 });
  }
});

togglePomodoroButton.addEventListener("click", (event) => {
  event.stopPropagation();
  const willShow = Boolean(pomodoroPanelElement.hidden);

  pomodoroPanelElement.hidden = !willShow;
  togglePomodoroButton.classList.toggle("is-active", willShow);

  if (willShow) {
    speechBubble.say("番茄钟面板打开啦。", { duration: 2200 });
  }
});

createMusicPlayer({
  onSay: (text) => {
    speechBubble.say(text, { duration: 3600 });
  },
  onReact: () => {
    void playFirstAvailableMotion(["TapBody", "TouchBody", "Idle"]);
  },
});

desktopPet.pet?.onSay((text) => {
  speechBubble.say(text, { duration: 4200 });
  void playFirstAvailableMotion(["TapBody", "TouchBody", "Idle"]);
});
desktopPet.settings?.onUpdate((settings) => {
  void handleSettingsUpdate(settings);
});
desktopPet.systemDnd?.onUpdate(handleSystemDndUpdate);
void desktopPet.systemDnd?.getState().then(handleSystemDndUpdate);
desktopPet.appMonitor?.onReminder(handleAppMonitorReminder);
desktopPet.appMonitor?.onStatus(handleAppMonitorStatus);
desktopPet.appMonitor?.onStats(handleAppMonitorStats);
void desktopPet.appMonitor?.getStats().then(handleAppMonitorStats);

async function playFirstAvailableMotion(candidates: string[]) {
  if (!state.model) return false;

  const groups = getMotionGroups();
  const matchedGroup = candidates.find((candidate) =>
    groups.some((group) => group.toLowerCase() === candidate.toLowerCase()),
  );

  if (!matchedGroup) return false;

  const group = groups.find(
    (item) => item.toLowerCase() === matchedGroup.toLowerCase(),
  );

  if (!group) return false;

  try {
    await state.model.motion(group);
    return true;
  } catch {
    return false;
  }
}

function fitModelToWindow(model: Live2DModel) {
  const bounds = model.getLocalBounds();
  const { width, height } = getStageSize();
  const horizontalPadding = Math.max(24, width * 0.08);
  const topPadding = Math.max(16, height * 0.04);
  const bottomPadding = Math.max(12, height * 0.035);
  const targetWidth = width - horizontalPadding * 2;
  const targetHeight = height - topPadding - bottomPadding;
  const scale = Math.min(
    targetWidth / Math.max(bounds.width, 1),
    targetHeight / Math.max(bounds.height, 1),
  );
  const centerX = bounds.x + bounds.width / 2;
  const bottomY = bounds.y + bounds.height;

  model.scale.set(scale);
  model.x = width / 2 + (model.pivot.x - centerX) * scale;
  model.y = height - bottomPadding + (model.pivot.y - bottomY) * scale;

  const fittedBounds = model.getBounds();
  const left = fittedBounds.x;
  const right = fittedBounds.x + fittedBounds.width;
  const top = fittedBounds.y;
  const bottom = fittedBounds.y + fittedBounds.height;
  const minX = horizontalPadding;
  const maxX = width - horizontalPadding;
  const minY = topPadding;
  const maxY = height - bottomPadding;
  const dx = left < minX ? minX - left : right > maxX ? maxX - right : 0;
  const dy = top < minY ? minY - top : bottom > maxY ? maxY - bottom : 0;

  model.x += dx;
  model.y += dy;
}

async function loadLive2DModel(modelPath = DEFAULT_MODEL_PATH, modelId = DEFAULT_MODEL_ID) {
  const hadModel = Boolean(state.model);

  try {
    speechBubble.say("正在加载 Live2D...", { duration: 0 });

    const model = await Live2DModel.from(modelPath, {
      autoInteract: false,
    });

    const previousModel = state.model;

    if (previousModel) {
      pixiApp.stage.removeChild(previousModel);
      previousModel.destroy();
    }

    state.model = model;
    state.currentModelId = modelId;
    state.currentModelPath = modelPath;
    fallbackPet.hidden = true;
    syncDebugState();

    pixiApp.stage.addChild(model);
    model.anchor.set(0.5, 1);
    fitModelToWindow(model);
    alphaHitTester.refresh(true);

    speechBubble.say("我来啦。");
    await playFirstAvailableMotion(["Idle", "idle"]);
  } catch (error) {
    console.error(error);
    fallbackPet.hidden = hadModel;
    syncDebugState(error);
    speechBubble.say("模型加载失败了，我先保持现在这样。", {
      duration: 0,
    });
  }
}

function resolveModelPath(modelId: string) {
  return (
    state.availableModels.find((model) => model.id === modelId)?.path ??
    state.availableModels.find((model) => model.id === DEFAULT_MODEL_ID)?.path ??
    DEFAULT_MODEL_PATH
  );
}

async function initializeLive2D() {
  try {
    state.availableModels = (await desktopPet.models?.list()) ?? [];
    const settings = await desktopPet.settings?.get();
    const selectedModelId = settings?.live2d.selectedModelId ?? DEFAULT_MODEL_ID;

    applyScale(settings?.general.petScale ?? 1);
    await loadLive2DModel(resolveModelPath(selectedModelId), selectedModelId);
  } catch {
    await loadLive2DModel(DEFAULT_MODEL_PATH, DEFAULT_MODEL_ID);
  }
}

function focusLive2D(event: PointerEvent | MouseEvent) {
  if (!state.model) return;
  const point = getCanvasPoint(event);
  state.model.focus(point.x, point.y);
}

async function reactToClick(event: PointerEvent) {
  if (!isPointOnPet(event)) return;

  if (state.distractionMode) {
    speechBubble.say("专注中。\n等这轮结束再来摸摸我。", { duration: 3200 });
    return;
  }

  const point = getCanvasPoint(event);
  const { height } = getStageSize();
  const isHead = point.y < height * 0.42;

  if (state.model) {
    const played = await playFirstAvailableMotion(
      isHead
        ? ["TapHead", "TouchHead", "FlickHead", "TapBody", "TouchBody"]
        : ["TapBody", "TouchBody", "FlickBody", "TapHead", "TouchHead"],
    );

    if (!played) {
      await playFirstAvailableMotion(["Idle", "idle"]);
    }
  }

  speechBubble.say(isHead ? "摸头可以，但要轻一点。" : "诶，戳到我了。");
}

function updateMousePassthrough(event: PointerEvent | MouseEvent) {
  const onPet = isPointOnPet(event);
  state.pointerInsidePet = onPet;

  setMousePassthrough(!onPet && !state.dragging);
  focusLive2D(event);
  syncDebugState();
}

function handleMouseMove(event: MouseEvent) {
  updateMousePassthrough(event);
}

function handlePointerMove(event: PointerEvent) {
  updateMousePassthrough(event);

  if (!state.dragging) return;

  const dx = event.screenX - state.lastScreenX;
  const dy = event.screenY - state.lastScreenY;

  const dragDistance = Math.hypot(
    event.screenX - state.dragStartScreenX,
    event.screenY - state.dragStartScreenY,
  );

  if (dragDistance >= DRAG_START_THRESHOLD) {
    state.dragMoved = true;
  }

  if (!state.dragMoved) return;

  desktopPet.moveBy(dx, dy);
  state.lastScreenX = event.screenX;
  state.lastScreenY = event.screenY;
}

function handlePointerDown(event: PointerEvent) {
  if (event.button !== 0 || !isPointOnPet(event)) return;

  state.dragging = true;
  state.dragMoved = false;
  state.dragStartScreenX = event.screenX;
  state.dragStartScreenY = event.screenY;
  state.lastScreenX = event.screenX;
  state.lastScreenY = event.screenY;
  setMousePassthrough(false);
  canvas.setPointerCapture(event.pointerId);
}

function handlePointerUp(event: PointerEvent) {
  if (!state.dragging) return;

  state.dragging = false;
  canvas.releasePointerCapture(event.pointerId);
  setMousePassthrough(!state.pointerInsidePet);

  if (!state.dragMoved) {
    void reactToClick(event);
  }
}

canvas.addEventListener("pointermove", handlePointerMove);
canvas.addEventListener("pointerdown", handlePointerDown);
canvas.addEventListener("pointerup", handlePointerUp);
canvas.addEventListener("pointercancel", handlePointerUp);
canvas.addEventListener("mouseleave", () => {
  state.pointerInsidePet = false;
  if (!state.dragging) setMousePassthrough(true);
});

document.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  void togglePomodoro();
});

document.addEventListener("mousemove", handleMouseMove);

void initializeLive2D();
