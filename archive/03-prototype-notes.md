
### 20.91 t206：三份评审合并
- 右栏常驻区隐藏（console-body 单列 1fr），1600 主区释放 372px。
- 左树去重复：树底新建删除，仅页头；搜索加 class + 重绘后恢复焦点/caret；≤900 团队+成员双选择器。
- U.tabs：项目工作区页签、成员配置五页签改 tablist/aria/方向键。
- CSS：--accent-contrast 深色字、--faint #646f7d、panel border var、team-grid minmax(min(330px,100%),1fr)、page-head 修复、≤700 顶栏单行/隐藏收件箱等、状态条 34px 横向滚动、focus overflow。
- 搜索仍整页 render（仅恢复焦点），未做局部重绘。
- ?v=0.9.1-t254；audit/verify PASS；截图 t206-1600/1280/900/390。
- 未完成：团队危险区仍含复制模板；保存仍 sticky 底部非页头；概览下一步重复未删。

### 20.92 t207：危险区/保存页头/概览去重
- 团队配置页头右侧 sticky actions：保存团队配置 / 添加成员 / 复制为模板；危险区仅 归档/恢复、删除。
- 成员配置页头右侧接收 profileForm 的保存按钮（data-profile-save 移动），删除成员也在页头 actions。
- 项目概览：删除页头主操作与 nextHint/看板/会话/设置行；下一步卡只保留 状态 + 任务数 + nextActionBtn。
- ?v=0.9.1-t255；audit/verify PASS；截图 t207-1600/1280/900/390。
