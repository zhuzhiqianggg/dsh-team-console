# 团队控制台 · 现代 Web 实践 / 响应式 / 可达性评审

> 范围：`prototype/{index.html, assets/app.css, assets/app.js, assets/views-teams.js, assets/views-team.js}`（1969 行 CSS + 4 个视图文件）。
> 方法：静态走查 + 无头 Chromium(158) 实测 1600/1280/1024/900/820/700/390 六档视口（`Emulation.setDeviceMetricsOverride` + `getBoundingClientRect()` + 真实 Tab 键序）。
> 定位：本文只谈**现代 CSS、断点、可达性、性能**；信息架构/重复文案见 `ui-review-layout.md`，配色审美见 `ui-review-visual.md`。**未改任何代码**。

## 0. 实测基线（断点方案的数据来源）

| 视口 | `.topbar` 高 | `.status-strip` 高 | `.page-head` 高 | `.page-head-text` 实测 | 首屏被顶栏+状态条占用 |
|---|---|---|---|---|---|
| 1280 | 61 | 37 | 96 | 421 宽 / 约 50 高 | 98px（7.7%） |
| 820 | 61 | 70 | 65 | 788×50 | 131px（13%） |
| 700 | 142 | 127 | **335** | **174×320** | **269px（27%）** |
| 390 | 142 | 127 | **335** | **174×320** | **269px（32%）** |

- 320px 高的 `.page-head-text` 是**空盒**：同样两行标题+副标题在 820 下只占 50px（见上表），其余约 270px 是空白，把操作按钮推到屏幕外（见 §5 P0-1）。
- `document.scrollWidth === innerWidth` 在 390 下成立，不是没有溢出，而是 `html, body { overflow-x: hidden }`（`app.css:225`）把溢出**裁掉**了。
- 11 档离散字号（9.5/10/10.5/11/11.5/12/12.5/13/14/14.5/15/26px）；列表页实测 ≤10.5px 的文本节点 23 个，最小 9.5px（`.timeline-row-times em`）。

## 1. 现代 CSS 改造点（按当前选择器给改法）

| # | 现状（选择器 / 行号） | 改造 | 收益 |
|---|---|---|---|
| C1 | 全站 0 个 `@container`；卡片布局跟视口走（`.team-grid:664`、`.member-card-grid:1585`、`.board-stats:1250`、`.grid-3:1935`） | 父级 `container-type: inline-size`，卡片内部 `@container (max-width: 260px)` 竖排 | 侧栏 372px 内的卡片不再被视口宽度误判 |
| C2 | `repeat(auto-fill, minmax(330px, 1fr))`（`.team-grid`）等在 <330px 容器必溢出 | `minmax(min(330px, 100%), 1fr)`（同时改 `290/300/210px` 四处） | 320px 窄屏不再产生水平溢出 |
| C3 | 固定 px 字号：`.page-head h1:1960`(26px)、`.board-stat-value:1269`(23px)、`.stat b:957`(19px) | `clamp()`：`font-size: clamp(1.25rem, 1.1rem + .9vw, 1.625rem)` | 390 下标题不再 26px 硬撑 |
| C4 | `flex: 1 1 320px`（`.page-head-text:407`）+ `flex-direction: column`（`:1969`） | 纵向时 320px 被当**高度**用；改 `flex: 1 1 auto; min-inline-size: min(320px, 100%)` | 修复 335px 空页头（P0-1） |
| C5 | `:focus-visible` 全局 2px/offset 2（`:156`），但 `.segmented:643`、`.tabbar:888`、`.task-strip:1308`、`.chat-members:1728` 都是 `overflow: hidden/auto` | 这些容器内改 `outline-offset: -2px`；并补 `scroll-margin-block: calc(var(--topbar-h, 56px) + 12px)` | 焦点环不再被裁掉；Tab 到元素不被吸顶栏遮住 |
| C6 | `prefers-reduced-motion` 已有（`:114`），但用 `.01ms` + `iteration-count:1`，装饰性无限动画（`.status-dot.pulse:308`、`.step-dot:976`、`.sk::after:1068`）仍会闪一帧 | 装饰循环直接 `animation: none`，只保留功能性过渡 | 前庭敏感用户零闪烁 |
| C7 | `color-scheme` 已正确（`:7`、`:63`），但 token 双份手写 103 行（`:6–108`） | `:root { color-scheme: light dark }` + `light-dark(var(--x-l), var(--x-d))` 收敛；补 `accent-color: var(--accent)`、`::selection` | 主题少 50 行、原生控件（select/checkbox/滚动条）自动跟随 |
| C8 | `overscroll-behavior` 只有 `.dag-viewport:1359` 一处 | 补 `.chat-messages:1780`、`.tree-scroll:334`、`.role-list:999`、`.dialog-body:1117`、`.timeline-event-list:1672`、`.table-wrap:808`、`.chat-members:1728`、`.logs:979` | 内滚到头不再带动整页（webview 里尤其明显） |
| C9 | `scrollbar-width: thin` 只给 `.task-strip:1311`；`.main-nav:280` 直接隐藏滚动条且无任何可滚提示 | 全局 `scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent`；`.chat-messages/.dialog-body` 加 `scrollbar-gutter: stable`；横滚区两端加 `mask-image: linear-gradient(90deg,#000 92%,transparent)` | 出现滚动条时不再跳宽；横滚可发现 |
| C10 | `100vh` 六处（`.chat-tree:318`、`.role-list-panel:998`、`.team-tree:331`、`.chat-main:321`、`.dialog:1102`） | `100dvh`（Chromium 108+），`min()` 夹紧 | 移动端工具栏遮挡问题消失 |
| C11 | `html, body { overflow-x: hidden }`（`:225`） | `body { overflow-x: clip }`（`clip` 不建滚动容器，不破坏 sticky），并删 `html` 上的 `overflow` | 溢出不再被静默裁切，sticky 语义不变 |
| C12 | 自研 `.dialog-backdrop/.dialog`（`:1082–1134`），背景不锁滚动 | `body:has(.dialog-backdrop) { overflow: hidden }`；后续迁 `<dialog>` + `::backdrop` + `@starting-style` + `transition-behavior: allow-discrete` | 弹窗后背景不再可滚 |
| C13 | 硬编码深色值混进浅色主题：`.panel{border-color:#232a3a}`（`:276`）、`.tree-team-btn.active{background:rgba(34,211,238,.09)}`（`:338`） | `var(--border)` / `color-mix(in srgb, var(--accent) 10%, transparent)` | 浅色下不再出现近黑描边和青色高亮 |
| C14 | 标题/正文无断行策略 | `h1,h2,h3 { text-wrap: balance }`、`.page-sub,.empty p { text-wrap: pretty }` | 26px 标题不再单字成行 |

