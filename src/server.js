import express from "express";
import { config } from "./config.js";
import { HttpError } from "./errors.js";
import { Hunyuan } from "./hunyuan.js";
import { makeResponseBody, mergeParams, requestStartSeconds } from "./utils.js";

const app = express();

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,GET,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

function normalizeImageInput(image) {
  const list = Array.isArray(image) ? image : [image];
  return list
    .map((item) => {
      if (typeof item === "string" && item.trim()) {
        return { Url: item };
      }
      if (!item || typeof item !== "object") {
        return null;
      }
      if (typeof item.Url === "string" && item.Url.trim()) {
        return { Url: item.Url };
      }
      if (typeof item.url === "string" && item.url.trim()) {
        return { Url: item.url };
      }
      if (item.image_url) {
        const imageUrl =
          typeof item.image_url === "string" ? item.image_url : item.image_url?.url;
        if (typeof imageUrl === "string" && imageUrl.trim()) {
          return { Url: imageUrl };
        }
      }
      return null;
    })
    .filter(Boolean);
}

function toOpenAIImagesResponse(items) {
  return {
    created: Math.floor(Date.now() / 1000),
    data: (items || []).map((item) => ({
      url: item.Url,
      revised_prompt: item.Text
    }))
  };
}

async function runGeneration(params) {
  const model = new Hunyuan(params);
  await model.init();
  return model.generation();
}

app.post("/v1/images/generations", async (req, res) => {
  try {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt) {
      res.status(400).json({ error: { message: "prompt is required", type: "invalid_request_error" } });
      return;
    }

    const result = await runGeneration({
      prompt,
      model: req.body?.model,
      n: req.body?.n,
      size: req.body?.size
    });
    res.status(200).json(toOpenAIImagesResponse(result));
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof HttpError ? err.message : String(err?.message || err);
    res.status(status).json({ error: { message, type: "server_error" } });
  }
});

app.post("/v1/images/edits", async (req, res) => {
  try {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt) {
      res.status(400).json({ error: { message: "prompt is required", type: "invalid_request_error" } });
      return;
    }

    const images = normalizeImageInput(req.body?.image ?? req.body?.images);
    if (images.length === 0) {
      res.status(400).json({
        error: { message: "image (url) is required for edits", type: "invalid_request_error" }
      });
      return;
    }

    const result = await runGeneration({
      prompt,
      images,
      model: req.body?.model
    });
    res.status(200).json(toOpenAIImagesResponse(result));
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof HttpError ? err.message : String(err?.message || err);
    res.status(status).json({ error: { message, type: "server_error" } });
  }
});

app.all("/", async (req, res) => {
  const start = requestStartSeconds();
  try {
    const params = mergeParams(req.query, req.body);
    const type = params.type ?? "generations";
    if (type !== "generations") {
      const code = 400;
      res.status(code).json(
        makeResponseBody(code, `unsupported operation type: ${type}`, {}, start)
      );
      return;
    }
    const prompt = typeof params.prompt === "string" ? params.prompt.trim() : "";
    const hasMessages = Array.isArray(params.messages) && params.messages.length > 0;
    const hasInput = Array.isArray(params.input) && params.input.length > 0;
    if (!prompt && !hasMessages && !hasInput) {
      const code = 400;
      res.status(code).json(
        makeResponseBody(code, "prompt/messages/input is required", {}, start)
      );
      return;
    }
    const result = await runGeneration(params);
    const code = 200;
    res.status(code).json(makeResponseBody(code, "success", result, start));
  } catch (err) {
    const code = err instanceof HttpError ? err.status : 500;
    const msg = err instanceof HttpError ? err.message : "internal server error";
    const data = err instanceof HttpError ? err.data : { error: String(err?.message || err) };
    res.status(code).json(makeResponseBody(code, msg, data, start));
  }
});

app.listen(config.port, () => {
  const localUrl = `http://127.0.0.1:${config.port}/`;
  const lanUrl = `http://${config.host}:${config.port}/`;
  console.log(`Hunyuan Node server listening on ${config.host}:${config.port}`);
  console.log(`API: GET/POST ${localUrl}`);
  console.log(`API(LAN): GET/POST ${lanUrl}`);
  console.log(
    "Params: type=generations, prompt(required), model?, n?, size?, images|image?"
  );
  console.log("OpenAI style: POST /v1/images/generations, POST /v1/images/edits");
  console.log(`COOKIE_FILE: ${config.cookieFilePath}`);
});
