import { createReadStream, existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const publicDir = resolve(__dirname, "public");

function loadLocalEnv() {
  const envPath = resolve(__dirname, ".env");
  if (!existsSync(envPath)) return;

  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [key, ...valueParts] = trimmed.split("=");
    if (process.env[key]) continue;
    process.env[key] = valueParts.join("=").replace(/^["']|["']$/g, "");
  }
}

loadLocalEnv();

const port = Number(process.env.PORT || 3000);
const defaultModel = process.env.OPENAI_MODEL || "gpt-5.5";
const maxBodyBytes = Number(process.env.MAX_BODY_BYTES || 1_500_000);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(body);
}

function readRequestBody(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBodyBytes) {
        reject(Object.assign(new Error("请求内容太大，请先分段分析。"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function getModeInstruction(mode) {
  const modes = {
    structure: "重点分析三幕/五幕结构、关键转折、节奏曲线、冲突升级、场景功能和删改优先级。",
    character: "重点分析人物目标、欲望与需求、人物弧光、关系张力、对白暴露的问题和可表演性。",
    production: "重点分析制作可行性、场景复杂度、预算风险、拍摄难点、调度建议和可降本替代方案。",
    theme: "重点分析主题表达、类型承诺、视听母题、情绪走向、观众体验和商业定位。",
    scene: "重点逐场分析场景目标、冲突、进入/退出点、信息释放、节奏和下一版改写动作。",
    rewrite: "重点给出改写方案，包括问题诊断、替代结构、场景重排、对白压缩和可直接执行的下一步。"
  };
  return modes[mode] || modes.structure;
}

function buildPrompt(payload) {
  const title = String(payload.title || "未命名剧本").trim();
  const logline = String(payload.logline || "").trim();
  const genre = String(payload.genre || "").trim();
  const stage = String(payload.stage || "").trim();
  const target = String(payload.target || "").trim();
  const concern = String(payload.concern || "").trim();
  const script = String(payload.script || "").trim();
  const modeInstruction = getModeInstruction(payload.mode);

  return [
    {
      role: "developer",
      content: [
        "你是一名资深电影剧本顾问、开发制片顾问和故事编辑。",
        "你的任务是帮助电影工作者判断剧本问题并形成可执行的下一版修改方案。",
        "保持专业、直接、具体。不要泛泛赞美，不要复述整段剧本。",
        "输出中文 Markdown。每条建议都要说明它解决什么问题，并尽量关联电影制作或观众体验。",
        "当证据不足时明确标注“需要更多剧本内容验证”。",
        "默认从商业片、作者电影和实际拍摄落地三个角度综合判断。"
      ].join("\n")
    },
    {
      role: "user",
      content: [
        `项目名：${title}`,
        `类型/风格：${genre || "未提供"}`,
        `当前阶段：${stage || "未提供"}`,
        `一句话故事：${logline || "未提供"}`,
        `目标观众/平台：${target || "未提供"}`,
        `我最担心的问题：${concern || "未提供"}`,
        "",
        `本次分析重点：${modeInstruction}`,
        "",
        "请按以下结构输出：",
        "1. 一句话诊断",
        "2. 最值得保留的资产",
        "3. 主要风险，按严重程度排序",
        "4. 结构/人物/场景/制作维度的具体建议",
        "5. 下一版修改清单，分为今天可做、本周可做、需要验证",
        "6. 如果适用，给出 3 个可测试的改写方向",
        "",
        "剧本内容：",
        script
      ].join("\n")
    }
  ];
}

function extractOutputText(responseJson) {
  if (typeof responseJson.output_text === "string" && responseJson.output_text.trim()) {
    return responseJson.output_text;
  }

  const parts = [];
  for (const item of responseJson.output || []) {
    for (const content of item.content || []) {
      if (content.type === "output_text" && content.text) parts.push(content.text);
      if (content.type === "text" && content.text) parts.push(content.text);
    }
  }
  return parts.join("\n").trim();
}

async function handleAnalyze(req, res) {
  if (!process.env.OPENAI_API_KEY) {
    sendJson(res, 500, {
      error: "服务端还没有配置 OPENAI_API_KEY。请在部署平台或本机环境变量中设置后再试。"
    });
    return;
  }

  try {
    const rawBody = await readRequestBody(req);
    const payload = JSON.parse(rawBody || "{}");
    const script = String(payload.script || "").trim();

    if (script.length < 80) {
      sendJson(res, 400, { error: "请至少粘贴一段完整场景或 80 字以上的剧本内容。" });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 75_000);

    const apiResponse = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || defaultModel,
        input: buildPrompt(payload),
        reasoning: { effort: payload.depth === "deep" ? "high" : "medium" },
        text: { verbosity: payload.depth === "quick" ? "low" : "medium" },
        truncation: "auto",
        max_output_tokens: payload.depth === "deep" ? 5000 : 3200
      }),
      signal: controller.signal
    }).finally(() => clearTimeout(timeout));

    const responseJson = await apiResponse.json().catch(() => ({}));

    if (!apiResponse.ok) {
      sendJson(res, apiResponse.status, {
        error: responseJson.error?.message || "OpenAI 请求失败，请检查 API Key、模型权限或稍后重试。"
      });
      return;
    }

    const analysis = extractOutputText(responseJson);
    sendJson(res, 200, {
      analysis: analysis || "模型没有返回可读文本，请重试。",
      model: responseJson.model || process.env.OPENAI_MODEL || defaultModel,
      id: responseJson.id || null
    });
  } catch (error) {
    const statusCode = error.statusCode || (error.name === "AbortError" ? 504 : 500);
    sendJson(res, statusCode, {
      error: error.name === "AbortError" ? "分析超时，请缩短剧本片段或选择快速诊断。" : error.message
    });
  }
}

async function serveStatic(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(requestUrl.pathname);
  const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const candidate = resolve(join(publicDir, safePath === "/" ? "index.html" : safePath));

  if (!candidate.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  const filePath = existsSync(candidate) ? candidate : resolve(publicDir, "index.html");
  const ext = extname(filePath);
  res.writeHead(200, {
    "content-type": mimeTypes[ext] || "application/octet-stream",
    "cache-control": ext === ".html" ? "no-store" : "public, max-age=3600"
  });
  createReadStream(filePath).pipe(res);
}

const server = createServer(async (req, res) => {
  if (req.url === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      model: process.env.OPENAI_MODEL || defaultModel,
      hasApiKey: Boolean(process.env.OPENAI_API_KEY)
    });
    return;
  }

  if (req.url === "/api/analyze" && req.method === "POST") {
    await handleAnalyze(req, res);
    return;
  }

  if (req.method === "GET" || req.method === "HEAD") {
    await serveStatic(req, res);
    return;
  }

  res.writeHead(405, { allow: "GET, HEAD, POST" });
  res.end("Method Not Allowed");
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(port, () => {
    console.log(`Script Lens is running on http://localhost:${port}`);
  });
}

export { buildPrompt, extractOutputText, server };
