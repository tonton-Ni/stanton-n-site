/*
 * app.js —— 主页的“发动机”，负责把 index.html 里填写的内容画成卡片。
 * ⚠️ 平时不需要改这个文件。添加网站请去 index.html。
 */
(function () {
  const sections = window.SECTIONS || [];
  const items = (window.ITEMS || [])
    .filter(g => g && g.id && g.title && !g.hidden)                      // 没填 id / title 或标了 hidden 的不显示
    .sort((a, b) => (b.added || "").localeCompare(a.added || ""));     // 按日期排序，新的在前

  const $ = id => document.getElementById(id);
  const main = $("sections"), tagsEl = $("tags"), search = $("search");
  let activeTag = "全部";

  // 防止填写的文字里有 < > 等符号把页面弄乱
  const esc = s => String(s ?? "").replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // 没填颜色时，根据文件夹名自动生成一个固定的颜色
  const autoColor = id => {
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `hsl(${h} 55% 48%)`;
  };

  const inSection = s => items.filter(g => g.section === s.id);

  // 链接：填了 url 就用 url（可以是外部网址），否则打开 文件夹名/index.html
  const linkOf = g => g.url ? g.url : `${encodeURI(g.id)}/index.html`;

  // 生成一张卡片
  function card(g) {
    const color = g.color || autoColor(g.id);
    const cover = g.cover
      ? `<img src="${esc(g.cover)}" alt="" loading="lazy">`
      : `<span class="icon">${esc(g.icon || [...g.title][0])}</span>`;
    const tags = (g.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join("");
    const external = g.url ? ` target="_blank" rel="noopener"` : "";
    return `
      <li>
        <a class="card" href="${esc(linkOf(g))}"${external} style="--c:${esc(color)}">
          <div class="cover">${cover}</div>
          <div class="body">
            <h3>${esc(g.title)}${g.subtitle ? ` <small>${esc(g.subtitle)}</small>` : ""}</h3>
            ${g.desc ? `<p>${esc(g.desc)}</p>` : ""}
            <div class="meta">${tags}</div>
          </div>
        </a>
      </li>`;
  }

  // 顶部的板块跳转按钮
  function renderJump() {
    $("jump").innerHTML = sections.map(s =>
      `<a href="#sec-${esc(s.id)}">${esc(s.icon || "")} ${esc(s.title)} <b>${inSection(s).length}</b></a>`
    ).join("");
  }

  // 标签筛选按钮（自动汇总所有填写过的标签）
  function renderTags() {
    const all = ["全部", ...new Set(items.flatMap(g => g.tags || []))];
    tagsEl.innerHTML = all.map(t =>
      `<button type="button" class="${t === activeTag ? "on" : ""}" data-tag="${esc(t)}">${esc(t)}</button>`
    ).join("");
  }

  // 画出所有板块
  function render() {
    const q = search.value.trim().toLowerCase();
    const filtering = q || activeTag !== "全部";
    const match = g =>
      (activeTag === "全部" || (g.tags || []).includes(activeTag)) &&
      (!q || [g.title, g.subtitle, g.desc, g.id, ...(g.tags || [])].join(" ").toLowerCase().includes(q));

    main.innerHTML = sections.map(s => {
      const list = inSection(s).filter(match);
      if (filtering && !list.length) return "";   // 搜索时隐藏没有结果的板块
      const content = list.length
        ? `<ul class="grid">${list.map(card).join("")}</ul>`
        : `<p class="empty">敬请期待</p>`;
      return `
        <section class="section" id="sec-${esc(s.id)}">
          <div class="section-head">
            <h2>${esc(s.icon || "")} ${esc(s.title)}</h2>
            ${s.desc ? `<span>${esc(s.desc)}</span>` : ""}
          </div>
          ${content}
        </section>`;
    }).join("") || `<p class="empty">没有找到匹配的内容</p>`;
  }

  tagsEl.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    activeTag = b.dataset.tag;
    renderTags(); render();
  });
  search.addEventListener("input", render);

  $("year").textContent = new Date().getFullYear();
  renderJump(); renderTags(); render();
})();
