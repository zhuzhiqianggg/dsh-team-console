/* Client half assembly: locale + sidebar/main slot registration. */
'use strict'

const PKG = '@local/dsh-team-console'
const PANEL_ID = 'team-console'
const NS = 'teamConsole'

const ZH = {
  nav: '团队控制台', title: '团队控制台', subtitle: 'Host teamConsole · 写操作按权限执行',
}
const EN = {
  nav: 'Team console', title: 'Team console', subtitle: 'Host teamConsole · writes follow permissions',
}

function Icon(props) {
  const size = typeof props?.size === 'number' && props.size > 0 ? props.size : 18
  const stroke = 'currentColor'
  return React.createElement('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true',
    style: { display: 'block' },
  },
  React.createElement('rect', { x: 2.6, y: 3.4, width: 18.8, height: 17.2, rx: 4.2, stroke, strokeWidth: 1.6 }),
  React.createElement('path', { d: 'M7.2 9h9.6M7.2 12.4h9.6M7.2 15.8h5.6', stroke, strokeWidth: 1.6, strokeLinecap: 'round' }))
}

function createPlugin(Panel) {
  const useIframe = () => typeof globalThis === 'undefined' || globalThis.__TC_USE_IFRAME__ !== false
  function FramePanel() {
    const [theme, setTheme] = React.useState(() => {
      const attr = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : null
      return attr === 'light' ? 'light' : 'dark'
    })
    const [error, setError] = React.useState('')
    const [frame, setFrame] = React.useState(null)
    const [loaded, setLoaded] = React.useState(false)
    const [activeSrc, setActiveSrc] = React.useState('')
    const WHITELIST = new Set([
      'console.snapshot', 'health', 'teams.list', 'teams.get', 'teams.create', 'teams.update', 'teams.archive', 'teams.remove', 'teams.templates',
      'members.upsert', 'members.remove', 'members.get', 'roles.list', 'roles.get', 'roles.create', 'roles.update', 'roles.delete', 'roles.duplicate', 'roles.bind',
      'data.export', 'data.import', 'data.clearSample', 'data.stats', 'inbox.list', 'inbox.ack', 'inbox.markAll',
      'approvals.list', 'approvals.answer', 'approvals.reject', 'usage.summary', 'budget.get', 'budget.set', 'tasks.gate',
      'members.setRole', 'templates.list', 'templates.save', 'templates.apply', 'templates.delete', 'data.exportCsv', 'context.summary',
      'runs.setGoal', 'runs.getGoal', 'memory.list', 'memory.delete', 'memory.export', 'memory.audit',
      'health.lights', 'scheduler.status',
      'members.chat', 'members.chatHistory', 'members.session', 'tree.list',
      'roles.catalog', 'roles.catalogItem', 'roles.install',
      'roles.skills.catalog', 'roles.skills.import', 'roles.skills.delete',
      'projects.create', 'projects.list', 'projects.get', 'projects.setTeam', 'sessions.list',
      'projects.workflow.get', 'projects.workflow.set', 'runs.proof', 'runs.resolveBlock', 'runs.gc',
      'projects.brief.get', 'projects.brief.set', 'projects.brief.append', 'projects.brief.summary', 'runs.reconcileTasks',
      'console.attention',
      'usage.timeseries',
      'data.pricing.get', 'data.pricing.set',
      'agents.live', 'agents.summary',
'projects.list', 'runs.list', 'runs.listAll', 'runs.get', 'runs.launch', 'runs.approve',
      'runs.pause', 'runs.resume', 'runs.stop', 'runs.sendMessage', 'runs.messages', 'runs.memberMessages', 'runs.events', 'builder.apply',
      // t159：兼容方法（UI 已在调用、Host 补齐）
      'teams.duplicate', 'teams.unarchive', 'members.list', 'members.rename', 'members.setEnabled',
      'members.summary', 'members.rebuildSession', 'audit.recent', 'console.teamCount',
      'runs.snapshot', 'runs.timeline', 'runs.retryMessage', 'runs.abort',
      'teams.appendAudit',
      'runs.delete',
    ])
    React.useEffect(() => {
      if (typeof window === 'undefined' || !window.matchMedia) return undefined
      const query = window.matchMedia('(prefers-color-scheme: light)')
      const update = () => setTheme(query.matches ? 'light' : 'dark')
      update()
      query.addEventListener?.('change', update)
      return () => query.removeEventListener?.('change', update)
    }, [])
    // 语言：父页 ?lang=en 透传给 iframe（否则只有 after 点击「中 / EN」写 localStorage 才生效）
    const parentLang = (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('lang')) || ''
    const src = '/api/team-console/ui/index.html?v=' + encodeURIComponent((typeof VERSION !== 'undefined' ? VERSION : '0.9.1') + '-t304')
      + '&theme=' + theme + (parentLang === '' ? '' : '&lang=' + encodeURIComponent(parentLang))
    React.useEffect(() => {
      if (!frame || typeof window === 'undefined') return undefined
      let pongTimer = null
      const onMessage = async (event) => {
        if (event.origin !== window.location.origin || event.source !== frame.contentWindow) return
        const data = event.data || {}
        if (data.type === 'tc:pong') { if (pongTimer) clearTimeout(pongTimer); setError(''); return }
        if (data.type === 'tc:ping') { if (pongTimer) { clearTimeout(pongTimer); pongTimer = null } frame.contentWindow?.postMessage({ type: 'tc:pong' }, window.location.origin); return }
        // Any authenticated iframe traffic proves the bridge is alive; the iframe pings us,
        // so our timer must also clear on tc:req/tc:ping (not only on a parent-initiated pong).
        if (pongTimer) { clearTimeout(pongTimer); pongTimer = null }
        if (data.type !== 'tc:req') return
        const started = Date.now()
        let replied = false
        const reply = (payload) => {
          if (replied) return
          replied = true
          console.debug('[tc-bridge]', 'father', data.id, data.method, payload.ok ? 'ok' : (payload.error?.code || 'error'), Date.now() - started + 'ms')
          try {
            frame.contentWindow?.postMessage(Object.assign({ type: 'tc:res', id: data.id }, payload), window.location.origin)
          } catch (err) {
            console.debug('[tc-bridge]', 'father', data.id, data.method, 'postMessage-error', err?.message ?? String(err))
          }
        }
        const timer = setTimeout(() => reply({ ok: false, error: { code: 'tc/timeout', message: '父页请求超时（10s）：' + data.method } }), 10000)
        if (!WHITELIST.has(data.method)) { reply({ ok: false, error: { code: 'tc/forbidden', message: '方法不在父页白名单：' + data.method } }); return }
        try {
          const response = await fetch('/api/team-console/api', {
            method: 'POST', credentials: 'same-origin', cache: 'no-store',
            headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: data.method, args: data.params || {} }),
            signal: AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined,
          })
          const body = await response.json()
          if (!body.ok) reply({ ok: false, error: body.error || { code: 'tc/error', message: 'Host error' } })
          else reply({ ok: true, result: body.result })
        } catch (err) {
          reply({ ok: false, error: { code: 'tc/network', message: err?.message ?? String(err) } })
        } finally {
          clearTimeout(timer)
        }
      }
      window.addEventListener('message', onMessage)
      // Register the listener before assigning src; the first iframe packet can race the load event.
      setActiveSrc(src)
      pongTimer = setTimeout(() => setError('tc/timeout：iframe 未完成 tc:ping/tc:pong 握手'), 6000)
      return () => { window.removeEventListener('message', onMessage); if (pongTimer) clearTimeout(pongTimer) }
    }, [frame, src])
    React.useEffect(() => {
      let cancelled = false
      fetch(src, { credentials: 'same-origin', cache: 'no-store' })
        .then((response) => { if (!response.ok) throw new Error('HTTP ' + response.status) })
        .catch((err) => { if (!cancelled) setError(err?.message ?? String(err)) })
      return () => { cancelled = true }
    }, [src])
    // iframe 未获焦时 keydown 只到父页：转发给 iframe（如 g t / g a / ? 快捷键）
    React.useEffect(() => {
      if (!frame) return undefined
      const onKey = (event) => {
        const target = event.target
        if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return
        try {
          frame.contentWindow?.postMessage({
            type: 'tc:key', key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey,
          }, window.location.origin)
        } catch { /* iframe 未就绪时忽略 */ }
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [frame])
    if (error) {
      return React.createElement('div', { className: 'tc-frame-wrap' },
        React.createElement('style', null, require('./panel.css.js')),
        React.createElement('div', { className: 'tc-frame-error' },
          React.createElement('h2', null, '团队控制台 UI 未加载'),
          React.createElement('p', null, '静态路由 /api/team-console/ui/index.html 不可用：' + error),
          React.createElement('p', null, '请确认插件 public 已同步并重载（自检：GET /api/team-console/ui/index.html）。')))
    }
    return React.createElement('div', { className: 'tc-frame-wrap' },
      React.createElement('style', null, require('./panel.css.js')),
      React.createElement('iframe', {
        className: 'tc-frame', title: '团队控制台', src: activeSrc,
        onLoad: () => setLoaded(true),
        ref: setFrame,
        style: { width: '100%', height: '100%', border: '0', display: 'block' },
      }))
  }
  function RootPanel(props) {
    return useIframe() ? React.createElement(FramePanel, props) : React.createElement(Panel, props)
  }
  return {
    inject: ['slots', 'locale'],
    apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), PKG + ': locale')
      const t = (key) => ctx.locale.bind(NS)(key)
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id: PANEL_ID, order: 30,
        label: () => ctx.locale.bind(NS)('nav'),
      }, Icon))
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main', key: PANEL_ID,
      }, () => React.createElement(RootPanel, { t })))
    },
  }
}

module.exports = createPlugin
