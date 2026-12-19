
## t198/t200 补充：成员 profile 与团队公共配置（0.10.33）

- member.profile：{prompt, model, tools[], skills[], persona}；可无 roleId（角色仅模板来源）；旧成员读取时由角色生成只读 profile（fromRole:true）；
- Team 新增 leaderId/sharedPrompt/sharedNotes；run.teamSharedPrompt、members[].isLeader；
- teams.create({fromTemplate}) 复制成员/profile/共享上下文；teams.list 行含 memberCount/leaderName/projectCount。
