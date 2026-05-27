import { Howl, Howler } from "howler";

type NeteaseTrack = {
  id: string;
  name: string;
  artists: string;
  album: string;
  picUrl: string;
  duration?: number;
};

type NeteaseSearchResult = {
  ok: boolean;
  data?: NeteaseTrack[];
  error?: string;
};

type NeteaseUrlResult = {
  ok: boolean;
  url?: string;
  sourceUrl?: string;
  format?: string;
  error?: string;
};

type NeteaseLyricResult = {
  ok: boolean;
  lrc?: string;
  tlyric?: string;
  error?: string;
};

type NeteaseApi = {
  search(keywords: string, type?: number, limit?: number, offset?: number): Promise<NeteaseSearchResult>;
  songUrl(songId: string, br?: number): Promise<NeteaseUrlResult>;
  lyric(songId: string): Promise<NeteaseLyricResult>;
};

type MusicPlayerNodes = {
  root: HTMLElement;
  searchInput: HTMLInputElement;
  results: HTMLElement;
  cover: HTMLElement;
  title: HTMLElement;
  artist: HTMLElement;
  previousButton: HTMLButtonElement;
  playButton: HTMLButtonElement;
  nextButton: HTMLButtonElement;
  loopButton: HTMLButtonElement;
  progress: HTMLInputElement;
  volume: HTMLInputElement;
  lyrics: HTMLElement;
};

type MusicPlayerOptions = {
  onSay?: (text: string) => void;
  onReact?: () => void;
};

const VOLUME_STORAGE_KEY = "desktop-pet.music-volume";
const RECENT_SONGS_KEY = "desktop-pet.recent-songs";
const SEARCH_DEBOUNCE_MS = 420;

export class MusicPlayer {
  private queue: NeteaseTrack[] = [];
  private currentIndex = -1;
  private howl: Howl | null = null;
  private progressTimer = 0;
  private lyricsTimer = 0;
  private searchTimer = 0;
  private loop = false;
  private lyricsLines: { time: number; text: string }[] = [];
  private activeLyricIndex = -1;
  private readonly nodes: MusicPlayerNodes;

  constructor(nodes: MusicPlayerNodes, private readonly options: MusicPlayerOptions = {}) {
    this.nodes = nodes;
    this.setup();
    this.loadRecentSongs();
    this.render();
  }

  private setup() {
    const storedVolume = Number(localStorage.getItem(VOLUME_STORAGE_KEY));
    const initialVolume = Number.isFinite(storedVolume)
      ? storedVolume
      : Number(this.nodes.volume.value);

    this.nodes.volume.value = String(Math.min(1, Math.max(0, initialVolume)));
    Howler.volume(Number(this.nodes.volume.value));

    this.nodes.searchInput.addEventListener("input", () => {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => {
        void this.search(this.nodes.searchInput.value.trim());
      }, SEARCH_DEBOUNCE_MS);
    });

    this.nodes.searchInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;

