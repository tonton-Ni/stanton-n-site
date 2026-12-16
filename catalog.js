/*
 * 站点清单 —— 主站唯一需要维护的地方。
 *
 * 新增一个项目（游戏或教育）：
 *   1. 把项目文件夹放到 stanton-site/ 下（入口必须是 文件夹/index.html）
 *   2. 在下面 ITEMS 里追加一项，section 填 "game" 或 "edu"
 *   页面会自动放进对应板块，并更新标签筛选和搜索。
 *
 * 新增一个板块：在 SECTIONS 里加一项即可（id 自定，ITEMS 里 section 填这个 id）。
 */

// 板块：显示顺序即数组顺序
window.SECTIONS = [
  { id: "game", title: "游戏", icon: "🎮", desc: "动手玩一玩" },
  { id: "edu",  title: "教育", icon: "📚", desc: "边看边学" },
];

/*
 * 字段说明：
 *   id       必填  文件夹名（同时用作链接路径）
 *   section  必填  所属板块 id："game" / "edu"
 *   title    必填  显示名称
 *   subtitle 可选  副标题 / 英文名
 *   desc     可选  一句话简介
 *   tags     可选  标签数组，自动汇总成筛选按钮
 *   cover    可选  封面图路径（相对 stanton-site/），如 "bing-lin-cheng-xia/cover.png"
 *                  不填则用 icon + color 生成封面
 *   icon     可选  封面上的大字/emoji，默认取 title 首字
 *   color    可选  封面主色，默认按 id 自动生成
 *   added    可选  加入日期 YYYY-MM-DD，用于排序（新的在前）
 *   hidden   可选  true 时不在主站显示（做到一半的项目）
 */
window.ITEMS = [
  {
    id: "bing-lin-cheng-xia",
    section: "game",
    title: "兵临城下",
    subtitle: "Besieged",
    desc: "调兵遣将，攻城略地的三维策略小游戏。",
    tags: ["策略", "3D"],
    icon: "兵",
    color: "#cf4a32",
    added: "2026-12-15",
  },

  // 复制下面模板追加：
  // {
  //   id: "folder-name",
  //   section: "edu",
  //   title: "名称",
  //   subtitle: "",
  //   desc: "",
  //   tags: [],
  //   added: "2026-12-16",
  // },
];
