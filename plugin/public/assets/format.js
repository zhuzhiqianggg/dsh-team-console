/* TC.format — single source for time formatting. */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const pad = n => String(n).padStart(2, '0');
  function toDate(value) {
    if (!value) return null;
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function fmtTime(value) {
    const d = toDate(value);
    if (!d) return '—';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function fmtDate(value) {
    const d = toDate(value);
    if (!d) return '—';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function fmtClock(value) {
    const d = toDate(value);
    if (!d) return '—';
    return d.toLocaleTimeString('zh-CN', { hour12: false });
  }
  function timeValue(value) {
    const d = toDate(value);
    return d ? d.getTime() : 0;
  }
  TC.format = { fmtClock, fmtTime, fmtDate, timeValue };
})();
