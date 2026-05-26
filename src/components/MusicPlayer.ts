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
  error?: string;
};

type NeteaseLyricResult = {
  ok: boolean;
  lrc?: string;
  tlyric?: string;
  error?: string;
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
const SEARCH_DEBOUNCE_MS = 400;

export class MusicPlayer {
  private queue: NeteaseTrack[] = [];
  private currentIndex = -1;
  private howl: Howl | null = null;
  private progressTimer = 0;
  private loop = false;
  private searchTimer = 0;
  private readonly nodes: MusicPlayerNodes;
  private lyricsLines: { time: number; text: string }[] = [];
  private lyricsTimer = 0;

  constructor(
    nodes: MusicPlayerNodes,
    private readonly options: MusicPlayerOptions = {},
  ) {
    this.nodes = nodes;
    this.setup();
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

    this.nodes.searchInput.addEventListener("focus", () => {
      if (this.nodes.searchInput.value.trim()) {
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
      const duration = this.howl.duration();
      if (!Number.isFinite(duration) || duration <= 0) return;
      this.howl.seek((Number(this.nodes.progress.value) / 100) * duration);
      this.updateProgress();
    });

    document.addEventListener("click", (event) => {
      if (
        !this.nodes.results.hidden &&
        !this.nodes.root.contains(event.target as Node)
      ) {
        this.nodes.results.hidden = true;
      }
    });

    this.loadRecentSongs();
  }

  private async search(keywords: string) {
    if (!keywords) {
      this.nodes.results.hidden = true;
      return;
    }

    const api = window.desktopPet?.netease;
    if (!api) {
      this.showResultsMessage("音乐服务不可用");
      return;
    }

    try {
      const result: NeteaseSearchResult = await api.search(keywords, 1, 20, 0);
      if (!result.ok) {
        this.showResultsMessage(`搜索失败: ${result.error || "未知错误"}`);
        return;
      }

      const tracks = result.data ?? [];
      if (tracks.length === 0) {
        this.showResultsMessage("未找到相关歌曲");
        return;
      }

      this.nodes.results.innerHTML = tracks
        .map(
          (track, idx) => `
        <div class="music-result-item" data-index="${idx}">
          <div class="music-result-cover">${
            track.picUrl
              ? `<img src="${escapeHtml(track.picUrl)}?param=40y40" alt="" loading="lazy" />`
              : "🎵"
          }</div>
          <div class="music-result-meta">
            <span class="music-result-name">${escapeHtml(track.name)}</span>
            <small class="music-result-artist">${escapeHtml(track.artists)}${track.album ? ` · ${escapeHtml(track.album)}` : ""}</small>
          </div>
        </div>
      `,
        )
        .join("");

      this.nodes.results
        .querySelectorAll<HTMLElement>(".music-result-item")
        .forEach((item) => {
          item.addEventListener("click", () => {
            const idx = Number(item.dataset.index);
            if (!Number.isNaN(idx) && tracks[idx]) {
              this.addToQueueAndPlay(tracks[idx]);
              this.nodes.results.hidden = true;
              this.nodes.searchInput.value = "";
            }
          });
        });

      this.nodes.results.hidden = false;
    } catch (error) {
      this.showResultsMessage("搜索出错");
    }
  }

  private showResultsMessage(text: string) {
    this.nodes.results.innerHTML = `<div class="music-result-empty">${escapeHtml(text)}</div>`;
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

    this.stopCurrentSound();

    const api = window.desktopPet?.netease;
    if (!api) {
      this.options.onSay?.("音乐服务不可用");
      return;
    }

    try {
      const urlResult: NeteaseUrlResult = await api.songUrl(track.id, 320000);
      if (!urlResult.ok || !urlResult.url) {
        this.options.onSay?.(
          `获取播放地址失败: ${urlResult.error || "未知错误"}`,
        );
        return;
      }

      this.nodes.title.textContent = track.name;
      this.nodes.artist.textContent = track.artists;
      this.nodes.cover.innerHTML = track.picUrl
        ? `<img src="${escapeHtml(track.picUrl)}?param=80y80" alt="" loading="lazy" />`
        : "🎵";

      this.howl = new Howl({
        src: [urlResult.url],
        html5: true,
        loop: this.loop,
        volume: Number(this.nodes.volume.value),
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
          this.options.onSay?.(`这首歌加载失败了: ${String(error)}`);
          this.render();
        },
        onplayerror: () => {
          this.howl?.once("unlock", () => {
            this.howl?.play();
          });
        },
      });

      this.options.onReact?.();
      this.howl.play();

      void this.loadLyrics(track.id);
    } catch {
      this.options.onSay?.("播放出错");
    }
  }

  private async loadLyrics(songId: string) {
    this.lyricsLines = [];
    this.nodes.lyrics.hidden = true;
    this.nodes.lyrics.innerHTML = "";

    try {
      const api = window.desktopPet?.netease;
      if (!api) return;

      const result: NeteaseLyricResult = await api.lyric(songId);
      if (!result.ok || !result.lrc) return;

      this.lyricsLines = parseLRC(result.lrc);
      if (this.lyricsLines.length > 0) {
        this.nodes.lyrics.hidden = false;
        this.nodes.lyrics.innerHTML = this.lyricsLines
          .map(
            (line, i) =>
              `<div class="music-lyric-line" data-lyric-index="${i}">${escapeHtml(line.text) || "..."}</div>`,
          )
          .join("");
      }
    } catch {
      // Lyrics are non-critical
    }
  }

  private startLyricsTimer() {
    this.stopLyricsTimer();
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
    const seek = this.howl.seek() as number;
    if (typeof seek !== "number") return;

    let activeIdx = -1;
    for (let i = this.lyricsLines.length - 1; i >= 0; i--) {
      if (seek >= this.lyricsLines[i].time) {
        activeIdx = i;
        break;
      }
    }

    this.nodes.lyrics
      .querySelectorAll(".music-lyric-line")
      .forEach((line, idx) => {
        line.classList.toggle("is-active", idx === activeIdx);
      });
  }

  private async toggle() {
    if (this.queue.length === 0) {
      this.nodes.searchInput.focus();
      return;
    }

    if (!this.howl) {
      await this.playCurrent();
      return;
    }

    if (this.howl.playing()) {
      this.howl.pause();
    } else {
      this.howl.play();
    }
  }

  private async playPrevious() {
    if (this.queue.length === 0) return;
    this.currentIndex =
      (this.currentIndex - 1 + this.queue.length) % this.queue.length;
    await this.playCurrent();
  }

  private async playNext() {
    if (this.queue.length === 0) return;
    this.currentIndex = (this.currentIndex + 1) % this.queue.length;
    await this.playCurrent();
  }

  private stopCurrentSound() {
    this.stopProgressTimer();
    this.stopLyricsTimer();

    if (this.howl) {
      this.howl.unload();
      this.howl = null;
    }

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

    const duration = this.howl.duration();
    const seek = this.howl.seek();

    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      typeof seek !== "number"
    ) {
      this.nodes.progress.value = "0";
      return;
    }

    this.nodes.progress.value = String(
      Math.min(100, Math.max(0, (seek / duration) * 100)),
    );
  }

  private render() {
    const hasTracks = this.queue.length > 0;
    const isPlaying = Boolean(this.howl?.playing());

    this.nodes.root.dataset.status = isPlaying ? "playing" : "idle";
    this.nodes.playButton.textContent = isPlaying ? "Ⅱ" : "▶";
    this.nodes.previousButton.disabled = !hasTracks;
    this.nodes.nextButton.disabled = !hasTracks;
    this.nodes.progress.disabled = !hasTracks;
  }

  private saveRecentSongs() {
    try {
      localStorage.setItem(
        RECENT_SONGS_KEY,
        JSON.stringify(this.queue.slice(-50)),
      );
    } catch {
      // ignore
    }
  }

  private loadRecentSongs() {
    try {
      const raw = localStorage.getItem(RECENT_SONGS_KEY);
      if (raw) {
        this.queue = JSON.parse(raw) as NeteaseTrack[];
      }
    } catch {
      // ignore
    }
  }
}

