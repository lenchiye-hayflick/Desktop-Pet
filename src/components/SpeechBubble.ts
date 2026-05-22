type SpeakOptions = {
  duration?: number;
};

const DEFAULT_DURATION = 2800;

export class SpeechBubble {
  private hideTimer = 0;

  constructor(private readonly element: HTMLDivElement) {}

  say(text: string, options: SpeakOptions = {}) {
    window.clearTimeout(this.hideTimer);

    this.element.textContent = text;
    this.element.classList.add("is-visible");

    const duration = options.duration ?? DEFAULT_DURATION;

    if (duration > 0) {
      this.hideTimer = window.setTimeout(() => {
        this.hide();
      }, duration);
    }
  }

  hide() {
    window.clearTimeout(this.hideTimer);
    this.element.classList.remove("is-visible");
  }
}
