import { Howl, Howler } from "howler";

type MusicTrack = {
  name: string;
  url: string;
};

type MusicPlayerNodes = {
  root: HTMLElement;
  fileInput: HTMLInputElement;
  pickButton: HTMLButtonElement;
  previousButton: HTMLButtonElement;
  playButton: HTMLButtonElement;
  nextButton: HTMLButtonElement;
  loopButton: HTMLButtonElement;
  title: HTMLElement;
  status: HTMLElement;
  progress: HTMLInputElement;
  volume: HTMLInputElement;
};

type MusicPlayerOptions = {
  onSay?: (text: string) => void;
  onReact?: () => void;
};

const SUPPORTED_EXTENSIONS = /\.(mp3|flac|wav|ogg|m4a|aac)$/i;
const VOLUME_STORAGE_KEY = "desktop-pet.music-volume";

export class MusicPlayer {
  private tracks: MusicTrack[] = [];
  private currentIndex = -1;
  private howl: Howl | null = null;
  private progressTimer = 0;
  private loop = false;
  private readonly nodes: MusicPlayerNodes;

  constructor(nodes: MusicPlayerNodes, private readonly options: MusicPlayerOptions = {}) {
    this.nodes = nodes;
    this.setup();
    this.render("待机");
  }

  private setup() {
    const storedVolume = Number(localStorage.getItem(VOLUME_STORAGE_KEY));
    const initialVolume = Number.isFinite(storedVolume) ? storedVolume : Number(this.nodes.volume.value);

    this.nodes.volume.value = String(Math.min(1, Math.max(0, initialVolume)));
    Howler.volume(Number(this.nodes.volume.value));

    this.nodes.pickButton.addEventListener("click", () => {
      this.nodes.fileInput.click();
    });

    this.nodes.fileInput.addEventListener("change", () => {
      const files = Array.from(this.nodes.fileInput.files ?? []);
      void this.loadFiles(files);
    });

    this.nodes.previousButton.addEventListener("click", () => {
      void this.playPrevious();
    });

    this.nodes.playButton.addEventListener("click", () => {
      void this.toggle();
    });

    this.nodes.nextButton.addEventListener("click", () => {
      void this.playNext();
    });

    this.nodes.loopButton.addEventListener("click", () => {
      this.loop = !this.loop;
      this.howl?.loop(this.loop);
      this.nodes.loopButton.classList.toggle("is-active", this.loop);
      this.nodes.loopButton.setAttribute("aria-pressed", String(this.loop));
      this.render(this.loop ? "单曲循环" : "顺序播放");
    });

    this.nodes.volume.addEventListener("input", () => {
      const volume = Number(this.nodes.volume.value);
      Howler.volume(volume);
      localStorage.setItem(VOLUME_STORAGE_KEY, String(volume));
    });

    this.nodes.progress.addEventListener("input", () => {
      if (!this.howl) return;

      const duration = this.howl.duration();
      if (!Number.isFinite(duration) || duration <= 0) return;

      this.howl.seek((Number(this.nodes.progress.value) / 100) * duration);
      this.updateProgress();
    });
  }

  private async loadFiles(files: File[]) {
    const playableFiles = files.filter((file) => {
      return file.type.startsWith("audio/") || SUPPORTED_EXTENSIONS.test(file.name);
    });

    if (playableFiles.length === 0) {
      this.options.onSay?.("没有找到可播放的音频文件。");
      this.render("未找到音频");
      return;
    }

    this.clearTracks();
    this.tracks = playableFiles.map((file) => ({
      name: stripExtension(file.name),
      url: URL.createObjectURL(file),
    }));
    this.currentIndex = 0;
    this.options.onSay?.(`加入 ${this.tracks.length} 首歌。\n我来放第一首。`);
    this.options.onReact?.();
    await this.playCurrent();
  }

  private async toggle() {
    if (this.currentIndex < 0) {
      this.nodes.fileInput.click();
      return;
    }

    if (!this.howl) {
      await this.playCurrent();
      return;
    }

    if (this.howl.playing()) {
      this.howl.pause();
      return;
    }

    this.howl.play();
  }

  private async playPrevious() {
    if (this.tracks.length === 0) return;

    this.currentIndex =
      (this.currentIndex - 1 + this.tracks.length) % this.tracks.length;
    await this.playCurrent();
  }

  private async playNext() {
    if (this.tracks.length === 0) return;

    this.currentIndex = (this.currentIndex + 1) % this.tracks.length;
    await this.playCurrent();
  }

