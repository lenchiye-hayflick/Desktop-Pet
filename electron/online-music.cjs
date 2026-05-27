const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const DEFAULT_LIMIT = 8;
const DEFAULT_TIMEOUT_MS = 12000;
const execFileAsync = promisify(execFile);

const NATIVE_MUSIC_CLIENTS = {
  "netease-app": {
    label: "网易云音乐",
    appName: "NeteaseMusic",
    bundleId: "com.netease.163music",
    appPaths: ["/Applications/NeteaseMusic.app", "/Applications/网易云音乐.app"],
  },
  "qqmusic-app": {
    label: "QQ 音乐",
    appName: "QQMusic",
    bundleId: "com.tencent.QQMusicMac",
    appPaths: ["/Applications/QQMusic.app", "/Applications/QQ音乐.app"],
  },
};

async function searchOnlineMusic(settings, query, options = {}) {
  const normalizedQuery = String(query ?? "").trim();

  if (!normalizedQuery) {
    return {
      ok: false,
      error: "请输入歌曲名或音频链接。",
      tracks: [],
    };
  }

  const online = settings?.music?.online ?? {};
  const provider = online.provider || "netease-compatible";

  if (isNativeMusicProvider(provider)) {
    if (canOpenWithNativeClient(provider, normalizedQuery)) {
      return searchNativeMusic(provider, normalizedQuery);
    }

    if (!isHttpUrl(normalizedQuery)) {
      const client = NATIVE_MUSIC_CLIENTS[provider];

      return {
        ok: false,
        error:
          `${client.label}没有公开后台搜索接口，不能把普通歌名直接变成桌宠内的播放流。` +
          "要在桌宠里播放并显示进度，请切换到兼容 API 源，或输入可直接播放的音频 URL。",
        tracks: [],
      };
    }
  }

  if (isHttpUrl(normalizedQuery)) {
    return {
      ok: true,
      tracks: [
        {
          id: normalizedQuery,
          name: getNameFromUrl(normalizedQuery),
          artist: "在线音频",
          provider: "direct",
          url: normalizedQuery,
        },
      ],
    };
  }

  if (!online.enabled) {
    return {
      ok: false,
      error: "音乐外部源还没有开启，请先在设置里打开并保存。",
      tracks: [],
    };
  }

  if (!online.baseUrl) {
    return {
      ok: false,
      error: "请先在设置里填写在线音乐 API Base URL。",
      tracks: [],
    };
  }

  try {
    const payload = await fetchJson(
      buildSearchUrl(provider, online.baseUrl, normalizedQuery, options.limit ?? DEFAULT_LIMIT),
      options.timeoutMs ?? online.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );

    return {
      ok: true,
      tracks: normalizeSearchPayload(provider, payload).slice(0, options.limit ?? DEFAULT_LIMIT),
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      tracks: [],
    };
  }
}

