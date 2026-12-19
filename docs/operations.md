# 运维与排障

## 1. 目录与版本

| 内容 | 路径 |
|---|---|
| 插件代码 | `plugin/` |
| 前端源 | `prototype/`（唯一源） |
| 插件静态副本 | `plugin/public/`（= prototype 全量拷贝 + 版本号同步） |
| 数据 | `$DSH_HOME/data/team-console`（本机 `C:\Users\Administrator\.dsh\data\team-console`） |

版本号四处必须一致：`package.json`、`index.js PACKAGE_VERSION`、`client.js VERSION`、`README.md`。

## 2. 开发改动后的固定流程

```powershell
cd D:\Projects\_planning\team-console\plugin

# 1) 改前端（prototype/）后：升 UI 版本戳、构建 client
#    ui/assembly.js 里 iframe src 的 -t<n> 与 prototype/index.html 的 ?v= 同步
npm run build:client

# 2) 同步静态副本
Copy-Item ..\prototype\index.html public\index.html -Force
Copy-Item ..\prototype\assets\* public\assets\ -Force -Recurse

# 3) 改 Host（lib/、index.js）后：升 package.json 版本，重新构建并热加载
#    通过 plugin_manager set_plugin（target=include:team-console）
#    验证：owner.json.producer 应为 team-console/<version>

# 4) 验证
node scripts/verify.mjs
```

`verify.mjs` 四项：`node --test`、`check.mjs`、`audit-bridge`、`build-client --check`。

## 3. 常用脚本

| 脚本 | 用途 |
|---|---|
| `scripts/verify.mjs` | 一键四项验证 |
| `scripts/audit-bridge.mjs` | 前端调用 vs Host 注册，缺失即失败 |
| `scripts/check.mjs` | 包结构与 manifest 检查 |
| `scripts/build-client.mjs` | 由 `ui/assembly.js` 生成 `client.js` |
| `scripts/make-symphony-sample.mjs` | 生成 pr 样本（任务/worktree/proof/blocked/gc） |
| `scripts/make-empty-run.mjs` | 造 0 事件 run（验空态） |
| `scripts/seed-usage.mjs` | 写入用量样本（验成本） |
| `scripts/enrich-builtin-roles.mjs` | 内置角色补 persona/skills（幂等） |

## 4. 高频故障与根因

| 现象 | 根因 | 处理 |
|---|---|---|
| 页面白屏/整页"本地数据加载失败" | 某次 bridge 调用失败被写进 bootError（历史） | 现只对核心写入置 bootError；只读失败不再整页红 |
| 一直"读取中" | 异步视图未 await；或 mutate 成功后又 load→render 递归 | 视图返回 Promise 时 render 会等待；只读方法不触发 load |
| `xxx is not a function` | Proxy get 陷阱对任意属性返回函数（如 `projects.workflow`） | 父页 remote 用显式对象暴露子对象，不要 Object.assign 到 Proxy |
| 接口 400 未知方法 | 父页白名单漏了该方法（如 `runs.listAll`） | 在 `ui/assembly.js` WHITELIST 补；回退分支必须 console 报错 |
| 字段 `[object Object]` / 数量当数组 | Host 返回结构与 UI 预期不一致 | 以 Host 契约为准，UI 归一（commands/diffStat/members） |
| UI 改了但页面没变 | iframe 资源缓存 | 升 `?v=` 戳并重建 client（静态路由本身 no-store） |
| 保存无效但无报错 | 载荷字段名错误（如 WORKFLOW 用 prompt 而非 body） | 看 Host `tc/validation` 的字段名，按契约改 |

## 5. 已知限制（如实暴露，不伪装）

1. **成员子会话 transcript**：DSH 不对外暴露，只保留团队侧 `chat.jsonl`；
2. **官方任务板投影**：只有会话启用 Agent Teams 时可用；否则 `boardError` / `tasksProjectionReason`；
3. **token/成本**：依赖 `result.usage`；成本还需 `settings/pricing.json` 配单价；
4. **非 git 项目**：不建 worktree，`worktreeMode:'none'`，proof 里 changedFiles/diffStat 不可得；
5. **插件不直写 DSH 会话日志**：所有会话记录由宿主写入，插件只读快照。

## 6. 数据安全

- 单写者锁：Host 持锁；外部脚本写数据需在 Host 停止时进行，或只读；
- 原子写 + CAS：所有写盘走 `atomicWriteJson`，revision 冲突抛 `tc/conflict`；
- 损坏文件进 `quarantine/`，不阻塞启动；
- 删除团队前先归档审计；删除 run 先移入 `runs/_deleted/`；
- `runs.gc` 绝不删除 projectRoot，dirty 变更先存 `proof/dirty.patch`。