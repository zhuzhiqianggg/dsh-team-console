/* 团队控制台 · phase-1 原型 —— 持久化适配层
 *
 * 原型阶段：localStorage（key: team-console:data:v1）+ JSON 导入/导出。
 * 第二阶段：替换为 Host 的 ctx.storageDomain.open(...)（profile 级，落在
 * $DSH_HOME/data/team-console，可用 dataDir 覆盖），本文件的其他模块无需改动。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;

  function probe() {
    try {
      const testKey = 'team-console:probe';
      window.localStorage.setItem(testKey, '1');
      window.localStorage.removeItem(testKey);
      return { available: true, reason: '' };
    } catch (err) {
      return { available: false, reason: err && err.message ? err.message : String(err) };
    }
  }

  function load() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(M.STORAGE_KEY);
    } catch (err) {
      return { ok: false, empty: true, error: '无法读取 localStorage：' + (err.message || err), cause: 'unavailable' };
    }
    if (!raw) return { ok: true, empty: true, data: null, raw: null };
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      return { ok: false, empty: false, error: '本地数据不是合法 JSON：' + (err.message || err), raw: raw, cause: 'corrupt' };
    }
    return { ok: true, empty: false, data: parsed, raw: raw };
  }

  function save(dataset) {
    try {
      window.localStorage.setItem(M.STORAGE_KEY, JSON.stringify(dataset));
      return { ok: true, error: '' };
    } catch (err) {
      const quota = err && (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014);
      return {
        ok: false,
        error: quota ? 'localStorage 容量不足，请导出备份后清理数据' : '写入 localStorage 失败：' + (err.message || err)
      };
    }
  }

  function clear() {
    try {
      window.localStorage.removeItem(M.STORAGE_KEY);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  }

  function backupCorrupt(raw) {
    try {
      const key = M.STORAGE_KEY + ':corrupt:' + Date.now();
      window.localStorage.setItem(key, raw);
      return key;
    } catch (err) {
      return null;
    }
  }

  function estimateBytes(dataset) {
    try {
      return new Blob([JSON.stringify(dataset)]).size;
    } catch (err) {
      return JSON.stringify(dataset).length;
    }
  }

  function download(filename, text, mime) {
    const blob = new Blob([text], { type: mime || 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) { reject(new Error('未选择文件')); return; }
      if (file.size > 4 * 1024 * 1024) { reject(new Error('文件超过 4 MiB，原型拒绝导入')); return; }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取文件失败'));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsText(file, 'utf-8');
    });
  }

  function getTheme() {
    try { return window.localStorage.getItem(M.THEME_KEY) || ''; } catch (err) { return ''; }
  }
  function setTheme(theme) {
    try { window.localStorage.setItem(M.THEME_KEY, theme); } catch (err) { /* 主题不持久化也可用 */ }
  }
  function getInstanceId() {
    try {
      let id = window.localStorage.getItem(M.INSTANCE_KEY);
      if (!id) {
        id = 'i_' + Math.random().toString(36).slice(2, 10);
        window.localStorage.setItem(M.INSTANCE_KEY, id);
      }
      return id;
    } catch (err) {
      return 'i_memory_' + Math.random().toString(36).slice(2, 10);
    }
  }

  function onExternalChange(handler) {
    function listener(event) {
      if (event.key === M.STORAGE_KEY && event.newValue != null) {
        handler(event.newValue, event.oldValue);
      }
    }
    window.addEventListener('storage', listener);
    return () => window.removeEventListener('storage', listener);
  }

  TC.storage = {
    probe: probe,
    load: load,
    save: save,
    clear: clear,
    backupCorrupt: backupCorrupt,
    estimateBytes: estimateBytes,
    download: download,
    readFile: readFile,
    getTheme: getTheme,
    setTheme: setTheme,
    getInstanceId: getInstanceId,
    onExternalChange: onExternalChange
  };
})();
