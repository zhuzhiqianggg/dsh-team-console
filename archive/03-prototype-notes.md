
### 20.96 t222：views-projects + core/router
- 新增 views-projects.js create(ctx)：projectsPage/newProjectPage/projectWorkspace（原 app 425 行迁出），app 门面转调。
- 新增 core/router.js create(ctx)：parseHash/titleFor/routeKey；render/navigate 委托 ctx（render 调度仍留在 app 组合根，未整体迁移）。
- app.js 1545→1080 行（≤1100）；index 引入；?v=t298；build-public/client；verify 全通过；截图 t222-projects/light/dark。
- 修复迁移时 projectsPage 内嵌 helper 边界错位导致 newProjectPage 未定义；运行 #/projects 与 #/projects/:key 正常，console 0 error。
