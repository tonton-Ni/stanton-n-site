# stanton-site

```
stanton-site/
├── index.html            主页 ← 添加网站、改个人介绍只改这里（都有注释模板）
├── app.js                把内容画成页面（星尘背景、卡片、统计、日志），不用改
├── style.css             主页样式（星尘 + 玻璃拟态主题）
├── favicon.svg           统一的星空图标（各页面已内联同一份 data URI）
├── bing-lin-cheng-xia/   兵临城下
├── chem_game/            化学合成游戏
├── laplace-oscillator/   拉普拉斯变换
├── orbital-hybridization/化学键与杂化
└── svd_three_act/        奇异值分解
```

纯静态、零外部依赖，双击 `index.html` 就能打开，也可以直接推到 GitHub Pages。

## 主页包含什么

- **首屏**：大标题 + 一句话定位 + 按钮（探索项目 / 关于我 / GitHub）
- **粘性工具栏**：板块跳转、搜索框（按 `/` 聚焦，`Esc` 清空）、标签筛选
- **统计数字条**：项目总数、各板块数量、标签数、外部依赖数（自动计算）
- **关于我**：头像字母、身份、简介、三个方向卡片、外部链接（读 `window.PROFILE`）
- **项目卡片**：编号、日期、封面字、标签，悬停有聚光 + 轻微 3D 倾斜
- **更新日志**：时间线，按 `added` 日期自动生成（同一天上新合并成一条，固定话术，不用手写）
- **背景**：Canvas 星尘粒子 + 星座连线 + 偶尔的流星（鼠标有轻微视差）

尊重系统的「减少动态效果」设置：开启后关闭粒子动画与入场动效。

## 添加网站

1. 把网站文件夹放进 `stanton-site/`，里面要有 `index.html`
2. 打开主页 `index.html`，找到「✏️ 添加网站」那一段，复制【模板】填进 `window.ITEMS`
3. 填好 `added: "YYYY-MM-DD"` 即可，更新日志会自动记一笔，不用另外写
4. 保存，刷新浏览器

## 改文案

- 个人介绍：`index.html` → `window.PROFILE`（name / role / status / bio / fields / links）
- 板块：`index.html` → `window.SECTIONS`

> 注意：`PROFILE` 里的文字是初稿，按自己的真实情况随意改。
