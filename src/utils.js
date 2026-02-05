import fs from "node:fs/promises";
import crypto from "node:crypto";
import { config } from "./config.js";

export function makeResponseBody(code, msg, data, startedAtSeconds) {
  return {
    code,
    msg,
    data,
    api_version: config.apiVersion,
    timestamp: startedAtSeconds,
    created: Math.floor(Date.now() / 1000)
  };
}

export function requestStartSeconds() {
  return Date.now() / 1000;
}

export async function loadRandomCookie() {
  const file = await fs.readFile(config.cookieFilePath, "utf8");
  const cookieList = JSON.parse(file);
  if (!Array.isArray(cookieList) || cookieList.length === 0) {
    throw new Error("json/hunyuan_cookie.json is empty");
  }
  const idx = Math.floor(Math.random() * cookieList.length);
  return cookieList[idx];
}

export function makeCid() {
  return (
    crypto.randomBytes(13).toString("hex") +
    Date.now().toString(16).slice(-3)
  );
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 120000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function mergeParams(query, body) {
  if (!body || typeof body !== "object") {
    return { ...(query || {}) };
  }
  return { ...(query || {}), ...body };
}
