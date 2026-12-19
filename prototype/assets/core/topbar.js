/* TC.core.topbar — nav highlight + language facade (deps injected). */
(function(){
  const TC=(window.TC=window.TC||{}); TC.core=TC.core||{};
  TC.core.topbar={create(ctx){
function updateNav(route) {
    const en = ctx.isEnglish();
    // team 详情归属「团队」，其余按路由名对齐导航项（chat / roles / data / teams）
    const active = route.name === 'team' || route.name === 'chat' ? 'teams'
      : route.name === 'project' || route.name === 'projects' || route.name === 'project-new' ? 'projects'
        : (route.name === 'sessions' ? 'sessions' : (route.name || 'teams'));
    document.querySelectorAll('.main-nav a').forEach(link => {
      if (link.dataset.nav === active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    const pageTitles = { '活动': 'Activity', '用量': 'Usage', '需求': 'Demand' };
    document.querySelectorAll('main h1').forEach(node => {
      if (!node.dataset.zh) node.dataset.zh = node.textContent;
      node.textContent = en && pageTitles[node.dataset.zh] ? pageTitles[node.dataset.zh] : node.dataset.zh;
    });
    document.querySelectorAll('main .page-sub').forEach(node => {
      if (!node.dataset.zh) node.dataset.zh = node.textContent;
      node.textContent = en ? node.dataset.zh + ' [zh]' : node.dataset.zh;
    });
    const thMap = { '名称': 'Name', '次数': 'Count', 'token': 'Tokens', '成本': 'Cost', '时间': 'Time', '操作': 'Actions', '状态': 'Status' };
    document.querySelectorAll('main th').forEach(node => {
      if (!node.dataset.zh) node.dataset.zh = node.textContent;
      node.textContent = en && thMap[node.dataset.zh] ? thMap[node.dataset.zh] : (en ? node.dataset.zh + ' [zh]' : node.dataset.zh);
    });
    document.querySelectorAll('main .empty-state h3').forEach(node => {
      if (!node.dataset.zh) node.dataset.zh = node.textContent;
      node.textContent = en ? node.dataset.zh + ' [zh]' : node.dataset.zh;
    });
    const uiMap = { '运行中': 'Running', '待审批': 'Awaiting approval', '待回答': 'Awaiting answer', '排队中': 'Queued', '空闲': 'Idle', '已结束': 'Ended', '失败': 'Failed', '全部': 'All', '错误': 'Errors', '任务状态': 'Task status', '目标': 'Goal', '播放': 'Play', '暂停': 'Pause', '关闭': 'Close', '保存': 'Save' };
    document.querySelectorAll('main button, main .agent-status span').forEach(node => {
      if (!node.dataset.zh) node.dataset.zh = node.textContent;
      const base = node.dataset.zh.replace(/\s+\d+$/, '');
      node.textContent = en && uiMap[base] ? node.dataset.zh.replace(base, uiMap[base]) : node.dataset.zh;
    });
  }
function applyLanguage() {
    const en = ctx.isEnglish();
    const nav = { projects: en ? 'Projects' : '项目', teams: en ? 'Teams' : '团队', chat: en ? 'Chats' : '会话', sessions: en ? 'Chats' : '会话', activity: en ? 'Activity' : '活动', usage: en ? 'Usage' : '用量', demand: en ? 'Demand' : '需求', roles: en ? 'Roles' : '模板', data: en ? 'Data' : '数据' };
    document.querySelectorAll('.main-nav a').forEach(link => {
      const key = link.getAttribute('data-nav');
      if (nav[key]) link.textContent = nav[key];
    });
    document.title = (en ? 'Team Console' : '团队控制台') + ' · Host teamConsole';
    ctx.translateDom(en);
    ctx.watchTranslation(en);
  }
    return { updateNav, applyLanguage };
  }};
})();
