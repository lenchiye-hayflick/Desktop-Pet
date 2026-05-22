const DEFAULT_OPTIONS = {
  focusSeconds: 25 * 60,
  breakSeconds: 5 * 60,
  longBreakSeconds: 15 * 60,
  roundsBeforeLongBreak: 4,
};

class PomodoroTimer {
  constructor(emit) {
    this.emit = emit;
    this.options = { ...DEFAULT_OPTIONS };
    this.interval = null;
    this.state = this.createIdleState();
  }

  start(options = {}) {
    this.options = {
      ...DEFAULT_OPTIONS,
      ...sanitizeOptions(options),
    };

    this.clear();
    this.startPhase("focus", this.options.focusSeconds, {
      round: 1,
      message: "开始专注啦。",
    });

    return this.getState();
  }

  stop() {
    this.clear();
    this.state = this.createIdleState({
      round: this.state.round,
      message: "番茄钟已停止。",
    });
    this.emitUpdate();

    return this.getState();
  }

  getState() {
    return { ...this.state };
  }

  startPhase(mode, totalSeconds, patch = {}) {
    const now = Date.now();
    const durationMs = totalSeconds * 1000;

    this.state = {
      mode,
      status: "running",
      round: patch.round ?? this.state.round,
      remainingSeconds: totalSeconds,
      totalSeconds,
      startedAt: now,
      endsAt: now + durationMs,
      message: patch.message ?? "",
    };

    this.emitUpdate();

    this.interval = setInterval(() => {
      this.tick();
    }, 1000);
  }

  tick() {
    if (this.state.status !== "running") return;

    const remainingSeconds = Math.max(
      0,
      Math.ceil((this.state.endsAt - Date.now()) / 1000),
    );

    if (remainingSeconds > 0) {
      this.state = {
        ...this.state,
        remainingSeconds,
        message: "",
      };
      this.emitUpdate();
      return;
    }

    this.advancePhase();
  }

  advancePhase() {
    const previous = this.state;
    this.clear();

    if (previous.mode === "focus") {
      const round = previous.round;
      const longBreakDue = round % this.options.roundsBeforeLongBreak === 0;

      this.startPhase(
        longBreakDue ? "long_break" : "break",
        longBreakDue ? this.options.longBreakSeconds : this.options.breakSeconds,
        {
          round,
          message: longBreakDue ? "辛苦啦，休息久一点。" : "歇会儿吧。",
        },
      );
      return;
    }

    this.startPhase("focus", this.options.focusSeconds, {
      round: previous.round + 1,
      message: "休息结束，回到专注时间。",
    });
  }

  emitUpdate() {
    this.emit(this.getState());
  }

  clear() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  createIdleState(patch = {}) {
    return {
      mode: "idle",
      status: "stopped",
      round: patch.round ?? 0,
      remainingSeconds: 0,
      totalSeconds: 0,
      startedAt: null,
      endsAt: null,
      message: patch.message ?? "",
    };
  }
}

function sanitizeOptions(options) {
  const sanitized = {};

  for (const key of Object.keys(DEFAULT_OPTIONS)) {
    const value = Number(options[key]);

    if (Number.isFinite(value) && value > 0) {
      sanitized[key] = Math.floor(value);
    }
  }

  return sanitized;
}

module.exports = {
  PomodoroTimer,
};