async function resolveOnlineMusic(settings, track, options = {}) {
  if (!track) {
    return {
      ok: false,
      error: "没有选择歌曲。",
    };
  }

  if (track.url && isHttpUrl(track.url)) {
    return {
      ok: true,
      track,
      url: track.url,
    };
  }

  const online = settings?.music?.online ?? {};
  const provider = track.provider || online.provider || "netease-compatible";

  if (isNativeMusicProvider(provider)) {
    return resolveNativeMusic(provider, track);
  }

  if (!online.enabled) {
    return {
      ok: false,
      error: "音乐外部源还没有开启，请先在设置里打开并保存。",
    };
  }

  if (!online.baseUrl) {
    return {
      ok: false,
      error: "请先在设置里填写在线音乐 API Base URL。",
    };
  }

  try {
    const payload = await fetchJson(
      buildResolveUrl(provider, online.baseUrl, track),
      options.timeoutMs ?? online.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );
    const url = normalizeResolvePayload(provider, payload, track);

    if (!url) {
      return {
        ok: false,
        error: "没有拿到可播放链接，可能需要登录、会员权限，或这首歌受版权限制。",
      };
    }

    return {
      ok: true,
      track: {
        ...track,
        url,
      },
      url,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function searchNativeMusic(provider, query) {
  const client = NATIVE_MUSIC_CLIENTS[provider];
  const name = isHttpUrl(query)
    ? `用${client.label}打开分享链接`
    : `用${client.label}播放：${query}`;

  return {
    ok: true,
    tracks: [
      {
        id: query,
        name,
        artist: "本机客户端外部播放",
        provider,
        external: true,
        sourceQuery: query,
      },
    ],
  };
}

async function resolveNativeMusic(provider, track) {
  const client = NATIVE_MUSIC_CLIENTS[provider];
  const query = String(track.sourceQuery ?? track.id ?? track.url ?? track.name ?? "").trim();

  if (!client) {
    return {
      ok: false,
      error: "暂不支持这个本机音乐客户端。",
    };
  }

  if (!query) {
    return {
      ok: false,
      error: "没有可交给音乐客户端的歌曲名或链接。",
    };
  }

  if (process.platform !== "darwin") {
    return {
      ok: false,
      error: "本机网易云 / QQ 音乐唤起目前只实现了 macOS。",
    };
  }

  try {
    const deepLink = buildNativeDeepLink(provider, query);

    if (deepLink) {
      await openTargetInBackground(deepLink);
    } else if (isHttpUrl(query) && isNativeMusicUrl(provider, query)) {
      await openTargetWithNativeClient(client, query, true);
    } else {
      return {
        ok: false,
        external: true,
        track,
        error:
          `${client.label}没有公开“后台搜索并把音频流交给桌宠”的接口。` +
          "要在桌宠内播放并显示进度，请切换到兼容 API 源或输入可播放音频 URL。",
      };
    }

    return {
      ok: true,
      external: true,
      track,
      message: `已在后台交给${client.label}处理，音频仍由客户端播放。`,
    };
  } catch (error) {
    return {
      ok: false,
      error: getNativeMusicErrorMessage(client, query, error),
    };
  }
}

function buildSearchUrl(provider, baseUrl, query, limit) {
  const url = new URL(`${normalizeBaseUrl(baseUrl)}/search`);

  if (provider === "qq-compatible") {
    url.searchParams.set("key", query);
    url.searchParams.set("pageSize", String(limit));
    return url;
  }

  if (provider === "custom-compatible") {
    url.searchParams.set("q", query);
    url.searchParams.set("limit", String(limit));
    return url;
  }

  url.searchParams.set("keywords", query);
  url.searchParams.set("limit", String(limit));
  return url;
}

function buildResolveUrl(provider, baseUrl, track) {
  const url = new URL(`${normalizeBaseUrl(baseUrl)}/song/url`);

  url.searchParams.set("id", String(track.id));

  if (provider === "netease-compatible") {
    url.searchParams.set("br", "320000");
  }

  return url;
}

function normalizeSearchPayload(provider, payload) {
  if (provider === "netease-compatible") {
    return normalizeNeteaseSearch(payload);
  }

  if (provider === "qq-compatible") {
    return normalizeQqSearch(payload);
  }

  return normalizeCustomSearch(payload, provider);
}

function normalizeNeteaseSearch(payload) {
  const songs = payload?.result?.songs ?? payload?.songs ?? payload?.data?.songs ?? [];

  return songs.map((song) => ({
    id: String(song.id ?? song.songId ?? ""),
    name: song.name ?? song.songName ?? "未知歌曲",
    artist: joinArtists(song.artists ?? song.ar ?? song.singers),
    album: song.album?.name ?? song.al?.name ?? "",
    provider: "netease-compatible",
    url: firstHttpUrl(song.url, song.playUrl),
  })).filter((track) => track.id || track.url);
}

function normalizeQqSearch(payload) {
  const songs =
    payload?.data?.list ??
    payload?.data?.song?.list ??
    payload?.data?.song?.itemlist ??
    payload?.list ??
    [];

  return songs.map((song) => ({
    id: String(song.songmid ?? song.mid ?? song.songid ?? song.id ?? ""),
    name: song.songname ?? song.name ?? song.title ?? "未知歌曲",
    artist: joinArtists(song.singer ?? song.singers ?? song.artist),
    album: song.albumname ?? song.album?.name ?? "",
    provider: "qq-compatible",
    url: firstHttpUrl(song.url, song.playUrl),
  })).filter((track) => track.id || track.url);
}

function normalizeCustomSearch(payload, provider) {
  const tracks = payload?.tracks ?? payload?.data?.tracks ?? payload?.data ?? payload?.result ?? [];

  return (Array.isArray(tracks) ? tracks : []).map((track) => ({
    id: String(track.id ?? track.mid ?? track.songmid ?? track.url ?? ""),
    name: track.name ?? track.title ?? track.songname ?? "未知歌曲",
    artist: Array.isArray(track.artist) ? track.artist.join(" / ") : track.artist ?? "",
    album: track.album ?? "",
    provider,
    url: firstHttpUrl(track.url, track.playUrl, track.src),
  })).filter((track) => track.id || track.url);
}

function normalizeResolvePayload(provider, payload, track) {
  if (provider === "netease-compatible") {
    return firstHttpUrl(
      payload?.data?.[0]?.url,
      payload?.data?.url,
      payload?.url,
      payload?.data?.[String(track.id)],
    );
  }

  if (provider === "qq-compatible") {
    return firstHttpUrl(
      payload?.data?.url,
      payload?.data?.[String(track.id)],
      payload?.data?.[0]?.url,
      payload?.url,
      payload?.result,
    );
  }

  return firstHttpUrl(
    payload?.url,
    payload?.data?.url,
    payload?.data?.[String(track.id)],
    payload?.track?.url,
  );
}

async function fetchJson(url, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
      },
    });
    const text = await response.text();

    if (!response.ok) {
      throw new Error(`在线音乐请求失败：HTTP ${response.status}`);
    }

    try {
      return JSON.parse(text);
    } catch {
      throw new Error("在线音乐 API 没有返回 JSON。");
    }
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("在线音乐请求超时。");
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function buildNativeDeepLink(provider, query) {
  const text = String(query ?? "").trim();

  if (provider === "netease-app") {
    if (text.startsWith("orpheus:")) return text;

    const songId = extractNeteaseSongId(text);

    if (songId) {
      return `orpheus://song/${songId}`;
    }
  }

  if (provider === "qqmusic-app" && text.startsWith("qqmusicmac:")) {
    return text;
  }

  return "";
}

function openTargetInBackground(target) {
  return execFileAsync("/usr/bin/open", ["-g", target], {
    timeout: 5000,
  });
}

function openTargetWithNativeClient(client, target, background = false) {
  const args = client.bundleId
    ? ["-b", client.bundleId, target]
    : ["-a", client.appName, target];

  if (background) {
    args.unshift("-g");
  }

  return execFileAsync("/usr/bin/open", args, {
    timeout: 5000,
  });
}

function getNativeMusicErrorMessage(client, query, error) {
  const rawMessage = error instanceof Error ? error.message : String(error);

  if (
    rawMessage.includes("not allowed assistive access") ||
    rawMessage.includes("System Events got an error") ||
    rawMessage.includes("-25211")
  ) {
    return `已尝试打开${client.label}，但 macOS 没给桌宠“辅助功能/自动化”权限，不能自动输入搜索词。请在系统设置里授权后重试，或手动搜索：${query}`;
  }

  if (rawMessage.includes("Unable to find application") || rawMessage.includes("cannot find")) {
    return `没有找到${client.label}客户端，请先安装并登录后再试。`;
  }

  return `${client.label}唤起失败：${rawMessage}`;
}

function extractNeteaseSongId(value) {
  const text = String(value ?? "").trim();

  if (/^\d{4,}$/.test(text)) return text;

  try {
    const url = new URL(text.replace("/#/", "/"));
    const id = url.searchParams.get("id");

    if (id && /^\d+$/.test(id)) return id;
  } catch {
    return "";
  }

  return "";
}

function isNativeMusicProvider(provider) {
  return Object.prototype.hasOwnProperty.call(NATIVE_MUSIC_CLIENTS, provider);
}

function canOpenWithNativeClient(provider, value) {
  return Boolean(buildNativeDeepLink(provider, value) || isNativeMusicUrl(provider, value));
}

function isNativeMusicUrl(provider, value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();

    if (provider === "netease-app") {
      return host.includes("music.163.com") || url.protocol === "orpheus:";
    }

    if (provider === "qqmusic-app") {
      return host.includes("y.qq.com") || url.protocol === "qqmusicmac:";
    }
  } catch {
    return false;
  }

  return false;
}

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl ?? "").trim().replace(/\/+$/, "");
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function getNameFromUrl(value) {
  try {
    const url = new URL(value);
    const filename = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "在线音频");

    return filename.replace(/\.[^.]+$/, "") || "在线音频";
  } catch {
    return "在线音频";
  }
}

function joinArtists(value) {
  if (!value) return "";

  if (typeof value === "string") return value;

  if (Array.isArray(value)) {
    return value
      .map((artist) => {
        if (typeof artist === "string") return artist;
        return artist.name ?? artist.title ?? "";
      })
      .filter(Boolean)
      .join(" / ");
  }

  return value.name ?? "";
}

function firstHttpUrl(...values) {
  return values.find((value) => typeof value === "string" && isHttpUrl(value)) ?? "";
}

module.exports = {
  searchOnlineMusic,
  resolveOnlineMusic,
};