## 2. 响应式断点方案（1280 / 1024 / 900 / 700）

| 断点 | 现状 | 目标做法 |
|---|---|---|
| **≥1280** | 右栏固定 `372px`（`:269`）；`--maxw:1680px` | `grid-template-columns: minmax(0,1fr) clamp(300px, 24vw, 372px)`；`--topbar-h: 61px` |
| **1024–1279** | `.right-rail { display: none }`（`:279`）——372px 内容**整体消失**，不是降级 | 右栏变页首 `<details class="rail-collapse">`（默认收起，`summary` 显示「结论与证据 · N 条」），或 44px 竖条 + `popover`；`.main-nav` 单行保留，`scroll-snap-type: x proximity` |
| **900–1023** | 团队主从已堆叠但靠 `!important` 打赢内联 `max-width:340px`（`.team-tree:358` vs `views-teams.js:598` 内联 `min-width:280px;max-width:340px`） | 删内联样式，改类名；`.roles-split`/`.chat-layout` 单列（现值 900/1000 不统一）；`table.data { min-inline-size: 720px }` + 首列 `position: sticky; left: 0`；`.board-stats` 2 列 |
| **700–899** | 团队页把树和详情**同屏堆叠**（树 154px + 详情 1247px），详情里的 `.page-head` 被挤到 174px 宽 | 改两态切换 `data-pane="list|detail"`（窄屏只显示一屏 + 返回），或 `.team-tree` 收成 `<details>`；`.flow-nodes` 4→2 列；`.board-stats` 2 列 |
| **≤699** | 顶栏 142px（三行）+ 状态条 127px；`.page-head` 纵向 335px；`#command-btn/#theme-btn` 被 `display:none`（`:281`）后**无处可去** | 顶栏压到 **56px 单行**（品牌 + 3 导航项 + 收件箱 + 「…」）；状态条改单行 34px 横滚；`.page-head` 恢复横向 wrap 或纵向 `flex: 0 0 auto`；`#command-btn/#theme-btn` 收进 `.topbar-more`（HTML 移位，非 `display:none`） |

执行顺序建议：P0-1 → §2 的 ≤699 顶栏/状态条 → C2/C5 → C8/C9 → C1/C7。

