# 团队控制台 · 视觉系统评审（只读）

评审对象：`prototype/assets/app.css`（1969 行）+ `app.js` / `views-*.js` 产出的 DOM 结构。证据：`prototype/screenshots/` 的 `t205-teams.png`、`t205-member.png`、`t201-projects.png`、`t189-data.png`、`t205-narrow.png`（`screenshots-e2e/final71/` 下只有 `categories.png`，不含本次要看的页面）；对比度按 WCAG 相对亮度实算。**未修改任何代码**。

## 1 现状诊断

**1.1 字号：21 档，四档挤在 1.5px 内**
- 全文 174 处 `font-size`、21 个值（9/9.5/10/10.5/11/11.5/12/12.5/13/14/14.5/15/15.5/16/17/18/19/20/23/24/26）。11.5(31 处)、12(24)、12.5(33)、13(23) 肉眼不可分，层级全靠 0.5px 表达。
- 页标题四套：`h1` 24（134）、`.page-head h1` 26（1960）、`.board-head-text h2` 19（1244）、`.chat-head-title h2` 16（1765）；大数字四套：`.stat b` 19（957）、`.timeline-stat b` 17（1623）、`.chat-usage-item b` 16（1770）、`.board-stat-value` 23（1269）。
- 正文 14px（128），但页面主文几乎全是 12.5–13px，正文与元信息只差 0.5px；元信息再跌到 10/10.5px（`.tree-team-meta` 341、`.task-chip-id` 1493、`.chat-member-role` 1750、`.timeline-row-times em` 1669）——t205-teams 左树两行 meta 已不可读。
- 行高只有 `body{line-height:1.6}`（129）一个节奏：12.5px 正文行盒 20px 偏松，11px 标签又偏大；标题 1.28（133）、指标 1.2–1.3 各自为政。

**1.2 间距：两套栅格并存**
- 间距类声明出现 27 个不同 px 值，5/7/9/11/13/18/22/26/31 不在任何阶梯上；6px(70 处)、10px(76)、14px(47) 与 8/12/16 同等高频 → 实际是「4/8/12/16」和「6/10/14/18」两套栅格同时生效。
- 卡片内边距 5 套：16/18（`panel-pad` 533、`panel-body` 540）、14/16（`board-panel-body` 1294）、12/14（`board-stat` 1264、`member-card` 1592）、10/12（`feed-card` 1535、`member-mini` 938）、9/12（`stat` 954）。左右内边距在 18/16/14/12/10 间跳，相邻卡片左缘对不齐。
- 列间距 24（`console-body` 269、387）与卡片 gap 12–16（`team-grid` 664、`member-card-grid` 1585、`grid-3` 1935）混用。

**1.3 颜色：状态色两套，选中态硬编码青色**
- 同一语义两个值：`--ok #5fd3a3`（79）vs `--dag-done #3ddc97`（95）；`--danger #ff8d85`（85）vs `--dag-failed #ff7b72`（99）；`--warn #f0bf63`（82）vs `--dag-blocked #d29922`（102）。截图里"绿"深浅不一。
- 团队树选中行硬编码 `rgba(34,211,238,.09)`（338）/`.07`（344）——青色，与 `--accent #8ba4ff`（75）不同色相；t205-teams 左树选中块泛青，是"脏"感主因之一。
- 其他绕过 token 的硬编码：`.health-light` #5f6b80/#2fbf71/#ff5c5c（302–305）、`.topbar-more-list` 阴影 `rgba(0,0,0,.35)`（221）。
- 对比度：浅色 `--faint #7d8795`（18）= **3.64:1**（白底）/ 3.36:1（`--bg` 底），未达 AA 4.5，却正用于 `.cell-sub` 840、`.field-hint` 867、`.brand-sub` 207 这些 11–12px 文字。深色 `--muted` 7.38:1、`--faint` 5.52:1 达标。

