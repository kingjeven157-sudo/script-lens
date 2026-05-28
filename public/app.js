const form = document.querySelector("#analysisForm");
const scriptInput = document.querySelector("#scriptInput");
const fileInput = document.querySelector("#fileInput");
const projectInput = document.querySelector("#projectInput");
const clearButton = document.querySelector("#clearButton");
const sampleButton = document.querySelector("#sampleButton");
const saveDraftButton = document.querySelector("#saveDraftButton");
const exportProjectButton = document.querySelector("#exportProjectButton");
const copyButton = document.querySelector("#copyButton");
const downloadButton = document.querySelector("#downloadButton");
const counter = document.querySelector("#counter");
const draftState = document.querySelector("#draftState");
const statusBox = document.querySelector("#status");
const result = document.querySelector("#result");
const serviceDot = document.querySelector("#serviceDot");
const serviceTitle = document.querySelector("#serviceTitle");
const serviceDetail = document.querySelector("#serviceDetail");

const draftKey = "script-lens:draft:v1";
let latestMarkdown = "";
let saveTimer = 0;

const sampleProject = {
  title: "雨夜试镜",
  logline: "一个失意演员在雨夜参加最后一次试镜，却发现导演正在用真实犯罪逼她完成表演。",
  genre: "心理惊悚 / 低成本密室",
  stage: "初稿",
  target: "流媒体长片 / 类型电影节",
  concern: "第二幕是否重复，女主的主动性是否足够，结尾反转会不会太晚。",
  mode: "structure",
  depth: "normal",
  script: [
    "INT. 废弃剧场 - 夜",
    "",
    "雨水从天花板裂缝滴进观众席。林夏站在舞台中央，手里攥着一页被雨打湿的台词。",
    "",
    "导演老周坐在第一排，脸藏在监视器的光里。",
    "",
    "老周",
    "再来一次。不要演害怕，找到你真正害怕的东西。",
    "",
    "林夏看向出口。门已经被锁上。",
    "",
    "林夏",
    "合同里没写要锁门。",
    "",
    "老周把一只旧手机推到舞台边。手机屏幕亮起，是林夏妹妹的实时定位。",
    "",
    "老周",
    "现在有了。你只有十分钟让我相信你。"
  ].join("\n")
};

function setStatus(message, isError = false) {
  statusBox.textContent = message;
  statusBox.classList.toggle("error", isError);
}

function setServiceState(title, detail, state = "") {
  serviceTitle.textContent = title;
  serviceDetail.textContent = detail;
  serviceDot.classList.remove("ready", "warning");
  if (state) serviceDot.classList.add(state);
}

async function checkService() {
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error("health check failed");

    if (data.hasApiKey) {
      setServiceState("服务已就绪", `当前模型：${data.model}`, "ready");
    } else {
      setServiceState("需要配置 API Key", `当前模型：${data.model}。请在服务端设置 OPENAI_API_KEY。`, "warning");
    }
  } catch {
    setServiceState("无法连接后端", "请确认网站服务已经启动。", "warning");
  }
}

function updateCounter() {
  counter.textContent = `${scriptInput.value.trim().length.toLocaleString("zh-CN")} 字`;
}

function getSelectedRadio(name) {
  return form.querySelector(`input[name="${name}"]:checked`)?.value || "";
}

function setSelectedRadio(name, value) {
  const input = [...form.querySelectorAll(`input[name="${name}"]`)].find((item) => item.value === value);
  if (input) input.checked = true;
}

function collectProject() {
  return {
    title: form.elements.title.value,
    logline: form.elements.logline.value,
    genre: form.elements.genre.value,
    stage: form.elements.stage.value,
    target: form.elements.target.value,
    concern: form.elements.concern.value,
    mode: getSelectedRadio("mode"),
    depth: getSelectedRadio("depth"),
    script: scriptInput.value,
    analysis: latestMarkdown,
    savedAt: new Date().toISOString()
  };
}

function applyProject(project) {
  form.elements.title.value = project.title || "";
  form.elements.logline.value = project.logline || "";
  form.elements.genre.value = project.genre || "";
  form.elements.stage.value = project.stage || "初稿";
  form.elements.target.value = project.target || "";
  form.elements.concern.value = project.concern || "";
  setSelectedRadio("mode", project.mode || "structure");
  setSelectedRadio("depth", project.depth || "normal");
  scriptInput.value = project.script || "";
  latestMarkdown = project.analysis || "";
  updateCounter();
  if (latestMarkdown) renderMarkdown(latestMarkdown);
}

function updateDraftState(savedAt) {
  if (!savedAt) {
    draftState.textContent = "草稿保存在本机浏览器。";
    return;
  }

  const time = new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(savedAt));
  draftState.textContent = `草稿已保存 ${time}`;
}

function saveDraft(showMessage = false) {
  const project = collectProject();
  localStorage.setItem(draftKey, JSON.stringify(project));
  updateDraftState(project.savedAt);
  if (showMessage) setStatus("草稿已保存到本机浏览器。");
}

function scheduleDraftSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveDraft(false), 600);
}