## 3. 可达性清单

| # | 项目 | 实测/证据 | 改法 |
|---|---|---|---|
| A1 | 焦点顺序 | 路由切换后 `app.js:613` 把焦点放到 `<h1 tabindex="-1">`；实测连按 Tab 首个落点是页头「从模板建团队」，**顶栏/导航被跳过**（需 Shift+Tab） | 保留 h1 聚焦播报，但补「跳到导航」skip link；或改 `aria-live="polite"` 播报路由名，不移动焦点 |
| A2 | 焦点可见性 | 全局规则生效（实测 `2px solid #9db8ff`），但 `.segmented`/`.tabbar`/`.task-strip` 的环被父级 `overflow` 裁切 | C5：`outline-offset: -2px`，或改 `box-shadow: inset 0 0 0 2px var(--focus)` |
| A3 | 对比度 ≥4.5 | **实测不达标 3 处**：深色 `.btn-primary` 白字/#8ba4ff = **2.37:1**（`.skip-link` 同 2.37）；浅色 `--faint` #7d8795/白 = **3.64:1**（`.cell-sub/.field-hint/::placeholder` 全中） | 深色 `--accent-contrast: #0d1117`；`--faint: #646f7d`（实测 5.11:1）；`--muted` 5.08/7.38 达标不用动 |
| A4 | aria-label | `.topbar-more > summary` 文本只有 `…`，`title="更多"` 不参与可访问名（实测名 = "…"）；`.tree-member-btn` 名 = "ARarch· 0 工具 · —"（头像字母+噪声） | `aria-label="更多操作"`；成员按钮 `aria-label="成员 名字，角色 X"`，头像 `aria-hidden` |
| A5 | 表格语义 | `scope="col"` 已有（`views-teams.js:245`）；缺 `aria-sort`（排序列）、`role="region" tabindex="0"` 横滚容器（`.table-wrap`） | 排序表头按钮加 `aria-sort`；`.table-wrap` 加 `role="region" aria-label="团队表格" tabindex="0"` |
| A6 | 按钮 vs 链接 | `<a class="btn" href="#/...">` 用于导航（正确）；但 `.tabbar` 的「页签」在项目页是 `.btn.btn-primary`（`app.css:1963-1965`），与 CTA 同色 | 页签统一 `role="tablist"/[role=tab]`（`ui.js:490` 已实现）+ `aria-selected`，去掉 `.btn` |
| A7 | 语义误用 | `views-teams.js:757` 的 `role="search"` 包着筛选/排序/视图切换（死代码，但会随迁移复活） | 只包搜索框，其余放 `role="group"` |
| A8 | 键盘 | DAG `drag` 平移无键盘替代（`.dag-viewport:1351` 只有 `cursor: grab`），`touch-action` 未设，触屏拖动会被浏览器接管 | 方向键平移 + `touch-action: pan-y` |
| A9 | 动效 | 见 C6 | — |
| A10 | 截断丢信息 | `.team-card-desc:682` 两行 clamp、`.quality-gate-reason:377` nowrap、`.timeline-row-meta:1665` nowrap，均无 `title`/展开 | 加 `title` 或 `aria-describedby`，窄屏改多行 |

## 4. 性能与稳定性

1. **删掉 JS 测宽**：`app.js:1342 applyNavCompact()` 用 `window.innerWidth < 1100` 写内联 `display`，与 CSS 断点重复、无法被媒体查询覆盖、宿主改 iframe 宽度而不触发 `resize` 时会失真（代码注释自己写了「CSS media 在 iframe 里可能被宿主宽度干扰」）。改纯 CSS；确需 JS 用 `ResizeObserver` + `requestAnimationFrame` + `data-compact` 属性。
2. **`views-board.js`**：`:774` 与 `:64 bindNarrow` 用 `matchMedia('(max-width: 900px)')` 决定 `data-dag-mode`，切换时 `app.render()` 整页重建；`:144` 用 `Math.min(window.innerWidth, 1180) - 170` 算 DAG 宽度（390 下被夹到 560，SVG 比视口宽 200px）。改 `@container` 驱动 graph/list 两棵子树，宽度由容器算。
3. **输入即整页重建**：`views-teams.js:600` 搜索 `onInput → app.render()`。实测输入 1 个字后 `document.activeElement` 变成 `H1`、输入框节点被替换（`sameNode:false`），**必须每敲一个字重新点一次输入框**；同时每次 `render()` 都 `saveUI()` 写 localStorage（`app.js:604`）。改：只重绘 `.tree-scroll` + 300ms 防抖持久化。
4. **布局抖动**：`backdrop-filter: blur(10px)`（`:181`）叠在 sticky 顶栏上，滚动每帧重绘；加 `@supports` 门控 + `contain: layout paint`，`prefers-reduced-transparency` 下退化为纯色。`.panel`/`.team-card` 加 `contain: layout paint style`。
5. **长列表**：`.timeline-rows` / `.team-grid` 加 `content-visibility: auto; contain-intrinsic-size: auto 180px`（首屏外不布局）。
6. **字体/图片**：系统字体栈、0 个 `@font-face`、0 张位图、图标全内联 SVG —— 保持，不要引入 webfont；`font-variant-numeric: tabular-nums` 已用于 `td/.stat b`（`:278`），补 `.timeline-row-times`、`.cell-sub.mono` 防时间列跳动。
7. **骨架屏**：`.boot-skeleton` 卡片 180px、真实卡片 310px（`.team-card:382`），切换时 ~130px 跳动；`contain-intrinsic-size` + 对齐高度解决。

