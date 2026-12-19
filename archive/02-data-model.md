
## t198/t200 补充：成员 profile 与团队公共配置（0.10.33）

- member.profile：{prompt, model, tools[], skills[], persona}；可无 roleId（角色仅模板来源）；旧成员读取时由角色生成只读 profile（fromRole:true）；
- Team 新增 leaderId/sharedPrompt/sharedNotes；run.teamSharedPrompt、members[].isLeader；
- teams.create({fromTemplate}) 复制成员/profile/共享上下文；teams.list 行含 memberCount/leaderName/projectCount/sharedPromptLength；teams.update 可改 leaderId/sharedPrompt/sharedNotes（leader 校验在 store 层）。

## t202 补充：角色=团队模板（0.10.35）

- teams.create({fromRole}) 用角色生成团队（1 成员 profile 快照、leader、sharedPrompt=description）；
- teams.templates() 返回内置+用户/镜像角色模板（不含 prompt）；
- 旧角色不删、不自动迁移。

## t204 补充：内置 6 个分类团队（Host 0.10.38）

- 预置团队（非模板）：software 软件研发（13）、solo-company 一人公司（7）、media 自媒体（7）、quant 量化炒股（6）、ops 运维（6）、general 通用（4）；
- 每角色 1 成员：displayName=角色名、profile=内置角色快照、roleId 溯源；leader=分类首个角色；sharedPrompt=分类描述；
- 团队 ext：{builtin:true, category}；teams.list 行返回 builtin/category；
- teams.seedBuiltin() 幂等（builtin+category 判重）；删除后不重建（teams/.builtin-seeded.json 的 builtinSeededAt，另尽力写 layout）；
- 启动自动播种一次（测试环境跳过），失败只记日志。