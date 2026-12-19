# t204 角色库 + DSH skills 验收

> Host 0.10.20；UI `?v=0.9.1-t204`；真实 DSH 认证态。

## 结论

**必须修，不能交付。** 角色库六页签存在，但**技能页直接未接通**，因此保存技能/导入/下发全链路无法验收。

## 证据

- API `roles.skills.catalog` **200**，返回 DSH 内置技能（20+，含 change-plan/db-ops 等）。
- UI 角色页六页签：基本/提示词/工具/技能/成员/高级 可见；点击「技能」后正文：

```text
技能目录未接通（roles.skills.catalog）
```

- 截图：`screenshots-e2e/final31/skills.png`。
- 左树/角色区同时显示本地 8 角色和内置 43 目录角色，存在“本地/目录”两套列表；未达到“只有一份角色”的左树要求（需确认是否只是分类目录视图）。

## 根因/必须修

`public/assets/views-roles.js:280` 检查：

```js
if (!rolesApi || !rolesApi.skills || typeof rolesApi.skills.catalog !== 'function') ...
```

但 `public/assets/host.js` 的 remote 只有 `roles: proxy('roles')`，没有嵌套 `roles.skills` 代理。需要在 remote 暴露：

```js
roles: Object.assign(proxy('roles'), {
  skills: {
    catalog: (...args) => call('roles.skills.catalog', args[0] || {}),
    import: (...args) => call('roles.skills.import', args[0] || {}),
    delete: (...args) => call('roles.skills.delete', args[0] || {}),
  }
})
```

并确认 `mapPayload` 对 `roles.skills.*` 不做错误的 `roleId` 映射。

## 未验证（被阻断）

- 技能搜索/勾选/保存后刷新回显
- 导入 `C:\Users\Administrator\.dsh\skills\db-ops\SKILL.md` 与删除自定义
- 用该角色拉起 run，`members[].skills` 与 systemPrompt「可用技能：id — description」
- 角色新建/副本/删除、成员页显示使用该角色成员

修好 `host.js` 的 roles.skills 桥后重跑 1–6。

---

## t205 复测（`?v=0.9.1-t205`）

**仍然未接通**：技能页仍显示

```text
技能目录未接通（roles.skills.catalog）
```

截图：`final32/skills.png`。

源码核对：`public/assets/host.js` 的 remote 仍没有 `roles.skills` 嵌套代理（全文件搜索 `skills` 只在业务实现，无 `roles: Object.assign(..., {skills: proxy('roles.skills')})`）。因此 UI 的 `rolesApi.skills.catalog` 检查仍为 false，t205 的桥修复没有落到实际 public 文件（或 remote 被旧版覆盖）。

左树仍同时显示本地 8 角色与 43 目录角色；技能保存、导入/删除、run 下发、新的角色/副本/删除、成员使用列表均未验收。

---

## t206 复测（`?v=0.9.1-t206`）

技能页仍卡在加载态：

```text
读取 roles.skills.catalog…
```

等待 >7 秒仍未渲染技能列表；未出现错误提示，说明嵌套 `roles.skills` 调用仍未完成/回包未到（不是上次的“未接通”静态文案）。

直接 API `roles.skills.catalog` 仍 200 可返回列表；因此问题在 UI remote 嵌套 proxy/promise 链路。

截图：`final33/skills.png`。

### 结论

**仍必须修，不能交付。** 技能页从“未接通”变为“读取中”永久挂起；保存/导入/下发无法验收。

---

## t207 复测（`?v=0.9.1-t207`）

### 改善

- 技能页终于列出 **15 个 DSH 内置技能**（change-plan/container-k8s-ops/dashboard-ux/db-ops/...），可勾选；页面不再卡“读取中”。
- 角色六页签保持可见。

### 仍红

1. **内置技能数量 15，不是任务要求的 20+**；需确认 DSH 当前 catalog 是否确实 15，或加载漏项。
2. **保存技能失败（high）**：勾选 `db-ops` 后点「保存角色」，页面报：

```text
保存失败：
提示词不能为空
```

角色是「测试工程师」但提示词表单为空；无法验证保存/重开回显/run 下发。截图 `final34/skills-save-failed.png`。
3. 左树仍出现「角色库 8 + 内置角色目录 43」两套，去重未生效（`final34/roles.png`）。
4. 导入 SKILL.md、删除、run members[].skills、角色副本/删除/成员使用列表均被保存阻断或未验证。

### 结论

**仍必须修，不能交付。** catalog 可读，但保存提示词为空、数量不足 20、左树重复；先修 role prompt 的加载/保存与去重。

---

## t208 复测（`?v=0.9.1-t208`）

### 通过

- 角色提示词已补拉：`测试工程师` 的 textarea 有正文（长度 368，非空），点击保存不再报「提示词不能为空」。
- 技能目录现在 **24 个**（sources：dsh 15 / plugin 9 / custom 0），达到 20+。

### 仍红

1. **技能勾选保存未持久化（high）**：勾选 `db-ops` → 保存后，`roles.get('qa-engineer').skills` 仍为 `[]`；面板保存后被关闭，无法重新打开回显。技能 checkbox 的 DOM `value` 全是 `"on"`，需确认保存是否真的把 label/skill id 收进 `role.skills`。
2. **左树仍同时出现角色库 8 + 内置目录 24/43**；如果这是页头徽章 + 一个目录树，需要确认“只有一份角色”的口径，但当前 DOM 仍有两个角色集合。
3. 导入 SKILL.md、删除、run.members[].skills、角色副本/删除/成员使用列表仍无法验收（保存未持久化）。