function parseLRC(lrc: string): { time: number; text: string }[] {
  const lines = lrc.split("\n");
  const result: { time: number; text: string }[] = [];
  const timeRegex = /\[(\d{2}):(\d{2}(?:\.\d{2,3})?)\]/g;

  for (const line of lines) {
    const matches = line.match(timeRegex);
    if (!matches) continue;

    const text = line.replace(timeRegex, "").trim();
    if (!text) continue;

    for (const timeStr of matches) {
      const parts = timeStr.slice(1, -1).split(":");
      const minutes = Number(parts[0]);
      const seconds = Number(parts[1]);
      if (!Number.isNaN(minutes) && !Number.isNaN(seconds)) {
        result.push({ time: minutes * 60 + seconds, text });
      }
    }
  }

  result.sort((a, b) => a.time - b.time);
  return result;
}

function escapeHtml(str: string): string {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

export function createMusicPlayer(options: MusicPlayerOptions = {}) {
  const root = document.querySelector<HTMLElement>("#music-player");
  const searchInput = document.querySelector<HTMLInputElement>("#music-search");
  const results = document.querySelector<HTMLElement>("#music-results");
  const cover = document.querySelector<HTMLElement>("#music-cover");
  const title = document.querySelector<HTMLElement>("#music-title");
  const artist = document.querySelector<HTMLElement>("#music-artist");
  const previousButton =
    document.querySelector<HTMLButtonElement>("#music-previous");
  const playButton =
    document.querySelector<HTMLButtonElement>("#music-play");
  const nextButton =
    document.querySelector<HTMLButtonElement>("#music-next");
  const loopButton =
    document.querySelector<HTMLButtonElement>("#music-loop");
  const progress =
    document.querySelector<HTMLInputElement>("#music-progress");
  const volume =
    document.querySelector<HTMLInputElement>("#music-volume");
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
