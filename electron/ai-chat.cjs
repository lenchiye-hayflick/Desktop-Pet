const DEFAULT_TIMEOUT_MS = 45000;
const MAX_MESSAGES = 20;
const MAX_CONTENT_LENGTH = 6000;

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
  const requestMessages = buildMessages(ai.systemPrompt, messages);

  try {
    const response = await fetch(getChatCompletionsUrl(ai.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ai.apiKey}`,
      },
      body: JSON.stringify({
        model: ai.model,
        messages: requestMessages,
        temperature: ai.temperature,
      }),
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
          const content = sanitizeContent(message?.content);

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