  private async playCurrent() {
    const track = this.tracks[this.currentIndex];
    if (!track) return;

    this.stopCurrentSound();
    this.howl = new Howl({
      src: [track.url],
      html5: true,
      loop: this.loop,
      volume: Number(this.nodes.volume.value),
      onload: () => {
        this.render("准备好了");
      },
      onplay: () => {
        this.startProgressTimer();
        this.render("播放中");
      },
      onpause: () => {
        this.stopProgressTimer();
        this.render("已暂停");
      },
      onstop: () => {
        this.stopProgressTimer();
        this.render("已停止");
      },
      onend: () => {
        this.stopProgressTimer();
        if (!this.loop) {
          void this.playNext();
        }
      },
      onloaderror: (_id, error) => {
        this.stopProgressTimer();
        this.render("加载失败");
        this.options.onSay?.(`这首歌加载失败了。\n${String(error)}`);
      },
      onplayerror: () => {
        this.render("等待点击");
        this.howl?.once("unlock", () => {
          this.howl?.play();
        });
      },
    });

    this.render("加载中");
    this.howl.play();
  }

  private stopCurrentSound() {
    this.stopProgressTimer();

    if (this.howl) {
      this.howl.unload();
      this.howl = null;
    }

    this.nodes.progress.value = "0";
  }

  private clearTracks() {
    this.stopCurrentSound();

    for (const track of this.tracks) {
      URL.revokeObjectURL(track.url);
    }

    this.tracks = [];
    this.currentIndex = -1;
  }

  private startProgressTimer() {
    this.stopProgressTimer();
    this.updateProgress();
    this.progressTimer = window.setInterval(() => {
      this.updateProgress();
    }, 500);
  }

  private stopProgressTimer() {
    if (!this.progressTimer) return;

    window.clearInterval(this.progressTimer);
    this.progressTimer = 0;
  }

  private updateProgress() {
    if (!this.howl) {
      this.nodes.progress.value = "0";
      return;
    }

    const duration = this.howl.duration();
    const seek = this.howl.seek();

    if (!Number.isFinite(duration) || duration <= 0 || typeof seek !== "number") {
      this.nodes.progress.value = "0";
      return;
    }

    this.nodes.progress.value = String(Math.min(100, Math.max(0, (seek / duration) * 100)));
  }

  private render(status: string) {
    const track = this.tracks[this.currentIndex];
    const hasTracks = this.tracks.length > 0;
    const isPlaying = Boolean(this.howl?.playing());

    this.nodes.root.dataset.status = isPlaying ? "playing" : "idle";
    this.nodes.title.textContent = track?.name ?? "未选择音乐";
    this.nodes.status.textContent = hasTracks
      ? `${status} · ${this.currentIndex + 1}/${this.tracks.length}`
      : status;
    this.nodes.playButton.textContent = isPlaying ? "Ⅱ" : "▶";
    this.nodes.previousButton.disabled = !hasTracks;
    this.nodes.nextButton.disabled = !hasTracks;
    this.nodes.progress.disabled = !hasTracks;
  }
}

export function createMusicPlayer(options: MusicPlayerOptions = {}) {
  const root = document.querySelector<HTMLElement>("#music-player");
  const fileInput = document.querySelector<HTMLInputElement>("#music-files");
  const pickButton = document.querySelector<HTMLButtonElement>("#music-pick");
  const previousButton = document.querySelector<HTMLButtonElement>("#music-previous");
  const playButton = document.querySelector<HTMLButtonElement>("#music-play");
  const nextButton = document.querySelector<HTMLButtonElement>("#music-next");
  const loopButton = document.querySelector<HTMLButtonElement>("#music-loop");
  const title = document.querySelector<HTMLElement>("#music-title");
  const status = document.querySelector<HTMLElement>("#music-status");
  const progress = document.querySelector<HTMLInputElement>("#music-progress");
  const volume = document.querySelector<HTMLInputElement>("#music-volume");

  if (
    !root ||
    !fileInput ||
    !pickButton ||
    !previousButton ||
    !playButton ||
    !nextButton ||
    !loopButton ||
    !title ||
    !status ||
    !progress ||
    !volume
  ) {
    throw new Error("Music player nodes are missing.");
  }

  return new MusicPlayer(
    {
      root,
      fileInput,
      pickButton,
      previousButton,
      playButton,
      nextButton,
      loopButton,
      title,
      status,
      progress,
      volume,
    },
    options,
  );
}

function stripExtension(name: string) {
  return name.replace(/\.[^.]+$/, "");
}
