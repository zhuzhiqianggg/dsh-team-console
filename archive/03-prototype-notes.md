
### 20.95 t219：core/status + core/dialogs
- 新增 core/status.js create(ctx)：renderStaleBanner/renderStatusBar/renderRightRail/renderStatusStrip/refreshHostVersion；依赖 state/U/render/titleFor/refresh* 注入。
- 新增 core/dialogs.js create(ctx)：focusCommand/showHelp；app 门面转调。
- app.js 1718→1545 行（-173）；index 先引 core/status+dialogs；?v=t296。
- build-public 同步 public；build-client 153,267；verify 全通过；截图 t219-light/dark；运行时 status/help/⌘K console 0 error。
- confirmDialog 仍在 ui.js，未抽（U.dialog 通用）。
