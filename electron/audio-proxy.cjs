const http = require("node:http");
const https = require("node:https");
const { randomUUID } = require("node:crypto");

const TOKEN_TTL_MS = 30 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;
const MAX_REDIRECTS = 5;

function createAudioProxy({ getCookie } = {}) {
  let server = null;
  let port = 0;
  const sources = new Map();

  async function start() {
    if (server && port) return port;

    server = http.createServer(handleRequest);

    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server?.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        server?.off("error", onError);
        port = server.address().port;
        resolve();
      };

      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(0, "127.0.0.1");
    });

    return port;
  }

  async function createUrl(sourceUrl) {
    await start();
    pruneExpiredSources(sources);

    const token = randomUUID();
    sources.set(token, {
      sourceUrl,
      cookie: getCookie?.() ?? "",
      createdAt: Date.now(),
    });

    return `http://127.0.0.1:${port}/audio/${token}`;
  }

  function close() {
    sources.clear();

    if (!server) return;

    server.close();
    server = null;
    port = 0;
  }

  function handleRequest(request, response) {
    setCorsHeaders(response);

    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, {
        "Content-Type": "text/plain; charset=utf-8",
      });
      response.end("Method not allowed.");
      return;
    }

    const token = getTokenFromRequest(request);
    const source = token ? sources.get(token) : null;

    if (!source) {
      response.writeHead(404, {
        "Content-Type": "text/plain; charset=utf-8",
      });
      response.end("Audio source expired.");
      return;
    }

    streamRemoteAudio(request, response, source);
  }

  return {
    start,
    createUrl,
    close,
  };
}

function getTokenFromRequest(request) {
  const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
  const match = requestUrl.pathname.match(/^\/audio\/([^/]+)$/);

  return match?.[1] ?? "";
}

function streamRemoteAudio(clientRequest, clientResponse, source, redirectsLeft = MAX_REDIRECTS) {
  let sourceUrl;

  try {
    sourceUrl = new URL(source.sourceUrl);
  } catch {
    clientResponse.writeHead(400, {
      "Content-Type": "text/plain; charset=utf-8",
    });
    clientResponse.end("Invalid audio URL.");
    return;
  }

  const transport = sourceUrl.protocol === "https:" ? https : sourceUrl.protocol === "http:" ? http : null;

  if (!transport) {
    clientResponse.writeHead(400, {
      "Content-Type": "text/plain; charset=utf-8",
    });
    clientResponse.end("Unsupported audio protocol.");
    return;
  }

  const upstreamRequest = transport.request(
    sourceUrl,
    {
      method: clientRequest.method === "HEAD" ? "HEAD" : "GET",
      timeout: REQUEST_TIMEOUT_MS,
      headers: createUpstreamHeaders(clientRequest, source.cookie),
    },
    (upstreamResponse) => {
      const statusCode = upstreamResponse.statusCode ?? 502;
      const location = upstreamResponse.headers.location;

      if (isRedirect(statusCode) && location && redirectsLeft > 0) {
        upstreamResponse.resume();
        streamRemoteAudio(
          clientRequest,
          clientResponse,
          {
            ...source,
            sourceUrl: new URL(location, sourceUrl).toString(),
          },
          redirectsLeft - 1,
        );
        return;
      }

      clientResponse.writeHead(statusCode, createResponseHeaders(upstreamResponse.headers));

      if (clientRequest.method === "HEAD") {
        upstreamResponse.resume();
        clientResponse.end();
        return;
      }

      upstreamResponse.pipe(clientResponse);
    },
  );

  upstreamRequest.on("timeout", () => {
    upstreamRequest.destroy(new Error("Audio request timed out."));
  });

  upstreamRequest.on("error", (error) => {
    if (clientResponse.headersSent) {
      clientResponse.destroy(error);
      return;
    }

    setCorsHeaders(clientResponse);
    clientResponse.writeHead(502, {
      "Content-Type": "text/plain; charset=utf-8",
    });
    clientResponse.end(error instanceof Error ? error.message : "Audio proxy error.");
  });

  clientResponse.on("close", () => {
    upstreamRequest.destroy();
  });

  upstreamRequest.end();
}

function createUpstreamHeaders(clientRequest, cookie) {
  const headers = {
    Accept: "*/*",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    Connection: "keep-alive",
    Origin: "https://music.163.com",
    Referer: "https://music.163.com/",
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  };

  if (clientRequest.headers.range) {
    headers.Range = clientRequest.headers.range;
  }

  if (cookie) {
    headers.Cookie = cookie;
  }

  return headers;
}

function createResponseHeaders(upstreamHeaders) {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Accept-Ranges, Content-Length, Content-Range, Content-Type",
    "Accept-Ranges": upstreamHeaders["accept-ranges"] ?? "bytes",
    "Cache-Control": "no-store",
    "Content-Type": upstreamHeaders["content-type"] ?? "audio/mpeg",
  };

  copyHeader(upstreamHeaders, headers, "content-length", "Content-Length");
  copyHeader(upstreamHeaders, headers, "content-range", "Content-Range");
  copyHeader(upstreamHeaders, headers, "last-modified", "Last-Modified");
  copyHeader(upstreamHeaders, headers, "etag", "ETag");

  return headers;
}

function copyHeader(from, to, sourceName, targetName) {
  const value = from[sourceName];

  if (typeof value !== "undefined") {
    to[targetName] = value;
  }
}

function setCorsHeaders(response) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Range, Content-Type");
}

function isRedirect(statusCode) {
  return [301, 302, 303, 307, 308].includes(statusCode);
}

function pruneExpiredSources(sources) {
  const now = Date.now();

  for (const [token, source] of sources) {
    if (now - source.createdAt > TOKEN_TTL_MS) {
      sources.delete(token);
    }
  }
}

module.exports = {
  createAudioProxy,
};
