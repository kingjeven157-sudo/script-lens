# Script Lens

一个可部署的中文剧本分析网站，用 OpenAI Responses API 接入 GPT 最新模型，辅助电影开发、改稿和制作判断。

## 功能

- 粘贴或导入 `.txt` / `.md` / `.fountain` 剧本内容
- 按结构、人物、逐场、制作、主题、改写 6 个角度分析
- 输出问题排序、保留资产、具体建议、下一版修改清单
- 浏览器本地自动保存草稿，刷新页面不丢内容
- 支持导出/导入项目 JSON，便于备份和迁移
- 内置示例剧本，方便首次验证工作流
- API Key 只放在服务端环境变量，不暴露给浏览器
- 无第三方运行时依赖，适合直接部署到 Render、Railway、Fly.io 或任意 Node 平台

## 试用流程

1. 打开网站后点击“示例”。
2. 确认左侧服务状态显示“服务已就绪”。
3. 选择分析重点，例如“结构”或“制作”。
4. 点击“开始分析”。
5. 分析完成后可以复制结果、导出 Markdown，或导出项目 JSON 继续保存。

## 本地运行

```bash
cp .env.example .env
```

把 `.env` 里的 `OPENAI_API_KEY` 改成你的 Key，然后运行：

```bash
npm start
```

如果本机没有 `npm`，也可以直接运行：

```bash
node server.js
```

打开：

```text
http://localhost:3000
```

如果你使用的终端不会自动读取 `.env`，可以这样启动：

```bash
OPENAI_API_KEY=sk-your-api-key npm start
```

## 部署

推荐部署设置：

- Build command：留空或 `npm install`
- Start command：`npm start`
- Node version：18.18 或更高
- Environment variables：
  - `OPENAI_API_KEY`：必填
  - `OPENAI_MODEL`：可选，默认 `gpt-5.5`
  - `PORT`：部署平台通常会自动提供

Render 可直接使用仓库里的 `render.yaml`。Railway、Fly.io、Koyeb 等平台使用同样的启动命令和环境变量即可。

Docker 部署：

```bash
docker build -t script-lens .
docker run --rm -p 3000:3000 -e OPENAI_API_KEY=sk-your-api-key script-lens
```

## API

健康检查：

```text
GET /api/health
```

剧本分析：

```text
POST /api/analyze
Content-Type: application/json
```

请求体示例：

```json
{
  "title": "项目名",
  "mode": "structure",
  "depth": "normal",
  "script": "剧本正文..."
}
```

## 验证

```bash
node --test
```

这些测试不会调用 OpenAI API，也不会消耗模型费用。

## 生产注意事项

- 长篇剧本建议分段分析，再做总体分析，以降低延迟和成本。
- 上线给团队使用前，建议增加登录、用量限制和项目保存功能。
- 如果需要上传 PDF / Word，可在下一步增加文件解析与项目库。
