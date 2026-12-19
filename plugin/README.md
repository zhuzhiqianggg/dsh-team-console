# @local/dsh-team-console

「团队控制台」DSH 插件（当前版本 **0.10.43**）。

- **Host 半** `index.js`：注册 `teamConsole` 服务 ——
  `console.snapshot / rebuildIndex / teamCounts / crossProject`、
  `teams.list/get/create/update/archive/remove`、`members.upsert/remove`、`audit.append/read`、
  `roles.list/get/create/update/delete/duplicate/bind`（+ 只读镜像 `mirrorPreview/mirrorApply`）、
  `data.export/import/clearSample`、`runs.launch/approve/pause/resume/stop/get/list/readEvents/readMessages/sendMessage/delete`、
  `builder.apply`；回合内工具 `team_console_launch / approve / status`。
  持久化层在 `lib/`（原子写 + revision CAS + quarantine + layoutVersion 自检 + 单写者锁 + 多项目分区）。
  数据目录 `$DSH_HOME/data/team-console`（config / `TEAM_CONSOLE_DATA_DIR` 可覆盖）。
- **Client 半** `client.js`：`sidebar.panellist` 入口 + `main` 面板（骨架三行）＋ 经
  `/api/team-console/api` 读取服务方法（t65：必须带 `/api` 前缀）。
- **角色**：镜像 `agent-roles/roles.json`（只读，`mirrorApply`）；用户角色只写 store；
  `roles.json` 仍是唯一真源，`@delthin/dsh-agent-roles` 不要停用。
- **测试**：`npm test` 走 41 个测试文件、共 **227 例**（`node --test test/*.test.mjs` 等价）；
  离线自检 `node scripts/check.mjs`（**15 项**）。
- **安装**：`plugin_manager` `install_bundle`，target = `link:D:\Projects\_planning\team-console\plugin`。
- **卸载**：`remove_bundle` target `@local/dsh-team-console`（数据目录不自动删）。

目录布局、服务签名、错误码、并发协议、真拉起链路（含官方任务板的两处行为差异）与限制见
`docs/DETAIL.md`；业务界面仍以 `../prototype/` 为准。