      event.preventDefault();
      void this.search(this.nodes.searchInput.value.trim());
    });

    this.nodes.searchInput.addEventListener("focus", () => {
      if (this.nodes.results.textContent?.trim()) {
        this.nodes.results.hidden = false;
      }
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
      this.options.onSay?.(this.loop ? "单曲循环" : "顺序播放");
    });

    this.nodes.volume.addEventListener("input", () => {
      const volume = Number(this.nodes.volume.value);
      Howler.volume(volume);
      localStorage.setItem(VOLUME_STORAGE_KEY, String(volume));
    });

    this.nodes.progress.addEventListener("input", () => {
      if (!this.howl) return;

      const duration = this.getDurationSeconds();
      if (!Number.isFinite(duration) || duration <= 0) return;

      this.howl.seek((Number(this.nodes.progress.value) / 100) * duration);
      this.updateProgress();
      this.updateLyrics();
    });

    document.addEventListener("click", (event) => {
      if (!this.nodes.results.hidden && !this.nodes.root.contains(event.target as Node)) {
        this.nodes.results.hidden = true;
      }
    });
  }

  private async search(keywords: string) {
    if (!keywords) {
      this.nodes.results.hidden = true;
      return;
    }

    const api = getNeteaseApi();
    if (!api) {
      this.showResultsMessage("网易云音乐服务没有接上。");
      return;
    }

    this.showResultsMessage("搜索中...");

    try {
      const result = await api.search(keywords, 1, 20, 0);

      if (!result.ok) {
        this.showResultsMessage(`搜索失败：${result.error ?? "未知错误"}`);
        return;
      }

      const tracks = result.data ?? [];
      if (tracks.length === 0) {
        this.showResultsMessage("没有找到相关歌曲。");
        return;
      }

      this.renderResults(tracks);
    } catch (error) {
      this.showResultsMessage(error instanceof Error ? error.message : "搜索出错。");
    }
  }

  private renderResults(tracks: NeteaseTrack[]) {
    this.nodes.results.replaceChildren(
      ...tracks.map((track) => {
        const button = document.createElement("button");
        const cover = document.createElement("span");
        const meta = document.createElement("span");
        const name = document.createElement("span");
        const artist = document.createElement("small");

        button.type = "button";
        button.className = "music-result-item";
        cover.className = "music-result-cover";
        meta.className = "music-result-meta";
        name.className = "music-result-name";
        artist.className = "music-result-artist";
        name.textContent = track.name;
        artist.textContent = [track.artists, track.album].filter(Boolean).join(" · ");

        if (track.picUrl) {
          const image = document.createElement("img");
          image.src = `${track.picUrl}?param=80y80`;
          image.alt = "";
          image.loading = "lazy";
          cover.append(image);
        } else {
          cover.textContent = "♪";
        }

        meta.append(name, artist);
        button.append(cover, meta);
        button.addEventListener("click", () => {
          this.addToQueueAndPlay(track);
          this.nodes.results.hidden = true;
          this.nodes.searchInput.value = "";
        });

        return button;
      }),
    );
    this.nodes.results.hidden = false;
  }

  private showResultsMessage(text: string) {
    const node = document.createElement("div");

    node.className = "music-result-empty";
    node.textContent = text;
    this.nodes.results.replaceChildren(node);
    this.nodes.results.hidden = false;
  }

  private addToQueueAndPlay(track: NeteaseTrack) {
    this.queue.push(track);
    this.currentIndex = this.queue.length - 1;
    this.saveRecentSongs();
    void this.playCurrent();
  }

  private async playCurrent() {
    const track = this.queue[this.currentIndex];
    if (!track) return;

    const api = getNeteaseApi();
    if (!api) {
      this.options.onSay?.("网易云音乐服务没有接上。");
      return;
    }

    this.stopCurrentSound();
    this.renderTrack(track, "获取播放地址");

    try {
      const urlResult = await api.songUrl(track.id, 320000);

      if (!urlResult.ok || !urlResult.url) {
        this.renderTrack(track, "无法播放");
        this.options.onSay?.(urlResult.error ?? "没有拿到播放地址。");
        return;
      }

      this.howl = new Howl({
        src: [urlResult.url],
        format: [normalizeAudioFormat(urlResult.format ?? urlResult.sourceUrl ?? urlResult.url)],
        html5: true,
        loop: this.loop,
        volume: Number(this.nodes.volume.value),
        onload: () => {
          this.renderTrack(track, "准备好了");
        },
        onplay: () => {
          this.startProgressTimer();
          this.startLyricsTimer();
          this.render();
        },
        onpause: () => {
          this.stopProgressTimer();
          this.stopLyricsTimer();
          this.render();
        },
        onstop: () => {
          this.stopProgressTimer();
          this.stopLyricsTimer();
          this.render();
        },
        onend: () => {
          this.stopProgressTimer();
          this.stopLyricsTimer();
          if (!this.loop) {
            void this.playNext();
          }
        },
        onloaderror: (_id, error) => {
          this.stopProgressTimer();
          this.stopLyricsTimer();
          this.renderTrack(track, "加载失败");
          this.options.onSay?.(`这首歌加载失败了。\n${String(error)}`);
        },
        onplayerror: (_id, error) => {
          this.renderTrack(track, "等待点击");
          this.options.onSay?.(`播放被系统拦住了，再点一次播放。\n${String(error ?? "")}`.trim());
          this.howl?.once("unlock", () => {
            this.howl?.play();
          });
        },
      });

      this.options.onSay?.(`开始播放：${track.name}`);
      this.options.onReact?.();
      this.howl.play();
      void this.loadLyrics(track.id);
    } catch (error) {
      this.renderTrack(track, "播放出错");
      this.options.onSay?.(error instanceof Error ? error.message : "播放出错。");
    }
  }

  private async loadLyrics(songId: string) {
    this.lyricsLines = [];
    this.activeLyricIndex = -1;
    this.nodes.lyrics.hidden = true;
    this.nodes.lyrics.scrollTop = 0;
    this.nodes.lyrics.replaceChildren();

    const api = getNeteaseApi();
    if (!api) return;

    try {
      const result = await api.lyric(songId);
      if (!result.ok || !result.lrc) return;

      this.lyricsLines = parseLrc(result.lrc);
      if (this.lyricsLines.length === 0) return;

      this.nodes.lyrics.replaceChildren(
        ...this.lyricsLines.map((line, index) => {
          const node = document.createElement("div");

          node.className = "music-lyric-line";
          node.dataset.lyricIndex = String(index);
          node.textContent = line.text || "...";

          return node;
        }),
      );
      this.nodes.lyrics.hidden = false;
      this.updateLyrics();
    } catch {
      // Lyrics are helpful, but playback should not depend on them.
    }
  }

  private async toggle() {
    if (this.queue.length === 0) {
      this.nodes.searchInput.focus();
      this.options.onSay?.("先搜一首歌吧。");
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
    if (this.queue.length === 0) return;

    this.currentIndex = (this.currentIndex - 1 + this.queue.length) % this.queue.length;
    await this.playCurrent();
  }

  private async playNext() {
    if (this.queue.length === 0) return;

    this.currentIndex = (this.currentIndex + 1) % this.queue.length;
    await this.playCurrent();
  }

  private renderTrack(track: NeteaseTrack, status: string) {
    this.nodes.title.textContent = track.name || "未选择音乐";
    this.nodes.artist.textContent = [status, track.artists].filter(Boolean).join(" · ");

    if (track.picUrl) {
      const image = document.createElement("img");
      image.src = `${track.picUrl}?param=120y120`;
      image.alt = "";
      image.loading = "lazy";
      this.nodes.cover.replaceChildren(image);
    } else {
      this.nodes.cover.textContent = "♪";
    }
  }

  private render() {
    const hasTracks = this.queue.length > 0;
    const isPlaying = Boolean(this.howl?.playing());
    const track = this.queue[this.currentIndex];

    this.nodes.root.dataset.status = isPlaying ? "playing" : "idle";
    this.nodes.playButton.textContent = isPlaying ? "Ⅱ" : "▶";
    this.nodes.previousButton.disabled = !hasTracks;
    this.nodes.nextButton.disabled = !hasTracks;
    this.nodes.progress.disabled = !hasTracks;

    if (track) {
      this.renderTrack(track, isPlaying ? "播放中" : "已暂停");
    }
  }

  private stopCurrentSound() {
    this.stopProgressTimer();
    this.stopLyricsTimer();

    if (this.howl) {
      this.howl.unload();
      this.howl = null;
    }

    this.activeLyricIndex = -1;
    this.nodes.progress.value = "0";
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

    const duration = this.getDurationSeconds();
    const seek = this.howl.seek();

    if (!Number.isFinite(duration) || duration <= 0 || typeof seek !== "number") {
      this.nodes.progress.value = "0";
      return;
    }

    this.nodes.progress.value = String(Math.min(100, Math.max(0, (seek / duration) * 100)));
  }

  private startLyricsTimer() {
    this.stopLyricsTimer();
    this.updateLyrics();
    this.lyricsTimer = window.setInterval(() => {
      this.updateLyrics();
    }, 300);
  }

  private stopLyricsTimer() {
    if (!this.lyricsTimer) return;

    window.clearInterval(this.lyricsTimer);
    this.lyricsTimer = 0;
  }

  private updateLyrics() {
    if (!this.howl || this.lyricsLines.length === 0) return;

    const seek = this.howl.seek();
    if (typeof seek !== "number") return;

    let activeIndex = -1;
    for (let index = this.lyricsLines.length - 1; index >= 0; index -= 1) {
      if (seek >= this.lyricsLines[index].time) {
        activeIndex = index;
        break;
      }
    }

    if (activeIndex === this.activeLyricIndex) return;

    this.activeLyricIndex = activeIndex;

    const lyricNodes = Array.from(
      this.nodes.lyrics.querySelectorAll<HTMLElement>(".music-lyric-line"),
    );

    lyricNodes.forEach((node, index) => {
      node.classList.toggle("is-active", index === activeIndex);
    });

    lyricNodes[activeIndex]?.scrollIntoView({
      behavior: "smooth",
      block: "center",
      inline: "nearest",
    });
  }

  private getDurationSeconds() {
    const howlDuration = this.howl?.duration();

    if (Number.isFinite(howlDuration) && Number(howlDuration) > 0) {
      return Number(howlDuration);
    }

    const fallbackDuration = Number(this.queue[this.currentIndex]?.duration ?? 0) / 1000;

    return Number.isFinite(fallbackDuration) && fallbackDuration > 0 ? fallbackDuration : 0;
  }

  private saveRecentSongs() {
    try {
      localStorage.setItem(RECENT_SONGS_KEY, JSON.stringify(this.queue.slice(-50)));
    } catch {
      // Ignore storage failures.
    }
  }

  private loadRecentSongs() {
    try {
      const raw = localStorage.getItem(RECENT_SONGS_KEY);
      if (!raw) return;

      const tracks = JSON.parse(raw) as NeteaseTrack[];
      this.queue = tracks.filter((track) => track?.id && track?.name);
      this.currentIndex = this.queue.length > 0 ? this.queue.length - 1 : -1;
      const track = this.queue[this.currentIndex];
      if (track) {
        this.renderTrack(track, "待机");
      }
    } catch {
      // Ignore broken recent-song cache.
    }
  }
}

