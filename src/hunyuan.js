import { config } from "./config.js";
import { HttpError } from "./errors.js";
import { fetchWithTimeout, loadRandomCookie, makeCid } from "./utils.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class Hunyuan {
  constructor(params) {
    this.params = params || {};
    this.cookie = "";
  }

  getPrompt() {
    if (typeof this.params.prompt === "string" && this.params.prompt.trim()) {
      return this.params.prompt;
    }

    const textParts = [];
    const collectText = (content) => {
      if (typeof content === "string") {
        if (content.trim()) {
          textParts.push(content);
        }
        return;
      }
      if (!Array.isArray(content)) {
        return;
      }
      for (const part of content) {
        if (!part || typeof part !== "object") {
          continue;
        }
        if (part.type === "text" || part.type === "input_text") {
          const value = typeof part.text === "string" ? part.text : "";
          if (value.trim()) {
            textParts.push(value);
          }
        }
      }
    };

    const messages = Array.isArray(this.params.messages) ? this.params.messages : [];
    for (const message of messages) {
      if (!message || typeof message !== "object") {
        continue;
      }
      if ((message.role ?? "user") === "user") {
        collectText(message.content);
      }
    }

    const input = Array.isArray(this.params.input) ? this.params.input : [];
    for (const item of input) {
      if (!item || typeof item !== "object") {
        continue;
      }
      if ((item.role ?? "user") === "user" || item.type === "message") {
        collectText(item.content);
      }
    }

    return textParts.join("\n");
  }

  getMultimedia() {
    const normalize = (item) => {
      if (typeof item === "string" && item.trim()) {
        return { type: "image_url", url: item };
      }
      if (!item || typeof item !== "object") {
        return null;
      }

      if (item.type === "image_url" && typeof item.url === "string") {
        return { ...item };
      }
      if (item.type === "image_url" && typeof item.image_url === "string") {
        return { type: "image_url", url: item.image_url };
      }
      if (item.type === "image_url" && typeof item.image_url?.url === "string") {
        return { type: "image_url", url: item.image_url.url };
      }
      if (typeof item.image === "string") {
        return { type: "image_url", url: item.image };
      }
      if (typeof item.Url === "string") {
        return { type: item.type ?? "image_url", url: item.Url };
      }
      if (typeof item.url === "string") {
        return { type: item.type ?? "image_url", url: item.url };
      }
      return null;
    };

    const legacyRaw = this.params.images ?? this.params.image ?? [];
    const legacy = Array.isArray(legacyRaw) ? legacyRaw : [legacyRaw];
    if (legacy.length > 0) {
      const mapped = legacy.map(normalize).filter(Boolean);
      if (mapped.length > 0) {
        return mapped;
      }
    }

    const multimedia = [];
    const collectImages = (content) => {
      if (!Array.isArray(content)) {
        return;
      }
      for (const part of content) {
        if (!part || typeof part !== "object") {
          continue;
        }
        if (part.type === "image_url") {
          const imageUrl =
            typeof part.image_url === "string"
              ? part.image_url
              : part.image_url?.url;
          if (typeof imageUrl === "string" && imageUrl.trim()) {
            multimedia.push({ type: "image_url", url: imageUrl });
          }
        }
        if (part.type === "input_image" && typeof part.image_url === "string") {
          multimedia.push({ type: "image_url", url: part.image_url });
        }
      }
    };

    const messages = Array.isArray(this.params.messages) ? this.params.messages : [];
    for (const message of messages) {
      if (!message || typeof message !== "object") {
        continue;
      }
      collectImages(message.content);
    }

    const input = Array.isArray(this.params.input) ? this.params.input : [];
    for (const item of input) {
      if (!item || typeof item !== "object") {
        continue;
      }
      collectImages(item.content);
    }

    return multimedia;
  }

  async init() {
    this.cookie = await loadRandomCookie();
  }

  async generation() {
    const multimedia = this.getMultimedia();
    if (multimedia.length > 0) {
      return this.image();
    }
    return this.text();
  }

  buildHeaders() {
    return {
      ...config.defaultHeaders,
      Cookie: this.cookie,
      "Content-Type": "application/json; charset=utf-8"
    };
  }

  async text() {
    const cid = makeCid();
    const api = "https://api.hunyuan.tencent.com/api/vision_platform/generation";
    const body = {
      cid,
      modelId: 10570,
      appId: 289,
      modelPath: "/openapi/v1/images/ar/generations",
      modelName: this.params.model ?? "hunyuan-image-v3.0-v1.0.1",
      num_calls: Number(this.params.n ?? 1),
      revise: { value: true },
      verbose: true,
      prompt: this.getPrompt(),
      model: this.params.model ?? "hunyuan-image-v3.0-v1.0.1",
      size: this.params.size ?? ""
    };

    const resp = await fetchWithTimeout(
      api,
      {
        method: "POST",
        headers: this.buildHeaders(),
        body: JSON.stringify(body)
      },
      config.requestTimeoutMs
    );
    const post = await resp.json().catch(() => ({}));
    if (!post.taskId) {
      throw new HttpError(500, "model service busy, please retry later", post);
    }

    const pollApi = "https://api.hunyuan.tencent.com/api/vision_platform/query_task";
    let imageItems = [];
    for (let i = 0; i < 120; i += 1) {
      const taskResp = await fetchWithTimeout(
        pollApi,
        {
          method: "POST",
          headers: this.buildHeaders(),
          body: JSON.stringify(post)
        },
        config.requestTimeoutMs
      );
      const task = await taskResp.json().catch(() => ({}));
      if (task.type === "finish") {
        const result = JSON.parse(task.result || "{}");
        imageItems = Array.isArray(result.data) ? result.data : [];
        break;
      }
      await sleep(2000);
    }

    return imageItems.map((item) => ({
      Url: item.url,
      Text: item.revised_prompt
    }));
  }

  async image() {
    const cid = makeCid();
    const api = `https://api.hunyuan.tencent.com/api/new-portal/chat/${cid}`;
    const prompt = this.getPrompt();
    const multimedia = this.getMultimedia()
      .map((item) => {
        if (!item || typeof item !== "object") {
          return null;
        }
        const imageUrl =
          typeof item.Url === "string"
            ? item.Url
            : typeof item.url === "string"
              ? item.url
              : "";
        if (!imageUrl.trim()) {
          return null;
        }
        // Hunyuan new-portal chat requires `multimedia[].Url`
        return { Url: imageUrl };
      })
      .filter(Boolean);
    const body = {
      model: "gpt_175B_0404",
      prompt,
      plugin: "Adaptive",
      displayPrompt: prompt,
      displayPromptType: 1,
      options: {
        imageIntention: {
          needIntentionModel: true,
          backendUpdateFlag: 2,
          intentionStatus: true
        }
      },
      translateModelList: [],
      podcast: { voices: [] },
      multimedia,
      agentId: "HunyuanDefault",
      supportHint: 1,
      version: "v2",
      chatModelId: this.params.model ?? "Hunyuan-Image-3.0-Instruct"
    };

    const resp = await fetchWithTimeout(
      api,
      {
        method: "POST",
        headers: this.buildHeaders(),
        body: JSON.stringify(body)
      },
      config.requestTimeoutMs
    );
    const text = await resp.text();

    try {
      const maybeErr = JSON.parse(text);
      throw new HttpError(500, "model service busy, please retry later", {
        error: maybeErr.error ?? "unknown error",
        header: maybeErr.header ?? {}
      });
    } catch (err) {
      if (err instanceof HttpError) {
        throw err;
      }
    }

    const lines = [...text.matchAll(/^data:\s*(.+)$/gm)].map((m) => m[1].trim());
    let imageEvent = null;
    for (const line of lines) {
      try {
        const item = JSON.parse(line);
        if (item.type === "image") {
          imageEvent = item;
        }
      } catch {
        continue;
      }
    }

    if (!imageEvent) {
      throw new HttpError(500, "invalid image response", { raw: text.slice(0, 500) });
    }

    return [
      {
        Url: imageEvent.imageUrlHigh,
        Text: imageEvent.prompt
      }
    ];
  }
}
