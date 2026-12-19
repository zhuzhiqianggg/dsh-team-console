
### 20.93 t213：Batch1 前端低风险清理
- 删除死函数 routeKey / memberEditor / ProjectFilter（引用计数 0）。
- isEnglish 唯一入口（app.js:159），updateNav/applyLanguage 共用；修复初次插入误嵌套导致的 ReferenceError。
- U.fmtClock（ui.js）替换 actions.js:371、app.js:547 的 toLocaleTimeString。
- CSS：合并 :root 字号/间距 token 到首块；#ffffff/#fff→--white、#646f7d→--faint、#f0bf63→--warn（等价替换）。
- ?v=0.9.1-t293；build-client/check/audit/verify 全通过；截图 t213-light/dark。