**1.4 边框与阴影：深色下两头落空**
- 深色 `--border #303945`（69）对 `--surface #1a1f26`（66）仅 **1.42:1**，1px 线几乎不可见；于是靠 `--shadow-sm`（531）撑层次，但暗底黑阴影同样不可见 → 卡片既无边界也无投影，整屏糊在一起（t201-projects、t205-teams）。浅色 `--border #dde2ea`（13）对白 1.3:1，同理依赖阴影。深度也不分层：卡片 `--shadow-sm`（8 处）、hover 抬 `--shadow-md`（675），而 `--shadow-lg` 同时给 dialog（1099）与抽屉（1411/1686）。

**1.5 圆角：16 种取值**
- token 只有 `--radius:10`（39）/`--radius-sm:7`（40）/`--radius-lg:14`（41），`--radius-sm` 7px 不属任何阶梯，却是按钮/输入/菜单/issue 的公共值（20 处引用）；硬编码还并存 3/4/5/6/8/9/10/12px：`.legend-dot` 3（1299）、`kbd` 5（147）、`.menu-list button` 5（799）、`.related-message` 6（1578）、`.flow-node` 8（294）、`.brand-mark` 9（195）、`.chat-bubble` 12（1800）、`.empty-icon` 12（1039）。

**1.6 三套胶囊 + 缺失类（"布局乱"的直接来源）**
- 同一"状态"三种形态：`.badge`（487，11.5px/1.75/999）、`.pill`（513，11px/1.7/999）、`.task-chip`（1475，11px + 3px 左边条）。
- CSS 从未定义、JS 却在用的类：`.num`（`views-data.js` 3 处 → 数字列**左对齐**）、`.callout-ok`（成功提示落回 `.callout` 1184 的警告黄底）、`.callout-warn`、`.goal-card`、`.dag-panel`、`.dag-stage-list`、`.board-members`、`.command-palette`、`.command-item`、`.status-legend`（右栏"状态词表"无样式）、`.team-project-count`、`.chat-system-notice`、`.member-memory-section`、`.member-advanced`、`.page-foot`——没有边框/间距/对齐规则，是"元素裸奔"型凌乱。
- 项目行是 `<button class="panel">`（app.js 220），但 `.panel` 未设 `font:inherit` → 用 UA 按钮字体，字号字距与正文不同（t201-projects 标题偏小偏硬）。

**1.7 结构级问题（建议同批排期，不在本轮 CSS 内）**
- `.console-body main > div`（387）把所有页面根容器强制成 12 列 grid，再由 388–390、`.stat-row`（950）、`@700`（1930）四处打补丁；数据页统计卡因此 5 张 + 1 张孤立断行（t189-data）。
- `.right-rail` 372px 常驻（271），6 行 kv 中 3 行恒为 `—`（app.js 677–683），与顶部状态条（224）、底部状态栏（app.js 643）重复同一组数字；≤1279 直接 `display:none`（279），说明它并非必需。
- 每页出现两个同级标题：`.page-head h1`（"团队"）与实体标题（团队名/成员名 + 34px 头像，views-team.js 62–77），两者都是 26px。

## 2 视觉规范（可直接落地）

**字号阶梯（7 档，其余全部并入）**：行高 标题 1.25 / 元信息 1.4 / 正文 1.5 / 指标 1.15；中文 `letter-spacing:0`。

| token | 值 | 用途 | 吸收旧值 |
|---|---|---|---|
| `--fs-1` | 11 | 标签/ID/胶囊/轴 | 9–11.5 |
| `--fs-2` | 12 | 元信息/表头/hint | 11.5–12.5 |
| `--fs-3` | 13 | 正文/表格/控件 | 12.5–13 |
| `--fs-4` | 14 | 卡片/面板标题 | 14–14.5 |
| `--fs-5` | 16 | 区块/对话框标题 | 15–16 |
| `--fs-6` | 20 | 页面标题 | 17–20 |
| `--fs-7` | 26 | 唯一大数字（指标） | 23–26 |

**间距阶梯**：4 图标与文字 gap ｜ 8 控件间 gap ｜ 12 卡片间 gap、卡片内行距 ｜ 16 卡片内边距、表单字段间距 ｜ 24 分栏与页边距 ｜ 32 区块间距。`padding/margin/gap` 只允许这 6 值，其余 5/6/7/9/10/14/18 一律归并；高度不走此阶梯。

