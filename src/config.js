import fs from "node:fs";
import path from "node:path";

function resolveCookieFilePath() {
  if (process.env.COOKIE_FILE) {
    return process.env.COOKIE_FILE;
  }

  const candidates = [
    path.join(process.cwd(), "hunyuan_cookie.json"),
    path.join(path.dirname(process.argv[1] || process.cwd()), "hunyuan_cookie.json")
  ];

  for (const file of candidates) {
    if (fs.existsSync(file)) {
      return file;
    }
  }

  return candidates[0];
}

export const config = {
  apiVersion: "1.0.0",
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || "0.0.0.0",
  requestTimeoutMs: 120000,
  cookieFilePath: resolveCookieFilePath(),
  defaultHeaders: {
    Referer: "https://hunyuan.tencent.com/",
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/144.0.0.0"
  }
};