export function createMusicPlayer(options: MusicPlayerOptions = {}) {
  const root = document.querySelector<HTMLElement>("#music-player");
  const searchInput = document.querySelector<HTMLInputElement>("#music-search");
  const results = document.querySelector<HTMLElement>("#music-results");
  const cover = document.querySelector<HTMLElement>("#music-cover");
  const title = document.querySelector<HTMLElement>("#music-title");
  const artist = document.querySelector<HTMLElement>("#music-artist");
  const previousButton = document.querySelector<HTMLButtonElement>("#music-previous");
  const playButton = document.querySelector<HTMLButtonElement>("#music-play");
  const nextButton = document.querySelector<HTMLButtonElement>("#music-next");
  const loopButton = document.querySelector<HTMLButtonElement>("#music-loop");
  const progress = document.querySelector<HTMLInputElement>("#music-progress");
  const volume = document.querySelector<HTMLInputElement>("#music-volume");
  const lyrics = document.querySelector<HTMLElement>("#music-lyrics");

  if (
    !root ||
    !searchInput ||
    !results ||
    !cover ||
    !title ||
    !artist ||
    !previousButton ||
    !playButton ||
    !nextButton ||
    !loopButton ||
    !progress ||
    !volume ||
    !lyrics
  ) {
    throw new Error("Music player nodes are missing.");
  }

  return new MusicPlayer(
    {
      root,
      searchInput,
      results,
      cover,
      title,
      artist,
      previousButton,
      playButton,
      nextButton,
      loopButton,
      progress,
      volume,
      lyrics,
    },
    options,
  );
}

