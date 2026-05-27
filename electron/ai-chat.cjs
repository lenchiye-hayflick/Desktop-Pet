const DEFAULT_TIMEOUT_MS = 45000;
const MAX_MESSAGES = 20;
const MAX_CONTENT_LENGTH = 24000;

async function requestAiChat(settings, messages, options = {}) {
  const ai = settings?.ai ?? {};

  if (!ai.enabled) {
    return {
      ok: false,
      error: "AI 对话还没有开启，请先在设置里打开。",
    };
  }

  if (!ai.apiKey) {
    return {
      ok: false,
      error: "还没有配置 API Key，请先在设置里填写。",
    };
  }

  if (!ai.model) {
    return {
      ok: false,
      error: "还没有填写模型名。",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const systemPrompt = Object.prototype.hasOwnProperty.call(options, "systemPrompt")
    ? options.systemPrompt
    : ai.systemPrompt;
  const temperature = Number.isFinite(options.temperature) ? options.temperature : ai.temperature;
  const requestMessages = buildMessages(systemPrompt, messages);
  const body = {
    model: ai.model,
    messages: requestMessages,
    temperature,
  };

  if (options.responseFormat) {
    body.response_format = options.responseFormat;
  }

  try {
    const response = await fetch(getChatCompletionsUrl(ai.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ai.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const payload = await readJsonResponse(response);

    if (!response.ok) {
      return {
        ok: false,
        error: getErrorMessage(payload) || `AI 请求失败：HTTP ${response.status}`,
      };
    }

    const content = payload?.choices?.[0]?.message?.content;

    if (typeof content !== "string" || !content.trim()) {
      return {
        ok: false,
        error: "AI 没有返回有效内容。",
      };
    }

    return {
      ok: true,
      content: content.trim(),
      model: payload.model ?? ai.model,
      usage: payload.usage ?? null,
    };
  } catch (error) {
    return {
      ok: false,
      error: error?.name === "AbortError" ? "AI 请求超时了。" : String(error?.message ?? error),
    };
  } finally {
    clearTimeout(timeout);
  }
}

function buildMessages(systemPrompt, messages) {
  const sanitized = Array.isArray(messages)
    ? messages
        .slice(-MAX_MESSAGES)
        .map((message) => {
          const role = sanitizeRole(message?.role);
          const content = sanitizeMessageContent(message?.content);

          return role && content ? { role, content } : null;
        })
        .filter(Boolean)
    : [];

  const prompt = sanitizeContent(systemPrompt);

  return prompt ? [{ role: "system", content: prompt }, ...sanitized] : sanitized;
}

function sanitizeRole(role) {
  return role === "assistant" || role === "system" || role === "user" ? role : null;
}

function sanitizeContent(content) {
  if (typeof content !== "string") return "";

  return content.trim().slice(0, MAX_CONTENT_LENGTH);
}

function sanitizeMessageContent(content) {
  if (typeof content === "string") return sanitizeContent(content);

  if (!Array.isArray(content)) return "";

  const parts = [];
  let textLength = 0;

  for (const part of content) {
    if (part?.type === "text" && typeof part.text === "string") {
      const remaining = MAX_CONTENT_LENGTH - textLength;
      if (remaining <= 0) continue;

      const text = part.text.trim().slice(0, remaining);
      textLength += text.length;

      if (text) {
        parts.push({ type: "text", text });
      }
      continue;
    }

    if (part?.type === "image_url") {
      const url = sanitizeImageUrl(part.image_url?.url);

      if (url) {
        parts.push({
          type: "image_url",
          image_url: { url },
        });
      }
    }
  }

  return parts.length ? parts : "";
}

function sanitizeImageUrl(url) {
  if (typeof url !== "string") return "";

  const trimmed = url.trim();

  if (/^https?:\/\//i.test(trimmed) || /^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed)) {
    return trimmed;
  }

  return "";
}

function getChatCompletionsUrl(baseUrl) {
  const normalized = String(baseUrl || "https://api.openai.com/v1").trim().replace(/\/+$/, "");

  if (normalized.endsWith("/chat/completions")) return normalized;

  return `${normalized}/chat/completions`;
}

async function readJsonResponse(response) {
  const text = await response.text();

  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function getErrorMessage(payload) {
  if (typeof payload?.error?.message === "string") return payload.error.message;
  if (typeof payload?.message === "string") return payload.message;
  if (typeof payload?.raw === "string") return payload.raw.slice(0, 500);

  return "";
}

module.exports = {
  requestAiChat,
};
