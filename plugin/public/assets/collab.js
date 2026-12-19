/* 团队控制台 · phase-1 原型 —— 协作派生纯函数（消息 / 成员卡 / 任务时间线）
 *
 * 依据 07-collab-spec：
 *  - 消息模型一套（沟通流 / 群聊共用）：排序、去重、筛选、未读、kind/delivery 元数据；
 *  - 成员卡计数与 t7 六态同源；官方来源无 failed/cancelled 时返回 null（UI 显示 —，不是 0）；
 *  - 时间线时间只从 run.events（SessionEvent 的 seq+time / 原型 runlog）推导，标 derived；
 *    推不出 → null（UI 显示 —），绝不拿任务的 startedAt/updatedAt 冒充。
 * 不碰 DOM / localStorage；原型与将来 Host 共用。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const DAG = TC.dag;
  const MET = TC.metrics;

  const KIND_META = {
    assign: { label: '指派', tone: 'accent' },
    report: { label: '汇报', tone: 'ok' },
    direct: { label: '成员直连', tone: 'info' },
    system: { label: '系统', tone: 'muted' },
    handoff: { label: '交接', tone: 'warn' }
  };
  const DELIVERY_META = {
    queued: { label: '待投递', icon: '⏳' },
    claimed: { label: '已认领', icon: '◐' },
    delivered: { label: '已送达', icon: '✓' },
    read: { label: '已读', icon: '✓✓' },
    discarded: { label: '已丢弃', icon: '⊘' },
    failed: { label: '投递失败', icon: '!' }
  };

  function timeValue(iso) {
    const value = Date.parse(iso);
    return Number.isNaN(value) ? 0 : value;
  }

  function sortMessages(list) {
    return (Array.isArray(list) ? list : []).slice().sort((a, b) => {
      const dt = timeValue(a.ts) - timeValue(b.ts);
      if (dt !== 0) return dt;
      const ak = a.sourceKey || a.id;
      const bk = b.sourceKey || b.id;
      return String(ak).localeCompare(String(bk));
    });
  }

  function dedupeMessages(list) {
    const seen = new Set();
    const out = [];
    sortMessages(list).forEach(message => {
      const key = message.sourceKey || message.id;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(message);
    });
    return out;
  }

  function captainName(team, roles) {
    if (!team || !Array.isArray(team.members) || !team.members.length) return 'captain';
    const captain = team.members.find(member => {
      const role = M.findRole({ roles: roles || (TC.fixtures ? TC.fixtures.ROLES : []) }, member.roleId);
      return role && (role.id === 'team-captain' || role.roleName === 'team-captain');
    });
    return captain ? captain.displayName : team.members[0].displayName;
  }

  function isUnread(message, captain) {
    if (!message) return false;
    if (message.from === captain || message.from === 'user') return false;
    return ['queued', 'claimed', 'delivered'].includes(message.deliveryState);
  }

  function filterMessages(messages, options) {
    const o = options || {};
    const captain = o.captainName || 'captain';
    const query = String(o.query || '').trim().toLowerCase();
    const filter = o.filter || 'all';
    return (messages || []).filter(message => {
      if (filter === 'assign' && !['assign', 'handoff'].includes(message.kind)) return false;
      if (filter === 'report' && message.kind !== 'report') return false;
      if (filter === 'direct' && message.kind !== 'direct') return false;
      if (filter === 'system' && message.kind !== 'system') return false;
      if (o.unreadOnly && !isUnread(message, captain)) return false;
      if (!query) return true;
      const haystack = [message.from, message.text, message.taskId || '', (message.to || []).join(' ')].join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }

  function countsByFilter(messages) {
    const list = messages || [];
    return {
      all: list.length,
      assign: list.filter(m => ['assign', 'handoff'].includes(m.kind)).length,
      report: list.filter(m => m.kind === 'report').length,
      direct: list.filter(m => m.kind === 'direct').length,
      system: list.filter(m => m.kind === 'system').length
    };
  }

  function unreadCount(messages, captain) {
    return (messages || []).filter(m => isUnread(m, captain)).length;
  }

  function relatedMessages(messages, taskId, limit) {
    return sortMessages((messages || []).filter(m => m.taskId === taskId)).slice(-(limit || 3));
  }

  /** /team 命令解析（原型）：目标成员、正文、#任务引用；@全员只提示不群发。 */
  function parseTeamCommand(text, team, tasks, roles) {
    const raw = String(text || '').trim();
    if (!raw) return { ok: false, error: '命令为空' };
    if (!/^\/team(?:\s|$)/i.test(raw)) return { ok: false, error: '命令需以 /team 开头' };
    const rest = raw.replace(/^\/team\s*/i, '');
    if (!rest.trim()) return { ok: false, error: '缺少目标成员或正文' };
    const members = (team && team.members) || [];
    const taskList = Array.isArray(tasks) ? tasks : [];
    const warnings = [];
    const targets = [];
    let allMentioned = false;
    let body = rest;
    const mentionRe = /@([^\s@#，,。；;:：]+)/g;
    let match;
    while ((match = mentionRe.exec(rest)) !== null) {
      const token = match[1];
      if (token === 'all' || token === '全体' || token === '所有人') {
        allMentioned = true;
        warnings.push('@全员不会群发：按协议只提示，不向所有成员广播。');
      } else {
        const member = members.find(m => m.displayName.toLowerCase() === token.toLowerCase()) ||
          members.find(m => m.roleName && m.roleName.toLowerCase() === token.toLowerCase());
        if (member && !targets.some(t => t.memberId === member.id)) targets.push(member);
        else if (!member) warnings.push('未找到成员 @' + token + '（已保留在正文）');
      }
      body = body.replace(match[0], ' ');
    }
    let taskId = null;
    const taskRe = /#([^\s#@，,。；;:：]+)/g;
    while ((match = taskRe.exec(rest)) !== null) {
      const token = match[1];
      const task = taskList.find(t => String(t.id).toLowerCase() === token.toLowerCase());
      if (task) {
        if (!taskId) taskId = task.id;
        body = body.replace(match[0], ' ');
      } else {
        warnings.push('未找到任务 #' + token);
      }
    }
    const captain = captainName(team, roles);
    if (allMentioned) {
      if (!targets.length) {
        const captainMember = members.find(m => m.displayName === captain);
        if (captainMember) targets.push(captainMember);
      }
    }
    if (!targets.length) {
      const captainMember = members.find(m => m.displayName === captain);
      if (captainMember) {
        targets.push(captainMember);
        warnings.push('未指定成员：默认投给队长（主对话框仍是 1:1，不会变成群聊）。');
      }
    }
    body = body.replace(/\s+/g, ' ').trim();
    if (!body) return { ok: false, error: '正文为空（@成员 / #任务 之外需要内容）', warnings: warnings };
    return {
      ok: true,
      raw: raw,
      body: body,
      taskId: taskId,
      targets: targets,
      targetNames: targets.map(m => m.displayName),
      allMentioned: allMentioned,
      warnings: warnings
    };
  }

  /** 成员卡片：计数与 t7 六态同源；无 failed/cancelled 来源 → null。 */
  function deriveMemberCards(team, run) {
    const tasks = (run && run.tasks) || [];
    const states = DAG.deriveTaskStates(tasks);
    const rich = tasks.some(t => t.simulated === true) || tasks.some(t => ['failed', 'cancelled'].includes(t.status));
    const runMembers = Array.isArray(run && run.members) ? run.members : Object.values((run && run.members) || {});
    return (team.members || []).slice().sort((a, b) => a.order - b.order).map(member => {
      const runMember = runMembers.find(m => m.memberId === member.id) || null;
      const assigned = tasks.filter(t => t.assigneeMemberId === member.id);
      const taskViews = assigned.map(task => {
        const view = states.states.get(task.id);
        return { taskId: task.id, title: task.title, state: view ? view.state : 'pending', attempt: M.num(task.attempt, 1) };
      }).sort((a, b) => (DAG.STATE_META[a.state] || { rank: 9 }).rank - (DAG.STATE_META[b.state] || { rank: 9 }).rank);
      const countState = state => taskViews.filter(t => t.state === state).length;
      const done = countState('done');
      const total = taskViews.length;
      const counts = {
        done: done,
        total: total,
        running: countState('running'),
        waiting: countState('blocked') + countState('pending'),
        failed: rich ? countState('failed') : null,
        cancelled: rich ? countState('cancelled') : null,
        pct: total > 0 ? Math.round((done / total) * 100) : null,
        richStates: rich
      };
      return {
        memberId: member.id,
        displayName: member.displayName,
        roleId: member.roleId,
        roleName: member.roleName,
        enabled: member.enabled,
        activity: runMember ? runMember.activity : 'unknown',
        status: runMember ? runMember.status : 'idle',
        sessionId: runMember ? runMember.sessionId : null,
        tokens: runMember ? MET.aggregateTokens([runMember]) : null,
        memoryCount: runMember && typeof runMember.memoryCount === 'number' ? runMember.memoryCount : null,
        counts: counts,
        progress: { done: done, total: total, pct: counts.pct },
        tasks: taskViews,
        runId: run ? run.runId : null,
        hasRun: !!run
      };
    });
  }

  function pairPauseIntervals(events, now) {
    const intervals = [];
    let pausedAt = null;
    events.forEach(event => {
      if (event.type === 'paused') pausedAt = timeValue(event.ts);
      else if (event.type === 'resumed' && pausedAt != null) {
        const end = timeValue(event.ts);
        if (end >= pausedAt) intervals.push([pausedAt, end]);
        pausedAt = null;
      }
    });
    if (pausedAt != null) intervals.push([pausedAt, now]);
    return intervals;
  }

  function formatDuration(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—';
    const totalSeconds = Math.round(ms / 1000);
    if (totalSeconds < 60) return totalSeconds + 's';
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (minutes < 60) return minutes + 'm' + (seconds ? seconds + 's' : '');
    const hours = Math.floor(minutes / 60);
    const restMinutes = minutes % 60;
    return hours + 'h' + (restMinutes ? restMinutes + 'm' : '');
  }

  function timingForTask(run, taskId, now) {
    const events = sortTimelineEvents(run && run.events);
    const task = ((run && run.tasks) || []).find(t => t.id === taskId) || null;
    const own = events.filter(event => event.taskId === taskId);
    const started = own.find(event => ['started', 'claimed', 'in_progress'].includes(event.type)) || null;
    const ended = own.find(event => ['completed', 'failed', 'cancelled'].includes(event.type)) || null;
    const state = task ? DAG.deriveTaskStates([task]).states.get(task.id) : null;
    const start = started ? started.ts : null;
    const end = ended ? ended.ts : null;
    let durationMs = null;
    let open = false;
    if (start) {
      if (end) durationMs = Math.max(0, timeValue(end) - timeValue(start));
      else if (state && state.state === 'running') {
        durationMs = Math.max(0, now - timeValue(start));
        open = true;
      }
    }
    return {
      taskId: taskId,
      state: state ? state.state : null,
      startedAt: start,
      endedAt: end,
      durationMs: durationMs,
      open: open,
      blockedMs: null,
      derived: !!(start || end),
      source: start || end ? 'derived' : null
    };
  }

  function sortTimelineEvents(events) {
    return (Array.isArray(events) ? events : []).slice()
      .filter(event => event && Number.isFinite(Date.parse(event.ts)))
      .sort((a, b) => {
        const seq = M.num(a.seq, 0) - M.num(b.seq, 0);
        if (seq !== 0) return seq;
        return timeValue(a.ts) - timeValue(b.ts);
      });
  }

  function stageGroups(run, layout, rows) {
    const rowByTask = new Map(rows.map(row => [row.taskId, row]));
    const existing = new Set(rows.map(row => row.taskId));
    const groups = [];
    const stages = (run.stages || []).filter(stage => Array.isArray(stage.taskIds) && stage.taskIds.length);
    if (stages.length) {
      stages.forEach(stage => {
        const ids = Array.from(new Set(stage.taskIds)).filter(id => existing.has(id));
        if (!ids.length) return;
        ids.forEach(id => existing.delete(id));
        groups.push({ key: stage.id, title: stage.title, kind: 'stage', taskIds: ids });
      });
      const leftover = rows.map(row => row.taskId).filter(id => existing.has(id));
      if (leftover.length) groups.push({ key: 'ungrouped', title: '未分组', kind: 'stage', taskIds: leftover });
    } else if (layout && layout.ok) {
      layout.layers.forEach((list, index) => {
        groups.push({
          key: 'layer-' + index,
          title: '并行层 ' + (index + 1),
          kind: 'layer',
          taskIds: list.map(task => task.id)
        });
      });
    } else {
      groups.push({ key: 'all', title: '全部任务', kind: 'layer', taskIds: rows.map(row => row.taskId) });
    }
    return groups.map(group => {
      const groupRows = group.taskIds.map(id => rowByTask.get(id)).filter(Boolean);
      const done = groupRows.filter(row => row.state === 'done').length;
      const total = groupRows.length;
      const starts = groupRows.map(row => row.startedAt).filter(Boolean);
      const ends = groupRows.map(row => row.endedAt).filter(Boolean);
      const startedAt = starts.length ? starts.reduce((min, ts) => timeValue(ts) < timeValue(min) ? ts : min) : null;
      const complete = groupRows.every(row => row.startedAt && row.endedAt);
      const endedAt = complete && ends.length ? ends.reduce((max, ts) => timeValue(ts) > timeValue(max) ? ts : max) : null;
      return Object.assign({}, group, {
        done: done,
        total: total,
        pct: total > 0 ? Math.round((done / total) * 100) : null,
        startedAt: startedAt,
        endedAt: endedAt,
        durationMs: startedAt && endedAt ? Math.max(0, timeValue(endedAt) - timeValue(startedAt)) : null,
        partial: groupRows.some(row => !row.startedAt || (!row.endedAt && row.state !== 'running'))
      });
    });
  }

  /**
   * 任务时间线：只从 run.events 推导；没有事件 → hasEvents=false，所有时间 null。
   * 返回 { runId, hasEvents, events, rows, groups, overall }
   */
  function deriveTimeline(run, nowValue) {
    const now = M.num(nowValue, Date.now());
    const events = sortTimelineEvents(run && run.events);
    const derived = DAG.deriveTaskStates((run && run.tasks) || []);
    const layout = DAG.layerTasks((run && run.tasks) || []);
    const rows = derived.tasks.map(task => {
      const timing = timingForTask(run, task.id, now);
      const view = derived.states.get(task.id);
      return {
        taskId: task.id,
        title: task.title,
        assigneeMemberId: task.assigneeMemberId,
        state: view.state,
        startedAt: timing.startedAt,
        endedAt: timing.endedAt,
        durationMs: timing.durationMs,
        open: timing.open,
        derived: timing.derived,
        source: timing.source,
        blockedMs: null,
        output: task.output || '',
        attempt: M.num(task.attempt, 1)
      };
    });
    const eventTimes = events.map(event => timeValue(event.ts));
    const first = eventTimes.length ? Math.min.apply(null, eventTimes) : null;
    const last = eventTimes.length ? Math.max.apply(null, eventTimes) : null;
    const terminal = ['completed', 'failed', 'aborted'].includes(run && run.state);
    const endForElapsed = terminal && last ? last : now;
    const wallMs = first != null ? Math.max(0, endForElapsed - first) : null;
    const pauseIntervals = pairPauseIntervals(events, now);
    const pausedMs = pauseIntervals.reduce((sum, pair) => sum + Math.max(0, pair[1] - pair[0]), 0);
    const hasPause = events.some(event => event.type === 'paused');
    const activeMs = wallMs != null && hasPause ? Math.max(0, wallMs - pausedMs) : null;
    const done = derived.tasks.filter(task => derived.states.get(task.id).state === 'done').length;
    const total = derived.tasks.length;
    const blockedCount = derived.tasks.filter(task => derived.states.get(task.id).state === 'blocked').length;
    const groups = stageGroups(run || {}, layout, rows);
    const eventRows = events.slice().reverse().map(event => ({
      id: event.id,
      seq: event.seq,
      ts: event.ts,
      type: event.type,
      taskId: event.taskId,
      memberId: event.memberId,
      label: event.label || event.type,
      taskTitle: event.taskId && derived.byId.get(event.taskId) ? derived.byId.get(event.taskId).title : null
    }));
    return {
      runId: run ? run.runId : null,
      hasEvents: events.length > 0,
      events: eventRows,
      rows: rows,
      groups: groups,
      overall: {
        done: done,
        total: total,
        pct: total > 0 ? Math.round((done / total) * 100) : null,
        blockedCount: blockedCount,
        startedAt: first != null ? new Date(first).toISOString() : null,
        endedAt: terminal && last ? new Date(last).toISOString() : null,
        wallMs: wallMs,
        activeMs: activeMs,
        pausedMs: hasPause ? pausedMs : null,
        elapsedMode: wallMs == null ? 'none' : (hasPause ? 'derived' : 'wall'),
        hasPause: hasPause,
        derived: true
      }
    };
  }

  TC.collab = {
    KIND_META: KIND_META,
    DELIVERY_META: DELIVERY_META,
    sortMessages: sortMessages,
    dedupeMessages: dedupeMessages,
    captainName: captainName,
    isUnread: isUnread,
    filterMessages: filterMessages,
    countsByFilter: countsByFilter,
    unreadCount: unreadCount,
    relatedMessages: relatedMessages,
    parseTeamCommand: parseTeamCommand,
    deriveMemberCards: deriveMemberCards,
    deriveTimeline: deriveTimeline,
    timingForTask: timingForTask,
    formatDuration: formatDuration
  };
})();
