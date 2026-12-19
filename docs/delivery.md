# 交付状态

## 1. 当前版本

```
Host 0.10.39 · UI ?v=0.9.1-t290
verify：test 228/228 · check 15/15 · audit-bridge PASS · client 同步
```

## 2. 已完成（均有验收记录）

| 能力 | 说明 |
|---|---|
| 项目为主 IA | 项目/团队/角色库/数据；会话归属项目；旧路由重定向 |
| 项目生命周期 | 新建（选执行团队、自动 staged + 默认 WORKFLOW）、幂等、换团队冲突、批准/暂停/恢复/停止 |
| 团队与成员 | CRUD、复制、归档、模板、常驻会话、聊天、换角色 |
| 团队 | 队长 + 成员 profile（提示词/模型/工具/技能/人格）+ 共享上下文；从 43 个角色模板一键建团队 |
| 运行与看板 | 任务 DAG、指标、回放、时间线、blocked、清理 |
| 证据 | `runs.proof` / proof.json（命令/exit/diffStat/sha256） |
| WORKFLOW | tracker/workspace/agent/hooks/body；get/set/重置；非法拒绝 |
| 聚合与性能 | `projects.get` 单一聚合；`runs.listAll` 一次启动；项目页无多余请求 |
| 决策回流 | `console.attention` + 顶栏徽章 + 面板四组 |
| 数据/成本 | 导出导入、CSV 四类、单价、预算、用量账本 |
| 体验 | 深色紧凑视觉、四档响应式（1600/1280/900/390）、对比度达标、键盘页签/导航、attention 刷新 |

## 3. 验收证据（已归档）

| 主题 | 报告 |
|---|---|
| P0/P1 收口 | `archive/t167-p0p1.md` |
| 项目主流程 | `archive/t185-projects.md` |
| 角色人格 + Symphony P0 | `archive/t214-persona-symphony.md` |
| 聚合与任务板投影 | `archive/t192-aggregation.md` |
| 桥方法矩阵 | `archive/smoke-matrix.md` |
| 技能链路 | `archive/t204-skills.md` |
| 夜里修复记录 | `archive/t190-team-mode.md`、`archive/t62-*.txt` 等 |

截图：`screenshots-e2e/final49/50/52/53/54/55/56/57/58/` 等（按主题命名）。

## 4. 未做 / 受限

| 项 | 状态 | 说明 |
|---|---|---|
| GitHub Issues/Jira 适配 | 主动不做 | 本地项目为主，外部同步增加对账成本 |
| 自动验收/合并 | 主动不做 | 无 CI/分支保护时自动合并是风险 |
| 任务板真实投影 | 受限 | 会话启用 Agent Teams 才可读；否则 `boardError` 如实暴露 |
| 成员子会话 transcript | 宿主限制 | DSH 不暴露；只保留团队侧 chat.jsonl |
| token/成本 | 依赖宿主 | 缺 usage 显示 —；成本需配单价 |
| cancelled/failed 清理入口 | 未单独取样 | 条件与 stopped 相同 |

## 5. 使用者自检清单

1. 打开面板 3 秒内出项目列表，顶栏 attention 有值；
2. 打开项目：头部显示名/目录/团队/状态，Network 只有 `projects.get`；
3. 看板能看到任务与证据（或明确「未采集」）；
4. 角色库打开「前端工程师」：8 个技能 + 人格摘要；
5. 建项目 → 批准 → 会话页出现成员 → 点进可聊；
6. 造 blocked（脚本或 API）→ 顶栏计数 +1 → 恢复后消失。

## 6. 常用验证命令

```powershell
cd D:\_Projects\ai\dsh-team-console\plugin
node scripts/verify.mjs
node scripts/make-symphony-sample.mjs --data-dir "C:\Users\Administrator\.dsh\data\team-console" --project-root D:\_Projects\ai\dsh-team-console --team-id t_62bf8107
```







