/* 团队控制台 · phase-1 原型 —— UI 基础件
 * 原生 DOM 小工具（无依赖）：元素构造、图标、对话框（焦点陷阱 / Esc）、Toast、
 * 页签（方向键）、表单字段、空态 / 骨架、时间格式化。全部中文、可键盘操作。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});

  const ICON_PATHS = {
    plus: ['M8 3v10M3 8h10'],
    minus: ['M3 8h10'],
    chevron: ['M6 4l4 4-4 4'],
    play: ['M5 3.5l7 4.5-7 4.5z'],
    pause: ['M6 4v8M10 4v8'],
    stop: ['M4.5 4.5h7v7h-7z'],
    trash: ['M3 4.5h10M6 4.5V3h4v1.5M5 4.5l.5 8h5l.5-8'],
    copy: ['M5.5 5.5h7v7h-7z', 'M10.5 5.5V3.5h-7v7h2'],
    edit: ['M3 13l.7-3.2 6.6-6.6 2.5 2.5-6.6 6.6z', 'M9.5 4.2l2.5 2.5'],
    search: ['M7 12a5 5 0 1 1 0-10 5 5 0 0 1 0 10z', 'M10.6 10.6L14 14'],
    dots: ['M3.5 8h.01M8 8h.01M12.5 8h.01'],
    external: ['M9 3h4v4', 'M13 3L7 9', 'M11 9.5V13H3V5h3.5'],
    check: ['M3 8.5l3 3 7-7'],
    x: ['M4 4l8 8M12 4l-8 8'],
    warning: ['M8 2.5l6 11H2z', 'M8 6.5v3', 'M8 11.5h.01'],
    info: ['M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2z', 'M8 7v3.5', 'M8 5h.01'],
    refresh: ['M13 8a5 5 0 1 1-1.5-3.5', 'M13 2.5V5h-2.5'],
    download: ['M8 3v7', 'M5 8l3 3 3-3', 'M3 13h10'],
    upload: ['M8 10V3', 'M5 6l3-3 3 3', 'M3 13h10'],
    users: ['M6 8a2.2 2.2 0 1 0 0-4.4A2.2 2.2 0 0 0 6 8z', 'M2.5 13c0-2 1.6-3.2 3.5-3.2s3.5 1.2 3.5 3.2', 'M11 4.2a2 2 0 0 1 0 3.9', 'M11.5 9.9c1.2.3 2 1.4 2 3.1'],
    shield: ['M8 2l5 2v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4z'],
    wrench: ['M10.2 2.5l1.6 1.6-1.7 1.7', 'M2.8 13.2l5.4-5.4', 'M9.6 6.6l1.7-1.7', 'M4.4 10.4l1.6 1.6'],
    sparkle: ['M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4z'],
    terminal: ['M2.5 3.5h11v9h-11z', 'M4.5 6l2 2-2 2', 'M8.5 10h3'],
    moon: ['M13.2 9.5A5.7 5.7 0 0 1 6.5 2.8 5.7 5.7 0 1 0 13.2 9.5z'],
    sun: ['M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M8 1.5v1.2M8 13.3v1.2M1.5 8h1.2M13.3 8h1.2M3.4 3.4l.9.9M11.7 11.7l.9.9M12.6 3.4l-.9.9M4.3 11.7l-.9.9'],
    arrowLeft: ['M12.5 8h-9', 'M6.5 4.5L3 8l3.5 3.5'],
    chevronDown: ['M4 6l4 4 4-4'],
    clock: ['M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2z', 'M8 5v3.2l2.2 1.3'],
    link: ['M6.5 9.5l3-3', 'M6 5.5l1-1a2.8 2.8 0 0 1 4 4l-1 1', 'M10 10.5l-1 1a2.8 2.8 0 0 1-4-4l1-1']
  };

  function h(tag, props) {
    const node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(key => {
        const value = props[key];
        if (value == null || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'dataset') Object.assign(node.dataset, value);
        else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
        else if (key === 'text') node.textContent = value;
        else if (key === 'for') node.htmlFor = value;
        else if (key === 'htmlFor') node.htmlFor = value;
        else if (key === 'value') node.value = value;
        else if (key === 'checked') node.checked = !!value;
        else if (key === 'selected') node.selected = !!value;
        else if (key === 'disabled') node.disabled = !!value;
        else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
        else if (key === 'aria' && typeof value === 'object') Object.keys(value).forEach(k => node.setAttribute('aria-' + k, value[k]));
        else if (typeof value === 'boolean') { if (value) node.setAttribute(key, ''); }
        else node.setAttribute(key === 'className' ? 'class' : key, value);
      });
    }
    for (let i = 2; i < arguments.length; i += 1) append(node, arguments[i]);
    return node;
  }

  function append(node, child) {
    if (child == null || child === false) return;
    if (Array.isArray(child)) { child.forEach(c => append(node, c)); return; }
    if (child instanceof Node) node.appendChild(child);
    else node.appendChild(document.createTextNode(String(child)));
  }

  function frag() {
    const node = document.createDocumentFragment();
    for (let i = 0; i < arguments.length; i += 1) append(node, arguments[i]);
    return node;
  }

  function icon(name, size) {
    const paths = ICON_PATHS[name] || ICON_PATHS.info;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', String(size || 15));
    svg.setAttribute('height', String(size || 15));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    paths.forEach(d => {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }

  function badge(text, tone, opts) {
    const cls = 'badge' + (tone ? ' badge-' + tone : '') + (opts && opts.dot ? ' badge-dot' : '');
    return h('span', { class: cls, title: opts && opts.title ? opts.title : null }, text);
  }

  function avatar(name, opts) {
    const label = String(name || '?').trim();
    const char = (opts && opts.emoji) ? opts.emoji : (/^[a-zA-Z]/.test(label) ? label.slice(0, 2).toUpperCase() : label.slice(0, 1));
    const seed = (opts && opts.seed) || label;
    const style = { background: 'color-mix(in srgb, ' + roleColorHex(seed) + ' 20%, transparent)' };
    if (opts && opts.size) { style.width = opts.size + 'px'; style.height = opts.size + 'px'; style.fontSize = Math.max(10, Math.round(opts.size * 0.4)) + 'px'; }
    return h('span', {
      class: 'avatar' + (opts && opts.muted ? ' avatar-muted' : '') + (opts && opts.large ? ' avatar-lg' : ''),
      'aria-hidden': 'true', style: style
    }, char);
  }

  const AGENT_STATE = {
    running: ['运行中', 'ok'], 'awaiting-approval': ['待审批', 'warn'], 'awaiting-answer': ['待回答', 'warn'],
    queued: ['排队中', 'muted'], idle: ['空闲', 'muted'], ended: ['已结束', 'muted'], failed: ['失败', 'danger']
  };
  function agentStatus(status, opts) {
    const meta = AGENT_STATE[status] || [status || '未知', 'muted'];
    const at = opts && opts.at ? new Date(opts.at) : null;
    const atText = at && !Number.isNaN(at.getTime()) ? at.toLocaleString() : null;
    const title = [meta[0], atText, opts && opts.source === 'inferred' ? '推断（非 catalog 活跃度）' : null].filter(Boolean).join(' · ');
    return h('span', { class: 'agent-status status-' + (status || 'unknown'), title: title },
      h('i', { class: 'status-dot ' + (status === 'running' ? 'ok pulse' : status === 'failed' ? 'danger' : status && status.startsWith('awaiting') ? 'warn' : '') }),
      h('span', null, meta[0]));
  }

  const COLOR_PALETTE = ['#3f5fd6', '#17734f', '#8a5a00', '#b3261e', '#6b3fa0', '#1f5f9e', '#a04a1f', '#2f6d5a'];
  function roleColorHex(name) {
    let sum = 0;
    const s = String(name || '');
    for (let i = 0; i < s.length; i += 1) sum = (sum * 31 + s.charCodeAt(i)) >>> 0;
    return COLOR_PALETTE[sum % COLOR_PALETTE.length];
  }

  function btn(label, opts) {
    const o = opts || {};
    const props = {
      type: o.type || 'button',
      class: 'btn' + (o.kind ? ' btn-' + o.kind : '') + (o.size === 'sm' ? ' btn-sm' : '') + (o.className ? ' ' + o.className : ''),
      onClick: o.onClick,
      disabled: !!o.disabled,
      title: o.title || null,
      'aria-label': o.ariaLabel || null
    };
    if (o.id) props.id = o.id;
    if (o.action) props['data-action'] = o.action;
    const node = h('button', props);
    if (o.icon) node.appendChild(icon(o.icon, o.iconSize || 15));
    if (label) node.appendChild(h('span', null, label));
    return node;
  }

  function iconBtn(label, iconName, onClick, opts) {
    return btn('', Object.assign({ icon: iconName, kind: 'ghost', size: 'sm', onClick: onClick, ariaLabel: label, title: label }, opts || {}));
  }

  function link(label, href, opts) {
    return h('a', Object.assign({ href: href }, opts || {}), label);
  }

  function field(opts) {
    const id = opts.id || ('f_' + Math.random().toString(36).slice(2, 9));
    const wrap = h('div', { class: 'field' + (opts.className ? ' ' + opts.className : '') });
    if (opts.label) {
      wrap.appendChild(h('label', { for: id }, opts.label, opts.required ? h('span', { class: 'req', 'aria-hidden': 'true' }, '*') : null));
    }
    const control = opts.control;
    if (control && !control.id) control.id = id;
    if (control) {
      if (opts.error) control.classList.add(control.tagName === 'SELECT' ? 'select-error' : (control.tagName === 'TEXTAREA' ? 'textarea-error' : 'input-error'));
      if (opts.error) control.setAttribute('aria-invalid', 'true');
      wrap.appendChild(control);
    }
    if (opts.hint) wrap.appendChild(h('span', { class: 'field-hint', id: id + '-hint' }, opts.hint));
    if (opts.error) wrap.appendChild(h('span', { class: 'field-error', role: 'alert' }, opts.error));
    return wrap;
  }

  function input(props) {
    return h('input', Object.assign({ class: 'input', type: 'text' }, props || {}));
  }
  function textarea(props) {
    return h('textarea', Object.assign({ class: 'textarea' }, props || {}));
  }
  function select(props, options) {
    const node = h('select', Object.assign({ class: 'select' }, props || {}));
    (options || []).forEach(opt => {
      if (opt.group) {
        const group = h('optgroup', { label: opt.group });
        (opt.items || []).forEach(item => group.appendChild(h('option', { value: item.value, disabled: item.disabled }, item.label)));
        node.appendChild(group);
      } else {
        node.appendChild(h('option', { value: opt.value, disabled: opt.disabled, selected: opt.selected }, opt.label));
      }
    });
    if (props && props.value != null) node.value = props.value;
    return node;
  }

  function fmtTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const pad = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function fmtClock(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('zh-CN', { hour12: false });
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const pad = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function relTime(iso) {
    if (!iso) return '—';
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return '—';
    const diff = Date.now() - t;
    if (diff < 0) return fmtTime(iso);
    const min = Math.floor(diff / 60000);
    if (min < 1) return '刚刚';
    if (min < 60) return min + ' 分钟前';
    const hours = Math.floor(min / 60);
    if (hours < 24) return hours + ' 小时前';
    const days = Math.floor(hours / 24);
    if (days < 30) return days + ' 天前';
    return fmtDate(iso);
  }

  // -------------------------------------------------------------- toast
  function toast(message, opts) {
    const o = opts || {};
    const region = document.getElementById('toast-region');
    if (!region) return;
    const node = h('div', { class: 'toast toast-' + (o.tone || 'info'), role: o.tone === 'error' ? 'alert' : 'status' },
      h('span', { class: 'toast-msg' }, message),
      h('button', { class: 'toast-close', type: 'button', 'aria-label': '关闭通知', onClick: () => node.remove() }, '×')
    );
    region.appendChild(node);
    while (region.children.length > 4) region.removeChild(region.firstChild);
    setTimeout(() => { if (node.parentNode) node.remove(); }, o.timeout || (o.tone === 'error' ? 8000 : 4500));
  }

  function hostErrorToast(err) {
    const details = err && err.details ? err.details : {};
    if (details.errors && Array.isArray(details.errors)) {
      const first = details.errors[0];
      toast(err.message + (first && first.message ? '：' + first.message : ''), { tone: 'error' });
    } else {
      toast((err && err.message) || String(err), { tone: 'error' });
    }
  }

  // -------------------------------------------------------------- dialog
  let dialogSeq = 0;
  const dialogStack = [];
  function dialog(opts) {
    const o = opts || {};
    const root = document.getElementById('dialog-root');
    const titleId = 'dlg-title-' + (++dialogSeq);
    const descId = 'dlg-desc-' + dialogSeq;
    const previouslyFocused = document.activeElement;
    let busy = false;
    let closed = false;

    const closeBtn = h('button', { class: 'dialog-close', type: 'button', 'aria-label': '关闭对话框', onClick: () => close() }, '×');
    const titleEl = h('h2', { id: titleId }, o.title || '');
    const head = h('div', { class: 'dialog-head' },
      h('div', { class: 'grow' },
        titleEl,
        o.subtitle ? h('p', { class: 'sub', id: descId }, o.subtitle) : null
      ),
      o.closable === false ? null : closeBtn
    );

    const body = h('div', { class: 'dialog-body' });
    if (typeof o.content === 'function') append(body, o.content());
    else if (o.content) append(body, o.content);

    const foot = h('div', { class: 'dialog-foot' });
    const dialogEl = h('div', {
      class: 'dialog' + (o.size === 'wide' ? ' dialog-wide' : (o.size === 'narrow' ? ' dialog-narrow' : '')),
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      'aria-describedby': o.subtitle ? descId : null
    }, head, body, foot);
    const backdrop = h('div', { class: 'dialog-backdrop' }, dialogEl);
    root.appendChild(backdrop);

    function focusable() {
      return Array.from(dialogEl.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'))
        .filter(el => el.offsetParent !== null || el === document.activeElement);
    }
    function onKeydown(event) {
      if (event.key === 'Escape' && !busy && o.closable !== false) {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const list = focusable();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    function onBackdropClick(event) {
      if (event.target === backdrop && !busy && o.closable !== false) close();
    }
    backdrop.addEventListener('keydown', onKeydown);
    backdrop.addEventListener('mousedown', onBackdropClick);
    function onDocumentKeydown(event) {
      if (event.key !== 'Escape') return;
      if (dialogStack[dialogStack.length - 1] !== controller) return;
      if (busy || o.closable === false) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }
    document.addEventListener('keydown', onDocumentKeydown);

    function close(result) {
      if (closed) return;
      closed = true;
      backdrop.removeEventListener('keydown', onKeydown);
      backdrop.removeEventListener('mousedown', onBackdropClick);
      document.removeEventListener('keydown', onDocumentKeydown);
      const index = dialogStack.indexOf(controller);
      if (index >= 0) dialogStack.splice(index, 1);
      backdrop.remove();
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') previouslyFocused.focus();
      if (typeof o.onClose === 'function') o.onClose(result);
    }

    (o.actions || []).forEach(action => {
      if (action === 'spacer') { foot.appendChild(h('span', { class: 'grow' })); return; }
      const button = btn(action.label, {
        kind: action.kind,
        action: action.action,
        disabled: action.disabled,
        onClick: async () => {
          if (typeof action.onClick === 'function') {
            const result = await action.onClick(controller);
            if (result !== false && action.closeOnClick !== false) controller.close(result);
          } else {
            controller.close();
          }
        }
      });
      if (action.id) button.id = action.id;
      foot.appendChild(button);
    });

    const controller = {
      root: backdrop,
      dialog: dialogEl,
      body: body,
      foot: foot,
      close: close,
      setError(message) {
        let err = body.querySelector('.dialog-error[data-role="dialog-error"]');
        if (!message) { if (err) err.remove(); return; }
        if (!err) {
          err = h('div', { class: 'dialog-error', 'data-role': 'dialog-error', role: 'alert' });
          body.appendChild(err);
        }
        err.textContent = message;
      },
      setBusy(value) {
        busy = !!value;
        dialogEl.setAttribute('aria-busy', busy ? 'true' : 'false');
        foot.querySelectorAll('button').forEach(b => { b.disabled = busy; });
        closeBtn.disabled = busy;
      }
    };
    dialogStack.push(controller);

    setTimeout(() => {
      const preferred = o.initialFocus ? dialogEl.querySelector(o.initialFocus) : null;
      const list = focusable();
      (preferred || list[0] || dialogEl).focus();
    }, 0);
    return controller;
  }

  function confirmDialog(opts) {
    const o = opts || {};
    return new Promise(resolve => {
      let settled = false;
      let checkbox = null;
      let textInput = null;
      const content = h('div', { class: 'stack' },
        h('p', null, o.message || '确认执行此操作？'),
        o.details ? h('div', null, o.details) : null,
        o.impact && o.impact.length ? h('ul', { class: 'impact-list' }, o.impact.map(item => h('li', null, item))) : null,
        o.checkboxLabel ? (checkbox = h('label', { class: 'check-row' }, h('input', { type: 'checkbox' }), h('span', null, o.checkboxLabel)), checkbox) : null,
        o.requireText ? (textInput = input({ placeholder: '输入「' + o.requireText + '」以确认', 'aria-label': '输入确认文本' }), h('div', { class: 'field' }, h('label', null, '请输入「' + o.requireText + '」以确认'), textInput)) : null
      );
      const dlg = dialog({
        title: o.title || '确认操作',
        subtitle: o.subtitle,
        size: 'narrow',
        content: content,
        onClose: () => { if (!settled) { settled = true; resolve(false); } },
        actions: [
          { label: '取消' },
          {
            label: o.confirmLabel || '确认',
            kind: o.danger ? 'danger' : 'primary',
            action: o.action,
            onClick(c) {
              if (o.requireText) {
                if (textInput.value.trim() !== o.requireText) {
                  c.setError('确认文本不匹配，请输入「' + o.requireText + '」。');
                  return false;
                }
              }
              if (o.checkboxLabel && checkbox && !checkbox.querySelector('input').checked) {
                c.setError('请先勾选确认项。');
                return false;
              }
              settled = true;
              resolve(true);
              return true;
            }
          }
        ]
      });
      setTimeout(() => {
        if (textInput) textInput.focus();
        else if (checkbox) checkbox.querySelector('input').focus();
        else { const primary = dlg.foot.querySelector('.btn-primary, .btn-danger'); if (primary) primary.focus(); }
      }, 30);
    });
  }

  function promptText(opts) {
    const o = opts || {};
    return new Promise(resolve => {
      let settled = false;
      const control = input({ value: o.value || '', placeholder: o.placeholder || '', autocomplete: 'off', spellcheck: 'false' });
      const content = h('div', { class: 'stack' },
        o.description ? h('p', { class: 'muted small' }, o.description) : null,
        field({ label: o.label || '名称', control: control, hint: o.hint })
      );
      const dlg = dialog({
        title: o.title || '输入',
        size: 'narrow',
        content: content,
        onClose: () => { if (!settled) { settled = true; resolve(null); } },
        actions: [
          { label: '取消' },
          {
            label: o.confirmLabel || '保存',
            kind: 'primary',
            action: o.action,
            onClick(c) {
              const value = control.value.trim();
              const error = o.validate ? o.validate(value) : (!value ? '不能为空' : '');
              if (error) { c.setError(error); control.focus(); return false; }
              settled = true;
              resolve(value);
              return true;
            }
          }
        ]
      });
      control.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          const primary = dlg.foot.querySelector('.btn-primary');
          if (primary) primary.click();
        }
      });
      setTimeout(() => { control.focus(); control.select(); }, 30);
    });
  }

  // -------------------------------------------------------------- tabs
  function tabs(opts) {
    const o = opts || {};
    const bar = h('div', { class: 'tabbar', role: 'tablist', 'aria-label': o.label || '页签' });
    const ids = (o.items || []).map(item => item.id);
    (o.items || []).forEach((item, index) => {
      const active = item.id === o.active;
      const tab = h('button', {
        role: 'tab',
        type: 'button',
        id: 'tab-' + item.id,
        'aria-controls': 'panel-' + item.id,
        'aria-selected': active ? 'true' : 'false',
        tabindex: active ? '0' : '-1',
        onClick: () => { if (!active) o.onChange(item.id); }
      }, item.label, item.count != null ? h('span', { class: 'count' }, '(' + item.count + ')') : null);
      tab.addEventListener('keydown', event => {
        let next = -1;
        if (event.key === 'ArrowRight') next = (index + 1) % ids.length;
        else if (event.key === 'ArrowLeft') next = (index - 1 + ids.length) % ids.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = ids.length - 1;
        if (next < 0) return;
        event.preventDefault();
        const targetId = ids[next];
        const target = bar.querySelector('#tab-' + targetId);
        if (target) target.focus();
        o.onChange(targetId);
      });
      bar.appendChild(tab);
    });
    return bar;
  }

  function emptyState(opts) {
    const o = opts || {};
    const box = h('div', { class: 'empty' },
      h('div', { class: 'empty-icon', 'aria-hidden': 'true' }, icon(o.icon || 'users', 22)),
      h('h3', null, o.title || '暂无数据'),
      o.desc ? h('p', null, o.desc) : null,
      h('div', { class: 'row' })
    );
    const row = box.querySelector('.row');
    (o.actions || []).forEach(action => row.appendChild(action));
    return box;
  }

  function skeletonCards(count) {
    const wrap = h('div', { class: 'sk-row', 'aria-hidden': 'true' });
    for (let i = 0; i < count; i += 1) wrap.appendChild(h('div', { class: 'sk sk-card' }));
    return wrap;
  }

  function progress(percent, label, opts) {
    const wrap = h('div', { class: opts && opts.className ? opts.className : '' });
    if (label || (opts && opts.showPercent)) {
      wrap.appendChild(h('div', { class: 'progress-label' },
        h('span', null, label || ''),
        opts && opts.showPercent ? h('span', null, Math.round(percent) + '%') : null
      ));
    }
    const bar = h('div', {
      class: 'progress' + (opts && opts.large ? ' progress-lg' : ''),
      role: 'progressbar',
      'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(percent)),
      'aria-label': (opts && opts.ariaLabel) || label || '进度'
    }, h('span', { style: { width: Math.max(0, Math.min(100, percent)) + '%' } }));
    wrap.appendChild(bar);
    return wrap;
  }

  async function withBusy(button, fn) {
    if (!button || button.disabled) return;
    const original = button.innerHTML;
    button.classList.add('btn-busy');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      return await fn();
    } finally {
      button.classList.remove('btn-busy');
      button.disabled = false;
      button.removeAttribute('aria-busy');
      if (button.isConnected) button.innerHTML = original;
    }
  }

  function download(filename, text, mime) {
    TC.storage.download(filename, text, mime);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    const area = h('textarea', { style: { position: 'fixed', top: '-1000px' } });
    area.value = text;
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch (err) { /* ignore */ }
    area.remove();
    return Promise.resolve();
  }

  function detailsMenu(summaryLabel, items) {
    const menu = h('details', { class: 'menu' },
      h('summary', { 'aria-label': summaryLabel }, icon('dots', 16), h('span', { class: 'sr-only' }, summaryLabel))
    );
    const list = h('div', { class: 'menu-list' });
    items.forEach(item => {
      if (item === 'sep') { list.appendChild(h('div', { class: 'menu-sep' })); return; }
      list.appendChild(h('button', {
        type: 'button',
        class: item.danger ? 'danger' : '',
        'data-action': item.action || null,
        onClick: () => { menu.open = false; item.onClick(); }
      }, item.icon ? icon(item.icon, 14) : null, h('span', null, item.label)));
    });
    menu.appendChild(list);
    menu.addEventListener('keydown', event => { if (event.key === 'Escape') { menu.open = false; menu.querySelector('summary').focus(); } });
    return menu;
  }

  function alertBox(tone, title, message, actions) {
    return h('div', { class: 'callout callout-' + (tone || 'accent') },
      h('strong', null, title),
      message ? h('p', null, message) : null,
      actions ? h('div', { class: 'row', style: { marginTop: '8px' } }, actions) : null
    );
  }

  TC.ui = {
    h, frag, append, icon, badge, avatar, agentStatus, roleColorHex, btn, iconBtn, link,
    field, input, textarea, select, fmtTime, fmtDate, fmtClock, relTime,
    toast, hostErrorToast, dialog, confirmDialog, promptText, tabs,
    emptyState, skeletonCards, progress, withBusy, download, copyText, detailsMenu, alertBox
  };
})();