function restoreDraft() {
  const raw = localStorage.getItem(draftKey);
  if (!raw) return;

  try {
    const project = JSON.parse(raw);
    applyProject(project);
    updateDraftState(project.savedAt);
    setStatus("已恢复上次草稿。");
  } catch {
    localStorage.removeItem(draftKey);
  }
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderMarkdown(markdown) {
  const lines = markdown.split(/\r?\n/);
  const html = [];
  let listType = null;

  function closeList() {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      closeList();
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      closeList();
      const level = Math.min(heading[1].length + 2, 4);
      html.push(`<h${level}>${escapeHtml(heading[2])}</h${level}>`);
      continue;
    }

    const ordered = line.match(/^\d+\.\s+(.+)$/);
    if (ordered) {
      if (listType !== "ol") {
        closeList();
        html.push("<ol>");
        listType = "ol";
      }
      html.push(`<li>${escapeHtml(ordered[1])}</li>`);
      continue;
    }

    const unordered = line.match(/^[-*]\s+(.+)$/);
    if (unordered) {
      if (listType !== "ul") {
        closeList();
        html.push("<ul>");
        listType = "ul";
      }
      html.push(`<li>${escapeHtml(unordered[1])}</li>`);
      continue;
    }

    closeList();
    html.push(`<p>${escapeHtml(line)}</p>`);
  }

  closeList();
  result.innerHTML = html.join("");
}

function collectFormData() {
  return collectProject();
}

async function analyze(event) {
  event.preventDefault();
  const payload = collectFormData();

  if (payload.script.trim().length < 80) {
    setStatus("请至少粘贴一段完整场景或 80 字以上的剧本内容。", true);
    scriptInput.focus();
    return;
  }

  const button = form.querySelector("button[type='submit']");
  button.disabled = true;
  setStatus("正在分析。长稿可能需要几十秒。");
  result.innerHTML = "<p>分析中...</p>";

  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "分析失败。");
    }

    latestMarkdown = data.analysis;
    renderMarkdown(latestMarkdown);
    saveDraft(false);
    setStatus(`分析完成。模型：${data.model || "OpenAI"}`);
  } catch (error) {
    latestMarkdown = "";
    result.innerHTML = "<p>没有生成结果。</p>";
    setStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function readTextFile(file) {
  const text = await file.text();
  scriptInput.value = text;
  updateCounter();
  scheduleDraftSave();
  setStatus(`已导入：${file.name}`);
}

async function readProjectFile(file) {
  try {
    const project = JSON.parse(await file.text());
    applyProject(project);
    saveDraft(false);
    setStatus(`已导入项目：${file.name}`);
  } catch {
    setStatus("项目文件无法读取，请确认它是 Script Lens 导出的 JSON。", true);
  } finally {
    projectInput.value = "";
  }
}

function loadSample() {
  applyProject(sampleProject);
  saveDraft(false);
  setStatus("已载入示例剧本。可以直接点击开始分析。");
}

function makeSafeName(value, fallback) {
  return (value || fallback)
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 80);
}

function downloadMarkdown() {
  if (!latestMarkdown) {
    setStatus("当前还没有可导出的分析结果。", true);
    return;
  }

  const title = makeSafeName(form.elements.title.value, "script-analysis");
  const blob = new Blob([latestMarkdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${title}.md`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function exportProject() {
  const project = collectProject();
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${makeSafeName(project.title, "script-lens-project")}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  setStatus("项目文件已导出。");
}

async function copyMarkdown() {
  if (!latestMarkdown) {
    setStatus("当前还没有可复制的分析结果。", true);
    return;
  }

  await navigator.clipboard.writeText(latestMarkdown);
  setStatus("分析结果已复制。");
}

scriptInput.addEventListener("input", () => {
  updateCounter();
  scheduleDraftSave();
});
form.addEventListener("input", scheduleDraftSave);
form.addEventListener("change", scheduleDraftSave);
form.addEventListener("submit", analyze);
fileInput.addEventListener("change", () => {
  const [file] = fileInput.files;
  if (file) readTextFile(file);
  fileInput.value = "";
});
projectInput.addEventListener("change", () => {
  const [file] = projectInput.files;
  if (file) readProjectFile(file);
});
clearButton.addEventListener("click", () => {
  form.reset();
  scriptInput.value = "";
  latestMarkdown = "";
  result.innerHTML = [
    "<h3>可以怎么用</h3>",
    "<p>把剧本片段粘贴进来，选择分析重点。它会给出问题排序、保留资产、修改清单和可测试的改写方向。</p>",
    "<ul>",
    "<li>开发阶段：看结构、人物弧光和主题表达。</li>",
    "<li>筹备阶段：看场景成本、拍摄难点和可降本方案。</li>",
    "<li>改稿阶段：看逐场功能、信息释放和下一版动作。</li>",
    "</ul>"
  ].join("");
  updateCounter();
  localStorage.removeItem(draftKey);
  updateDraftState(null);
  setStatus("已清空输入。");
  scriptInput.focus();
});
sampleButton.addEventListener("click", loadSample);
saveDraftButton.addEventListener("click", () => saveDraft(true));
exportProjectButton.addEventListener("click", exportProject);
copyButton.addEventListener("click", copyMarkdown);
downloadButton.addEventListener("click", downloadMarkdown);

updateCounter();
restoreDraft();
checkService();