**颜色语义（唯一来源，状态色不得自建）**

```css
:root{ /* 浅色 */
  --bg:#f5f6f8; --surface:#fff; --surface-2:#f4f6f9; --surface-3:#e9edf2;
  --border:#d6dce5; --border-strong:#bcc5d2;
  --text:#171b22; --text-soft:#3c4552; --muted:#5a6472; --faint:#66707e; /* faint 3.64→4.64:1 */
  --accent:#3f5fd6; --danger:#b3261e; --warn:#8a5a00; --ok:#17734f; }
:root[data-theme="dark"]{
  --bg:#10141a; --surface:#171d25; --surface-2:#1d242e; --surface-3:#242c38;
  --border:#414b59; --border-strong:#55616f; /* 对 surface 1.42→1.92:1 */
  --text:#e9edf3; --text-soft:#c7d0dc; --muted:#a0aab8; --faint:#8b96a5;
  --accent:#8ba4ff; --danger:#ff8d85; --warn:#f0bf63; --ok:#5fd3a3; }
/* 末尾追加：看板色指回语义色；47–59/95–107 的重复色可删（不删也被覆盖） */
:root{ --dag-done:var(--ok); --dag-failed:var(--danger); --dag-blocked:var(--warn);
  --dag-running:var(--accent); --dag-pending:var(--muted); --dag-cancelled:var(--faint); }
```

**圆角 / 阴影**：10 卡片·面板·抽屉·气泡 ｜ 6 控件（按钮/输入/菜单项/小卡）｜ 999 胶囊 ｜ 0 表格与图表内部。内容层 `box-shadow:none` + 1px `--border`；阴影只给浮层（menu/drawer/dialog/toast），卡片 hover 只换 `border-color`。

**组件高度**：按钮 32（紧凑 26 / 图标 32）｜ 输入·下拉 32（textarea min 76）｜ 分段控件 28 / 页签 36 ｜ 表格 表头 36、行 ≥36（td 上下 8 + 13px/1.5）｜ 卡片 padding 16、头部 12/16 ｜ 表单 label 12、字段间距 16。

## 3 三个 P0（追加到 `app.css` 末尾，按序粘贴）

**P0-1 字号与行高收敛：21 档 → 7 档（消除半像素层级）**

```css
:root{ --fs-1:11px; --fs-2:12px; --fs-3:13px; --fs-4:14px; --fs-5:16px; --fs-6:20px; --fs-7:26px;
  --lh-title:1.25; --lh-meta:1.4; --lh-body:1.5; }
body{ font-size:var(--fs-3); line-height:var(--lh-body); }
h1,h2,h3,h4{ line-height:var(--lh-title); letter-spacing:0; }
h1,.page-head h1{ font-size:var(--fs-6); }
h2,.section-head h2,.dialog-head h2{ font-size:var(--fs-5); }
h3,.panel-head h2,.panel-head h3,.board-panel-head h2,.board-head-text h2{ font-size:var(--fs-4); }
.page-sub,.page-head-text .page-sub{ font-size:var(--fs-2); line-height:var(--lh-meta); margin-top:4px; }
.small,.cell-sub,.field-hint,.field-label,.brand-sub,.rail-kv,.kv,.chat-bubble-head{ font-size:var(--fs-2); }
code,pre{ font-size:var(--fs-2); }
.badge,.pill,.pill-phase,.task-chip,.task-chip-id,.feed-filter-count,kbd,
.chat-member-role,.chat-usage-item em,.timeline-row-times em,.dag-node-status,.task-cell em,.tree-team-meta{ font-size:var(--fs-1); }
.stat b,.board-stat-value{ font-size:var(--fs-7); line-height:1.15; font-variant-numeric:tabular-nums; }
.timeline-stat b,.chat-usage-item b{ font-size:var(--fs-6); line-height:1.15; }
```

**P0-2 容器几何统一：5 套内边距 + 16 种圆角 → 1 套**

