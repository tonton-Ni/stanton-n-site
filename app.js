/*
 * app.js —— 主页的“发动机”：
 *   1) Canvas 星尘粒子 + 星座连线 + 流星
 *   2) 统计数字条（数字滚动）
 *   3) 关于我（读取 window.PROFILE）
 *   4) 项目卡片（读取 window.SECTIONS / window.ITEMS）
 *   5) 更新日志（读取 window.LOG，未覆盖的网站按 added 自动汇总）
 *   6) 各种小交互：滚动进场、卡片倾斜/聚光、/ 聚焦搜索、回到顶部
 * ⚠️ 平时不需要改这个文件。加网站请去 index.html。
 */
(function () {
  "use strict";

  const sections = window.SECTIONS || [];
  const items = (window.ITEMS || [])
    .filter(g => g && g.id && g.title && !g.hidden)                    // 没填 id / title 或标了 hidden 的不显示
    .sort((a, b) => (b.added || "").localeCompare(a.added || ""));     // 按日期排序，新的在前
  const profile = window.PROFILE || {};
  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const $ = id => document.getElementById(id);
  const main = $("projects"), sectionsEl = $("sections"), tagsEl = $("tags"), search = $("search");
  let activeTag = "全部";

  // ---------- 小工具 ----------
  // 防止填写的文字里有 < > 等符号把页面弄乱
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // 没填颜色时，根据文件夹名自动生成一个固定的颜色
  const autoColor = id => {
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return "hsl(" + h + " 62% 52%)";
  };

  const inSection = s => items.filter(g => g.section === s.id);

  // 链接：填了 url 就用 url（可以是外部网址），否则打开 文件夹名/index.html
  const linkOf = g => g.url ? g.url : encodeURI(g.id) + "/index.html";

  const fmtDate = d => String(d || "").replace(/-/g, ".");
  const pad2 = n => String(n).padStart(2, "0");

  // ======================================================================
  // 1. 星尘粒子背景
  // ======================================================================
  function initStars() {
    const canvas = $("stars");
    if (!canvas) return;
    const ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) return;

    const PALETTE = ["#ffffff", "#d6ecff", "#b9d0ff", "#dcc9ff", "#ffd1ea", "#aef3ff"];
    let W = 0, H = 0, DPR = 1;
    let stars = [], shots = [], raf = 0, running = true, tick = 0;
    const mouse = { x: .5, y: .5, tx: .5, ty: .5 };

    function makeStars() {
      const n = Math.max(60, Math.min(230, Math.round(W * H / 8500)));
      stars = [];
      for (let i = 0; i < n; i++) {
        const z = Math.random() * Math.random() * 0.9 + 0.25;          // 深度：越大越亮、视差越强
        stars.push({
          x: Math.random() * W, y: Math.random() * H, z,
          r: 0.45 + z * 1.35,
          c: PALETTE[(Math.random() * PALETTE.length) | 0],
          tw: Math.random() * 6.283,
          ts: 0.008 + Math.random() * 0.03,
          vx: (Math.random() - .5) * 0.06 * z,
          vy: (Math.random() - .5) * 0.06 * z,
        });
      }
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      const ox = (mouse.x - .5) * 34, oy = (mouse.y - .5) * 34;
      const bright = [];

      for (const s of stars) {
        s.x += s.vx; s.y += s.vy;
        if (s.x < -12) s.x = W + 12; else if (s.x > W + 12) s.x = -12;
        if (s.y < -12) s.y = H + 12; else if (s.y > H + 12) s.y = -12;

        const px = s.x - ox * s.z, py = s.y - oy * s.z;
        const tw = 0.58 + 0.42 * Math.sin(tick * s.ts + s.tw);
        const a = (0.25 + 0.75 * s.z) * tw;

        ctx.globalAlpha = a;
        ctx.fillStyle = s.c;
        ctx.beginPath();
        ctx.arc(px, py, s.r, 0, 6.2832);
        ctx.fill();

        if (s.z > 0.72) {
          ctx.globalAlpha = a * 0.16;
          ctx.beginPath();
          ctx.arc(px, py, s.r * 3.6, 0, 6.2832);
          ctx.fill();
          bright.push({ x: px, y: py });
        }
      }

      // 星座连线：只连较亮的星，距离越近越清晰
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = "#9fb4ff";
      const MAX = 122, MAX2 = MAX * MAX;
      for (let i = 0; i < bright.length; i++) {
        const a = bright[i];
        for (let j = i + 1; j < bright.length; j++) {
          const b = bright[j];
          const dx = a.x - b.x, dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < MAX2) {
            ctx.globalAlpha = (1 - Math.sqrt(d2) / MAX) * 0.17;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;

      // 流星
      if (!reduceMotion) {
        if (Math.random() < 0.007 && shots.length < 2) {
          shots.push({
            x: W * (0.15 + Math.random() * 0.75), y: H * Math.random() * 0.35,
            vx: 6 + Math.random() * 5, vy: 2.6 + Math.random() * 2.2,
            life: 0, max: 46 + Math.random() * 30,
          });
        }
        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          s.x += s.vx; s.y += s.vy; s.life++;
          const k = Math.max(0, 1 - s.life / s.max);
          const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 11, s.y - s.vy * 11);
          g.addColorStop(0, "rgba(215,232,255," + (0.85 * k).toFixed(3) + ")");
          g.addColorStop(1, "rgba(160,190,255,0)");
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.8;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(s.x - s.vx * 11, s.y - s.vy * 11);
          ctx.stroke();
          if (s.life > s.max) shots.splice(i, 1);
        }
      }
    }

    function resize() {
      W = window.innerWidth; H = window.innerHeight;
      DPR = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      makeStars();
      if (reduceMotion) draw();
    }

    function loop() {
      tick++;
      mouse.x += (mouse.tx - mouse.x) * 0.05;
      mouse.y += (mouse.ty - mouse.y) * 0.05;
      draw();
      if (running && !reduceMotion) raf = requestAnimationFrame(loop);
    }

    resize();
    if (reduceMotion) return;

    window.addEventListener("resize", () => { clearTimeout(resize._t); resize._t = setTimeout(resize, 150); });
    window.addEventListener("pointermove", e => {
      mouse.tx = e.clientX / window.innerWidth;
      mouse.ty = e.clientY / window.innerHeight;
    }, { passive: true });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!running) {
        running = true;
        raf = requestAnimationFrame(loop);
      }
    });

    raf = requestAnimationFrame(loop);
  }

  // ======================================================================
  // 进场动画（IntersectionObserver）
  // ======================================================================
  const io = ("IntersectionObserver" in window) ? new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting) {
        en.target.classList.add("in");
        io.unobserve(en.target);
      }
    });
  }, { threshold: 0.08, rootMargin: "0px 0px -36px 0px" }) : null;

  function observeReveals(root) {
    const els = root.querySelectorAll(".reveal:not(.in)");
    if (!io || reduceMotion) { els.forEach(el => el.classList.add("in")); return; }
    els.forEach(el => io.observe(el));
  }

  // ======================================================================
  // 2. 统计数字条
  // ======================================================================
  function renderStats() {
    const el = $("stats");
    if (!el) return;
    const data = [{ label: "项目总数", value: items.length }]
      .concat(sections.map(s => ({ label: s.title, value: inSection(s).length })))
      .concat([
        { label: "标签", value: new Set(items.flatMap(g => g.tags || [])).size },
        { label: "外部依赖", value: 0 },
      ]);
    el.innerHTML = data.map(d =>
      `<div class="stat"><b data-count="${d.value}">${reduceMotion ? d.value : 0}</b><span>${esc(d.label)}</span></div>`
    ).join("");
    animateCounts(el);
  }

  function animateCounts(root) {
    const nums = Array.from(root.querySelectorAll("[data-count]"));
    const run = b => {
      const target = Number(b.dataset.count) || 0;
      if (reduceMotion || target === 0) { b.textContent = target; return; }
      const dur = 1000, t0 = performance.now();
      const step = now => {
        const p = Math.min(1, (now - t0) / dur);
        const e = 1 - Math.pow(1 - p, 3);
        b.textContent = Math.round(target * e);
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    if (!("IntersectionObserver" in window)) { nums.forEach(run); return; }
    const o = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (en.isIntersecting) { run(en.target); o.unobserve(en.target); }
      });
    }, { threshold: 0.4 });
    nums.forEach(n => o.observe(n));
  }

  // ======================================================================
  // 3. 关于我
  // ======================================================================
  function renderAbout() {
    const el = $("about");
    if (!el) return;
    if (!profile.name) { el.remove(); return; }

    const bio = (profile.bio || []).map(p => `<p>${esc(p)}</p>`).join("");
    const fields = (profile.fields || []).map((f, i) =>
      `<div class="field reveal" style="--i:${i + 2}">
         <span class="field-icon" aria-hidden="true">${esc(f.icon || "✦")}</span>
         <div><h4>${esc(f.title || "")}</h4><p>${esc(f.desc || "")}</p></div>
       </div>`
    ).join("");
    const now = (profile.now || []).map(t => `<li>${esc(t)}</li>`).join("");
    const links = (profile.links || []).map(l =>
      `<a class="link-pill" href="${esc(l.href || "#")}" target="_blank" rel="noopener">${esc(l.label || "链接")} ↗</a>`
    ).join("");

    el.innerHTML = `
      <div class="sec-head reveal">
        <div><span class="sec-kicker">ABOUT ME</span><h2>关于我</h2></div>
        <span class="sec-count">${esc(profile.name)}</span>
      </div>
      <div class="about-grid">
        <article class="glass profile reveal" style="--i:1">
          <div class="avatar" aria-hidden="true"><span><i>${esc(profile.monogram || [...String(profile.name)][0])}</i></span></div>
          <div class="profile-main">
            <h3>${esc(profile.name)}${profile.status ? `<span class="status"><i></i>${esc(profile.status)}</span>` : ""}</h3>
            ${profile.role ? `<p class="role">${esc(profile.role)}</p>` : ""}
            <div class="bio">${bio}</div>
            ${links ? `<div class="profile-links">${links}</div>` : ""}
          </div>
        </article>
        <div class="about-side">
          ${fields ? `<div class="fields">${fields}</div>` : ""}
          ${now ? `<div class="glass now reveal" style="--i:5"><h4><span class="blink">▍</span>正在折腾</h4><ul>${now}</ul></div>` : ""}
        </div>
      </div>`;
  }

  // ======================================================================
  // 4. 项目卡片
  // ======================================================================
  function card(g, i) {
    const color = g.color || autoColor(g.id);
    const iconStr = String(g.icon || [...String(g.title)][0]);
    const len = [...iconStr].length;
    const size = len <= 1 ? "clamp(56px, 6.4vw, 88px)" : (len === 2 ? "clamp(40px, 4.4vw, 56px)" : "clamp(28px, 3.2vw, 40px)");
    const cover = g.cover
      ? `<img src="${esc(g.cover)}" alt="" loading="lazy">`
      : `<span class="glyph" style="font-size:${size}">${esc(iconStr)}</span>`;
    const tags = (g.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join("");
    const external = g.url ? ` target="_blank" rel="noopener"` : "";
    const dateText = g.added ? String(g.added).slice(5).replace("-", ".") : "";
    return `
      <li class="card-item reveal" style="--i:${i}">
        <a class="card" href="${esc(linkOf(g))}"${external} style="--c:${esc(color)}">
          <div class="cover">
            <span class="rings" aria-hidden="true"></span>
            <span class="num">${pad2(i + 1)}</span>
            ${dateText ? `<span class="date">${esc(dateText)}</span>` : ""}
            ${cover}
          </div>
          <div class="body">
            <h3>${esc(g.title)}${g.subtitle ? `<small>${esc(g.subtitle)}</small>` : ""}</h3>
            ${g.desc ? `<p>${esc(g.desc)}</p>` : ""}
            <div class="meta">${tags}<span class="go">打开 <i>→</i></span></div>
          </div>
        </a>
      </li>`;
  }

  // 顶部板块跳转按钮
  function renderJump() {
    const jump = $("jump");
    if (!jump) return;
    const links = sections.map(s =>
      `<a href="#sec-${esc(s.id)}">${esc(s.icon || "")} ${esc(s.title)} <b>${inSection(s).length}</b></a>`
    );
    if ($("about")) links.push('<a href="#about">✦ 关于我</a>');
    if ($("log")) links.push('<a href="#log">↻ 更新日志</a>');
    jump.innerHTML = links.join("");
  }

  // 标签筛选按钮（自动汇总所有填写过的标签）
  function renderTags() {
    const all = ["全部"].concat(Array.from(new Set(items.flatMap(g => g.tags || []))));
    tagsEl.innerHTML = all.map(t =>
      `<button type="button" class="${t === activeTag ? "on" : ""}" data-tag="${esc(t)}">${esc(t)}</button>`
    ).join("");
  }

  // 画出所有板块
  function render() {
    const q = search.value.trim().toLowerCase();
    const filtering = !!q || activeTag !== "全部";
    const match = g =>
      (activeTag === "全部" || (g.tags || []).includes(activeTag)) &&
      (!q || [g.title, g.subtitle, g.desc, g.id].concat(g.tags || []).join(" ").toLowerCase().includes(q));

    let html = sections.map((s, si) => {
      const list = inSection(s).filter(match);
      if (filtering && !list.length) return "";                       // 搜索时隐藏没有结果的板块
      const content = list.length
        ? `<ul class="grid">${list.map((g, i) => card(g, i)).join("")}</ul>`
        : `<p class="empty">敬请期待 ✦</p>`;
      return `
        <section class="section" id="sec-${esc(s.id)}">
          <div class="sec-head reveal">
            <div><span class="sec-kicker">SECTION ${pad2(si + 1)}</span><h2>${esc(s.icon || "")} ${esc(s.title)}</h2></div>
            ${s.desc ? `<span class="sec-desc">${esc(s.desc)}</span>` : ""}
            <span class="sec-count">${list.length} 个项目</span>
          </div>
          ${content}
        </section>`;
    }).join("");

    if (!html) {
      html = `<div class="no-result">
        <b>∅</b>
        <p>没有找到匹配的内容，换个关键词或标签试试</p>
        <button type="button" data-clear>清除筛选</button>
      </div>`;
    }

    sectionsEl.innerHTML = html;
    if (html.indexOf("class=\"no-result\"") !== -1) return;
    bindCards(sectionsEl);
    // 筛选/搜索时直接显示结果，不再重播入场动画
    if (filtering) sectionsEl.querySelectorAll(".reveal").forEach(el => el.classList.add("in"));
    else observeReveals(sectionsEl);
  }

  // 卡片：鼠标聚光 + 轻微 3D 倾斜
  function bindCards(root) {
    root.querySelectorAll(".card").forEach(el => {
      el.addEventListener("pointermove", e => {
        const r = el.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        el.style.setProperty("--mx", x + "px");
        el.style.setProperty("--my", y + "px");
        if (!reduceMotion && e.pointerType === "mouse") {
          const rx = ((y / r.height) - .5) * -6;
          const ry = ((x / r.width) - .5) * 8;
          el.style.setProperty("--rx", rx.toFixed(2) + "deg");
          el.style.setProperty("--ry", ry.toFixed(2) + "deg");
        }
      });
      el.addEventListener("pointerleave", () => {
        el.style.setProperty("--rx", "0deg");
        el.style.setProperty("--ry", "0deg");
      });
    });
  }

  // ======================================================================
  // 5. 更新日志
  // ======================================================================
  function renderLog() {
    const el = $("log");
    if (!el) return;

    const manual = Array.isArray(window.LOG) ? window.LOG : [];
    const covered = new Set(manual.flatMap(e => e.items || []));

    // 没被手写日志提到的网站，按 added 日期自动汇总
    const byDate = new Map();
    items.forEach(g => {
      if (!g.added || covered.has(g.id)) return;
      if (!byDate.has(g.added)) byDate.set(g.added, []);
      byDate.get(g.added).push(g);
    });
    const auto = [];
    byDate.forEach((list, date) => {
      auto.push({
        date,
        title: `上线 ${list.length} 个新页面`,
        text: list.map(g => "《" + g.title + "》").join("、"),
        items: list.map(g => g.id),
      });
    });

    const entries = manual.concat(auto).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    if (!entries.length) { el.remove(); return; }

    const byId = {};
    items.forEach(g => { byId[g.id] = g; });

    el.innerHTML = `
      <div class="sec-head reveal">
        <div><span class="sec-kicker">CHANGELOG</span><h2>更新日志</h2></div>
        <span class="sec-desc">这里又多了点什么</span>
        <span class="sec-count">${entries.length} 条更新</span>
      </div>
      <ol class="timeline">
        ${entries.map((e, i) => {
          const chips = (e.items || []).map(id => byId[id]).filter(Boolean).map(g =>
            `<span class="log-chip" style="--c:${esc(g.color || autoColor(g.id))}">${esc(g.title)}</span>`
          ).join("");
          return `<li class="log-item reveal" style="--i:${i + 1}">
            <span class="log-dot" aria-hidden="true"></span>
            <time>${esc(fmtDate(e.date))}</time>
            <div class="log-body">
              <h4>${esc(e.title || "更新")}</h4>
              ${e.text ? `<p>${esc(e.text)}</p>` : ""}
              ${chips ? `<div class="log-chips">${chips}</div>` : ""}
            </div>
          </li>`;
        }).join("")}
      </ol>`;
  }

  // ======================================================================
  // 6. 交互事件
  // ======================================================================
  tagsEl.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    activeTag = b.dataset.tag;
    renderTags();
    render();
  });

  search.addEventListener("input", render);
  search.addEventListener("keydown", e => {
    if (e.key === "Escape") { search.value = ""; search.blur(); render(); }
  });

  main.addEventListener("click", e => {
    if (e.target.closest("[data-clear]")) {
      search.value = "";
      activeTag = "全部";
      renderTags();
      render();
    }
  });

  // 按 / 快速聚焦搜索框
  document.addEventListener("keydown", e => {
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") {
      e.preventDefault();
      search.focus();
      search.select();
    }
  });

  // 粘性工具栏阴影 + 回到顶部按钮
  const dock = $("dock"), toTop = $("toTop");
  function onScroll() {
    if (dock) dock.classList.toggle("stuck", window.scrollY > 8);
    if (toTop) toTop.classList.toggle("show", window.scrollY > 560);
  }
  window.addEventListener("scroll", onScroll, { passive: true });

  // ======================================================================
  // 启动
  // ======================================================================
  initStars();
  renderStats();
  renderAbout();
  renderLog();
  renderJump();
  renderTags();
  render();

  if (reduceMotion) {
    document.querySelectorAll(".reveal").forEach(el => el.classList.add("in"));
  } else {
    observeReveals(main);
  }
  onScroll();

  const yearEl = $("year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  const heroCount = $("heroCount");
  if (heroCount) {
    const counts = sections.map(s => esc(s.title) + " <b>" + inSection(s).length + "</b>").join(" · ");
    heroCount.innerHTML = `目前收录 <b>${items.length}</b> 个原创项目（${counts}），全部原生手写、离线可跑。`;
  }
})();
