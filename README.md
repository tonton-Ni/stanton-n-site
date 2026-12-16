# stanton-site

```
stanton-site/
├── index.html            主站导航页（一般不用改）
├── style.css             主站样式
├── catalog.js            内容清单 ← 新增游戏/教育只改这里
└── bing-lin-cheng-xia/   兵临城下
    └── index.html
```

## 新增内容

1. 把项目文件夹放进 `stanton-site/`，入口为 `文件夹名/index.html`
2. 在 `catalog.js` 的 `ITEMS` 里追加一项（至少填 `id`、`section`（game/edu）和 `title`）
3. 刷新主站即可，卡片、标签筛选、搜索会自动更新

可选：在项目文件夹里放一张 `cover.png`，并填 `cover: "文件夹名/cover.png"` 作为封面。

直接双击 `index.html` 即可本地打开，无需服务器。


