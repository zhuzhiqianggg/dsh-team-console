
### 20.97 t226（部分）：views/team 初拆
- 新增 views/team/tabs.js（TABS）、views/team/members.js（create(ctx).profileForm）；views-team 改为 TC.views.team.tabs/members 引用；profileForm 对外签名不变。
- views-team.js 1409→1279；未达每文件 ≤400，overview/runs/settings/shared 未拆。
- index 引 scripts；?v=t302；build-public/client；verify 全通过；#/teams 正常。
- 未产出浅/深截图与六页签 console 清单。
