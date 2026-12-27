const SAMPLE_TRANSCRIPT = `嗯，其实我最近一直在想一件事啊，就是自从有了AI之后，我每天写的字数确实比以前多了好几倍，然后呢，刚开始觉得真香，写得又快又顺。但是怎么说呢，干了一年多之后，我自己先有点反胃了。前几天我翻出五年前写过的豆瓣书评，我还愿意一句一句读完，能想起当时坐在地铁上的心境。可最近让模型大改过的那些稿子，我自己都不想回头看，因为虽然观点还是我的，但说话的味儿已经不是我了，就像天天吃预制菜一样。值得注意的是，这不是工具的问题，而是我们把思考外包了，总而言之，工具赋能我们的时候，人还是得守住自己的表达欲！`;

const SLOP_RULES = [
  { name: "套路对仗", re: /(不是.{1,18}而是|不止是.{1,18}更是|不仅是.{1,18}更是)/g },
  { name: "播音过渡", re: /(值得注意的是|换句话说|总而言之|综上所述|接下来让我们|不可否认的是)/g },
  { name: "营销词", re: /(赋能|颠覆|降维打击|封神|炸裂|护城河|撕开遮羞布|拉满|绝杀)/g },
  { name: "感叹号过多", re: /[！!]/g, minCount: 2 },
];

const FILLER_PATTERNS = [
  /(^|[，。！？\s])(嗯+|啊+|呃+|那个+|就是说|怎么说呢|然后呢|其实呢)[，、\s]*/g,
  /([，。])(然后|就是|就是说)[，、]/g,
];

const $ = (id) => document.getElementById(id);

function countChars(str) {
  return (str || "").replace(/\s+/g, "").length;
}

function localCleanTranscript(raw) {
  let text = (raw || "").trim();
  if (!text) return "";

  for (const re of FILLER_PATTERNS) {
    text = text.replace(re, "$1");
  }
  text = text.replace(/，{2,}/g, "，").replace(/。{2,}/g, "。").replace(/^[，、]+/, "");

  // Split into natural readable short paragraphs (~65-85 chars per paragraph)
  const sentences = text.split(/(?<=[。！？])/).map((s) => s.trim()).filter(Boolean);
  const paras = [];
  let buf = "";
  for (const s of sentences) {
    if (buf && countChars(buf + s) > 85) {
      paras.push(buf);
      buf = s;
    } else {
      buf += s;
    }
  }
  if (buf) paras.push(buf);
  return paras.join("\n\n");
}

function stripCommonAiSlop(text) {
  let out = (text || "").trim();
  if (!out) return "";
  out = out
    .replace(/(值得注意的是|换句话说|总而言之|综上所述|接下来让我们|不可否认的是)[，,：:\s]*/g, "")
    .replace(/赋能/g, "帮助")
    .replace(/颠覆/g, "改变")
    .replace(/降维打击/g, "明显领先")
    .replace(/！+/g, "。")
    .replace(/!+/g, "。")
    .replace(/。{2,}/g, "。");
  return out;
}

function scanAiSlop(text) {
  const hits = [];
  for (const rule of SLOP_RULES) {
    const matches = text.match(rule.re) || [];
    const minCount = rule.minCount || 1;
    if (matches.length >= minCount) {
      hits.push({ label: `${rule.name} ${matches.length}`, samples: [...new Set(matches)].slice(0, 3) });
    }
  }
  const longParas = (text || "")
    .split(/\n+/)
    .filter((p) => countChars(p) > 88);
  if (longParas.length > 0) {
    hits.push({ label: `超88字长段 ${longParas.length}`, samples: ["建议拆短以适配手机阅读"] });
  }
  return hits;
}

// Lightweight LCS token diff (splits Chinese by char and English/numbers by word)
function tokenize(text) {
  return (text || "").match(/[A-Za-z0-9_]+|\n+|./g) || [];
}

function computeDiff(oldText, newText) {
  const a = tokenize(oldText);
  const b = tokenize(newText);
  // Guard very long inputs by sentence-level diff
  if (a.length * b.length > 1800000) {
    const sa = (oldText || "").split(/(?<=[。！？\n])/);
    const sb = (newText || "").split(/(?<=[。！？\n])/);
    return lcsDiff(sa, sb);
  }
  return lcsDiff(a, b);
}

function lcsDiff(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: "eq", val: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "del", val: a[i++] });
    } else {
      out.push({ type: "ins", val: b[j++] });
    }
  }
  while (i < m) out.push({ type: "del", val: a[i++] });
  while (j < n) out.push({ type: "ins", val: b[j++] });
  return out;
}

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderDiff() {
  const parts = computeDiff($("rawInput").value, $("outEditor").value);
  let html = "";
  for (const p of parts) {
    const safe = escapeHtml(p.val);
    if (p.type === "del") html += `<span class="diff-del">${safe}</span>`;
    else if (p.type === "ins") html += `<span class="diff-ins">${safe}</span>`;
    else html += safe;
  }
  $("diffView").innerHTML = html || '<span style="color:var(--ink-muted)">左侧输入原稿并整理后，这里会显示逐词校对对比。</span>';
}

