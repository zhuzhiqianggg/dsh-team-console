# 20 · P1 收尾复核报告（导出/UI 旧字段清零 + 项目筛选）

> 任务：`t42`（qa）· 只读复核；**未修改 prototype/ 或 01–19 任何文件**（仅新增本报告）
> 对象：t41 对 P1 收尾的 3 项修复（M1 导出旧字段、M2 UI 旧字段名、M3 ProjectFilter）
> 环境：DSH 0.3.0-rc.1；Node v24.14.0；headless Chrome 158.0.8127.37（CDP）；`node serve.mjs 8791`；1440×1200
> 时间：2026-12-15 00:40–00:48（Asia/Shanghai）
> 快照：`fixtures.js`（00:27）、`views-teams.js`（00:26）、`views-data.js`/`views-team.js`（00:25）、`host.js`（00:23）；18 JS + `serve.mjs` `node --check` 通过。

---

## 0. 结论

**通过。M1/M2/M3 已关闭；P1 收尾可放行。**

- **导出**：`JSON.parse(exportJSON)` 后递归 grep `workspaceKey|workspacePath` = **0**；带旧字段的旧 localStorage 导入后页面正常、`snapshot.project` 正确；迁移后再导出递归旧字段仍 **0**。
- **UI 文本**：9 个页面 body 的 `workspaceKey`/`workspacePath`/「工作区」全部 **0**（逐页计数见 §2）。
- **ProjectFilter**：`#project-filter.project-filter[data-project-filter=true]` 存在，选项「全部项目 / 当前项目 / 各项目」；独立按 `run.projectKey` 计算：全部 3、当前 0、quant 2、team-console 1，与筛选 DOM 计数一致；示例 3→2。
- **回归**：collab **47/47**、board **55/55**、builder **14/14**；t12 28 / t21 48 原脚本未随交付目录提供（t41 记录 28/28、48/48）；console error 0、未捕获异常 0、Log.error 0。

---

## 1. 导出与旧数据迁移（必测 1）

| 断言 | 结果 | 证据 |
|---|---|---|
| 递归 grep 旧 run 字段 | ✓ | `walk(exportJSON)` 命中 `workspaceKey|workspacePath` = `[]` |
| `workspace`/`workspaceHint` | ✓ | `exportJSON()` 字符串不含 `"workspace"`/`"workspaceHint"` |
| 旧字段数据导入 | ✓ | 构造旧 `workspace`、`workspaceHint`、`workspaceKey/workspacePath` → reload：`snapshot.project.key=ws1_8d999df9876a`、3 团队、页面显示团队/项目 |
| 迁移后导出 | ✓ | 迁移后再 `JSON.parse(exportJSON)` 递归旧字段 = `[]` |

命令（页面内）：
```js
const obj = JSON.parse(TC.app.host.data.exportJSON());
const hits=[]; const walk=(v,p)=>{ if(v&&typeof v==='object') Object.keys(v).forEach(k=>{
  if(k==='workspaceKey'||k==='workspacePath') hits.push(p+'.'+k); walk(v[k],p+'.'+k);
});}; walk(obj,'$'); hits; // []
```

注：`workspaceKey/workspacePath` 仍作为 normalize/import 兼容读的**代码符号**存在（t41 声明），但不再出现在新写/导出数据；`snapshot.workspace`/`setWorkspace` 旧别名按 17 清单保留，不在本任务范围。

---

## 2. 7+ 页面 UI 旧字段清零（必测 2）

逐页 `document.body.innerText` 计数（页面内 `match(/workspaceKey|workspacePath|工作区/g)`）：

| 页面 | workspaceKey | workspacePath | 工作区 |
|---|---:|---:|---:|
| `#/teams` | 0 | 0 | 0 |
| `#/teams/t_5a1c0d21/overview` | 0 | 0 | 0 |
| `#/teams/t_5a1c0d21/runs` | 0 | 0 | 0 |
| `#/teams/t_5a1c0d21/members` | 0 | 0 | 0 |
| `#/teams/t_5a1c0d21/chat` | 0 | 0 | 0 |
| `#/teams/t_5a1c0d21/settings` | 0 | 0 | 0 |
| `#/data` | 0 | 0 | 0 |
| `#/roles` | 0 | 0 | 0 |
| `#/teams/t_5a1c0d21/board` | 0 | 0 | 0 |

**总计 9 页 × 3 词 = 27 次 grep，命中 0。**

---

## 3. ProjectFilter（必测 3）

- DOM：`document.querySelector('#project-filter.project-filter[data-project-filter="true"]')` 存在；`aria-label="按项目筛选"`。
- 选项：
  - `all` 全部项目
  - `@current` 当前项目 · Projects
  - `ws1_a5cfd8662175` `D:\Projects\quant`
  - `ws1_e17deffbab5f` `D:\Projects\_planning\team-console`
- 过滤计数（独立按 `snapshot.runs[].projectKey` 计算，逐项一致）：

| 选项 | 页面团队数 | 独立计算 |
|---|---:|---:|
| all | 3 | 3 |
| @current（ws1_8d…） | 0 | 0 |
| ws1_a5cfd8662175（quant） | 2 | 2 |
| ws1_e17deffbab5f（team-console） | 1 | 1 |

- 示例：选择 `ws1_a5cfd8662175` 后 **3→2**，符合 t41 说明；选择 `all` 恢复 3。
- 源码 `ProjectFilter` 2 处、`#project-filter`/`.project-filter`/`data-project-filter` 存在；17 清单无需改为「移除」。

---

## 4. 回归（必测 4）

| 套件 | 结果 | 备注 |
|---|---|---|
| `20-collab.mjs`（47） | **47/47** | console 0/exception 0 |
| `10-board.mjs`（55） | **55/55** | 首次运行被上一个 ProjectFilter 选择（team-console，1 队）污染，B0.1 找不到卡片；重置 `app.ui.list.project='all'` 后 55/55。属测试状态，不是产品缺陷 |
| `22-builder.mjs`（14） | **14/14** | 生成/访谈/创建 |
| t12 28 | t41 记录 28/28 | 原脚本未随交付目录提供；collab 47 为超集 |
| t21 48 | t41 记录 48/48 | 原脚本未随交付目录提供；builder 14 + 修改路径已抽检 |
| console | **0 / 0 / 0** | error / exception / Log.error |

- 18 JS + `serve.mjs` `node --check` 通过。
- `10-board` 的 B6.3 期望已按新文案「其他项目」更新（旧套件原写「其他工作区」；产品已正确改为项目）。

---

## 5. 证据与卫生

- 断言报告：`p1recheck-report.json` 8/8（导出/迁移/9 页 grep/ProjectFilter/console）。
- 回归日志：`t42-collab.log` 47/47、`t42-board2.log` 55/55、`t42-builder.log` 14/14。
- 截图：`prototype/screenshots/31-teams-project-filter.png`（t41 新增）；本轮未改交付文件。
- 只读验收；未修改 prototype、roles.json 或 01–19；旧字段只保留 normalize/import 兼容读，导出/UI 已清零。
- ProjectFilter 行为备注：选定项目时**没有 Run 的团队不显示**（t41 已说明）；「全部项目」恢复。若产品希望保留无 Run 团队，需要另行定义语义，非本次缺陷。

---

**最终结论：通过。M1/M2/M3 已关闭，P1 收尾放行。**
