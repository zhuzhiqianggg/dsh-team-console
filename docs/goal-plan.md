# 项目目标与计划（Living Spec）设计

## 1. 问题

现状：项目只有 rootPath + 团队，没有"目标/需求/设计"的正式载体。结果：

- 每次对话靠成员自己理解，上下文不一致；
- 需求随开发变化，但变化没有落点，成员下一轮不知道；
- 个人用户初期需求模糊，无法一次写清，越改越乱。

## 2. 核心思路

把项目变成**活的规格（Living Spec）**：目标/需求/设计/决策都落在一个版本化文档里；每次调用模型都把当前版本注入上下文；用户随时追加或修改，成员下一轮自动拿到新版本。

## 3. 文档结构

```json
{
  "version": 3,
  "updatedAt": "...",
  "goal": "一句话目标",
  "scope": { "in": [], "out": [] },
  "requirements": [{ "id": "R1", "text": "...", "priority": "P0", "status": "todo|doing|done", "source": "user|agent" }],
  "design": [ { "id": "D1", "title": "...", "text": "..." } ],
  "constraints": ["..."],
  "acceptance": ["..."],
  "decisions": [{ "at": "...", "decision": "...", "reason": "..." }],
  "openQuestions": ["..."]
}
```

## 4. 阶段（不强制一次写完）

1. **Discovery（澄清）**：用户只说想法 → 队长用结构化问题补全 goal/scope/constraints；
2. **Design（方案）**：产出设计要点、模块边界、验收标准；
3. **Plan（拆解）**：需求 → 任务 → 角色/技能需求；
4. **Build（执行）**：成员按任务执行，过程中变更回流；
5. **Review（验收）**：按 acceptance 核对，记录决策。

允许任意阶段反复；**不要求一次写全**，这正是个人用户的核心诉求。

## 5. 上下文注入

- 项目 brief 有 `version`；
- 每次 `runs.launch` 与 `members.chat`：
  - 若成员会话的 `briefVersion` 落后 → 在本轮消息前注入一段摘要：
    ```
    【项目计划 v3】
    目标：…
    当前需求：R1… R2…
    设计要点：…
    最近变更：…
    ```
  - 只注入摘要（≤2000 字），完整文档留在项目页，避免上下文膨胀；
- 不在每轮重复注入相同版本（`home.briefVersion` 记录）。

## 6. 变更管理

- 用户随时说"再加一个…"：UI「追加需求」或聊天中由队长捕获 → `projects.brief.append({kind:'requirement'|'decision'|'question', text})`；
- 每次追加：version+1，写 decisions/requirements，成员下一轮自动收到；
- 提供「变更历史」视图（按 version 倒序），可回滚到某版本（后续）。

## 7. 缺角色自动招聘

- 计划里标记 `requiredRoles: ['frontend','qa']`；
- 队长点「按计划补齐成员」：Host 对比团队现有 roleName，缺的从模板生成成员（profile + 队长可选），返回 `{added:[], existing:[]}`；
- 不重复招聘；成员可改名/改配置。

## 8. MVP（本期）

1. 项目 brief 存储 + version（Host）；
2. `projects.brief.get/set/append`；
3. launch/chat 注入摘要（版本落后才注入）；
4. 项目页「计划」页签：目标/范围/需求（可追加）/设计/验收/决策；
5. 队长「按计划补齐成员」按钮（先匹配 roleName）。

## 9. 非目标（本期不做）

- 多人协作的分支合并；
- 需求自动语义去重（先按文本追加）；
- 全自动把对话解析成需求（先提供显式"追加需求"）。
