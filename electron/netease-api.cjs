const ncm = require("NeteaseCloudMusicApi");

function withCookie(cookie) {
  return cookie ? { cookie } : {};
}

async function search(keywords, type = 1, limit = 20, offset = 0, cookie = "") {
  try {
    const response = await ncm.cloudsearch({
      keywords: String(keywords ?? "").trim(),
      type: Number(type),
      limit: Number(limit),
      offset: Number(offset),
      crypto: "weapi",
      ...withCookie(cookie),
    });
    const songs = response.body?.result?.songs ?? [];

    return {
      ok: true,
      data: songs.map(normalizeSong).filter((song) => song.id),
    };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function songUrl(songId, br = 320000, cookie = "") {
  try {
    const response = await ncm.song_url({
      id: String(songId),
      br: Number(br),
      crypto: "weapi",
      ...withCookie(cookie),
    });
    const item = response.body?.data?.[0];
    const url = item?.url ?? "";

    if (!url) {
      return {
        ok: false,
        error: item?.freeTrialInfo
          ? "这首歌只有试听片段，暂时不能完整播放。"
          : "没有拿到播放地址，可能需要登录、会员权限，或歌曲受版权限制。",
      };
    }

    return {
      ok: true,
      url,
      format: inferAudioFormat(item),
    };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function lyric(songId, cookie = "") {
  try {
    const response = await ncm.lyric({
      id: String(songId),
      crypto: "weapi",
      ...withCookie(cookie),
    });

    return {
      ok: true,
      lrc: response.body?.lrc?.lyric ?? "",
      tlyric: response.body?.tlyric?.lyric ?? "",
    };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function playlist(playlistId, cookie = "") {
  try {
    const response = await ncm.playlist_detail({
      id: String(playlistId),
      crypto: "weapi",
      ...withCookie(cookie),
    });
    const tracks = response.body?.playlist?.tracks ?? [];

    return {
      ok: true,
      tracks: tracks.map(normalizeSong).filter((song) => song.id),
    };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function songDetail(songId, cookie = "") {
  try {
    const response = await ncm.song_detail({
      ids: String(songId),
      crypto: "weapi",
      ...withCookie(cookie),
    });
    const song = response.body?.songs?.[0];

    if (!song) {
      return { ok: false, error: "未找到歌曲信息。" };
    }

    return {
      ok: true,
      song: normalizeSong(song),
    };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function loginQrKey() {
  try {
    const response = await ncm.login_qr_key({ crypto: "weapi" });
    const unikey = response.body?.data?.unikey;

    if (!unikey) {
      return { ok: false, error: "获取二维码密钥失败。" };
    }

    return { ok: true, unikey };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function loginQrCheck(unikey) {
  try {
    const response = await ncm.login_qr_check({
      key: String(unikey),
      crypto: "weapi",
    });
    const code = response.body?.code;

    if (code === 800) {
      return { ok: true, status: "expired", message: "二维码已过期。" };
    }

    if (code === 801) {
      return { ok: true, status: "waiting", message: "等待扫码。" };
    }

    if (code === 802) {
      return { ok: true, status: "scanned", message: "扫码成功，请在手机上确认。" };
    }

    if (code === 803) {
      return {
        ok: true,
        status: "confirmed",
        cookie: joinCookie(response),
        message: "登录成功。",
      };
    }

    return { ok: false, error: `未知登录状态：${code}` };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function loginCellphone(phone, password, countrycode = "86") {
  try {
    const response = await ncm.login_cellphone({
      phone: String(phone),
      password: String(password),
      countrycode: String(countrycode),
      crypto: "weapi",
    });

    if (response.body?.code !== 200) {
      return {
        ok: false,
        error: response.body?.msg || response.body?.message || "登录失败。",
      };
    }

    return {
      ok: true,
      cookie: joinCookie(response),
      profile: normalizeProfile(response.body?.profile),
    };
  } catch (error) {
    return toErrorResult(error);
  }
}

async function loginStatus(cookie) {
  try {
    const response = await ncm.login_status({
      crypto: "weapi",
      ...withCookie(cookie),
    });
    const profile = response.body?.data?.profile || response.body?.profile || null;

    return {
      ok: true,
      isLoggedIn: Boolean(profile),
      profile: normalizeProfile(profile),
    };
  } catch (error) {
    return {
      ...toErrorResult(error),
      isLoggedIn: false,
    };
  }
}

async function logout(cookie) {
  try {
    await ncm.logout({
      crypto: "weapi",
      ...withCookie(cookie),
    });

    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

function normalizeSong(song) {
  return {
    id: String(song?.id ?? ""),
    name: song?.name ?? "",
    artists: (song?.ar ?? song?.artists ?? [])
      .map((artist) => artist?.name ?? "")
      .filter(Boolean)
      .join(" / "),
    album: song?.al?.name ?? song?.album?.name ?? "",
    picUrl: song?.al?.picUrl ?? song?.album?.picUrl ?? "",
    duration: Number(song?.dt ?? song?.duration ?? 0),
  };
}

function normalizeProfile(profile) {
  if (!profile) return null;

  return {
    nickname: String(profile.nickname ?? ""),
    avatarUrl: String(profile.avatarUrl ?? ""),
  };
}

function inferAudioFormat(item) {
  const explicitType = String(item?.type ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

  if (explicitType) return explicitType;

  try {
    const extension = new URL(item?.url ?? "").pathname
      .split(".")
      .pop()
      ?.toLowerCase()
      .replace(/[^a-z0-9]/g, "");

    return extension || "mp3";
  } catch {
    return "mp3";
  }
}

function joinCookie(response) {
  return [
    response.body?.cookie ?? "",
    Array.isArray(response.cookie) ? response.cookie.join("; ") : "",
  ]
    .filter(Boolean)
    .join("; ");
}

function toErrorResult(error) {
  return {
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  };
}

module.exports = {
  search,
  songUrl,
  lyric,
  playlist,
  songDetail,
  loginQrKey,
  loginQrCheck,
  loginCellphone,
  loginStatus,
  logout,
};
