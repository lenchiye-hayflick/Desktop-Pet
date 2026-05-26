const ncm = require("NeteaseCloudMusicApi");

function cookieOption(cookie) {
  if (!cookie) return {};
  return { cookie };
}

async function search(keywords, type = 1, limit = 20, offset = 0, cookie = "") {
  try {
    const res = await ncm.cloudsearch({
      keywords,
      type: Number(type),
      limit: Number(limit),
      offset: Number(offset),
      crypto: "weapi",
      ...cookieOption(cookie),
    });

    const songs = res.body?.result?.songs ?? [];
    return {
      ok: true,
      data: songs.map((song) => ({
        id: String(song.id),
        name: song.name ?? "",
        artists: (song.ar ?? []).map((a) => a.name).join(", "),
        album: song.al?.name ?? "",
        picUrl: song.al?.picUrl ?? "",
        duration: song.dt ?? 0,
      })),
    };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

async function songUrl(songId, br = 320000, cookie = "") {
  try {
    const res = await ncm.song_url({
      id: String(songId),
      br: Number(br),
      crypto: "weapi",
      ...cookieOption(cookie),
    });

    const url = res.body?.data?.[0]?.url ?? "";
    return { ok: true, url };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

async function lyric(songId, cookie = "") {
  try {
    const res = await ncm.lyric({
      id: String(songId),
      crypto: "weapi",
      ...cookieOption(cookie),
    });
    return {
      ok: true,
      lrc: res.body?.lrc?.lyric ?? "",
      tlyric: res.body?.tlyric?.lyric ?? "",
    };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

async function playlist(playlistId, cookie = "") {
  try {
    const res = await ncm.playlist_detail({
      id: String(playlistId),
      crypto: "weapi",
      ...cookieOption(cookie),
    });
    const tracks = (res.body?.playlist?.tracks ?? []).map((track) => ({
      id: String(track.id),
      name: track.name ?? "",
      artists: (track.ar ?? []).map((a) => a.name).join(", "),
      album: track.al?.name ?? "",
      picUrl: track.al?.picUrl ?? "",
    }));
    return { ok: true, tracks };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

async function songDetail(songId, cookie = "") {
  try {
    const res = await ncm.song_detail({
      ids: String(songId),
      crypto: "weapi",
      ...cookieOption(cookie),
    });
    const song = res.body?.songs?.[0];
    if (!song) {
      return { ok: false, error: "未找到歌曲信息" };
    }
    return {
      ok: true,
      song: {
        id: String(song.id),
        name: song.name ?? "",
        artists: (song.ar ?? []).map((a) => a.name).join(", "),
        album: song.al?.name ?? "",
        picUrl: song.al?.picUrl ?? "",
      },
    };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

async function loginQrKey() {
  try {
    const res = await ncm.login_qr_key({ crypto: "weapi" });
    const unikey = res.body?.data?.unikey;
    if (!unikey) {
      return { ok: false, error: "获取二维码密钥失败" };
    }
    return { ok: true, unikey };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

async function loginQrCheck(unikey) {
  try {
    const res = await ncm.login_qr_check({
      key: String(unikey),
      crypto: "weapi",
    });
    const code = res.body?.code;
    if (code === 800) {
      return { ok: true, status: "expired", message: "二维码已过期" };
    }
    if (code === 801) {
      return { ok: true, status: "waiting", message: "等待扫码" };
    }
    if (code === 802) {
      return { ok: true, status: "scanned", message: "扫码成功，请在手机上确认" };
    }
    if (code === 803) {
      const cookieStr = (res.body?.cookie || "")
        + (Array.isArray(res.cookie) ? res.cookie.join("; ") : "");
      return {
        ok: true,
        status: "confirmed",
        cookie: cookieStr,
        message: "登录成功",
      };
    }
    return { ok: false, error: `未知状态: ${code}` };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

async function loginCellphone(phone, password, countrycode = "86") {
  try {
    const res = await ncm.login_cellphone({
      phone: String(phone),
      password: String(password),
      countrycode: String(countrycode),
      crypto: "weapi",
    });

    if (res.body?.code !== 200) {
      return {
        ok: false,
        error: res.body?.msg || res.body?.message || "登录失败",
      };
    }

    const cookieStr = (res.body?.cookie || "")
      + (Array.isArray(res.cookie) ? res.cookie.join("; ") : "");

    return {
      ok: true,
      cookie: cookieStr,
      profile: res.body?.profile || null,
    };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

async function loginStatus(cookie) {
  try {
    const res = await ncm.login_status({
      crypto: "weapi",
      ...cookieOption(cookie),
    });

    const isLoggedIn = res.body?.data?.code === 200 || res.body?.code === 200;
    return {
      ok: true,
      isLoggedIn,
      profile: res.body?.data?.profile || res.body?.profile || null,
    };
  } catch (error) {
    return { ok: false, error: error.message || String(error), isLoggedIn: false };
  }
}

async function logout(cookie) {
  try {
    await ncm.logout({
      crypto: "weapi",
      ...cookieOption(cookie),
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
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
