/* 团队控制台 · phase-1 原型 —— 数据与设置（持久化、示例数据、契约对照、已知限制） */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const U = TC.ui;
  const A = TC.actions;
  const F = TC.fixtures;
  const h = U.h;

  const STATE_TONE = { '对齐': 'ok', '对齐·模拟': 'accent', '对齐·未实现': 'muted', '待补·模拟': 'warn', '待补': 'warn', '原型扩展': 'info' };

  function operationTable() {
    const table = h('table', { class: 'data' },
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, '原型交互'),
        h('th', { scope: 'col' }, '未来 Host service 方法'),
        h('th', { scope: 'col' }, '状态'),
        h('th', { scope: 'col' }, '说明')
      ))
    );
    const tbody = h('tbody');
    F.OPERATION_MAP.forEach(item => {
      tbody.appendChild(h('tr', null,
        h('td', null, h('strong', null, item.ui)),
        h('td', null, h('code', { class: 'mono small' }, item.method)),
        h('td', null, U.badge(item.state, STATE_TONE[item.state] || 'muted')),
        h('td', { class: 'small muted' }, item.note)
      ));
    });
    table.appendChild(tbody);
    return h('div', { class: 'table-wrap' }, table);
  }

  function shortcutsTable() {
    const rows = [
      ['Ctrl / ⌘ + K', '跳到「一句话拉起」输入框'],
      ['/', '聚焦团队搜索'],
      ['N', '新建团队'],
      ['?', '打开快捷键说明'],
      ['Alt + T', '浅色 / 深色切换'],
      ['Esc', '关闭对话框 / 收起菜单'],
      ['Tab / Shift+Tab', '对话框内循环焦点；页签用方向键切换'],
      ['Enter', '提交当前对话框；命令输入框内解析命令']
    ];
    return h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, '按键'), h('th', { scope: 'col' }, '动作'))),
      h('tbody', null, rows.map(([key, action]) => h('tr', null,
        h('td', null, h('kbd', null, key)),
        h('td', null, action)
      )))
    ));
  }

  function usagePanel(app) {
    const state = app.ui.usage || (app.ui.usage = { range: '7', groupBy: 'day' });
    const body = h('div', { class: 'panel-body stack' }, h('p', { class: 'small faint' }, '读取 usage.summary…'));
    const panel = h('div', { class: 'panel', style: { marginTop: '14px' } }, h('div', { class: 'panel-head' }, h('h2', null, '用量与成本'), h('span', { class: 'spacer' }), h('span', { class: 'small faint' }, 'usage.summary')), body);
    async function load() {
      body.textContent = '';
      body.appendChild(h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '8px' } },
        U.select({ value: state.range, onChange: e => { state.range = e.target.value; load(); } }, [{ value: '1', label: '今天' }, { value: '7', label: '7 天' }, { value: '30', label: '30 天' }, { value: 'custom', label: '自定义' }]),
        U.select({ value: state.groupBy, onChange: e => { state.groupBy = e.target.value; load(); } }, [{ value: 'day', label: '按天' }, { value: 'bot', label: '按成员' }, { value: 'task', label: '按任务' }, { value: 'model', label: '按模型' }])));
      const box = h('div', { class: 'stack' }, h('p', { class: 'small faint' }, '读取…'));
      body.appendChild(box);
      try {
        if (!app.host.usage || typeof app.host.usage.summary !== 'function') throw new Error('usage 未接通');
        const days = state.range === 'custom' ? 7 : Number(state.range || 7);
        const summary = await app.host.usage.summary({ days, groupBy: state.groupBy });
        box.textContent = '';
        if (summary && summary.unsupported) { box.appendChild(h('p', { class: 'small muted' }, '用量不可用 · ' + (summary.reason || 'unsupported'))); return; }
        // Host aggregateUsage 的字段：totalTokens / tokens{input,output,cacheRead,cacheWrite} / cacheHit / totalCostCny
        const bucket = summary.tokens || {};
        const totalTokens = summary.totalTokens ?? (Number(bucket.input ?? 0) + Number(bucket.output ?? 0) + Number(bucket.cacheRead ?? 0) + Number(bucket.cacheWrite ?? 0));
        const costValue = summary.totalCostCny ?? summary.cost ?? null;
        const cost = summary.costUnavailable || costValue == null
          ? 'N/A · 未配置单价'
          : (summary.costPartial ? String(costValue) + ' · 部分有价' : String(costValue));
        box.appendChild(h('div', { class: 'stat-row' },
          h('div', { class: 'stat' }, h('b', null, String(totalTokens)), h('span', null, '总 token')),
          h('div', { class: 'stat' }, h('b', null, String(Number(bucket.input ?? 0))), h('span', null, '输入')),
          h('div', { class: 'stat' }, h('b', null, String(Number(bucket.output ?? 0))), h('span', null, '输出')),
          h('div', { class: 'stat' }, h('b', null, summary.cacheHit != null ? summary.cacheHit + '%' : (summary.cacheHitRate != null ? summary.cacheHitRate + '%' : '—')), h('span', null, '缓存命中（derived）')),
          h('div', { class: 'stat' }, h('b', null, cost), h('span', null, '成本'))));
        if (summary.unknownCount) box.appendChild(h('p', { class: 'small warn' }, 'unknown 记录 ' + summary.unknownCount + ' 条，未混入总量'));
        const rows = summary.groups || summary.items || [];
        if (rows.length) box.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, h('thead', null, h('tr', null, h('th', null, '名称'), h('th', null, '次数'), h('th', null, 'token'), h('th', null, '成本'))),
          h('tbody', null, rows.map(r => {
            const rt = r.tokens && typeof r.tokens === 'object' ? Number(r.tokens.input ?? 0) + Number(r.tokens.output ?? 0) + Number(r.tokens.cacheRead ?? 0) + Number(r.tokens.cacheWrite ?? 0) : null;
            const rowTokens = r.totalTokens ?? rt;
            const rowCost = r.costCny ?? r.cost;
            return h('tr', null,
              h('td', null, r.name || r.key || '—'),
              h('td', { class: 'num' }, r.entries != null ? r.entries : (r.count != null ? r.count : '—')),
              h('td', { class: 'num' }, rowTokens != null ? String(rowTokens) : '—'),
              h('td', { class: 'num' }, rowCost != null ? String(rowCost) : '—'));
          })))));
        if (app.host.usage.timeseries) {
          const ts = await app.host.usage.timeseries({ days });
          const points = (ts && (ts.points || ts.items)) || [];
          if (points.length >= 2) {
            const max = Math.max(...points.map(p => Number(p.tokens) || 0), 1);
            const w = 640, hgt = 120;
            const pts = points.map((p, i) => (i * w / (points.length - 1)) + ',' + (hgt - (Number(p.tokens) || 0) / max * (hgt - 10))).join(' ');
            box.appendChild(h('svg', { viewBox: '0 0 ' + w + ' ' + hgt, style: { width: '100%', height: '120px' }, 'aria-label': '按天 token 折线' },
              h('polyline', { points: points, fill: 'none', stroke: 'var(--accent)', strokeWidth: '2' })));
          }
        }
      } catch (err) { box.textContent = ''; box.appendChild(h('p', { class: 'small muted' }, '用量不可用 · ' + (err.message || err.code || 'unsupported'))); }
    }
    load();
    return panel;
  }

  function render(app) {
    const snapshot = app.snapshot();
    const stats = app.host.counts();
    const page = h('div');
    page.appendChild(h('div', { class: 'page-head' },
      h('div', { class: 'page-head-text' },
        h('h1', { tabindex: '-1' }, '数据'),
        h('p', { class: 'page-sub' }, window.__TC_REMOTE__ ? '数据由 Host 持久化；这里导入/导出、查看用量与已知限制。' : '原型数据保存在本机 localStorage；这里可以导入 / 导出、清空示例、查看「UI 动作 → 未来 Host 方法」对照与已知限制。')
      ),
      h('div', { class: 'page-actions' },
        U.btn('导出 JSON', { icon: 'download', action: 'data.export', onClick: () => A.exportData(app) }),
        U.btn('导入 JSON', { icon: 'upload', action: 'data.import', onClick: () => A.importDialog(app) }),
        U.select({ id: 'csv-dataset', 'aria-label': 'CSV 数据集' }, [{ value: 'teams', label: '团队' }, { value: 'members', label: '成员' }, { value: 'runs', label: '运行' }, { value: 'audit', label: '审计' }]),
        U.btn('导出 CSV', { icon: 'download', onClick: async () => {
          const dataset = (document.getElementById('csv-dataset') || {}).value || 'teams';
          try {
            // Host 契约是 {kind}（t115），不是 {dataset}；qa 复测发现四类导出未真正执行
            const res = await app.host.data.exportCsv({ kind: dataset });
            if (res && res.unsupported) { U.toast('CSV 导出未接通：' + (res.reason || 'unsupported'), { tone: 'warn' }); return; }
            const text = (res && (res.csv || res.content)) || '';
            const name = (res && res.filename) || ('team-console-' + dataset + '.csv');
            U.download(name, '\uFEFF' + text);
          } catch (err) { U.hostErrorToast(err); }
        } })
      )
    ));

    page.appendChild(h('div', { class: 'notice notice-warn' },
      h('div', { class: 'notice-body' },
        h('strong', null, '启动 / 暂停 / 结束均调用 Host，真实创建成员会话'),
        h('p', { class: 'small' }, 'Host 不可达或旧版本时降级为未接通；团队定义不带项目，运行记录按 projectKey 隔离。')
      )
    ));

    page.appendChild(h('div', { class: 'section-head', style: { marginTop: '18px' } }, h('h2', null, '存储状态'), h('span', { class: 'spacer' }),
      U.badge(window.__TC_REMOTE__ ? 'Host 持久化' : (app.host.persistence.available ? 'localStorage 可用' : 'localStorage 不可用'), window.__TC_REMOTE__ || app.host.persistence.available ? 'ok' : 'danger')));
    page.appendChild(h('div', { class: 'stat-row' },
      h('div', { class: 'stat' }, h('b', null, String(stats.teams)), h('span', null, '团队定义')),
      h('div', { class: 'stat' }, h('b', null, String(stats.roles)), h('span', null, '角色')),
      h('div', { class: 'stat' }, h('b', null, String(stats.runs)), h('span', null, '运行记录')),
      h('div', { class: 'stat' }, h('b', null, String(stats.sampleTeams || 0)), h('span', null, '示例团队')),
      h('div', { class: 'stat' }, h('b', null, String(stats.sampleRuns || 0)), h('span', null, '示例运行')),
      h('div', { class: 'stat' }, h('b', null, Math.round((stats.bytes || 0) / 1024) + ' KB'), h('span', null, 'JSON 体积'))
    ));

    const costBody = h('div', { class: 'panel-body' }, h('p', { class: 'small faint' }, '读取 usage.summary / budget.get…'));
    page.appendChild(h('div', { class: 'panel', style: { marginTop: '14px' } },
      h('div', { class: 'panel-head' }, h('h2', null, '成本 / 预算'), U.badge('Host usage', 'muted'),
        h('span', { class: 'spacer' }), h('span', { class: 'small faint' }, 'as-of ' + (snapshot.updatedAt ? U.fmtTime(snapshot.updatedAt) : '—'))),
      costBody));
    (async () => {
      costBody.textContent = '';
      if (!app.host.usage || !app.host.budget) {
        costBody.appendChild(U.emptyState({ icon: 'chart', title: '成本 / 预算未接通', desc: 'Host usage.summary / budget.get 不可用；显示 —，不伪造成本。' }));
        return;
      }
      try {
        const usage = await app.host.usage.summary({});
        const budget = await app.host.budget.get({});
        if (budget && budget.alert) costBody.appendChild(h('div', { class: 'notice notice-warn' }, '预算告警：' + (budget.reason || '已接近/超出预算') + '（不阻断操作）'));
        costBody.appendChild(h('dl', { class: 'kv' },
          h('dt', null, 'Token'), h('dd', null, usage && usage.available === false
            ? '—（' + (usage.reason || '不可用') + '）'
            : (() => {
                const t = usage && usage.tokens;
                if (t && typeof t === 'object') return String(Number(t.input || 0) + Number(t.output || 0) + Number(t.cacheRead || 0) + Number(t.cacheWrite || 0));
                return t != null ? String(t) : '—';
              })()),
          h('dt', null, '成本'), h('dd', null, (() => {
            if (!usage || usage.configured === false) return 'N/A（未配置单价）';
            const c = usage.cost;
            if (typeof c === 'number') return String(c);
            if (c && typeof c === 'object' && typeof c.totalCny === 'number') return String(c.totalCny);
            return '—';
          })()),
          h('dt', null, '预算'), h('dd', null, budget && budget.budget != null ? String(budget.budget) : '—'),
          h('dt', null, '余量'), h('dd', null, budget && budget.remaining != null ? String(budget.remaining) : '—')));
        const monthInput = U.input({ type: 'number', min: '0', step: '1', value: String((budget && (budget.monthCny || budget.budget)) || '') });
        const alertInput = U.input({ type: 'number', min: '0', max: '100', value: String((budget && budget.alertAt) || 80) });
        const errBox = h('div', { class: 'field-hint' });
        const save = U.btn('保存预算', { kind: 'primary', size: 'sm', onClick: async () => {
          try {
            await app.host.budget.set({ monthCny: Number(monthInput.value), alertAt: Number(alertInput.value) });
            U.toast('预算已保存', { tone: 'ok' });
            app.render();
          } catch (err) {
            errBox.textContent = (err.code || 'tc/validation') + ' ' + (err.message || '保存失败');
            errBox.style.color = 'var(--danger)';
          }
        } });
        costBody.appendChild(h('div', { class: 'row', style: { marginTop: '10px', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' } },
          U.field({ label: '月度预算（CNY）', control: monthInput }),
          U.field({ label: '告警阈值 %', control: alertInput }),
          save, errBox));
        const pricingBody = h('div', { class: 'stack' }, h('p', { class: 'small faint' }, '读取 data.pricing.get…'));
        costBody.appendChild(h('details', { style: { marginTop: '10px' } }, h('summary', { class: 'small' }, '模型单价（元 / 百万 token）'), pricingBody));
        try {
          const current = (app.host.data && app.host.data.pricing && app.host.data.pricing.get) ? await app.host.data.pricing.get({}) : null;
          pricingBody.textContent = '';
          const models = ['deepseek-v4.1-flash-1017', 'glm-5.3'];
          const fields = {};
          models.forEach(model => {
            const p = (current && (current[model] || (current.pricing && current.pricing[model]) || (current.models && current.models[model]))) || {};
            const mk = key => U.input({ type: 'number', min: '0', step: '0.01', value: p[key] == null ? '' : String(p[key]), placeholder: 'N/A' });
            fields[model] = { input: mk('input'), output: mk('output'), cacheRead: mk('cacheRead'), cacheWrite: mk('cacheWrite') };
            pricingBody.appendChild(h('div', { class: 'stack' }, h('b', { class: 'small' }, model),
              h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '8px' } },
                U.field({ label: '输入', control: fields[model].input }), U.field({ label: '输出', control: fields[model].output }),
                U.field({ label: '缓存读', control: fields[model].cacheRead }), U.field({ label: '缓存写', control: fields[model].cacheWrite }))));
          });
          pricingBody.appendChild(U.btn('保存单价', { kind: 'primary', size: 'sm', onClick: async () => {
            const pricing = {};
            Object.entries(fields).forEach(([model, f]) => { pricing[model] = { input: Number(f.input.value) || 0, output: Number(f.output.value) || 0, cacheRead: Number(f.cacheRead.value) || 0, cacheWrite: Number(f.cacheWrite.value) || 0 }; });
            try { await app.host.data.pricing.set({ pricing }); U.toast('单价已保存，成本将重新计算', { tone: 'ok' }); app.render(); } catch (e) { U.hostErrorToast(e); }
          } }));
        } catch (e) {
          pricingBody.textContent = '';
          pricingBody.appendChild(h('p', { class: 'small muted' }, '单价未配置或不可用 · ' + (e.code || e.message || 'data.pricing 未接通') + '；成本显示 N/A。'));
        }
      } catch (err) {
        costBody.appendChild(U.emptyState({ icon: 'chart', title: '成本 / 预算未接通', desc: (err.message || err.code || 'unsupported') + '；不伪造成本。' }));
      }
    })();

    page.appendChild(usagePanel(app));

    page.appendChild(h('div', { class: 'grid-2', style: { marginTop: '14px' } },
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, '存储详情')),
        h('div', { class: 'panel-body' },
          h('dl', { class: 'kv' },
            h('dt', null, window.__TC_REMOTE__ ? 'Host 数据目录' : 'localStorage key'),
            h('dd', { class: 'mono small' }, window.__TC_REMOTE__ ? '$DSH_HOME/data/team-console' : (stats.storageKey || 'host')),
            h('dt', null, 'schemaVersion'), h('dd', null, String(snapshot.schemaVersion)),
            h('dt', null, '最后保存'), h('dd', null, app.host.lastSavedAt ? U.fmtTime(app.host.lastSavedAt) : '—'),
            h('dt', null, '实例 id'), h('dd', { class: 'mono small' }, app.host.instanceId),
            h('dt', null, '当前项目'), h('dd', { class: 'mono small' }, snapshot.project.key + ' · ' + snapshot.project.path),
            h('dt', null, '真正落盘位置（第二阶段）'), h('dd', { class: 'mono small' }, '$DSH_HOME/data/team-console/（02 §1.2，dataDir 可覆盖）')
          ),
          app.host.persistError ? h('div', { class: 'callout callout-danger', style: { marginTop: '10px' } }, app.host.persistError) : null
        )
      ),
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, '当前项目')),
        h('div', { class: 'panel-body stack' },
          h('p', { class: 'small muted' }, '运行记录按项目（projectKey，ws1_ + sha256(规范化路径) 前 12 位）隔离；切换项目只影响列表里「运行状态」的展示，不改团队定义。'),
          (function () {
            const paths = Array.from(new Set([snapshot.project.path].concat(snapshot.runs.map(r => r.projectRoot)))).filter(Boolean);
            const select = U.select({ 'aria-label': '选择项目' }, paths.map(path => {
              const key = M.projectKeyForPath(path);
              return { value: path, label: path + '（' + key + '）', selected: path === snapshot.project.path };
            }));
            return h('div', { class: 'row' },
              select,
              U.btn('切换', { size: 'sm', action: 'console.setProject', onClick: () => {
                try { app.host.setProject(select.value); U.toast('已切换当前项目', { tone: 'ok' }); app.render(); }
                catch (err) { U.hostErrorToast(err); }
              } })
            );
          })(),
          h('p', { class: 'small faint' }, '提示：拉起团队时会使用启动向导里填写的项目根目录，并自动把该项目设为当前。')
        )
      )
    ));

    page.appendChild(h('div', { class: 'section-head', style: { marginTop: '22px' } },
      h('h2', null, '示例数据'),
      h('span', { class: 'spacer' }),
      U.btn('清空示例', { kind: 'danger', size: 'sm', action: 'data.clearSample', onClick: () => A.clearSample(app) }),
        window.__TC_REMOTE__ ? null : U.btn('载入示例', { size: 'sm', icon: 'sparkle', action: 'data.loadSample', onClick: () => A.loadSample(app) })
    ));
    page.appendChild(h('div', { class: 'panel' },
      h('div', { class: 'panel-body small' },
        h('p', null, '示例团队带 ', h('code', null, 'ext.sample=true'), '，界面显示「示例」；示例只用于演示交互，不是真实运行。'),
        h('p', { class: 'muted', style: { marginTop: '6px' } }, '清空示例只删除示例团队与其运行记录；角色库来自本机 roles.json 的 8 个真实角色，不会被清空。角色提示词为节选（legacy.promptTruncated）。')
      ),
      h('div', { class: 'panel-foot' },
        U.btn('导出备份', { size: 'sm', icon: 'download', action: 'data.export', onClick: () => A.exportData(app) }),
        window.__TC_REMOTE__ ? null : U.btn('重置全部数据（含角色）', { kind: 'danger', size: 'sm', action: 'data.reset', onClick: () => A.resetAll(app) })
      )
    ));

    page.appendChild(h('div', { class: 'section-head', style: { marginTop: '22px' } },
      h('h2', null, 'UI 动作 → 未来 Host 方法'),
      h('span', { class: 'spacer' }),
      h('span', { class: 'small muted' }, '与 02 §10.3 对齐；标「模拟 / 待补 / 原型扩展」的项不是已实现能力')
    ));
    page.appendChild(operationTable());

    page.appendChild(h('div', { class: 'grid-2', style: { marginTop: '22px' } },
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, '已知限制')),
        h('div', { class: 'panel-body' },
          h('ul', { class: 'small muted' },
            (window.__TC_REMOTE__
              ? [
                  '审批「成员回问」通道未接入宿主：approvals 会返回 unsupported 并显示原因。',
                  '子会话 transcript 不对外暴露：只保留团队侧 chat.jsonl，完整历史读不到。',
                  'token 依赖宿主的 result.usage，缺失时显示 —，不做估算。',
                  '成本需要 settings/pricing.json 配置单价，否则显示 N/A。',
                  '质量闸依赖官方任务板字段；取不到时显示「未配置闸」，不当作 pass。',
                  '删除团队 = 先归档审计，再在归档列表清理；运行删除会先移到 runs/_deleted/。'
                ]
              : [
                  '启动 / 暂停 / 恢复 / 结束是模拟：只写 Run 记录与成员状态，不创建真实会话；sessionId 为占位。',
                  '角色提示词为节选（真实原文在 roles.json）；模型 / 工具 / 技能目录是 fixture。',
                  '成员的角色绑定（roleId / roleName）创建后不可变：换角色需移除成员后重新添加。',
                  '删除团队 = 先归档（软删除），再在归档列表执行「清理归档」。',
                  '运行日志只存在当前页面会话内；刷新后日志消失。',
                  'localStorage 单写者：不同窗口同时写会产生 revision 冲突提示。',
                  '导入只接受 02 形状（teams / roles / runs）。'
                ]
            ).map(text => h('li', null, text))
          )
        )
      ),
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, '校验与恢复')),
        h('div', { class: 'panel-body small muted' },
          h('ul', null,
            h('li', null, '保存团队 / 成员 / 角色前跑 02 §9 的字段与跨字段校验；失败在表单顶部列出具体原因。'),
            h('li', null, 'revision 乐观并发：数据被其他窗口改过时提示「请刷新后重试」，不会覆盖。'),
            h('li', null, '本地数据坏掉时：加载会进入恢复流程，可导出原始损坏内容后重置。'),
            h('li', null, '导入失败不会改动当前数据；校验通过后按「覆盖 / 合并」执行。')
          ),
          h('div', { class: 'row', style: { marginTop: '10px' } },
            U.btn('导出当前 Snapshot', { size: 'sm', icon: 'download', action: 'data.export', onClick: () => A.exportData(app) }),
            U.btn('导入', { size: 'sm', icon: 'upload', action: 'data.import', onClick: () => A.importDialog(app) })
          )
        )
      )
    ));

    page.appendChild(h('div', { class: 'section-head', style: { marginTop: '22px' } }, h('h2', null, '快捷键'), h('span', { class: 'faint small' }, '所有操作均可键盘完成')));
    page.appendChild(shortcutsTable());

    const json = JSON.stringify(Object.assign(M.clone(snapshot), { now: M.nowIso() }), null, 2);
    const details = h('details', { class: 'panel', style: { marginTop: '22px' } },
      h('summary', { style: { padding: '12px 18px', cursor: 'pointer', fontWeight: '600' } }, '查看当前 ConsoleSnapshot JSON（' + Math.round(json.length / 1024) + ' KB）'),
      h('div', { class: 'panel-body' },
        h('div', { class: 'row', style: { marginBottom: '8px' } },
          U.btn('复制 JSON', { size: 'sm', icon: 'copy', onClick: () => U.copyText(json).then(() => U.toast('已复制到剪贴板', { tone: 'ok' })) }),
          U.btn('导出文件', { size: 'sm', icon: 'download', onClick: () => A.exportData(app) })
        ),
        h('pre', { class: 'mono small', style: { maxHeight: '420px', overflow: 'auto', background: 'var(--surface-2)', padding: '12px', borderRadius: '8px', whiteSpace: 'pre-wrap' } }, json)
      )
    );
    page.appendChild(details);

    page.appendChild(h('p', { class: 'small faint', style: { marginTop: '18px' } },
      '原型文件：prototype/index.html · assets/*（fixtures / model / storage / host / ui / actions / views）· 说明见 03-prototype-notes.md。'));
    return page;
  }

  TC.views = TC.views || {};
  TC.views.data = { render };
  TC.views.usage = { render(app) {
    return h('div', { class: 'stack' },
      h('div', { class: 'page-head' }, h('div', { class: 'page-head-text' }, h('h1', { tabindex: '-1' }, '用量'), h('p', { class: 'page-sub' }, '按范围/分组查看 token 与成本；缺失显示 — / N/A + 原因。'))),
      usagePanel(app));
  } };
})();