截图：`final34/skills-save-failed.png`、`final34/roles.png`（t207 同页，t208 保存后面板关闭）。

### 结论

**仍必须修，不能交付。** prompt 已加载、catalog 24；但技能保存后 `skills=[]`，下发链路无法成立。

---

## t209 复测（`?v=0.9.1-t209`）

### 通过

- 角色提示词已加载；技能目录 **24**（dsh 15 / plugin 9），可搜索/勾选；`db-ops` 等插件技能可见。
- 左树页头改为「已安装 9」，并有「本地角色 1 个」单组；目录 43 是内置目录，不再重复本地 8 角色。

### 仍红

1. **技能保存仍未持久化（high）**  
   打开「测试工程师」→ 技能页勾选 `db-ops` → 保存角色无报错；随后 API：
   `roles.get('qa-engineer').skills = []`，仍为空。技能勾选没有进入最终 `role.skills`。
   （`roles.get('architect').skills = ['design-md']` 是旧的，不是本次保存。）
2. 保存后无法确认重开回显；导入/删除、run.members[].skills、副本/删除/成员使用列表均被阻断。

截图：`final35/skills.png`。

### 结论

**仍必须修，不能交付。** prompt/catalog/左树已通过；技能 checkbox → draft.skills → roles.update 的映射仍未生效。

---

## t210 复测（`?v=0.9.1-t210`）

### 通过

- 技能页 24 项，checkbox 带 `data-skill-check`；勾选 db-ops 时 console 输出 `[tc-roles] draft.skills = Array(1)`。
- 保存后 UI 仍勾选 `db-ops`（checked=true）。

### 关键发现：保存到了副本，不是原始 qa-engineer

保存后 `roles.list`：

```text
qa-engineer      source=agent-roles readOnly=true  skills=[]
qa-engineer-copy source=user        readOnly=false skills=['db-ops'] revision=3
```

因此本任务要求 `roles.get('qa-engineer').skills` 包含 db-ops **未满足**；技能实际写入了镜像副本 `qa-engineer-copy`（UI 的 mirror 编辑语义）。如果产品定义就是“编辑镜像生成副本”，需要改验收目标和团队绑定；否则要允许更新原角色/mirror。

截图：`final36/skills-save.png`。

### 未验证

- 取消勾选再保存（需对 copy）
- 导入/删除 SKILL.md
- 用 qa-engineer 拉起 run 的 members[].skills（原角色没有技能）

### 结论

**仍需明确/修复**：技能保存到了副本，原始 qa-engineer 仍空；按当前验收标准不能通过。

---

## t211 新口径复测（镜像副本 + 成员切换）

### 通过

- 角色页左树显示「本地角色 1 个」，副本 `qa-engineer-copy` 出现在本地角色组；目录角色独立。
- `qa-engineer-copy.skills=['db-ops']`，revision 3；UI 技能页 `db-ops` 为 checked。
- 技能页 24 项可读（dsh 15/plugin 9）。

### 仍红

1. **成员切换到副本失败（high）**：对有效成员 `m_650fc2413e05`（阿测，当前 qa-engineer）调用
   `members.setRole({teamId:'t_62bf8107',memberId:'m_650...',roleId:'qa-engineer-copy'})`
   → 200 `tc/validation 成员 m_650... 非法`（member.id 校验失败）。因此无法验证「切换成员」和用副本拉起 run 的 `members[].skills`。
2. **用副本拉起 run 未完成**：已创建 `ws1_a758cd32c859` staged（r_mxrpmr7x2fe8dc），但成员切换失败，run 仍绑定原 qa-engineer。
3. 取消勾选后保存、导入/删除 SKILL.md、删内置 tc/forbidden 未验证。

截图：`final37/skills.png`。

### 结论

**仍必须修，不能交付。** 副本保存/技能勾选已通过；成员 setRole 的真实参数/校验导致切换失败，run 下发链路无法验收。

---

## t211/0.10.23 最终复测

### 通过

- `members.setRole({teamId:'t_62bf8107',memberId:'m_650fc2413e05',roleId:'qa-engineer-copy'})` → 200，成员 roleId 变为 `qa-engineer-copy`。
- 用该团队新建项目并批准 run `r_mxrpq5x24610c0`：`runs.get.members` 中阿测 `role=qa-engineer-copy`, `skills=['db-ops']`。
- 副本取消技能：`roles.update` 后 `qa-engineer-copy.skills=[]`（rev4）。
- 导入 `db-ops/SKILL.md` → `source=custom`，可删除；删除内置 `db-ops` → `tc/forbidden`。
- 技能目录 24（dsh15/plugin9）；左树本地角色 1 个，qa-engineer-copy 在本地角色组。

### 结论

**通过（镜像副本 + 成员切换 + 技能下发链路）。** 原角色不可变由 copy 语义承接；`members.setRole`、run `members[].skills`、清除/导入/删除均验证。

UI 截图：`final37/skills.png`（技能页）；本轮 final38 因面板重开时 iframe 未挂载未生成。
