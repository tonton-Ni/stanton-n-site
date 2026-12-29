/*
 * app.js —— 务实版主页渲染脚本：
 *   1) 主题切换（浅色/深色，记住选择，默认跟随浅色简洁风）
 *   2) 顶部导航、统计栏、关于我、更新日志
 *   3) 项目展示（支持 卡片 / 列表 两种视图，支持搜索与标签筛选）
 *   4) 快捷键：/ 聚焦搜索，Esc 清空搜索
 * ⚠️ 平时不需要改这个文件。添加网站或修改文案请去 index.html。
 */
(function () {
  "use strict";

  const sections = window.SECTIONS || [];
  const items = (window.ITEMS || [])
    .filter(g => g && g.id && g.title && !g.hidden)
    .sort((a, b) => (b.added || "").localeCompare(a.added || ""));
  const profile = window.PROFILE || {};

  const $ = id => document.getElementById(id);
  const sectionsEl = $("sections");
  const tagsEl = $("tags");
  const search = $("search");
  const resultCount = $("resultCount");
  const viewSwitch = $("viewSwitch");

  let activeTag = "全部";
  let viewMode = "grid";

  try {
    const savedView = localStorage.getItem("stanton_view");
    if (savedView === "list" || savedView === "grid") viewMode = savedView;
  } catch (_) {}

  // ---------- 工具函数 ----------
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // 没填颜色时，根据文件夹名分配一个克制低饱和色
  const MUTED_PALETTE = ["#2563eb", "#0f766e", "#b45309", "#4f46e5", "#475569", "#0369a1", "#be123c"];
  const autoColor = id => {
    let h = 0;
    for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return MUTED_PALETTE[h % MUTED_PALETTE.length];
  };

  const inSection = s => items.filter(g => g.section === s.id);
  const linkOf = g => g.url ? g.url : encodeURI(g.id) + "/index.html";
  const fmtDate = d => String(d || "").replace(/-/g, ".");
  const pad2 = n => String(n).padStart(2, "0");

  // ---------- 1. 主题切换 ----------
  function initTheme() {
    const btn = $("themeToggle");
    const root = document.documentElement;
    const apply = t => {
      root.dataset.theme = t;
      if (btn) {
        btn.setAttribute("aria-label", t === "dark" ? "切换到浅色模式" : "切换到深色模式");
        btn.title = t === "dark" ? "切换到浅色模式" : "切换到深色模式";
        btn.innerHTML = t === "dark"
          ? '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
          : '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z"/></svg>';
      }
    };

    let initial = root.dataset.theme === "dark" || root.dataset.theme === "light"
      ? root.dataset.theme
      : "light";
    try {
      const saved = localStorage.getItem("stanton_theme");
      if (saved === "light" || saved === "dark") initial = saved;
    } catch (_) {}
    apply(initial);

    if (btn) {
      btn.addEventListener("click", () => {
        const next = root.dataset.theme === "dark" ? "light" : "dark";
        apply(next);
        try { localStorage.setItem("stanton_theme", next); } catch (_) {}
      });
    }
  }

  // ---------- 2. 顶部导航 ----------
  function renderNav() {
    const nav = $("nav");
    if (!nav) return;
    const links = sections.map(s => `<a href="#sec-${esc(s.id)}">${esc(s.title)}</a>`);
    if ($("about")) links.push('<a href="#about">关于我</a>');
    if ($("log")) links.push('<a href="#log">更新日志</a>');
    nav.innerHTML = links.join("");
  }

  // ---------- 3. 简介与统计 ----------
  function renderIntroMeta() {
    const el = $("heroCount");
    if (!el) return;
    const counts = sections.map(s => esc(s.title) + " <b>" + inSection(s).length + "</b>").join(" · ");
    el.innerHTML = `共收录 <b>${items.length}</b> 个项目（${counts}），纯静态原生手写，离线可直接打开。`;
  }

  function renderStats() {
    const el = $("stats");
    if (!el) return;
    const data = [{ label: "全部项目", value: items.length }]
      .concat(sections.map(s => ({ label: s.title, value: inSection(s).length })))
      .concat([
        { label: "标签分类", value: new Set(items.flatMap(g => g.tags || [])).size },
        { label: "外部依赖", value: 0 },
      ]);
    el.innerHTML = data.map(d =>
      `<div class="stat"><b>${d.value}</b><span>${esc(d.label)}</span></div>`
    ).join("");
  }

  // ---------- 4. 项目卡片 / 列表 ----------
  function renderCard(g, i) {
    const color = g.color || autoColor(g.id);
    const iconStr = String(g.icon || [...String(g.title)][0]);
    const cover = g.cover
      ? `<img src="${esc(g.cover)}" alt="" loading="lazy">`
      : `<span class="cover-glyph">${esc(iconStr)}</span>
         <span class="cover-meta">
           <span class="cover-num">#${pad2(i + 1)}</span>
           ${g.added ? `<span>${esc(fmtDate(g.added))}</span>` : ""}
         </span>`;
    const tags = (g.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join("");
    const ext = g.url ? ' target="_blank" rel="noopener"' : "";

    return `
      <li>
        <a class="card" href="${esc(linkOf(g))}"${ext} style="--c:${esc(color)}">
          <div class="cover">${cover}</div>
          <div class="card-body">
            <h3 class="card-title">${esc(g.title)}${g.subtitle ? `<span class="card-sub">${esc(g.subtitle)}</span>` : ""}</h3>
            ${g.desc ? `<p class="card-desc">${esc(g.desc)}</p>` : ""}
            <div class="card-foot">
              <div class="card-tags">${tags}</div>
              <span class="go">打开 →</span>
            </div>
          </div>
        </a>
      </li>`;
  }

  function renderRow(g, i) {
    const color = g.color || autoColor(g.id);
    const tags = (g.tags || []).slice(0, 3).map(t => `<span class="tag">${esc(t)}</span>`).join("");
    const ext = g.url ? ' target="_blank" rel="noopener"' : "";
    return `
      <li>
        <a class="row" href="${esc(linkOf(g))}"${ext} style="--c:${esc(color)}">
          <span class="row-num">${pad2(i + 1)}</span>
          <span class="row-title"><span class="row-dot" aria-hidden="true"></span><strong>${esc(g.title)}</strong></span>
          <span class="row-desc">${esc(g.desc || g.subtitle || "")}</span>
          <span class="row-tags">${tags}</span>
          <span class="row-date">${g.added ? esc(fmtDate(g.added)) : ""}</span>
          <span class="row-go">打开 →</span>
        </a>
      </li>`;
  }

  function renderTags() {
    const all = ["全部"].concat(Array.from(new Set(items.flatMap(g => g.tags || []))));
    tagsEl.innerHTML = all.map(t =>
      `<button type="button" class="${t === activeTag ? "on" : ""}" data-tag="${esc(t)}">${esc(t)}</button>`
    ).join("");
  }

  function syncViewButtons() {
    if (!viewSwitch) return;
    viewSwitch.querySelectorAll("button").forEach(b => {
      const on = b.dataset.view === viewMode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
  }

  function renderProjects() {
    const q = search.value.trim().toLowerCase();
    const filtering = !!q || activeTag !== "全部";
    const match = g =>
      (activeTag === "全部" || (g.tags || []).includes(activeTag)) &&
      (!q || [g.title, g.subtitle, g.desc, g.id].concat(g.tags || []).join(" ").toLowerCase().includes(q));

    let totalShown = 0;
    const html = sections.map(s => {
      const list = inSection(s).filter(match);
      totalShown += list.length;
      if (filtering && !list.length) return "";
      const content = list.length
        ? (viewMode === "list"
            ? `<ul class="list">${list.map((g, i) => renderRow(g, i)).join("")}</ul>`
            : `<ul class="grid">${list.map((g, i) => renderCard(g, i)).join("")}</ul>`)
        : `<p class="empty">暂无项目</p>`;
      return `
        <section class="section" id="sec-${esc(s.id)}">
          <div class="sec-head">
            <div class="sec-title-group">
              <h2>${esc(s.title)}</h2>
              ${s.desc ? `<span class="sec-desc">${esc(s.desc)}</span>` : ""}
            </div>
            <span class="sec-count">${list.length} 项</span>
          </div>
          ${content}
        </section>`;
    }).join("");

    if (resultCount) {
      resultCount.textContent = filtering ? `匹配 ${totalShown} / ${items.length} 项` : `共 ${items.length} 项`;
    }

    if (!html) {
      sectionsEl.innerHTML = `<div class="no-result">
        <p>没有找到匹配的项目，可以换个关键词或清除筛选。</p>
        <button type="button" data-clear>清除筛选</button>
      </div>`;
      return;
    }

    sectionsEl.innerHTML = html;
  }

  // ---------- 5. 关于我 ----------
  function renderAbout() {
    const el = $("about");
    if (!el) return;
    if (!profile.name) { el.remove(); return; }

    const bio = (profile.bio || []).map(p => `<p>${esc(p)}</p>`).join("");
    const fields = (profile.fields || []).map(f =>
      `<div class="field">
         <span class="field-icon" aria-hidden="true">${esc(f.icon || "•")}</span>
         <div><h4>${esc(f.title || "")}</h4><p>${esc(f.desc || "")}</p></div>
       </div>`
    ).join("");
    const links = (profile.links || []).map(l =>
      `<a class="link-pill" href="${esc(l.href || "#")}" target="_blank" rel="noopener">${esc(l.label || "链接")} ↗</a>`
    ).join("");

    el.innerHTML = `
      <div class="sec-head">
        <div class="sec-title-group"><h2>关于我</h2></div>
        <span class="sec-count">${esc(profile.name)}</span>
      </div>
      <div class="about-grid">
        <article class="panel profile">
          <div class="avatar" aria-hidden="true">${esc(profile.monogram || [...String(profile.name)][0])}</div>
          <div class="profile-main">
            <h3 class="profile-name">${esc(profile.name)}${profile.status ? `<span class="status">${esc(profile.status)}</span>` : ""}</h3>
            ${profile.role ? `<p class="role">${esc(profile.role)}</p>` : ""}
            <div class="bio">${bio}</div>
            ${links ? `<div class="profile-links">${links}</div>` : ""}
          </div>
        </article>
        ${fields ? `<div class="panel fields">${fields}</div>` : ""}
      </div>`;
  }

  // ---------- 6. 更新日志 ----------
  function renderLog() {
    const el = $("log");
    if (!el) return;

    const byDate = new Map();
    items.forEach(g => {
      if (!g.added) return;
      if (!byDate.has(g.added)) byDate.set(g.added, []);
      byDate.get(g.added).push(g);
    });

    const entries = Array.from(byDate.entries())
      .map(([date, list]) => ({ date, list }))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));

    if (!entries.length) { el.remove(); return; }

    el.innerHTML = `
      <div class="sec-head">
        <div class="sec-title-group">
          <h2>更新日志</h2>
          <span class="sec-desc">按 added 日期自动汇总</span>
        </div>
        <span class="sec-count">${entries.length} 条记录</span>
      </div>
      <ol class="timeline">
        ${entries.map(e => {
          const chips = e.list.map(g => {
            const ext = g.url ? ' target="_blank" rel="noopener"' : "";
            return `<a class="log-chip" href="${esc(linkOf(g))}"${ext} style="--c:${esc(g.color || autoColor(g.id))}">${esc(g.title)}</a>`;
          }).join("");
          return `<li class="log-item">
            <time>${esc(fmtDate(e.date))}</time>
            <div class="log-body">
              <span class="log-summary">新增 ${e.list.length} 个项目：</span>
              <div class="log-chips">${chips}</div>
            </div>
          </li>`;
        }).join("")}
      </ol>`;
  }

  // ---------- 事件绑定 ----------
  tagsEl.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    activeTag = b.dataset.tag;
    renderTags();
    renderProjects();
  });

  if (viewSwitch) {
    viewSwitch.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b || !b.dataset.view) return;
      viewMode = b.dataset.view;
      try { localStorage.setItem("stanton_view", viewMode); } catch (_) {}
      syncViewButtons();
      renderProjects();
    });
  }

  search.addEventListener("input", renderProjects);
  search.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      search.value = "";
      search.blur();
      renderProjects();
    }
  });

  sectionsEl.addEventListener("click", e => {
    if (e.target.closest("[data-clear]")) {
      search.value = "";
      activeTag = "全部";
      renderTags();
      renderProjects();
    }
  });

  document.addEventListener("keydown", e => {
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") {
      e.preventDefault();
      search.focus();
      search.select();
    }
  });

  // ---------- 启动 ----------
  initTheme();
  renderIntroMeta();
  renderStats();
  renderAbout();
  renderLog();
  renderNav();
  renderTags();
  syncViewButtons();
  renderProjects();

  const yearEl = $("year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();
})();
