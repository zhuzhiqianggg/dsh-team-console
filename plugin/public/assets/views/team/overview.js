/* team overview (moved; deps injected). */
(function(){
  const TC=(window.TC=window.TC||{}); TC.views=TC.views||{}; TC.views.team=TC.views.team||{};
  TC.views.team.overview={create(ctx){
    const { M, U, A, h, runBadge } = ctx;
function latestRun(app, team) {
    return M.latestRunForTeam(app.snapshot(), team.id, app.snapshot().project.key);
  }
function overview(app, team) {
    const snapshot = app.snapshot();
    const defaults = team.defaults || {};
    const rp = defaults.reviewPolicy || {};
    const run = latestRun(app, team);
    const issues = M.healthIssues(team, snapshot, snapshot.project.key);
    const wrap = h('div', { class: 'stack' });

    const health = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '健康检查'), h('span', { class: 'spacer' }),
        U.badge(issues.some(i => i.severity === 'error') ? '有阻断项' : (issues.some(i => i.severity === 'warn') ? '有提醒' : '通过'),
          issues.some(i => i.severity === 'error') ? 'danger' : (issues.some(i => i.severity === 'warn') ? 'warn' : 'ok'), { dot: true })),
      h('div', { class: 'panel-body' }, h('div', { class: 'issue-list' }, issues.map(issue =>
        h('div', { class: 'issue issue-' + (issue.severity === 'error' ? 'error' : issue.severity === 'warn' ? 'warn' : issue.severity === 'ok' ? 'ok' : 'info') },
          h('div', { class: 'issue-body' }, h('strong', null, issue.title), issue.detail ? h('p', null, issue.detail) : null)
        )
      )))
    );

    const runPanel = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '当前项目运行'), h('span', { class: 'spacer' }), runBadge(run)),
      h('div', { class: 'panel-body' },
        run ? h('div', { class: 'stack' },
          h('dl', { class: 'kv' },
            h('dt', null, 'runId'), h('dd', { class: 'mono' }, run.runId),
            h('dt', null, '项目'), h('dd', { class: 'mono' }, run.projectKey + ' · ' + run.projectRoot),
            h('dt', null, '开始时间'), h('dd', null, U.fmtTime(run.startedAt)),
            h('dt', null, '成员'), h('dd', null, (run.members || []).filter(m => m.status === 'running').length + ' 运行 / ' + (run.members || []).length + ' 总数'),
            h('dt', null, '队长会话'), h('dd', { class: 'mono' }, run.captainSessionId || '（未创建）')
          ),
          h('div', { class: 'row' },
            U.btn('查看运行详情', { size: 'sm', icon: 'external', onClick: () => A.nav(app, A.teamPath(team.id, 'runs')) })
          )
        ) : h('div', { class: 'stack' },
          h('p', { class: 'muted' }, '当前项目还没有这个团队的运行记录。团队定义可以跨项目复用，运行记录按 projectKey 隔离。'),
          U.btn('拉起团队', { kind: 'primary', icon: 'play', onClick: () => A.launchWizard(app, team) })
        )
      )
    );

    const mini = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '成员速览'), h('span', { class: 'spacer' }),
        U.btn('管理成员', { size: 'sm', onClick: () => A.nav(app, A.teamPath(team.id, 'members')) })),
      h('div', { class: 'panel-body' },
        (team.members || []).length ? h('div', { class: 'member-mini-grid' }, (team.members || []).map(member => {
          const role = M.findRole(snapshot, member.roleId);
          const model = M.teamMemberModel(snapshot, team, member);
          const status = run ? ((run.members || []).find(m => m.memberId === member.id) || {}).status : null;
          const task = run && (run.tasks || []).find(t => t.assigneeMemberId === member.id);
          return h('div', { class: 'member-mini', 'data-live-member': member.id },
            U.avatar(member.displayName, { seed: member.id, size: 24 }),
            h('div', { class: 'grow' },
              h('div', { class: 'name' }, member.displayName, member.enabled ? null : U.badge('已停用', 'muted')),
              h('div', { class: 'small muted' }, role ? role.displayName : '角色缺失（' + member.roleId + '）'),
              h('div', { class: 'small faint' }, M.modelLabel(model.route) + ' · ' + model.source),
              h('div', { class: 'small faint' }, '当前任务：' + (task ? (task.title || task.id) : '—')),
              h('div', { class: 'member-live small faint' }, status || '—')
            ),
            h('div', { class: 'stack', style: { alignItems: 'flex-end', gap: '4px' } },
              status ? U.badge((M.MEMBER_RUN_STATUS_META[status] || { label: status || '未知', tone: 'muted' }).label, (M.MEMBER_RUN_STATUS_META[status] || { tone: 'muted' }).tone) : null,
              U.btn('详情', { size: 'sm', onClick: () => openMemberThread(app, team, member) }))
          );
        })) : U.emptyState({ icon: 'users', title: '还没有成员', desc: '添加成员并绑定角色后才能拉起。', actions: [U.btn('添加成员', { kind: 'primary', icon: 'plus', onClick: () => A.addMemberDialog(app, team) })] })
      )
    );

    const config = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '团队配置'), h('span', { class: 'spacer' }),
        U.btn('编辑设置', { size: 'sm', onClick: () => A.nav(app, A.teamPath(team.id, 'settings')) })),
      h('div', { class: 'panel-body' },
        h('dl', { class: 'kv' },
          h('dt', null, '默认模型'), h('dd', null, defaults.model ? M.modelLabel(defaults.model) + ' · ' + (defaults.model.reasoningEffort || 'medium') : '未配置（跟随角色）'),
          h('dt', null, '成员上限'), h('dd', null, String(defaults.maxMembers || 8)),
          h('dt', null, '先审后跑'), h('dd', null, defaults.requireApproval === true ? '是（拉起创建 staged 运行）' : '否（立即启动）'),
          h('dt', null, '质量闸'), h('dd', null, rp.requirementsMinRounds == null && rp.requirementsMaxRounds == null && rp.codeMaxRounds == null && rp.maxRepairAttempts == null ? '未配置' : '需求 ' + (rp.requirementsMinRounds ?? '—') + '–' + (rp.requirementsMaxRounds ?? '—') + ' 轮 · 代码 ≤ ' + (rp.codeMaxRounds ?? '—') + ' 轮 · 返工 ≤ ' + (rp.maxRepairAttempts ?? '—')),
          h('dt', null, '目标'), h('dd', null, team.goal || '—'),
          h('dt', null, '标签'), h('dd', null, (team.tags || []).length ? team.tags.join('、') : '—')
        )
      )
    );

    const rolesUsed = Array.from(new Set((team.members || []).map(m => m.roleId))).map(id => M.findRole(snapshot, id)).filter(Boolean);
    const rolesPanel = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '使用中的角色'), h('span', { class: 'spacer' }),
        U.btn('打开角色库', { size: 'sm', icon: 'external', onClick: () => A.nav(app, '#/roles') })),
      h('div', { class: 'panel-body' },
        rolesUsed.length ? h('div', { class: 'stack' }, rolesUsed.map(role =>
          h('div', { class: 'row' },
            h('a', { href: A.rolePath(role.id), class: 'grow' }, role.displayName + '（' + role.roleName + '）'),
            role.enabled ? U.badge('启用', 'ok') : U.badge('已停用', 'muted'),
      U.badge((role.tools || []).length + ' 工具', 'muted'),
      U.badge((role.skills || []).length + ' 技能', 'muted')
          )
        )) : h('p', { class: 'muted small' }, '成员尚未绑定角色。')
      )
    );

    wrap.appendChild(h('div', { class: 'grid-2' }, health, runPanel));
    wrap.appendChild(h('div', { class: 'grid-2' }, mini, config));
    wrap.appendChild(h('div', { class: 'grid-2' }, rolesPanel, h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '定义与运行态')),
      h('div', { class: 'panel-body small muted' },
        h('p', null, '团队定义（Team / Member / Role）是全局资产，不带 projectKey；一次登录可以跨项目复用。'),
        h('p', { style: { marginTop: '6px' } }, '运行记录（Run）冻结 projectKey、projectRoot、成员会话与角色快照，按项目隔离；同一团队可在不同项目各跑一次。'),
        h('p', { style: { marginTop: '6px' } }, '原型中的启动、暂停、结束均为模拟：不会创建真实会话（见「数据与设置」的对照表）。')
      )
    )));
    return wrap;
  }
    return { overview, latestRun };
  }};
})();