function updateStatsAndRadar() {
  $("rawMeta").textContent = `${countChars($("rawInput").value)} 字`;
  $("outMeta").textContent = `${countChars($("outEditor").value)} 字`;

  const hits = scanAiSlop($("outEditor").value);
  const box = $("radarTags");
  if (!hits.length) {
    box.innerHTML = '<span class="tag tag-clean">未检测到常见 AI 套话与超长段落</span>';
  } else {
    box.innerHTML = hits
      .map((h) => `<span class="tag tag-warn" title="${escapeHtml(h.samples.join("、"))}">${escapeHtml(h.label)}</span>`)
      .join("");
  }
  if (!$("diffView").classList.contains("hidden")) {
    renderDiff();
  }
}

async function runAiPolish() {
  const raw = $("rawInput").value.trim();
  if (!raw) return;
  const base = (localStorage.getItem("vth_base") || $("apiBase").value || "").trim().replace(/\/+$/, "");
  const key = (localStorage.getItem("vth_key") || $("apiKey").value || "").trim();
  const model = (localStorage.getItem("vth_model") || $("apiModel").value || "gpt-4.1-mini").trim();

  if (!base || !key) {
    $("settingsPanel").classList.remove("hidden");
    $("statusText").textContent = "请先填写 API Base URL 与 API Key，或先使用本地清理";
    return;
  }

  $("statusText").textContent = "正在克制润色中……";
  try {
    const resp = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [
          {
            role: "system",
            content:
              "你是中文口述稿校对编辑。任务：把语音转文字草稿整理为自然通顺的短段落（每段不超过88字）。铁律：最大程度保留作者原句、口吻和个人表达；只清理口头禅、错别字与语病；严禁使用「不是X而是Y」「值得注意的是」「总而言之」「赋能」「颠覆」等AI套话；不要拔高升华，不要添加原稿没有的观点。直接输出整理后的正文。",
          },
          { role: "user", content: raw },
        ],
      }),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error("空响应");
    $("outEditor").value = content;
    $("statusText").textContent = "润色完成，可切到「红绿校对 Diff」核对改动";
    updateStatsAndRadar();
  } catch (err) {
    $("statusText").textContent = `调用失败：${err.message}`;
  }
}

function init() {
  $("apiBase").value = localStorage.getItem("vth_base") || "https://api.openai.com/v1";
  $("apiKey").value = localStorage.getItem("vth_key") || "";
  $("apiModel").value = localStorage.getItem("vth_model") || "gpt-4.1-mini";

  $("btnSample").addEventListener("click", () => {
    $("rawInput").value = SAMPLE_TRANSCRIPT;
    $("outEditor").value = localCleanTranscript(SAMPLE_TRANSCRIPT);
    $("statusText").textContent = "已载入示例并完成本地清理";
    updateStatsAndRadar();
  });

  $("btnLocalClean").addEventListener("click", () => {
    $("outEditor").value = localCleanTranscript($("rawInput").value);
    localStorage.setItem("vth_out_draft", $("outEditor").value);
    $("statusText").textContent = "已完成本地去口头禅与短段整理";
    updateStatsAndRadar();
  });

  $("btnStripSlop").addEventListener("click", () => {
    const src = $("outEditor").value.trim() || $("rawInput").value.trim();
    $("outEditor").value = stripCommonAiSlop(src);
    localStorage.setItem("vth_out_draft", $("outEditor").value);
    $("statusText").textContent = "已本地清理常见 AI 过渡词与营销词";
    updateStatsAndRadar();
  });

  // Restore autosaved drafts
  const savedRaw = localStorage.getItem("vth_raw_draft");
  const savedOut = localStorage.getItem("vth_out_draft");
  if (savedRaw) $("rawInput").value = savedRaw;
  if (savedOut) $("outEditor").value = savedOut;

  $("btnAiPolish").addEventListener("click", runAiPolish);

  $("btnSettings").addEventListener("click", () => {
    $("settingsPanel").classList.toggle("hidden");
  });

  $("btnSaveSettings").addEventListener("click", () => {
    localStorage.setItem("vth_base", $("apiBase").value.trim());
    localStorage.setItem("vth_key", $("apiKey").value.trim());
    localStorage.setItem("vth_model", $("apiModel").value.trim());
    $("settingsPanel").classList.add("hidden");
    $("statusText").textContent = "接口设置已保存在本机浏览器";
  });

  $("tabEdit").addEventListener("click", () => {
    $("tabEdit").classList.add("active");
    $("tabDiff").classList.remove("active");
    $("outEditor").classList.remove("hidden");
    $("diffView").classList.add("hidden");
  });

  $("tabDiff").addEventListener("click", () => {
    $("tabDiff").classList.add("active");
    $("tabEdit").classList.remove("active");
    $("outEditor").classList.add("hidden");
    $("diffView").classList.remove("hidden");
    renderDiff();
  });

  $("btnCopy").addEventListener("click", async () => {
    await navigator.clipboard.writeText($("outEditor").value);
    $("statusText").textContent = "已复制到剪贴板";
  });

  $("btnExport").addEventListener("click", () => {
    const blob = new Blob([$("outEditor").value], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `draft-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $("rawInput").addEventListener("input", () => {
    localStorage.setItem("vth_raw_draft", $("rawInput").value);
    updateStatsAndRadar();
  });
  $("outEditor").addEventListener("input", () => {
    localStorage.setItem("vth_out_draft", $("outEditor").value);
    updateStatsAndRadar();
  });
  updateStatsAndRadar();
}

init();