```css
:root{ --radius:10px; --radius-sm:6px; --radius-lg:12px; }
.panel,.board-panel,.team-card,.member-card,.board-stat,.feed-card{ box-shadow:none; }
.panel-head,.board-panel-head{ padding:12px 16px; }
.panel-body,.panel-pad,.board-panel-body{ padding:16px; }
.panel-foot{ padding:12px 16px; }
.board-stat,.member-card,.stat,.member-mini,.feed-card{ padding:12px 16px; }
.team-card-head,.team-card-meta,.team-card-members,.team-card-run,.team-card-foot{ padding-left:16px; padding-right:16px; }
.team-card:hover{ box-shadow:none; }
.topbar-more-list{ box-shadow:var(--shadow-md); }
.chat-bubble,.empty-icon{ border-radius:10px; }
.flow-node,.task-cell,.dag-list-row,.related-message,.error-box pre,
.composer-option,.menu-list button,.check-item,.expand-btn{ border-radius:6px; }
```

**P0-3 控件几何 + 裸元素补齐（含最丑的项目页）**

```css
button,summary{ font:inherit; line-height:inherit; }          /* 项目行 <button class=panel> 此前用 UA 字体 */
.btn{ min-height:32px; padding:6px 12px; font-size:13px; }
.btn-sm{ min-height:26px; padding:3px 8px; font-size:12px; }
.btn-icon{ min-width:32px; padding:0; }
.input,.select,.textarea{ min-height:32px; padding:6px 10px; font-size:13px; }
.toolbar,.feed-toolbar{ gap:8px; padding:8px 10px; }
table.data th,table.data td{ padding:8px 12px; }
table.data thead th{ height:36px; }
td.num{ text-align:right; font-variant-numeric:tabular-nums; } /* .num 用了 3 次、CSS 从未定义 */
#projects-list{ display:grid; grid-template-columns:repeat(auto-fill,minmax(340px,1fr)); gap:12px; }
#projects-list>*{ min-width:0; }
#projects-list>.small,#projects-list>.empty{ grid-column:1/-1; }
.callout-ok{ border-color:var(--ok-border); background:var(--ok-weak); }
.callout-warn{ border-color:var(--warn-border); background:var(--warn-weak); }
```

## 4 改前 / 改后

- **项目页**：改前两条 1140px 横幅 + 700px 空白，标题是 UA 按钮字体，右栏 372px 只有 3 个真数（t201-projects）；改后 340px 卡片自动 2–3 列、等高、hover 只换边线，标题回到 13px 正文族，整屏被内容填满。
- **团队页**：改前 label 12.5 / 输入 13·34px / 按钮 34 / 分段控件 29 / 页签 38 五种高度，字段间距 14→18 跳，树选中泛青（t205-teams）；改后控件统一 32、字段间距 16、字号 12/13/14 三级，选中用 `--accent-weak` 与按钮同色相。
- **数据页**：改前统计卡 5+1 断行、数字 23px 左对齐、表头 11.5 与正文 13 无层级（t189-data）；改后卡片等宽自适应，数字 26px 右对齐 tabular，表头 11px 灰底、行高固定 36。
- **全局**：改前深色卡片靠 1.42:1 的边线 + 不可见阴影，整屏"糊"；改后 1.9:1 边线承担结构，阴影只出现在真正浮起的层，页面开始有"层"的概念。

## 5 明确不要做什么

- 不换字体、不引 CDN/图标库/组件库（离线 `file://` 必须可用）；不引入 Tailwind。
- 不做玻璃拟态、渐变标题、霓虹发光、大面积 blur、噪点贴图——这是内部运维台，不是营销页。
- 不再新增第 4 套栅格；不允许出现 15/17/22/26（间距）这类"看着舒服"的裸值。
- 不给卡片加 hover 位移/缩放/叠加阴影，不做卡片内再套卡片（最多 2 层）。
- 本轮只动 CSS，不改 JS/HTML；右栏去留、`.stat-row` 列数、双 H1 属结构层（见 1.7），单独排期。
- 不做 `app.css` 全量重写为 tokens-only——1969 行替换风险高，本轮用末尾覆盖。
- 不给中文加大写转换或 `.02em` 以上字距；状态不靠颜色单独表达，沿用现有"色 + 词 + 时间"。