## 5. 三条最高收益修复（P0）

**P0-1 · 页头在 ≤700 变成 335px 空盒（顶栏文案被挤成 174px 宽）**
根因：`.page-head` 在 `:1969` 转 `column`，而 `.page-head-text` 的 `flex: 1 1 320px`（`:407`）此时把 320px 当**高度**；再叠 `align-items: flex-start` 使子项收缩到 174px。
```css
/* app.css —— 替换 :407 与 :1969 两处 */
.page-head-text { flex: 1 1 auto; min-inline-size: min(320px, 100%); }
@media (max-width: 700px) {
  .page-head { flex-direction: column; align-items: stretch; gap: 12px; }
  .page-head-text, .page-actions { flex: 0 0 auto; width: 100%; }
  .page-head h1 { font-size: clamp(1.25rem, 4.6vw, 1.5rem); }   /* 26px → 20~24px */
}
```
预期：`.page-head` 335px → ~96px，390 下首屏多出 240px 内容。

**P0-2 · ≤699 首屏 32% 被顶栏+状态条吃掉**
```css
@media (max-width: 699px) {
  :root { --topbar-h: 56px; }
  .topbar-inner { flex-wrap: nowrap; gap: 8px; padding: 8px 12px; }
  .brand-sub, #lang-btn { display: none; }
  .main-nav { order: 0; width: auto; flex: 0 1 auto; min-width: 0; overflow-x: auto;
              scrollbar-width: none; overscroll-behavior-x: contain; }
  .main-nav a { padding: 6px 8px; white-space: nowrap; }
  .topbar-actions { width: auto; margin-left: auto; }
  .status-strip { display: flex; flex-wrap: nowrap; overflow-x: auto; min-height: 32px;
                  gap: 10px; padding: 5px 12px; scrollbar-width: none;
                  overscroll-behavior-x: contain; }
  .status-item { flex: 0 0 auto; white-space: nowrap; }
}
```
```html
<!-- index.html：≥700 才隐藏的按钮改为移入「…」菜单，别再 display:none 掉入口 -->
<details class="topbar-more">
  <summary class="btn btn-ghost" aria-label="更多操作" title="更多">…</summary>
  <div class="topbar-more-list"><!-- ⌘K 命令、深浅色、导出/导入、快捷键、语言 --></div>
</details>
```
预期：269px → 90px（顶栏 56 + 状态条 34），390×844 首屏可用高度 +21%。

**P0-3 · 深色主按钮 2.37:1、浅色辅助文字 3.64:1**
```css
:root { --faint: #646f7d; }                    /* 3.64 → 5.11:1 */
:root[data-theme="dark"] { --accent-contrast: #0d1117; }
.btn-primary, .skip-link { color: var(--accent-contrast, #fff); }   /* 深色 2.37 → 8.1:1 */
.btn-primary:hover { background: var(--accent-hover); color: var(--accent-contrast, #fff); }
```
顺带：`.badge` 11.5px / `.tree-team-meta` 10px / `.timeline-row-times em` 9.5px 提到 ≥12px（0.75rem）再开评审。

---

**复核方式**：改完在 390/700/820/1024/1280 五档各跑一次 `getBoundingClientRect()`，断言 `document.querySelector('.page-head').offsetHeight < 120`、`.topbar.offsetHeight <= 60`（<700），并用 Tab 键走完顶栏 → 页头 → 列表 → 详情，确认每一站都有可见焦点环。
