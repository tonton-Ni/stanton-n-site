/*
 * 游戏清单 —— 主站唯一需要维护的地方。
 *
 * 新增一个游戏：
 *   1. 把游戏文件夹放到 stanton-site/ 下（入口必须是 文件夹/index.html）
 *   2. 在下面数组里追加一项即可，页面会自动生成卡片、标签筛选和搜索。
 *
 * 字段说明：
 *   id      必填  文件夹名（同时用作链接路径）
 *   title   必填  显示名称
 *   subtitle 可选 副标题 / 英文名
 *   desc    可选  一句话简介
 *   tags    可选  标签数组，自动汇总成筛选按钮
 *   cover   可选  封面图路径（相对 stanton-site/），如 "bing-lin-cheng-xia/cover.png"
 *                 不填则用 icon + color 生成封面
 *   icon    可选  封面上的大字/emoji，默认取 title 首字
 *   color   可选  封面主色，默认按 id 自动生成
 *   added   可选  加入日期 YYYY-MM-DD，用于排序（新的在前）
 *   hidden  可选  true 时不在主站显示（做到一半的游戏）
 */
window.GAMES = [
  {
    id: "bing-lin-cheng-xia",
    title: "兵临城下",
    subtitle: "Besieged",
    desc: "调兵遣将，攻城略地的三维策略小游戏。",
    tags: ["策略", "3D"],
    icon: "兵",
    color: "#cf4a32",
    added: "2026-12-15",
  },

  // 复制下面模板追加新游戏：
  // {
  //   id: "game-2",
  //   title: "新游戏",
  //   subtitle: "",
  //   desc: "",
  //   tags: [],
  //   added: "2026-12-16",
  // },
];