function parseLrc(lrc: string) {
  const lines = lrc.split("\n");
  const parsed: { time: number; text: string }[] = [];
  const timeRegex = /\[(\d{2}):(\d{2}(?:\.\d{2,3})?)\]/g;

  for (const line of lines) {
    const matches = line.match(timeRegex);
    if (!matches) continue;

    const text = line.replace(timeRegex, "").trim();

    for (const timeText of matches) {
      const [minuteText, secondText] = timeText.slice(1, -1).split(":");
      const minutes = Number(minuteText);
      const seconds = Number(secondText);

      if (Number.isFinite(minutes) && Number.isFinite(seconds)) {
        parsed.push({
          time: minutes * 60 + seconds,
          text,
        });
      }
    }
  }

  return parsed.sort((a, b) => a.time - b.time);
}

function normalizeAudioFormat(value: string) {
  const text = String(value || "").toLowerCase();
  const match =
    text.match(/\b(mp3|m4a|aac|flac|wav|ogg)\b/) ??
    text.match(/\.(mp3|m4a|aac|flac|wav|ogg)(?:[?#/]|$)/);

  return match?.[1] ?? "mp3";
}

function getNeteaseApi() {
  return (window as Window & { desktopPet?: { netease?: NeteaseApi } }).desktopPet?.netease;
}
