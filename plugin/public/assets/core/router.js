/* TC.core.router — hash parsing + titles; render/navigate delegated to composition root. */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  TC.core = TC.core || {};
  TC.core.router = { create(ctx) {
  function parseHash() {
    const rawFull = String(location.hash || '').replace(/^#\/?/, '');
    // 支持 #/projects?team=t_x 这类带查询的路由（qa 复测：旧路由落到默认团队页即因 '?' 混进 path）
    const [rawPath, rawQuery] = rawFull.split('?');
    const query = Object.fromEntries(new URLSearchParams(rawQuery || ''));
    const parts = rawPath.split('/').filter(Boolean).map(part => {
      try { return decodeURIComponent(part); } catch (err) { return part; }
    });
    if (parts[0] === 'chat') return { name: 'chat', teamId: parts[1], memberId: parts[2] };
    if (parts[0] === 'activity') return { name: 'activity' };
    if (parts[0] === 'usage') return { name: 'usage' };
    if (parts[0] === 'demand') return { name: 'demand' };
    if (parts[0] === 'sessions') return { name: 'projects' };
    if (parts[0] === 'projects') {
      // 会话归属项目：/projects/:key/sessions/:memberId
      if (parts[1] && parts[1] !== 'new' && parts[2] === 'sessions' && parts[3]) {
        return { name: 'chat', projectKey: parts[1], memberId: parts[3] };
      }
      return {
        name: parts[1] === 'new' ? 'project-new' : parts[1] ? 'project' : 'projects',
        projectKey: parts[1],
        tab: parts[2] || 'overview',
        query,
      };
    }
    if (parts[0] === 'architecture') return { name: 'architecture' };
    if (parts[0] === 'teams') {
      // 团队页是左树：/teams/:id 直接选中该团队（不再有独立团队详情页）
      return { name: 'teams', selectTeamId: parts[1] || null };
    }
    if (parts[0] === 'roles') return { name: 'roles', roleId: parts[1] || null };
    if (parts[0] === 'data') return { name: 'data' };
    return { name: 'teams' };
  }
    function titleFor(route) {
    if (route.name === 'team') return '团队详情';
    if (route.name === 'chat') return '成员会话';
    if (route.name === 'activity') return '活动';
    if (route.name === 'usage') return '用量';
    if (route.name === 'demand') return '需求';
    if (route.name === 'projects') return '项目';
    if (route.name === 'project-new') return '新建项目';
    if (route.name === 'project') return '项目工作区';
    if (route.name === 'sessions') return '对话';
    if (route.name === 'roles') return '角色模板';
    if (route.name === 'data') return '数据';
    if (route.name === 'architecture') return '架构';
    return '团队';
  }

    function routeKey(route) { return route.name + ':' + (route.teamId || '') + ':' + (route.tab || '') + ':' + (route.roleId || ''); }
    return { parseHash, titleFor, routeKey, render: (...args) => ctx.render(...args), navigate: (...args) => ctx.navigate(...args) };
  } };
})();
