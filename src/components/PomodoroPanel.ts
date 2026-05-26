type PomodoroMode = "idle" | "focus" | "break" | "long_break";

type PomodoroStatus = "running" | "stopped";

export type PomodoroOptions = {
  focusSeconds?: number;
  breakSeconds?: number;
  longBreakSeconds?: number;
  roundsBeforeLongBreak?: number;
  systemDnd?: boolean;
};

export type PomodoroState = {
  mode: PomodoroMode;
  status: PomodoroStatus;
  round: number;
  remainingSeconds: number;
  totalSeconds: number;
  startedAt: number | null;
  endsAt: number | null;
  message: string;
};

type PomodoroApi = {
  start(options?: PomodoroOptions): Promise<PomodoroState>;
  stop(): Promise<PomodoroState>;
  getState(): Promise<PomodoroState>;
  onUpdate(callback: (state: PomodoroState) => void): () => void;
};

type PomodoroPanelNodes = {
  panel: HTMLElement;
  time: HTMLElement;
  mode: HTMLElement;
  progress: SVGCircleElement;
  focusMinutes: HTMLInputElement;
  dnd: HTMLInputElement;
  dndStatus: HTMLElement;
  action: HTMLButtonElement;
};

export type SystemDndState = {
  supported: boolean;
  enabled: boolean;
  pending: boolean;
  targetEnabled: boolean;
  ok: boolean;
  message: string;
  shortcutName: string;
};

type PomodoroPanelOptions = {
  api?: PomodoroApi;
  onUpdate?: (state: PomodoroState) => void;
  onDistractionModeChange?: (enabled: boolean, state: PomodoroState | null) => void;
};

const RING_RADIUS = 52;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export class PomodoroPanel {
  private currentState: PomodoroState | null = null;
  private readonly nodes: PomodoroPanelNodes;

  constructor(nodes: PomodoroPanelNodes, private readonly options: PomodoroPanelOptions) {
    this.nodes = nodes;
    this.setup();
  }

  getState() {
    return this.currentState;
  }

  isDistractionModeEnabled() {
    return Boolean(this.nodes.dnd.checked && this.currentState?.mode === "focus");
  }

  setSystemDndDefault(enabled: boolean) {
    this.nodes.dnd.checked = enabled;
    this.nodes.dnd.dispatchEvent(new Event("change"));
  }

  async toggle() {
    if (!this.options.api) return;

    if (this.currentState?.status === "running") {
      await this.options.api.stop();
      return;
    }

    await this.options.api.start({
      focusSeconds: this.getFocusMinutes() * 60,
      systemDnd: this.nodes.dnd.checked,
    });
  }

  update(state: PomodoroState) {
    this.currentState = state;
    this.nodes.panel.dataset.mode = state.mode;
    this.nodes.panel.dataset.status = state.status;
    this.nodes.time.textContent = formatDuration(
      state.status === "running" ? state.remainingSeconds : this.getFocusMinutes() * 60,
    );
    this.nodes.mode.textContent = getModeLabel(state.mode);
    this.nodes.action.textContent = state.status === "running" ? "停止" : "开始";
    this.nodes.focusMinutes.disabled = state.status === "running";

    const ratio =
      state.status === "running" && state.totalSeconds > 0
        ? state.remainingSeconds / state.totalSeconds
        : 1;

    this.setProgress(ratio);
    this.options.onUpdate?.(state);
    this.options.onDistractionModeChange?.(this.isDistractionModeEnabled(), state);
  }

  updateSystemDnd(systemDnd: SystemDndState) {
    this.nodes.panel.dataset.systemDnd = systemDnd.enabled ? "on" : "off";
    this.nodes.panel.dataset.systemDndOk = String(systemDnd.ok);

    if (!systemDnd.supported) {
      this.nodes.dndStatus.textContent = "系统勿扰不可用";
      return;
    }

    if (systemDnd.pending) {
      this.nodes.dndStatus.textContent = "系统勿扰切换中";
      return;
    }

    if (!systemDnd.ok) {
      this.nodes.dndStatus.textContent = "通知切换失败";
      return;
    }

    this.nodes.dndStatus.textContent = systemDnd.enabled ? "系统勿扰已开启" : "系统勿扰待机";
  }

  private setup() {
    this.nodes.progress.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
    this.nodes.progress.style.strokeDashoffset = "0";

    this.nodes.action.addEventListener("click", () => {
      void this.toggle();
    });

    this.nodes.focusMinutes.addEventListener("input", () => {
      if (this.currentState?.status === "running") return;

      this.nodes.time.textContent = formatDuration(this.getFocusMinutes() * 60);
      this.setProgress(1);
    });

    this.nodes.dnd.addEventListener("change", () => {
      this.options.onDistractionModeChange?.(
        this.isDistractionModeEnabled(),
        this.currentState,
      );
    });

    if (!this.options.api) {
      this.nodes.action.disabled = true;
      this.nodes.mode.textContent = "离线";
      return;
    }

    this.options.api.onUpdate((state) => this.update(state));
    void this.options.api.getState().then((state) => this.update(state));
  }

  private getFocusMinutes() {
    const value = Number(this.nodes.focusMinutes.value);

    if (!Number.isFinite(value)) return 25;

    return Math.min(180, Math.max(1, Math.round(value)));
  }

  private setProgress(ratio: number) {
    const normalized = Math.min(1, Math.max(0, ratio));
    this.nodes.progress.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - normalized)}`;
  }
}

export function createPomodoroPanel(options: PomodoroPanelOptions) {
  const panel = document.querySelector<HTMLElement>("#pomodoro-panel");
  const time = document.querySelector<HTMLElement>("#pomodoro-time");
  const mode = document.querySelector<HTMLElement>("#pomodoro-mode");
  const progress = document.querySelector<SVGCircleElement>("#pomodoro-ring-progress");
  const focusMinutes = document.querySelector<HTMLInputElement>("#pomodoro-focus-minutes");
  const dnd = document.querySelector<HTMLInputElement>("#pomodoro-dnd");
  const dndStatus = document.querySelector<HTMLElement>("#pomodoro-dnd-status");
  const action = document.querySelector<HTMLButtonElement>("#pomodoro-action");

  if (!panel || !time || !mode || !progress || !focusMinutes || !dnd || !dndStatus || !action) {
    throw new Error("Pomodoro panel nodes are missing.");
  }

  return new PomodoroPanel(
    {
      panel,
      time,
      mode,
      progress,
      focusMinutes,
      dnd,
      dndStatus,
      action,
    },
    options,
  );
}

export function formatDuration(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const restSeconds = safeSeconds % 60;

  return `${minutes}:${restSeconds.toString().padStart(2, "0")}`;
}

export function getModeLabel(mode: PomodoroMode) {
  switch (mode) {
    case "focus":
      return "专注中";
    case "break":
      return "短休息";
    case "long_break":
      return "长休息";
    default:
      return "待机";
  }
}
