
### 20.94 t217：TC.poll + TC.format
- 新增 assets/core/poll.js：单 250ms tick、document.hidden 跳过、busy 防重叠、set/clear/clearPrefix/stopAll/debug。
- 替换 5 个 setInterval：views-board board:auto、app activity:panel/attention、views-teams activity:page、views-team team:replay；全仓 setInterval 0（poll 内部除外）。
- 新增 assets/format.js（fmtClock/fmtTime/fmtDate/timeValue）；ui.js fmt* 改门面；model.formatShortTime 转 TC.format。
- index 引入 format/poll，?v=0.9.1-t294；build/check/audit/verify 全通过；截图 t217-light/dark。
- 实测 TC.poll.debug 团队页仅 attention；TC.format 时间正确；console 0 error。
