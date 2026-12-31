window.__ModuleLoader__.load({
  id: '@juslink/jusgo-ocean-tms',
  factory(require) {
    const exports = {};
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef } = React;
    const useSyncExternalStore = React.useSyncExternalStore;
    const PANEL_ID = 'jusgo-ocean-tms';
    const CSS = /*__CSS__*/ "";
    const VERSION = '0.1.0';

    const BOOKING_STATUS = {
      DRAFT: '草稿', INQUIRY: '询价中', BOOKING: '订舱中', EXPORT_EXECUTION: '出口执行', IN_TRANSIT: '在途',
      DESTINATION_EXECUTION: '目的港执行', TRANSPORT_COMPLETED: '运输完成', FINANCIAL_RECONCILIATION: '财务对账',
      CLOSED: '已关闭', EXCEPTION: '异常',
    };
    const SUB_STATUS = { DRAFT: '草稿', PENDING_QUOTE: '待报价', QUOTE_EXPIRED: '报价已过期' };
    const PLAN_STATUS = { PENDING_CONFIRM: '待确认', CONFIRMED: '已确认', CANCELLED: '已取消', DRAFT: '草稿' };
    const NODE_STATUS = {
      COMPLETED: '已完成', IN_PROGRESS: '进行中', PENDING: '待处理', AT_RISK: '有风险',
      DELAYED: '已延误', EXCEPTION: '异常', SKIPPED: '已跳过', OVERDUE: '已超期',
    };
    const PROGRESS_STATUS = {
      NO_SHIPMENTS: '未关联运单', NORMAL: '正常', IN_PROGRESS: '进行中', AT_RISK: '有风险',
      DELAYED: '已延误', EXCEPTION: '异常', COMPLETED: '已完成',
    };
    const ALERT_LEVEL = { WARNING: '预警', INFO: '提示', ERROR: '严重' };

    async function rpc(action, params) {
      const res = await fetch('api/jusgo.ocean-tms', {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'error',
        headers: { 'content-type': 'application/json', 'x-jusgo-ocean-tms': '1' },
        body: JSON.stringify({ action, params: params || {} }),
        signal: AbortSignal.timeout(65000),
      });
      let out = null;
      try { out = await res.json(); } catch {}
      if (!res.ok || !out || !out.ok) throw new Error((out && out.error) || ('DSH 服务返回 HTTP ' + res.status));
      return out.data;
    }

    async function copyText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch {}
      return false;
    }

    async function launchSession(ctx, prompt) {
      const sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : null;
      const uiWorkspace = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : null;
      if (!sessions || typeof sessions.create !== 'function' || !uiWorkspace || typeof uiWorkspace.openSession !== 'function') {
        throw new Error('当前 DSH 会话接口不可用');
      }
      const id = await sessions.create({});
      await sessions.using(id, { source: 'workspaceOperation' }, async (reference) => {
        await reference.ready;
        const session = reference.binding && reference.binding.session;
        if (!session || typeof session.beginSubmission !== 'function' || typeof session.prompt !== 'function') {
          throw new Error('当前 DSH 会话提交接口不可用');
        }
        const submission = session.beginSubmission({ text: prompt, attachments: [], mode: 'queue' });
        uiWorkspace.openSession(id);
        const result = await session.prompt([{ type: 'text', text: prompt }], 'queue', undefined, submission.requestId);
        if (!result || !result.ok) throw new Error((result && result.error && result.error.message) || '发送消息失败');
      });
      return id;
    }

    function fmtTime(value) {
      if (value === null || value === undefined || value === '') return '—';
      if (typeof value === 'number' && Number.isFinite(value)) {
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return String(value);
        const p = (n) => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
      }
      const s = String(value);
      if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.replace('T', ' ').replace(/\.\d+$/, '').slice(0, 16);
      return s;
    }

    function textValue(value) {
      if (value === null || value === undefined || value === '') return '—';
      return String(value);
    }

    function numberValue(value) {
      if (value === null || value === undefined || value === '') return '—';
      return String(value);
    }

    function containerText(list) {
      if (!Array.isArray(list) || !list.length) return '—';
      return list.map((c) => {
        if (!c || typeof c !== 'object') return String(c);
        const qty = c.containerQty || c.quantity || '';
        const type = c.containerType || [c.containerCategoryCode || c.containerCategory || '', c.containerSizeCode || c.containerSize || ''].filter(Boolean).join(' ') || '';
        return [qty, type].filter(Boolean).join(' × ') || JSON.stringify(c).slice(0, 60);
      }).join('；');
    }

    function statusMap(map, code) {
      if (!code) return '—';
      return (map && map[code]) || String(code);
    }

    function toneOf(code) {
      const c = String(code || '').toUpperCase();
      if (['CONFIRMED', 'COMPLETED', 'NORMAL', 'VALID', 'CLOSED', 'TRANSPORT_COMPLETED', 'OK'].includes(c)) return 'ok';
      if (['EXCEPTION', 'QUOTE_EXPIRED', 'ERROR', 'FATAL'].includes(c)) return 'danger';
      if (['AT_RISK', 'DELAYED', 'PENDING_QUOTE', 'WARNING', 'PENDING_CONFIRM', 'OVERDUE', 'INVALID_NODE_STATUS'].includes(c)) return 'warn';
      if (['IN_PROGRESS', 'IN_TRANSIT', 'BOOKING', 'DRAFT', 'INQUIRY', 'PENDING', 'EXPORT_EXECUTION', 'DESTINATION_EXECUTION', 'INFO'].includes(c)) return 'info';
      return 'neutral';
    }

    function Badge({ code, map }) {
      if (!code) return h('span', { className: 'otms-muted' }, '—');
      return h('span', { className: 'otms-badge is-' + toneOf(code), title: String(code) }, statusMap(map, code));
    }

    function Spinner({ text }) {
      return h('div', { className: 'otms-loading' }, h('span', { className: 'otms-spinner', 'aria-hidden': true }), text || '正在查询…');
    }

    function Note({ kind, children }) {
      return h('div', { className: 'otms-note ' + (kind ? 'is-' + kind : ''), role: kind === 'error' ? 'alert' : 'status' }, children);
    }

    function ErrNote({ result, fallback }) {
      if (!result || result.ok) return null;
      return h(Note, { kind: 'error' }, fallback + (result.message ? '：' + result.message : '。'));
    }

    function Pager({ page, totalPages, totalElements, onPage }) {
      const total = Number(totalPages) || 0;
      return h('div', { className: 'otms-pager' },
        h('span', null, '共 ' + numberValue(totalElements) + ' 条 · 第 ' + (page + 1) + ' / ' + (total || 1) + ' 页'),
        h('div', { className: 'otms-pager-btns' },
          h('button', { type: 'button', className: 'otms-btn small', disabled: page <= 0, onClick: () => onPage(page - 1) }, '上一页'),
          h('button', { type: 'button', className: 'otms-btn small', disabled: total > 0 && page + 1 >= total, onClick: () => onPage(page + 1) }, '下一页')));
    }

    function Modal({ title, subtitle, onClose, children, footer }) {
      useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
      }, [onClose]);
      return h('div', { className: 'otms-modal-overlay', role: 'presentation', onMouseDown: (e) => { if (e.target === e.currentTarget) onClose(); } },
        h('div', { className: 'otms-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
          h('div', { className: 'otms-modal-head' },
            h('div', { style: { minWidth: 0 } },
              h('h3', null, title),
              subtitle ? h('p', null, subtitle) : null),
            h('button', { type: 'button', className: 'otms-close', onClick: onClose, 'aria-label': '关闭' }, '×')),
          h('div', { className: 'otms-modal-body' }, children, footer ? h('div', { className: 'otms-actions', style: { marginTop: '16px' } }, footer) : null)));
    }

    function DetailItem({ label, children }) {
      return h('div', { className: 'otms-detail-item' },
        h('dt', null, label),
        h('dd', null, children));
    }

    const AUTH_ROWS = [
      { ref: 'JUSLINK_4PL_UAT_TOKEN', label: '4PL 运输计划 · UAT', hint: '运输需求与计划查询、受控写入' },
      { ref: 'JUSGO_BOOKING_UAT_TOKEN', label: 'JusGo 订舱协同 · UAT', hint: '订舱查询与受控建单' },
      { ref: 'JUSGO_SCHEDULE_UAT_TOKEN', label: 'JusGo 船期 · UAT', hint: '船期搜索与方案详情' },
      { ref: 'JUSDA_ICHIAN_API_KEY', label: '天眼 · 准时达智链 UAT', hint: '海运订阅与轨迹（只读）' },
    ];

    function secretCheck(raw) {
      const value = String(raw == null ? '' : raw).trim();
      if (!value) return { ok: false, message: '不能为空。' };
      if (!/^[\x21-\x7E]+$/.test(value)) return { ok: false, message: '包含无法放入请求头的字符。' };
      if (value.length > 4096) return { ok: false, message: '长度超出上限。' };
      return { ok: true, value };
    }

    function AuthManager({ ctx }) {
      const [rows, setRows] = useState({});
      const [drafts, setDrafts] = useState({});
      const [busy, setBusy] = useState({});
      const [messages, setMessages] = useState({});
      const [serviceError, setServiceError] = useState('');
      const seqRef = useRef(0);
      const [generic, setGeneric] = useState('');
      const [genericBusy, setGenericBusy] = useState(false);
      const [genericMsg, setGenericMsg] = useState(null);
      async function describeRefs(refs) {
        const seq = ++seqRef.current;
        try {
          const remote = ctx && ctx.remote;
          if (!remote || !remote.credentials || typeof remote.credentials.describe !== 'function') {
            setServiceError('当前环境未提供凭据服务。');
            return null;
          }
          const response = await remote.credentials.describe(refs);
          if (seqRef.current !== seq) return null;
          const map = response && response.value ? response.value : (response || {});
          setRows((prev) => Object.assign({}, prev, map));
          setServiceError('');
          return map;
        } catch (err) {
          if (seqRef.current !== seq) return null;
          setServiceError((err && err.message) || String(err));
          return null;
        }
      }
      useEffect(() => {
        describeRefs(AUTH_ROWS.map((row) => row.ref));
        return () => { seqRef.current += 1; };
      }, []);
      async function saveToken(row) {
        const check = secretCheck(drafts[row.ref]);
        if (!check.ok) {
          setMessages((prev) => Object.assign({}, prev, { [row.ref]: { kind: 'error', text: check.message } }));
          return;
        }
        setBusy((prev) => Object.assign({}, prev, { [row.ref]: 'save' }));
        setMessages((prev) => Object.assign({}, prev, { [row.ref]: null }));
        try {
          await ctx.remote.credentials.set(row.ref, check.value);
          const map = await describeRefs([row.ref]);
          const next = map && map[row.ref];
          setDrafts((prev) => Object.assign({}, prev, { [row.ref]: '' }));
          setMessages((prev) => Object.assign({}, prev, { [row.ref]: next && next.configured
            ? { kind: null, text: '已保存。下一次查询即使用此值，无需重启。' }
            : { kind: 'error', text: '写入请求已完成，但回读未见生效；请检查 DSH 凭证存储是否可写。' } }));
        } catch (err) {
          setMessages((prev) => Object.assign({}, prev, { [row.ref]: { kind: 'error', text: (err && err.message) || String(err) } }));
        } finally {
          setBusy((prev) => Object.assign({}, prev, { [row.ref]: null }));
        }
      }
      async function clearToken(row) {
        setBusy((prev) => Object.assign({}, prev, { [row.ref]: 'unset' }));
        setMessages((prev) => Object.assign({}, prev, { [row.ref]: null }));
        try {
          await ctx.remote.credentials.unset(row.ref);
          await describeRefs([row.ref]);
          setMessages((prev) => Object.assign({}, prev, { [row.ref]: { kind: null, text: '已清除存储值；若环境变量等回退层仍有值，将继续生效。' } }));
        } catch (err) {
          setMessages((prev) => Object.assign({}, prev, { [row.ref]: { kind: 'error', text: (err && err.message) || String(err) } }));
        } finally {
          setBusy((prev) => Object.assign({}, prev, { [row.ref]: null }));
        }
      }
      async function applyGeneric(mode) {
        const check = secretCheck(generic);
        if (!check.ok) {
          setGenericMsg({ kind: 'error', text: check.message });
          return;
        }
        setGenericBusy(true);
        setGenericMsg(null);
        try {
          const targets = mode === 'missing'
            ? AUTH_ROWS.filter((row) => !(rows[row.ref] && rows[row.ref].configured))
            : AUTH_ROWS.slice();
          if (!targets.length) {
            setGenericMsg({ kind: null, text: '四个数据源均已配置，无需填充。' });
            setGeneric('');
            return;
          }
          const failures = [];
          for (const row of targets) {
            try {
              await ctx.remote.credentials.set(row.ref, check.value);
            } catch (err) {
              failures.push(row.ref + '：' + ((err && err.message) || String(err)));
            }
          }
          await describeRefs(AUTH_ROWS.map((row) => row.ref));
          setGeneric('');
          setGenericMsg(failures.length
            ? { kind: 'error', text: '部分数据源写入失败：' + failures.join('；') }
            : { kind: null, text: '已' + (mode === 'missing' ? '填充缺少的 ' + targets.length + ' 个数据源' : '保存到全部 ' + targets.length + ' 个数据源') + '；下一次查询即生效。' });
        } finally {
          setGenericBusy(false);
        }
      }
      function authBadge(info) {
        if (!info) return h('span', { className: 'otms-badge' }, '读取中');
        if (info.configured) return h('span', { className: 'otms-badge is-ok', title: '来源 ' + (info.source || '') }, '已配置');
        if (info.writable === false) return h('span', { className: 'otms-badge is-danger' }, '缺少（存储不可写）');
        return h('span', { className: 'otms-badge is-warn' }, '缺少');
      }
      return h('div', null,
        serviceError ? h(Note, { kind: 'error' }, '凭据服务当前不可用：' + serviceError) : null,
        !serviceError ? h('div', { className: 'otms-note', style: { marginTop: 0 } },
          'Key 写入本机 DSH 凭证存储（refs 配置）。保存后无需重启，下一次查询即生效；存储值优先于环境变量或 Skill 文件中的旧值；界面不显示或回传值本身。') : null,
        !serviceError ? h('div', { className: 'otms-auth-generic' },
          h('div', { className: 'otms-auth-title' },
            h('span', { className: 'otms-strong' }, '通用授权'),
            h('span', { className: 'otms-small otms-muted' }, '一个 Key 配置多个数据源')),
          h('div', { className: 'otms-auth-meta' },
            '四个数据源使用同一 UAT 凭证时，填写一次即可。「应用到全部」会覆盖各数据源已存储的不同值，请先确认该 Key 对所有目标有效。'),
          h('div', { className: 'otms-actions', style: { marginTop: '9px' } },
            h('input', {
              type: 'password', className: 'otms-input otms-auth-input', autoComplete: 'new-password', spellCheck: false,
              disabled: genericBusy, placeholder: '输入通用 Key / Token', value: generic,
              onInput: (e) => setGeneric(e.target.value),
            }),
            h('button', { type: 'button', className: 'otms-btn primary small', disabled: genericBusy || !generic.trim(), onClick: () => applyGeneric('missing') }, genericBusy ? '保存中…' : '填充缺少的源'),
            h('button', { type: 'button', className: 'otms-btn small', disabled: genericBusy || !generic.trim(), onClick: () => applyGeneric('all') }, '应用到全部')),
          genericMsg ? h('div', { className: 'otms-note' + (genericMsg.kind ? ' is-' + genericMsg.kind : ''), style: { marginTop: '8px' } }, genericMsg.text) : null) : null,
        !serviceError ? h('div', { className: 'otms-auth-grid' }, AUTH_ROWS.map((row) => {
          const info = rows[row.ref];
          const state = busy[row.ref] || null;
          const msg = messages[row.ref];
          return h('div', { className: 'otms-auth-row', key: row.ref },
            h('div', { className: 'otms-auth-title' },
              h('span', { className: 'otms-strong' }, row.label),
              authBadge(info)),
            h('div', { className: 'otms-auth-meta' },
              row.hint, ' · ', h('span', { className: 'otms-mono' }, row.ref),
              info && info.source ? ' · 来源 ' + info.source : '',
              info && info.masked ? ' · ' + info.masked : ''),
            h('div', { className: 'otms-actions', style: { marginTop: '9px' } },
              h('input', {
                type: 'password',
                className: 'otms-input otms-auth-input',
                autoComplete: 'new-password',
                spellCheck: false,
                disabled: Boolean(state),
                placeholder: info && info.configured ? '留空则不修改；输入新值即轮换' : '输入 Key / Token',
                value: drafts[row.ref] || '',
                onInput: (e) => setDrafts((prev) => Object.assign({}, prev, { [row.ref]: e.target.value })),
              }),
              h('button', {
                type: 'button', className: 'otms-btn primary small',
                disabled: Boolean(state) || !(drafts[row.ref] || '').trim(),
                onClick: () => saveToken(row),
              }, state === 'save' ? '保存中…' : '保存'),
              info && info.configured && info.writable !== false ? h('button', {
                type: 'button', className: 'otms-btn small', disabled: Boolean(state),
                onClick: () => clearToken(row),
              }, state === 'unset' ? '清除中…' : '清除存储值') : null),
            msg ? h('div', { className: 'otms-note' + (msg.kind ? ' is-' + msg.kind : ''), style: { marginTop: '7px' } }, msg.text) : null);
        })) : null);
    }

    class AuthBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }
      static getDerivedStateFromError(error) { return { error }; }
      componentDidCatch(error) { try { console.warn('jusgo-ocean-tms: authorization manager crashed', error); } catch (_) {} }
      render() {
        if (this.state.error) {
          return h('div', { className: 'otms-panel', style: { marginTop: '16px' } },
            h('div', { className: 'otms-panel-head' }, h('h3', null, '配置授权 Key')),
            h(Note, { kind: 'error' }, '授权配置组件当前不可用：' + String(this.state.error && this.state.error.message || this.state.error) + '。查询功能不受影响；密钥仍可通过环境变量或本机凭证文件提供。'));
        }
        return this.props.children;
      }
    }

    function SparkleIcon({ size = 16 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true, focusable: 'false' },
        h('path', { d: 'M11.2 2.6c.32 4.3 2.9 6.88 7.2 7.2-4.3.32-6.88 2.9-7.2 7.2-.32-4.3-2.9-6.88-7.2-7.2 4.3-.32 6.88-2.9 7.2-7.2Z' }),
        h('path', { d: 'M18.4 14.2c.18 2.28 1.52 3.62 3.8 3.8-2.28.18-3.62 1.52-3.8 3.8-.18-2.28-1.52-3.62-3.8-3.8 2.28-.18 3.62-1.52 3.8-3.8Z', opacity: '.62' }));
    }

    function HeroComposer({ prompt, setPrompt, onLaunch, launching, launchNotice }) {
      return h('div', { className: 'otms-hero' },
        h('div', { className: 'otms-ai-badge' },
          h('span', { className: 'otms-ai-badge-spark' }, h(SparkleIcon, { size: 13 })),
          h('span', null, 'AI 助手')),
        h('h2', null, '想查什么？'),
        h('div', { className: 'otms-composer' },
          h('span', { className: 'otms-composer-spark', 'aria-hidden': 'true' }, h(SparkleIcon, { size: 18 })),
          h('textarea', {
            rows: 2,
            value: prompt,
            onChange: (e) => setPrompt(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault(); if (!launching && prompt.trim()) onLaunch(prompt); } },
            placeholder: '例如：查询上海到洛杉矶接下来两周的直达船期；或：分析 UAT 异常订舱单与预警信息',
            'aria-label': '任务描述',
          }),
          h('button', { type: 'button', className: 'otms-send', disabled: launching || !prompt.trim(), onClick: () => onLaunch(prompt) },
            launching ? '发起中…' : [h(SparkleIcon, { key: 'spark', size: 15 }), h('span', { key: 'label' }, '发起对话')])),
        launchNotice ? h('div', { className: 'otms-notice is-warn', role: 'status' }, launchNotice) : null);
    }

    function HomePage({ ctx, onNavigate, prompt, setPrompt, onLaunch, launching, launchNotice }) {
      const [state, setState] = useState({ loading: true, error: '', data: null });
      const [reload, setReload] = useState(0);
      useEffect(() => {
        let alive = true;
        setState((s) => ({ ...s, loading: true, error: '' }));
        rpc('dashboard').then((data) => { if (alive) setState({ loading: false, error: '', data }); })
          .catch((err) => { if (alive) setState({ loading: false, error: (err && err.message) || String(err), data: null }); });
        return () => { alive = false; };
      }, [reload]);
      const data = state.data || {};
      const dc = data.demandCounts && data.demandCounts.ok ? data.demandCounts.data : null;
      const bs = data.bookingStats && data.bookingStats.ok ? data.bookingStats.data : null;
      const sc = data.bookingStatusCounts && data.bookingStatusCounts.ok ? data.bookingStatusCounts.data : null;
      const rp = data.recentPlans && data.recentPlans.ok ? data.recentPlans.data : null;
      const ro = data.recentOrders && data.recentOrders.ok ? data.recentOrders.data : null;
      const status = data.status || null;
      const quick = [
        ['运输需求统计', '/juslink-4pl-transport-plan 查询 UAT 运输需求统计（只读）。'],
        ['最新订舱单', '/jusgo-booking-uat 查询 UAT 订舱单列表（第 0 页，每页 10 条）。'],
        ['在途进度', '/jusgo-booking-uat 查询 UAT 订舱单列表，找出已关联运单的订舱单并说明运输进度。'],
        ['直达船期', '/jusgo-schedule-uat 查询上海（CNSHA）到洛杉矶（USLAX）接下来两周的直达船期。'],
        ['异常订舱单', '/jusgo-booking-uat 查询 UAT 异常订舱单与预警信息，列出状态、预警标题与航线。'],
      ];
      return h('div', { className: 'otms-page-enter' },
        h(HeroComposer, { prompt, setPrompt, onLaunch, launching, launchNotice }),
        h('div', { className: 'otms-actions', style: { marginBottom: '16px' } },
          quick.map(([label, text]) => h('button', { type: 'button', key: label, className: 'otms-btn small', disabled: launching, onClick: () => onLaunch(text) }, label))),
        state.loading ? h(Spinner, { text: '正在汇总 4PL 运输计划与 JusGo 订舱实时数据…' }) : null,
        state.error ? h('div', null, h(Note, { kind: 'error' }, '工作台数据加载失败：' + state.error), h('div', { className: 'otms-actions', style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'otms-btn small', onClick: () => setReload((x) => x + 1) }, '重试'))) : null,
        !state.loading && !state.error ? h('div', null,
          h('div', { className: 'otms-kpis' },
            h(Kpi, { label: '4PL 运输需求', value: dc ? dc.totalCount : '—', sub: dc ? ('未安排 ' + numberValue(dc.notArrangedCount) + ' · 部分 ' + numberValue(dc.partiallyArrangedCount) + ' · 已安排 ' + numberValue(dc.fullyArrangedCount)) : '需求统计暂不可用' }),
            h(Kpi, { label: '4PL 运输计划', value: rp ? rp.totalElements : '—', sub: 'UAT 计划列表总数' }),
            h(Kpi, { label: '订舱单总数', value: sc ? sc.totalCount : '—', sub: 'JusGo UAT 订舱协同' }),
            h(Kpi, { label: '本月订舱单量', value: bs ? bs.currentMonthOrderCount : '—', sub: bs ? ('已放舱 TEU ' + numberValue(bs.releasedTeu)) : '订舱统计暂不可用' }),
            h(Kpi, { label: '异常订舱单', value: sc ? sc.exceptionCount : '—', sub: '状态为异常（EXCEPTION）' }),
            h(Kpi, { label: '当日待处理预警', value: bs ? bs.todayPendingWarningAlertCount : '—', sub: '来自订舱统计概览' })),
          h('div', { className: 'otms-section-title' }, '系统授权与数据源'),
          status ? h('div', { className: 'otms-status-list' },
            h(StatusItem, { label: '4PL 运输计划 · UAT', ok: status.transport.configured }),
            h(StatusItem, { label: 'JusGo 订舱协同 · UAT', ok: status.booking.configured }),
            h(StatusItem, { label: 'JusGo 船期 · UAT', ok: status.schedule.configured }),
            h(StatusItem, { label: '天眼 · 准时达智链 UAT', ok: status.sky.configured })) : null,
          !status || !status.sky.configured ? h('div', { className: 'otms-note is-warn', style: { marginTop: '10px' } }, '天眼 API Key 尚未配置（JUSDA_ICHIAN_API_KEY）；点击右上角「授权 Key」填写。') : null,
          h('div', { className: 'otms-two-col', style: { marginTop: '16px' } },
            h('div', { className: 'otms-panel' },
              h('div', { className: 'otms-panel-head' }, h('h3', null, '最近运输计划'), h('button', { type: 'button', className: 'otms-btn small', onClick: () => onNavigate('plans') }, '查看全部 →')),
              rp ? h('div', { className: 'otms-table-wrap' },
                h('table', { className: 'otms-table' },
                  h('thead', null, h('tr', null, h('th', null, '计划名称'), h('th', null, '状态'), h('th', null, '计划离港'))),
                  h('tbody', null, (rp.content || []).slice(0, 5).map((p) => h('tr', { key: String(p.id) },
                    h('td', null, h('div', { className: 'otms-strong' }, textValue(p.planName)), h('div', { className: 'otms-mono otms-muted' }, textValue(p.planNo))),
                    h('td', null, h(Badge, { code: p.status, map: PLAN_STATUS })),
                    h('td', { className: 'otms-nowrap' }, fmtTime(p.plannedDepartureTime))))))) : h(ErrNote, { result: data.recentPlans, fallback: '运输计划暂时无法读取' })),
            h('div', { className: 'otms-panel' },
              h('div', { className: 'otms-panel-head' }, h('h3', null, '最近订舱单'), h('button', { type: 'button', className: 'otms-btn small', onClick: () => onNavigate('bookings') }, '查看全部 →')),
              ro ? h('div', { className: 'otms-table-wrap' },
                h('table', { className: 'otms-table' },
                  h('thead', null, h('tr', null, h('th', null, '订舱单号'), h('th', null, '状态'), h('th', null, '航线'))),
                  h('tbody', null, (ro.content || []).slice(0, 5).map((o) => h('tr', { key: String(o.id) },
                    h('td', null, h('div', { className: 'otms-strong' }, textValue(o.orderNumber)), h('div', { className: 'otms-small otms-muted' }, fmtTime(o.etd))),
                    h('td', null, h(Badge, { code: o.status, map: BOOKING_STATUS })),
                    h('td', { className: 'otms-nowrap' }, textValue(o.portOfLoading) + ' → ' + textValue(o.portOfDischarge))))))) : h(ErrNote, { result: data.recentOrders, fallback: '订舱单列表暂时无法读取' })))) :
        null);
    }

    function Kpi({ label, value, sub }) {
      return h('div', { className: 'otms-kpi' },
        h('div', { className: 'otms-kpi-label' }, label),
        h('div', { className: 'otms-kpi-value' }, numberValue(value)),
        sub ? h('div', { className: 'otms-kpi-sub' }, sub) : null);
    }

    function StatusItem({ label, ok }) {
      return h('div', { className: 'otms-status-item' },
        h('span', null, label),
        h('span', { className: 'otms-badge ' + (ok ? 'is-ok' : 'is-warn') }, ok ? '已配置' : '未配置'));
    }

    function PageHead({ title, desc, children }) {
      return h('div', { className: 'otms-page-head' },
        h('div', null, h('h2', null, title), desc ? h('p', null, desc) : null),
        children ? h('div', { className: 'otms-actions' }, children) : null);
    }

    function PlansPage({ onLaunch, launching }) {
      const [page, setPage] = useState(1);
      const [state, setState] = useState({ loading: true, error: '', data: null });
      const [reload, setReload] = useState(0);
      const [selected, setSelected] = useState(null);
      const [detail, setDetail] = useState({ loading: false, result: null });
      const reqRef = useRef(0);
      useEffect(() => {
        let alive = true;
        setState((s) => ({ ...s, loading: true, error: '' }));
        rpc('plans', { page }).then((data) => { if (alive) setState({ loading: false, error: '', data }); })
          .catch((err) => { if (alive) setState({ loading: false, error: (err && err.message) || String(err), data: null }); });
        return () => { alive = false; };
      }, [page, reload]);
      async function openPlan(id, planNo) {
        setSelected({ id: String(id), planNo: planNo || '' });
        setDetail({ loading: true, result: null });
        const seq = ++reqRef.current;
        try {
          const data = await rpc('plan_detail', { id: String(id) });
          if (seq === reqRef.current) setDetail({ loading: false, result: data.result });
        } catch (err) {
          if (seq === reqRef.current) setDetail({ loading: false, result: { ok: false, message: (err && err.message) || String(err) } });
        }
      }
      const data = state.data || {};
      const dc = data.demandCounts && data.demandCounts.ok ? data.demandCounts.data : null;
      const res = data.result || null;
      const pageData = res && res.ok ? res.data : null;
      const rows = pageData && Array.isArray(pageData.content) ? pageData.content : [];
      const detailData = detail.result && detail.result.ok ? detail.result.data : null;
      return h('div', { className: 'otms-page-enter' },
        h(PageHead, { title: '运输计划' },
          h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/juslink-4pl-transport-plan 在 UAT 默认生成一份测试运输需求，直接给我看预览，不要提交。') }, '新建测试需求（对话）'),
          h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/juslink-4pl-transport-plan 用最近一张已创建的 UAT 运输需求生成默认海运测试计划，先预览，不要保存。') }, '新建测试海运计划（对话）')),
        h('div', { className: 'otms-kpis' },
          h(Kpi, { label: '运输需求总数', value: dc ? dc.totalCount : '—', sub: dc ? ('未安排 ' + numberValue(dc.notArrangedCount) + ' · 部分 ' + numberValue(dc.partiallyArrangedCount) + ' · 已安排 ' + numberValue(dc.fullyArrangedCount)) : '' }),
          h(Kpi, { label: '运输计划总数', value: pageData ? pageData.totalElements : '—', sub: 'UAT 计划列表' }),
          h(Kpi, { label: '当前页', value: pageData ? pageData.numberOfElements : '—', sub: '每页 20 条' })),
        state.loading ? h(Spinner, { text: '正在读取 UAT 运输计划…' }) : null,
        state.error ? h('div', null, h(Note, { kind: 'error' }, '运输计划加载失败：' + state.error), h('div', { className: 'otms-actions', style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'otms-btn small', onClick: () => setReload((x) => x + 1) }, '重试'))) : null,
        !state.loading && !state.error ? h('div', { className: 'otms-panel' },
          h('div', { className: 'otms-panel-head' }, h('h3', null, '运输计划列表'), h('span', null, '点击行查看计划详情 · 4PL UAT')),
          h(ErrNote, { result: res, fallback: '无法读取运输计划' }),
          pageData && rows.length === 0 ? h('div', { className: 'otms-empty' }, '当前条件下没有运输计划。') : null,
          rows.length ? h('div', null,
            h('div', { className: 'otms-table-wrap' },
              h('table', { className: 'otms-table' },
                h('thead', null, h('tr', null, h('th', null, '计划名称 / 编号'), h('th', null, '状态'), h('th', null, '模式 / 条款'), h('th', null, '计划离港'), h('th', null, '计划到港'), h('th', null, '最后修改'))),
                h('tbody', null, rows.map((p) => h('tr', { key: String(p.id), className: 'otms-row-click', onClick: () => openPlan(p.id, p.planNo) },
                  h('td', null, h('div', { className: 'otms-strong' }, textValue(p.planName)), h('div', { className: 'otms-mono otms-muted' }, textValue(p.planNo))),
                  h('td', null, h(Badge, { code: p.status, map: PLAN_STATUS })),
                  h('td', null, textValue(p.transportModeCode), h('div', { className: 'otms-small otms-muted' }, textValue(p.carrierMode))),
                  h('td', { className: 'otms-nowrap' }, fmtTime(p.plannedDepartureTime)),
                  h('td', { className: 'otms-nowrap' }, fmtTime(p.plannedArrivalTime)),
                  h('td', { className: 'otms-nowrap' }, fmtTime(p.lastModifiedTime))))))),
            h('div', { className: 'otms-pager' },
              h('span', null, '共 ' + numberValue(pageData.totalElements) + ' 条 · 第 ' + page + ' / ' + (pageData.totalPages || 1) + ' 页'),
              h('div', { className: 'otms-pager-btns' },
                h('button', { type: 'button', className: 'otms-btn small', disabled: page <= 1, onClick: () => setPage((x) => Math.max(1, x - 1)) }, '上一页'),
                h('button', { type: 'button', className: 'otms-btn small', disabled: pageData.totalPages ? page >= pageData.totalPages : false, onClick: () => setPage((x) => x + 1) }, '下一页')))) : null) : null,
        selected ? h(Modal, {
          title: '计划详情' + (detailData && detailData.planNo ? ' · ' + detailData.planNo : selected.planNo ? ' · ' + selected.planNo : ''),
          subtitle: '计划 ID ' + selected.id + ' · 4PL UAT',
          onClose: () => { reqRef.current += 1; setSelected(null); setDetail({ loading: false, result: null }); },
          footer: detailData ? h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/juslink-4pl-transport-plan 请查询并说明运输计划 ' + detailData.planNo + ' 的当前状态、货物行与运输段，并提示下一步可做什么（只读）。') }, '在对话中处理此计划') : null,
        },
        detail.loading ? h(Spinner, { text: '正在读取计划详情…' }) : null,
        !detail.loading && detail.result && !detail.result.ok ? h(Note, { kind: 'error' }, '计划详情读取失败：' + (detail.result.message || '未知错误')) : null,
        detailData ? h('div', null,
          h('dl', { className: 'otms-detail-grid' },
            h(DetailItem, { label: '计划名称' }, textValue(detailData.planName)),
            h(DetailItem, { label: '状态' }, h(Badge, { code: detailData.status, map: PLAN_STATUS })),
            h(DetailItem, { label: '运输方式 / 承运模式' }, textValue(detailData.transportModeCode) + ' · ' + textValue(detailData.carrierMode)),
            h(DetailItem, { label: '贸易条款 / 服务模式' }, textValue(detailData.incotermCode) + ' · ' + textValue(detailData.serviceModeCode)),
            h(DetailItem, { label: '货物类型' }, textValue(detailData.cargoTypeCode)),
            h(DetailItem, { label: '客户交期' }, fmtTime(detailData.customerDeliveryDate)),
            h(DetailItem, { label: '计划离港' }, fmtTime(detailData.plannedDepartureTime)),
            h(DetailItem, { label: '计划到港' }, fmtTime(detailData.plannedArrivalTime)),
            h(DetailItem, { label: '目的地' }, [detailData.destinationCountryCode, detailData.destinationProvinceCode, detailData.destinationCityCode].filter(Boolean).join(' / ') || '—')),
          h('div', { className: 'otms-subsection' },
            h('h4', null, '货物行（' + (detailData.items || []).length + '）'),
            (detailData.items || []).length ? h('div', { className: 'otms-table-wrap' },
              h('table', { className: 'otms-table' },
                h('thead', null, h('tr', null, h('th', null, '来源需求 / 行'), h('th', null, '货物'), h('th', null, '数量 / 单位'), h('th', null, '毛重 / 体积'), h('th', null, '交期'))),
                h('tbody', null, detailData.items.map((it, i) => h('tr', { key: it.itemId || i },
                  h('td', null, h('div', { className: 'otms-mono' }, textValue(it.sourceDemandNo)), h('div', { className: 'otms-small otms-muted' }, '行 ' + textValue(it.sourceLineNo) + ' · 来源需求 ID ' + textValue(it.sourceDemandId))),
                  h('td', null, h('div', null, textValue(it.cargoName)), h('div', { className: 'otms-small otms-muted' }, textValue(it.cargoCode))),
                  h('td', null, numberValue(it.quantity) + ' ' + textValue(it.unitCode), h('div', { className: 'otms-small otms-muted' }, '可安排余量 ' + numberValue(it.remainingQty))),
                  h('td', null, numberValue(it.grossWeight) + ' / ' + numberValue(it.volume)),
                  h('td', { className: 'otms-nowrap' }, fmtTime(it.deliveryDate))))))) : h('div', { className: 'otms-empty' }, '暂无货物行数据。')),
          h('div', { className: 'otms-subsection' },
            h('h4', null, '运输段（' + (detailData.segments || []).length + '）'),
            (detailData.segments || []).length ? h('div', { className: 'otms-table-wrap' },
              h('table', { className: 'otms-table' },
                h('thead', null, h('tr', null, h('th', null, '序号'), h('th', null, '运输方式'), h('th', null, '起运港'), h('th', null, '目的港'), h('th', null, '服务商'), h('th', null, '计划离港'), h('th', null, '计划到港'), h('th', null, '配载 / 集装箱'))),
                h('tbody', null, detailData.segments.map((seg, i) => h('tr', { key: seg.segmentId || i },
                  h('td', null, textValue(seg.segmentSeq)),
                  h('td', null, textValue(seg.transportModeCode)),
                  h('td', null, textValue(seg.polCode)),
                  h('td', null, textValue(seg.podCode)),
                  h('td', null, textValue(seg.lspCode)),
                  h('td', { className: 'otms-nowrap' }, fmtTime(seg.plannedDepartureTime)),
                  h('td', { className: 'otms-nowrap' }, fmtTime(seg.plannedArrivalTime)),
                  h('td', null, containerText(seg.containers || seg.trucks))))))) : h('div', { className: 'otms-empty' }, '暂无运输段数据。'))) : null) : null);
    }

    function BookingsPage({ onLaunch, launching }) {
      const [page, setPage] = useState(0);
      const [form, setForm] = useState({ orderNumber: '', status: '' });
      const [applied, setApplied] = useState({ orderNumber: '', status: '' });
      const [reload, setReload] = useState(0);
      const [state, setState] = useState({ loading: true, error: '', data: null });
      const [selected, setSelected] = useState(null);
      const [detail, setDetail] = useState({ loading: false, result: null });
      const reqRef = useRef(0);
      useEffect(() => {
        let alive = true;
        setState((s) => ({ ...s, loading: true, error: '' }));
        rpc('bookings', { page, size: 10, orderNumber: applied.orderNumber, status: applied.status }).then((data) => { if (alive) setState({ loading: false, error: '', data }); })
          .catch((err) => { if (alive) setState({ loading: false, error: (err && err.message) || String(err), data: null }); });
        return () => { alive = false; };
      }, [page, applied, reload]);
      function submit(e) {
        if (e && e.preventDefault) e.preventDefault();
        setPage(0);
        setApplied({ orderNumber: form.orderNumber.trim(), status: form.status });
        setReload((x) => x + 1);
      }
      function reset() {
        setForm({ orderNumber: '', status: '' });
        setPage(0);
        setApplied({ orderNumber: '', status: '' });
        setReload((x) => x + 1);
      }
      async function openBooking(id) {
        setSelected({ id: String(id) });
        setDetail({ loading: true, result: null });
        const seq = ++reqRef.current;
        try {
          const data = await rpc('booking_detail', { id: String(id) });
          if (seq === reqRef.current) setDetail({ loading: false, result: data.result });
        } catch (err) {
          if (seq === reqRef.current) setDetail({ loading: false, result: { ok: false, message: (err && err.message) || String(err) } });
        }
      }
      const data = state.data || {};
      const res = data.result || null;
      const pageData = res && res.ok ? res.data : null;
      const rows = pageData && Array.isArray(pageData.content) ? pageData.content : [];
      const detailData = detail.result && detail.result.ok ? detail.result.data : null;
      return h('div', { className: 'otms-page-enter' },
        h(PageHead, { title: '订舱协同' },
          h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/jusgo-booking-uat 查询 UAT 订舱单列表（第 0 页，每页 10 条），并对关键订舱单补充说明。') }, 'AI 梳理订舱单')),
        h('div', { className: 'otms-panel' },
          h('form', { className: 'otms-form', onSubmit: submit, style: { marginBottom: '12px' } },
            h('div', { className: 'otms-field' }, h('label', null, '订舱单号'), h('input', { className: 'otms-input', value: form.orderNumber, onChange: (e) => setForm({ ...form, orderNumber: e.target.value }), placeholder: '如 BK202612300002' })),
            h('div', { className: 'otms-field' }, h('label', null, '状态'), h('select', { className: 'otms-select', value: form.status, onChange: (e) => setForm({ ...form, status: e.target.value }) }, h('option', { value: '' }, '全部状态'), Object.keys(BOOKING_STATUS).map((key) => h('option', { key, value: key }, key + ' · ' + BOOKING_STATUS[key])))),
            h('div', { className: 'otms-actions' }, h('button', { type: 'submit', className: 'otms-btn primary' }, '查询'), h('button', { type: 'button', className: 'otms-btn', onClick: reset }, '重置'))),
          state.loading ? h(Spinner, { text: '正在读取 JusGo 订舱单…' }) : null,
          state.error ? h('div', null, h(Note, { kind: 'error' }, '订舱单加载失败：' + state.error), h('div', { className: 'otms-actions', style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'otms-btn small', onClick: () => setReload((x) => x + 1) }, '重试'))) : null,
          !state.loading && !state.error ? h('div', null,
            h(ErrNote, { result: res, fallback: '无法读取订舱单列表' }),
            pageData && rows.length === 0 ? h('div', { className: 'otms-empty' }, '当前条件下没有订舱单。') : null,
            rows.length ? h('div', null,
              h('div', { className: 'otms-table-wrap' },
                h('table', { className: 'otms-table' },
                  h('thead', null, h('tr', null, h('th', null, '订舱单号'), h('th', null, '状态'), h('th', null, '航线'), h('th', null, 'ETD / ETA'), h('th', null, '船司 / 船名航次'), h('th', null, '货代'), h('th', null, '预警'), h('th', null, '更新时间'))),
                  h('tbody', null, rows.map((o) => h('tr', { key: String(o.id), className: 'otms-row-click', onClick: () => openBooking(o.id) },
                    h('td', null, h('div', { className: 'otms-strong otms-mono' }, textValue(o.orderNumber)), h('div', { className: 'otms-small otms-muted' }, 'ID ' + textValue(o.id))),
                    h('td', null, h(Badge, { code: o.status, map: BOOKING_STATUS }), o.subStatus && o.subStatus !== o.status ? h('div', { className: 'otms-small otms-muted' }, statusMap(SUB_STATUS, o.subStatus)) : null),
                    h('td', { className: 'otms-nowrap' }, textValue(o.portOfLoading) + ' → ' + textValue(o.portOfDischarge)),
                    h('td', { className: 'otms-nowrap' }, fmtTime(o.etd), h('div', { className: 'otms-small otms-muted' }, fmtTime(o.eta))),
                    h('td', null, textValue(o.carrierName || o.carrierCode), h('div', { className: 'otms-small otms-muted' }, [o.vesselName, o.voyageNumber].filter(Boolean).join(' / ') || '—')),
                    h('td', null, textValue(o.forwarderName)),
                    h('td', null, o.alertTitle ? h('span', { className: 'otms-strong', style: { color: 'var(--dsw-alias-state-warn-primary, #b7740d)' } }, textValue(o.alertTitle), o.alertLevel ? ' · ' + textValue(o.alertLevel) : '') : '—'),
                    h('td', { className: 'otms-nowrap' }, fmtTime(o.lastUpdateTime))))))),
              h(Pager, { page: pageData.number || 0, totalPages: pageData.totalPages, totalElements: pageData.totalElements, onPage: (p) => setPage(Math.max(0, p)) })) : null) : null),
        selected ? h(Modal, {
          title: '订舱单详情' + (detailData && detailData.orderNumber ? ' · ' + detailData.orderNumber : ''),
          subtitle: '订舱单 ID ' + selected.id + ' · JusGo UAT',
          onClose: () => { reqRef.current += 1; setSelected(null); setDetail({ loading: false, result: null }); },
          footer: detailData ? h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/jusgo-booking-uat 请查询订舱单 ' + detailData.orderNumber + ' 的详情、运输进度与回执信息，并说明当前状态与待核实项（只读）。') }, '在对话中处理此订舱单') : null,
        },
        detail.loading ? h(Spinner, { text: '正在读取订舱单详情…' }) : null,
        !detail.loading && detail.result && !detail.result.ok ? h(Note, { kind: 'error' }, '订舱单详情读取失败：' + (detail.result.message || '未知错误')) : null,
        detailData ? h('div', null,
          detailData.alertTitle ? h('div', { className: 'otms-alert-box', style: { marginBottom: '12px' } }, h('strong', null, '预警：' + detailData.alertTitle + (detailData.alertLevel ? '（' + detailData.alertLevel + '）' : ''))) : null,
          h('dl', { className: 'otms-detail-grid' },
            h(DetailItem, { label: '订舱单号' }, h('span', { className: 'otms-mono' }, textValue(detailData.orderNumber))),
            h(DetailItem, { label: '状态 / 子状态' }, h(Badge, { code: detailData.status, map: BOOKING_STATUS }), detailData.subStatus ? h('div', { className: 'otms-small otms-muted', style: { marginTop: '4px' } }, detailData.subStatus + ' · ' + statusMap(SUB_STATUS, detailData.subStatus)) : null),
            h(DetailItem, { label: '贸易条款 / 运输方式' }, textValue(detailData.tradeTerms) + ' · ' + textValue(detailData.transportMode)),
            h(DetailItem, { label: '托运人' }, textValue(detailData.shipperName)),
            h(DetailItem, { label: '收货人' }, textValue(detailData.consigneeName)),
            h(DetailItem, { label: '货代' }, detailData.forwarderName || (Array.isArray(detailData.forwarders) && detailData.forwarders[0] ? textValue(detailData.forwarders[0].forwarderName) : '—')),
            h(DetailItem, { label: '起运港' }, textValue(detailData.portOfLoading) + (detailData.polName && detailData.polName !== detailData.portOfLoading ? ' · ' + detailData.polName : '')),
            h(DetailItem, { label: '目的港' }, textValue(detailData.portOfDischarge) + (detailData.podName && detailData.podName !== detailData.portOfDischarge ? ' · ' + detailData.podName : '')),
            h(DetailItem, { label: '船名 / 航次' }, [detailData.vesselName, detailData.voyageNumber].filter(Boolean).join(' / ') || '—'),
            h(DetailItem, { label: '指定承运人' }, textValue(detailData.designatedCarrier)),
            h(DetailItem, { label: 'ETD' }, fmtTime(detailData.etd)),
            h(DetailItem, { label: 'ETA' }, fmtTime(detailData.eta)),
            h(DetailItem, { label: '货好日' }, fmtTime(detailData.cargoReadyDate)),
            h(DetailItem, { label: '装柜类型 / 数量' }, textValue(detailData.loadingType) + ' · ' + numberValue(detailData.quantity)),
            h(DetailItem, { label: '箱型箱量' }, containerText(detailData.containers)),
            h(DetailItem, { label: '货描' }, textValue(detailData.cargoDescription)),
            h(DetailItem, { label: '总件数 / 毛重 / 体积' }, numberValue(detailData.totalPackages) + ' 件 / ' + numberValue(detailData.totalGrossWeight) + ' / ' + numberValue(detailData.totalVolume)),
            h(DetailItem, { label: '最后更新时间' }, fmtTime(detailData.lastUpdateTime))),
          Array.isArray(detailData.statusTimeline) && detailData.statusTimeline.length ? h('div', { className: 'otms-subsection' },
            h('h4', null, '状态时间线'),
            h('div', { className: 'otms-chip-list' }, detailData.statusTimeline.map((s, i) => h('span', { key: i, className: 'otms-chip' }, h(Badge, { code: s.status, map: BOOKING_STATUS }), h('span', { style: { marginLeft: '6px' } }, fmtTime(s.occurredTime))))) ) : null,
          Array.isArray(detailData.forwarders) && detailData.forwarders.length ? h('div', { className: 'otms-subsection' },
            h('h4', null, '货代 / 报价状态'),
            h('div', { className: 'otms-table-wrap' }, h('table', { className: 'otms-table' },
              h('thead', null, h('tr', null, h('th', null, '货代'), h('th', null, '邮箱'), h('th', null, '状态'), h('th', null, '报价状态'), h('th', null, '最后发送'))),
              h('tbody', null, detailData.forwarders.map((f, i) => h('tr', { key: f.id || i },
                h('td', null, textValue(f.forwarderName)),
                h('td', null, textValue(f.email), f.ccEmails && f.ccEmails.length ? h('div', { className: 'otms-small otms-muted' }, 'CC: ' + f.ccEmails.join(', ')) : null),
                h('td', null, textValue(f.status)),
                h('td', null, textValue(f.quoteStatus)),
                h('td', { className: 'otms-nowrap' }, fmtTime(f.lastSendTime))))))) ) : null) : null) : null);
    }

    function NodeRow({ node }) {
      return h('div', { className: 'otms-node' },
        h('div', null, h('div', { className: 'otms-strong' }, textValue(node.nodeName || node.nodeCode)), h('div', { className: 'otms-small otms-muted' }, textValue(node.nodeCode))),
        h('div', null, h(Badge, { code: node.nodeStatus, map: NODE_STATUS })),
        h('div', { className: 'otms-node-time' }, '计划 ', fmtTime(node.plannedTime)),
        h('div', { className: 'otms-node-time' }, '实际 ', fmtTime(node.actualTime)),
        h('div', { className: 'otms-node-extra otms-small otms-muted' }, '截止 ', fmtTime(node.deadlineTime)));
    }

    function BookingTrackingPage({ onLaunch, launching }) {
      const [page, setPage] = useState(0);
      const [input, setInput] = useState('');
      const [applied, setApplied] = useState('');
      const [reload, setReload] = useState(0);
      const [listState, setListState] = useState({ loading: true, error: '', data: null });
      const [selectedId, setSelectedId] = useState('');
      const [progressState, setProgressState] = useState({ loading: false, error: '', result: null });
      const reqRef = useRef(0);
      async function loadProgress(id) {
        const seq = ++reqRef.current;
        setProgressState({ loading: true, error: '', result: null });
        try {
          const data = await rpc('tracking_order', { id: String(id) });
          if (seq === reqRef.current) setProgressState({ loading: false, error: '', result: data.result });
        } catch (err) {
          if (seq === reqRef.current) setProgressState({ loading: false, error: (err && err.message) || String(err), result: null });
        }
      }
      useEffect(() => {
        let alive = true;
        setListState((s) => ({ ...s, loading: true, error: '' }));
        rpc('tracking_list', { page, size: 20, orderNumber: applied }).then((data) => {
          if (!alive) return;
          setListState({ loading: false, error: '', data });
          const rows = data && data.result && data.result.ok && data.result.data && Array.isArray(data.result.data.content) ? data.result.data.content : [];
          const chosen = rows.find((r) => r.shipmentId) || rows[0];
          if (chosen) {
            setSelectedId(String(chosen.id));
            void loadProgress(String(chosen.id));
          } else {
            reqRef.current += 1;
            setSelectedId('');
            setProgressState({ loading: false, error: '', result: null });
          }
        }).catch((err) => { if (alive) setListState({ loading: false, error: (err && err.message) || String(err), data: null }); });
        return () => { alive = false; };
      }, [page, applied, reload]);
      const data = listState.data || {};
      const res = data.result || null;
      const pageData = res && res.ok ? res.data : null;
      const rows = pageData && Array.isArray(pageData.content) ? pageData.content : [];
      const skyOk = data.status && data.status.sky && data.status.sky.configured;
      const pRes = progressState.result;
      const prog = pRes && pRes.ok ? pRes.data : null;
      return h('div', { className: 'otms-page-enter' },
        h(PageHead, { title: '在途跟踪' },
          h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/jusgo-booking-uat 查询 UAT 订舱单列表，筛选出已关联运单的订舱单并说明运输进度与节点状态。') }, 'AI 分析在途')),
        h('div', { className: 'otms-two-col' },
          h('div', { className: 'otms-panel' },
            h('div', { className: 'otms-panel-head' }, h('h3', null, '订舱单列表'), h('span', null, '优先展示已关联运单的订舱单')),
            h('form', { className: 'otms-form', style: { gridTemplateColumns: '1fr auto', marginBottom: '10px' }, onSubmit: (e) => { e.preventDefault(); setPage(0); setApplied(input.trim()); setReload((x) => x + 1); } },
              h('div', { className: 'otms-field' }, h('label', null, '按订舱单号筛选'), h('input', { className: 'otms-input', value: input, onChange: (e) => setInput(e.target.value), placeholder: '订舱单号' })),
              h('div', { className: 'otms-actions' }, h('button', { type: 'submit', className: 'otms-btn primary' }, '查询'))),
            listState.loading ? h(Spinner, { text: '正在读取订舱单…' }) : null,
            listState.error ? h(Note, { kind: 'error' }, '在途列表加载失败：' + listState.error) : null,
            !listState.loading && !listState.error ? h('div', null,
              h(ErrNote, { result: res, fallback: '无法读取订舱单列表' }),
              pageData && rows.length === 0 ? h('div', { className: 'otms-empty' }, '当前条件下没有订舱单。') : null,
              rows.length ? h('div', null,
                h('div', { className: 'otms-table-wrap' }, h('table', { className: 'otms-table' },
                  h('thead', null, h('tr', null, h('th', null, '订舱单号'), h('th', null, '状态'), h('th', null, '航线'), h('th', null, '运单'))),
                  h('tbody', null, rows.map((o) => {
                    const id = String(o.id);
                    return h('tr', { key: id, className: 'otms-row-click' + (selectedId === id ? ' otms-row-selected' : ''), onClick: () => { setSelectedId(id); void loadProgress(id); } },
                      h('td', null, h('div', { className: 'otms-strong otms-mono' }, textValue(o.orderNumber)), h('div', { className: 'otms-small otms-muted' }, fmtTime(o.etd))),
                      h('td', null, h(Badge, { code: o.status, map: BOOKING_STATUS })),
                      h('td', { className: 'otms-nowrap' }, textValue(o.portOfLoading) + ' → ' + textValue(o.portOfDischarge)),
                      h('td', null, o.shipmentId ? h('span', { className: 'otms-badge is-info' }, '已关联') : h('span', { className: 'otms-small otms-muted' }, '未关联')));
                  })))),
                h(Pager, { page: pageData.number || 0, totalPages: pageData.totalPages, totalElements: pageData.totalElements, onPage: (p) => setPage(Math.max(0, p)) })) : null) : null),
          h('div', { className: 'otms-panel' },
            h('div', { className: 'otms-panel-head' }, h('h3', null, '运输进度'), h('span', null, selectedId ? ('订舱单 ID ' + selectedId) : '请选择左侧订舱单')),
            !selectedId ? h('div', { className: 'otms-empty' }, '请选择左侧订舱单查看运输进度。') : null,
            progressState.loading ? h(Spinner, { text: '正在读取运输进度…' }) : null,
            progressState.error ? h(Note, { kind: 'error' }, '运输进度读取失败：' + progressState.error) : null,
            !progressState.loading && pRes && !pRes.ok ? h(Note, { kind: 'error' }, '运输进度读取失败：' + (pRes.message || '未知错误')) : null,
            !progressState.loading && prog ? h('div', null,
              h('div', { className: 'otms-panel-head', style: { marginBottom: '8px' } },
                h('div', null, h('span', { className: 'otms-strong', style: { fontSize: '15px' } }, textValue(prog.orderNumber)), h('span', { className: 'otms-muted', style: { marginLeft: '8px' } }, '进度 ' + numberValue(prog.overallProgress) + '%')),
                h(Badge, { code: prog.status, map: PROGRESS_STATUS })),
              h('div', { className: 'otms-progress', style: { marginBottom: '12px' } }, h('span', { style: { width: Math.max(0, Math.min(100, Number(prog.overallProgress) || 0)) + '%' } })),
              h('dl', { className: 'otms-detail-grid' },
                h(DetailItem, { label: '贸易条款' }, textValue(prog.tradeTerms)),
                h(DetailItem, { label: '航线' }, textValue(prog.portOfLoading) + ' → ' + textValue(prog.portOfDischarge)),
                h(DetailItem, { label: 'ETD / ETA' }, fmtTime(prog.etd) + ' / ' + fmtTime(prog.eta)),
                h(DetailItem, { label: '关联运单数' }, numberValue(prog.totalShipments)),
                h(DetailItem, { label: '节点统计' }, '完成 ' + numberValue(prog.totalCompletedNodes) + ' · 活跃 ' + numberValue(prog.totalActiveNodes) + ' · 风险 ' + numberValue(prog.totalAtRiskNodes) + ' · 延误 ' + numberValue(prog.totalDelayedNodes) + ' · 异常 ' + numberValue(prog.totalExceptionNodes))),
              (!prog.shipmentOverviews || prog.shipmentOverviews.length === 0) ? h('div', { className: 'otms-note is-warn' }, '该订舱单尚未关联运单（' + textValue(prog.status) + '）。') : null,
              (prog.shipmentOverviews || []).map((sh, idx) => h('div', { key: String(sh.shipmentId || idx), className: 'otms-shipment-card' },
                h('div', { className: 'otms-shipment-head' },
                  h('div', null, h('div', { className: 'otms-strong' }, textValue(sh.shipmentNumber || sh.shipmentId)), h('div', { className: 'otms-small otms-muted' }, '提单 ' + textValue(sh.blNumber) + ' · 船名 ' + textValue(sh.vesselName) + ' · 航次 ' + textValue(sh.voyageNumber))),
                  h(Badge, { code: sh.status, map: PROGRESS_STATUS })),
                h('div', { className: 'otms-progress', style: { marginBottom: '8px' } }, h('span', { style: { width: Math.max(0, Math.min(100, Number(sh.progress) || 0)) + '%' } })),
                h('div', { className: 'otms-small otms-muted' }, '进度 ' + numberValue(sh.progress) + '% · 节点 ' + numberValue(sh.completedNodes) + '/' + numberValue(sh.totalNodes) + ' 完成 · 风险 ' + numberValue(sh.atRiskNodes) + ' · 延误 ' + numberValue(sh.delayedNodes) + ' · 异常 ' + numberValue(sh.exceptionNodes)),
                h('div', { className: 'otms-small otms-muted', style: { marginTop: '4px' } }, 'ETD ' + fmtTime(sh.etd) + ' · ETA ' + fmtTime(sh.eta) + ' · ATD ' + fmtTime(sh.atd) + ' · ATA ' + fmtTime(sh.ata)),
                Array.isArray(sh.nodeSummaries) && sh.nodeSummaries.length ? h('div', { className: 'otms-node-list' },
                  h('div', { className: 'otms-node otms-node-head' }, h('div', null, '节点'), h('div', null, '状态'), h('div', null, '计划时间'), h('div', null, '实际时间'), h('div', null, '截止时间')),
                  sh.nodeSummaries.map((node, ni) => h(NodeRow, { key: (node.nodeCode || 'node') + '-' + ni, node }))) : h('div', { className: 'otms-small otms-muted', style: { marginTop: '8px' } }, '该运单未返回节点明细。'),
              h('div', { className: 'otms-subsection' },
                h('div', { className: 'otms-panel-head', style: { marginBottom: '6px' } }, h('h4', { style: { margin: 0, fontSize: '13px' } }, '天眼海运在途订阅（准时达智链 · UAT）'), h('span', { className: 'otms-badge ' + (skyOk ? 'is-ok' : 'is-warn') }, skyOk ? '授权已配置' : '未配置授权')),
                skyOk ? null : h('div', { className: 'otms-note is-warn' }, '尚未配置天眼 API Key（JUSDA_ICHIAN_API_KEY）。'),
                h('div', { className: 'otms-actions', style: { marginTop: '8px' } },
                  h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/jusda-ichian-platform 使用准时达智链平台，查询我的海运订阅，并说明各订阅的当前轨迹与风险。') }, skyOk ? '在对话中查询天眼海运订阅' : '去对话检查天眼配置')))))) : null)));
    }

    const SKY_NO_TYPE = { MASTER_BILL_NO: '主提单', BOOKING_NO: '订舱号', CONTAINER_NO: '箱号' };
    const SKY_RECEIVE_STATUS = { IN_COLLECTING: '采集中', SUCCEED: '采集成功', FAILED: '采集失败' };
    const SKY_QUICK_FILTERS = [['', '全部'], ['EXCEPTION', '运输异常'], ['ETA', '即将抵港'], ['AWAITING_LOADING', '等待装船'], ['AWAITING_PICKUP', '等待提货']];

    function parseSkyZone(zone) {
      const m = /^UTC([+-])(\d{1,2})(?::?(\d{2}))?$/i.exec(String(zone || '').trim());
      if (!m) return null;
      const sign = m[1] === '-' ? -1 : 1;
      return sign * (Number(m[2]) * 60 + Number(m[3] || 0));
    }

    function fmtSkyTime(value) {
      if (value === null || value === undefined || value === '') return '—';
      if (typeof value === 'number') return fmtTime(value);
      if (typeof value === 'object') {
        const zone = value.zone || '';
        if (typeof value.time === 'number') {
          const off = parseSkyZone(zone);
          if (off !== null) {
            const d = new Date(value.time + off * 60000);
            return d.toISOString().slice(0, 16).replace('T', ' ') + (zone ? '（' + zone + '）' : '');
          }
          return fmtTime(value.time) + (zone ? '（' + zone + '）' : '');
        }
        if (value.timeStr) return String(value.timeStr) + (zone ? '（' + zone + '）' : '');
      }
      return String(value);
    }

    function skyTypeLabel(type) {
      return SKY_NO_TYPE[type] || type || '号码';
    }

    function skyReceiveBadge(status, text) {
      const st = String(status || '').toUpperCase();
      const tone = st === 'SUCCEED' ? 'is-ok' : st === 'FAILED' ? 'is-danger' : st === 'IN_COLLECTING' ? 'is-warn' : 'is-neutral';
      return h('span', { className: 'otms-badge ' + tone, title: st || '' }, text || statusMap(SKY_RECEIVE_STATUS, st) || st || '—');
    }

    function listFromResult(result, keys) {
      if (!result || !result.ok) return [];
      const data = result.data;
      if (Array.isArray(data)) return data;
      if (data && typeof data === 'object') {
        for (const key of keys || []) {
          if (Array.isArray(data[key])) return data[key];
        }
      }
      return [];
    }

    function skyNo(rec) {
      if (!rec || typeof rec !== 'object') return '—';
      return rec.displayNo || rec.masterBillNo || rec.bookingNo || rec.containerNo || (rec.id ? String(rec.id) : '—');
    }

    function eventTitle(ev) {
      return ev.eventName || ev.milestoneName || ev.eventDesc || ev.name || ev.eventCode || ev.code || '运输事件';
    }

    function eventSub(ev) {
      if (ev.eventDesc && ev.eventName && ev.eventDesc !== ev.eventName) return ev.eventDesc;
      return ev.eventCode || ev.code || '';
    }

    function eventTime(ev) {
      return ev.time || ev.eventTime || ev.actualTime || ev.estTime || ev.estimateTime || ev.occurredTime || ev.lastUpdatedTime || null;
    }

    function eventKind(ev) {
      if (ev.isActual === true || ev.actual === true) return '实际';
      if (ev.isActual === false || ev.actual === false || ev.estimated === true) return '预计';
      return ev.timeType || ev.eventType || ev.type || '';
    }

    function eventPlace(ev) {
      return [ev.locationName || ev.location || ev.place || ev.portName || ev.portCode || ev.locationCode || '', ev.vesselName || ev.vessel || '', ev.voyage || ''].filter(Boolean).join(' · ');
    }

    function SkyMilestone({ label, place, ms }) {
      if (!ms || typeof ms !== 'object') return null;
      const rows = [];
      if (ms.actTime) rows.push(['实际', fmtSkyTime(ms.actTime)]);
      if (ms.estTime) rows.push(['预计', fmtSkyTime(ms.estTime)]);
      if (ms.oldEst) rows.push(['原预计', fmtSkyTime(ms.oldEst)]);
      if (!rows.length) rows.push(['时间', '未返回']);
      const vessel = [ms.vessel, ms.voyage].filter(Boolean).join(' / ');
      return h('div', { className: 'otms-milestone' },
        h('div', { className: 'otms-milestone-title' },
          h('span', null, label),
          h('span', { className: 'otms-badge ' + (ms.actTime ? 'is-ok' : 'is-neutral') }, textValue(ms.milestoneCode))),
        h('div', { className: 'otms-milestone-place' }, textValue(place), vessel ? ' · ' + vessel : ''),
        rows.map(([k, v]) => h('div', { className: 'otms-kv', key: k }, h('span', null, k), h('span', null, v))));
    }

    function SkyContainerCard({ container }) {
      const c = container || {};
      let events = [];
      if (Array.isArray(c.events)) events = c.events;
      else if (Array.isArray(c.eventList)) events = c.eventList;
      else if (c.milestoneName || c.eventDesc || c.time) events = [{ eventName: c.milestoneName, eventDesc: c.eventDesc, time: c.time }];
      const meta = [c.containerType, c.sealNo ? '封条 ' + c.sealNo : '', c.weight !== undefined && c.weight !== null ? '重量 ' + c.weight : ''].filter(Boolean).join(' · ');
      const eventRows = events.map((ev, i) => h('div', { key: i, className: 'otms-event-row' },
        h('span', null, h('div', { className: 'otms-strong' }, eventTitle(ev)), eventSub(ev) ? h('div', { className: 'otms-small otms-muted' }, eventSub(ev)) : null),
        h('span', null, fmtSkyTime(eventTime(ev))),
        h('span', null, [eventKind(ev), eventPlace(ev)].filter(Boolean).join(' · ') || '—')));
      return h('div', { className: 'otms-shipment-card' },
        h('div', { className: 'otms-shipment-head' },
          h('div', null, h('div', { className: 'otms-strong' }, textValue(c.containerNo)), h('div', { className: 'otms-small otms-muted' }, meta || '—')),
          skyReceiveBadge(null, c.currentStatus || c.latestStatus || c.status || '—')),
        events.length ? h('div', { className: 'otms-node-list' },
          h('div', { className: 'otms-event-row otms-event-head' }, h('span', null, '事件'), h('span', null, '时间（含时区）'), h('span', null, '实际/预计 · 地点')),
          eventRows) : h('div', { className: 'otms-small otms-muted', style: { marginTop: '6px' } }, '未返回该箱事件明细。'));
    }

    function SkyTrackingPage({ onLaunch, launching, skyConfigured }) {
      const [page, setPage] = useState(0);
      const [form, setForm] = useState({ billNo: '', containerNo: '', quickFilter: '' });
      const [applied, setApplied] = useState({ billNo: '', containerNo: '', quickFilter: '' });
      const [reload, setReload] = useState(0);
      const [listState, setListState] = useState({ loading: true, error: '', data: null });
      const [selectedId, setSelectedId] = useState('');
      const [selectedRecord, setSelectedRecord] = useState(null);
      const [detailState, setDetailState] = useState({ loading: false, error: '', data: null });
      const reqRef = useRef(0);

      async function loadDetail(id, record) {
        const seq = ++reqRef.current;
        setDetailState({ loading: true, error: '', data: null });
        try {
          const data = await rpc('sky_subscription_detail', { id: String(id) });
          if (seq === reqRef.current) setDetailState({ loading: false, error: '', data });
        } catch (err) {
          if (seq === reqRef.current) setDetailState({ loading: false, error: (err && err.message) || String(err), data: null });
        }
      }

      useEffect(() => {
        if (!skyConfigured) {
          setListState({ loading: false, error: '', data: null });
          return undefined;
        }
        let alive = true;
        setListState((s) => ({ ...s, loading: true, error: '' }));
        rpc('sky_subscriptions', { page, size: 10, billNo: applied.billNo, containerNo: applied.containerNo, quickFilter: applied.quickFilter }).then((data) => {
          if (!alive) return;
          setListState({ loading: false, error: '', data });
          const result = data && data.result;
          const rows = result && result.ok && result.data && Array.isArray(result.data.content) ? result.data.content : [];
          const chosen = rows[0] || null;
          if (chosen) {
            setSelectedId(String(chosen.id));
            setSelectedRecord(chosen);
            void loadDetail(String(chosen.id), chosen);
          } else {
            reqRef.current += 1;
            setSelectedId('');
            setSelectedRecord(null);
            setDetailState({ loading: false, error: '', data: null });
          }
        }).catch((err) => { if (alive) setListState({ loading: false, error: (err && err.message) || String(err), data: null }); });
        return () => { alive = false; };
      }, [page, applied, reload, skyConfigured]);

      function submit(e) {
        if (e && e.preventDefault) e.preventDefault();
        setPage(0);
        setApplied({ billNo: form.billNo.trim(), containerNo: form.containerNo.trim().toUpperCase(), quickFilter: form.quickFilter });
        setReload((x) => x + 1);
      }
      function reset() {
        setForm({ billNo: '', containerNo: '', quickFilter: '' });
        setPage(0);
        setApplied({ billNo: '', containerNo: '', quickFilter: '' });
        setReload((x) => x + 1);
      }

      const head = h(PageHead, { title: '在途跟踪 · 天眼' },
        h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/jusda-ichian-platform 使用准时达智链平台，查询我的海运订阅，并说明各订阅的当前轨迹、异常与待核实项。') }, 'AI 查询天眼海运订阅'));

      if (!skyConfigured) {
        return h('div', { className: 'otms-page-enter' },
          head,
          h('div', { className: 'otms-panel' },
            h('div', { className: 'otms-note is-warn' }, '尚未配置天眼 API Key（JUSDA_ICHIAN_API_KEY）。'),
            h('div', { className: 'otms-actions', style: { marginTop: '10px' } },
              h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/jusda-ichian-platform 使用准时达智链平台，查询我的海运订阅。') }, '去对话检查天眼授权'))));
      }

      const data = listState.data || {};
      const result = data.result || null;
      const pageData = result && result.ok ? result.data : null;
      const rows = pageData && Array.isArray(pageData.content) ? pageData.content : [];
      const sel = selectedRecord || {};
      const ds = detailState.data || {};
      const detailRes = ds.detail;
      const detail = detailRes && detailRes.ok ? detailRes.data : null;
      const containersRes = ds.containers;
      const warningsRes = ds.warnings;
      const trackRes = ds.trackDetail;
      const arrivalRes = ds.arrival;
      const trackData = trackRes && trackRes.ok ? trackRes.data : null;
      const arrivalData = arrivalRes && arrivalRes.ok && arrivalRes.data && typeof arrivalRes.data === 'object' && !Array.isArray(arrivalRes.data) ? arrivalRes.data : null;
      const containers = listFromResult(containersRes, ['containers']).length
        ? listFromResult(containersRes, ['containers'])
        : (Array.isArray(detail && detail.containers) ? detail.containers : (Array.isArray(sel.containers) ? sel.containers : []));
      const warnings = listFromResult(warningsRes, ['warnings']);
      const segments = (detail && Array.isArray(detail.voyageSegments) && detail.voyageSegments.length ? detail.voyageSegments : null)
        || (trackData && Array.isArray(trackData.voyageSegments) && trackData.voyageSegments.length ? trackData.voyageSegments : null)
        || (Array.isArray(sel.voyageSegments) ? sel.voyageSegments : []);
      const hasMilestones = sel.originCityMilestone || sel.polMilestone || sel.tpMilestone || sel.podMilestone || sel.destinationCityMilestone;
      const latestVessel = (sel.polMilestone && sel.polMilestone.vessel) || (detail && detail.vessel) || '';
      const latestVoyage = (sel.polMilestone && sel.polMilestone.voyage) || (detail && detail.voyage) || '';

      const searchForm = h('form', { className: 'otms-form', onSubmit: submit, style: { marginBottom: '12px' } },
        h('div', { className: 'otms-field' }, h('label', null, '提单号 / 订舱号（精确）'), h('input', { className: 'otms-input', value: form.billNo, onChange: (e) => setForm({ ...form, billNo: e.target.value }), placeholder: '如 181AY26C0750501J1' })),
        h('div', { className: 'otms-field' }, h('label', null, '箱号（精确）'), h('input', { className: 'otms-input', value: form.containerNo, onChange: (e) => setForm({ ...form, containerNo: e.target.value.toUpperCase() }), placeholder: '如 MTSU9646711' })),
        h('div', { className: 'otms-field' }, h('label', null, '快捷筛选'), h('select', { className: 'otms-select', value: form.quickFilter, onChange: (e) => setForm({ ...form, quickFilter: e.target.value }) }, SKY_QUICK_FILTERS.map(([value, label]) => h('option', { key: value, value }, label)))),
        h('div', { className: 'otms-actions' }, h('button', { type: 'submit', className: 'otms-btn primary', disabled: listState.loading }, listState.loading ? '查询中…' : '查询订阅'), h('button', { type: 'button', className: 'otms-btn', onClick: reset }, '重置')));

      const rowEls = rows.map((rec) => {
        const id = String(rec.id);
        const status = rec.dataReceivingStatus;
        const ms = rec.milestoneName || rec.eventDesc || '';
        const ev = rec.eventTime || rec.lastUpdatedTime || null;
        return h('tr', { key: id, className: 'otms-row-click' + (selectedId === id ? ' otms-row-selected' : ''), onClick: () => { setSelectedId(id); setSelectedRecord(rec); void loadDetail(id, rec); } },
          h('td', null, h('div', { className: 'otms-strong otms-mono' }, textValue(skyNo(rec))), h('div', { className: 'otms-small otms-muted' }, skyTypeLabel(rec.subscriptionNoType) + ' · ' + textValue(rec.carrierName || rec.carrierCode))),
          h('td', null, skyReceiveBadge(status)),
          h('td', { className: 'otms-nowrap' }, textValue(rec.polFiveCode || rec.pol) + ' → ' + textValue(rec.podFiveCode || rec.pod)),
          h('td', null, ms ? h('div', null, textValue(ms), rec.eventDesc && rec.eventDesc !== ms ? h('div', { className: 'otms-small otms-muted' }, textValue(rec.eventDesc)) : null, h('div', { className: 'otms-small otms-muted' }, fmtSkyTime(ev))) : h('span', { className: 'otms-muted' }, '—')));
      });

      const listPanel = h('div', { className: 'otms-panel' },
        h('div', { className: 'otms-panel-head' }, h('h3', null, '天眼海运订阅'), h('span', null, '共 ' + numberValue(pageData ? pageData.totalElements : null) + ' 条 · 第 ' + ((pageData && pageData.number !== undefined ? pageData.number : page) + 1) + ' / ' + numberValue(pageData ? pageData.totalPages : null) + ' 页')),
        searchForm,
        listState.loading ? h(Spinner, { text: '正在读取天眼海运订阅…' }) : null,
        listState.error ? h('div', null, h(Note, { kind: 'error' }, '天眼订阅列表加载失败：' + listState.error), h('div', { className: 'otms-actions', style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'otms-btn small', onClick: () => setReload((x) => x + 1) }, '重试'))) : null,
        !listState.loading && !listState.error ? h('div', null,
          result && !result.ok ? h(Note, { kind: 'error' }, '天眼订阅查询失败：' + (result.message || '未知错误')) : null,
          pageData && rows.length === 0 ? h('div', { className: 'otms-empty' }, '暂无天眼海运订阅。') : null,
          rows.length ? h('div', null,
            h('div', { className: 'otms-table-wrap' }, h('table', { className: 'otms-table' },
              h('thead', null, h('tr', null, h('th', null, '号码 / 类型 / 船公司'), h('th', null, '采集状态'), h('th', null, '起运港 → 目的港'), h('th', null, '最新事件 / 时间'))),
              h('tbody', null, rowEls))),
            h(Pager, { page: (pageData && pageData.number !== undefined) ? pageData.number : page, totalPages: pageData ? pageData.totalPages : 1, totalElements: pageData ? pageData.totalElements : 0, onPage: (p) => setPage(Math.max(0, p)) })) : null) : null);

      let detailContent = null;
      if (!selectedId) {
        detailContent = h('div', { className: 'otms-empty' }, '请选择左侧天眼海运订阅读取轨迹详情。');
      } else if (detailState.loading) {
        detailContent = h(Spinner, { text: '正在读取天眼订阅详情、集装箱事件与预警…' });
      } else if (detailState.error) {
        detailContent = h(Note, { kind: 'error' }, '天眼详情读取失败：' + detailState.error);
      } else {
        const summaryItems = [
          ['号码 / 类型', textValue(skyNo(sel)) + ' · ' + skyTypeLabel(sel.subscriptionNoType)],
          ['承运人', [sel.carrierName, sel.carrierCode].filter(Boolean).join(' / ') || '—'],
          ['采集状态', skyReceiveBadge(sel.dataReceivingStatus || (detail && detail.dataReceivingStatus))],
          ['最新事件', [sel.milestoneName, sel.eventDesc].filter(Boolean).join(' · ') || '—'],
          ['最新事件时间', fmtSkyTime(sel.eventTime)],
          ['最近更新时间', fmtTime(sel.lastUpdatedTime)],
          ['起运港 → 目的港', textValue(sel.pol || sel.polFiveCode) + ' → ' + textValue(sel.pod || sel.podFiveCode)],
          ['船名 / 航次', [latestVessel, latestVoyage].filter(Boolean).join(' / ') || '—'],
          ['ETA', sel.eta ? fmtSkyTime(sel.eta) : (detail && detail.eta ? fmtSkyTime(detail.eta) : '—')],
          ['主提单号', textValue(sel.masterBillNo || (detail && detail.masterBillNo))],
          ['订舱号', textValue(sel.bookingNo || (detail && detail.bookingNo))],
          ['箱号', textValue(sel.containerNo || (Array.isArray(sel.containers) && sel.containers[0] ? sel.containers[0].containerNo : ''))],
        ];
        if (sel.dataReceivingStatus === 'FAILED' || sel.errorCode || sel.errorMsg) summaryItems.push(['采集失败原因', [sel.errorCode, sel.errorMsg].filter(Boolean).join(' · ') || '—']);
        const summaryGrid = h('dl', { className: 'otms-detail-grid' }, summaryItems.map(([label, value], i) => h(DetailItem, { key: label + i, label }, value)));

        const detailErrorNote = (detailRes && !detailRes.ok) ? h(Note, { kind: 'warn' }, 'V1 订阅详情读取失败：' + (detailRes.message || '未知错误') + '。以下优先展示订阅列表已返回的摘要与其他可用只读接口。') : null;
        const arrivalNote = arrivalData && (arrivalData.arrivalStatus || arrivalData.mainTime || arrivalData.etaChangeCount !== undefined) ? h('div', { className: 'otms-note' },
          '到港分析：' + [arrivalData.arrivalStatus ? '状态 ' + arrivalData.arrivalStatus : '', arrivalData.mainTimeType ? '口径 ' + arrivalData.mainTimeType : '', arrivalData.mainTime ? fmtSkyTime(arrivalData.mainTime) : '', arrivalData.etaChangeCount !== undefined ? 'ETA 变更 ' + arrivalData.etaChangeCount + ' 次' : ''].filter(Boolean).join(' · ')) : null;

        const milestoneBlock = hasMilestones ? h('div', { className: 'otms-subsection' },
          h('h4', null, '关键里程碑'),
          h('div', { className: 'otms-milestone-grid' },
            h(SkyMilestone, { label: '起运地', place: sel.originCityCode, ms: sel.originCityMilestone }),
            h(SkyMilestone, { label: '起运港', place: sel.pol || sel.polFiveCode, ms: sel.polMilestone }),
            h(SkyMilestone, { label: '中转港', place: sel.tp || sel.potFiveCode, ms: sel.tpMilestone }),
            h(SkyMilestone, { label: '目的港', place: sel.pod || sel.podFiveCode, ms: sel.podMilestone }),
            h(SkyMilestone, { label: '目的地', place: sel.destinationCityCode || sel.poeFiveCode, ms: sel.destinationCityMilestone }))) : null;

        const segmentBlock = segments.length ? h('div', { className: 'otms-subsection' },
          h('h4', null, '航段 / 船名航次（' + segments.length + '）'),
          h('div', { className: 'otms-table-wrap' }, h('table', { className: 'otms-table' },
            h('thead', null, h('tr', null, h('th', null, '序号'), h('th', null, '起运港'), h('th', null, '目的港'), h('th', null, '船名'), h('th', null, '航次'), h('th', null, 'IMO'), h('th', null, 'MMSI'))),
            h('tbody', null, segments.map((s, i) => h('tr', { key: i },
              h('td', null, textValue(s.sequence)),
              h('td', null, textValue(s.fromPortCode || s.polCode || s.pol)),
              h('td', null, textValue(s.toPortCode || s.podCode || s.pod)),
              h('td', null, textValue(s.vessel)),
              h('td', null, textValue(s.voyage)),
              h('td', null, textValue(s.imo)),
              h('td', null, textValue(s.mmsi)))))))) : null;

        const containersBlock = h('div', { className: 'otms-subsection' },
          h('h4', null, '集装箱与事件时间线（' + containers.length + ' 箱）'),
          containersRes && !containersRes.ok ? h(Note, { kind: 'warn' }, '集装箱事件接口暂不可用：' + (containersRes.message || '未知错误') + '，以下使用订阅列表/V1 返回的箱信息。') : null,
          containers.length ? containers.map((c, i) => h(SkyContainerCard, { key: (c && c.containerNo) || i, container: c })) : h('div', { className: 'otms-note' }, '未返回集装箱 / 事件明细。'));

        const warningBlock = h('div', { className: 'otms-subsection' },
          h('h4', null, '预警历史（' + warnings.length + '）'),
          warningsRes && !warningsRes.ok ? h(Note, { kind: 'warn' }, '预警历史接口暂不可用：' + (warningsRes.message || '未知错误')) : null,
          warnings.length ? h('div', { className: 'otms-table-wrap' }, h('table', { className: 'otms-table' },
            h('thead', null, h('tr', null, h('th', null, '预警名称'), h('th', null, '编码'), h('th', null, '时间'), h('th', null, '箱号'), h('th', null, '当前/历史'))),
            h('tbody', null, warnings.map((w, i) => h('tr', { key: i },
              h('td', null, textValue(w.eventName || w.name || w.warningName)),
              h('td', null, textValue(w.eventCode || w.code)),
              h('td', { className: 'otms-nowrap' }, fmtSkyTime(w.eventTime || w.time)),
              h('td', null, Array.isArray(w.containerNos) ? w.containerNos.join('、') : textValue(w.containerNos)),
              h('td', null, w.current === true ? '当前' : w.current === false ? '历史' : '—')))))) : h('div', { className: 'otms-note' }, '未返回预警历史。'));

        detailContent = h('div', null,
          h('div', { className: 'otms-panel-head', style: { marginBottom: '8px' } },
            h('div', null, h('span', { className: 'otms-strong', style: { fontSize: '15px' } }, textValue(skyNo(sel))), h('span', { className: 'otms-muted', style: { marginLeft: '8px' } }, '订阅 ID ' + selectedId)),
            skyReceiveBadge(sel.dataReceivingStatus || (detail && detail.dataReceivingStatus))),
          detailErrorNote, arrivalNote,
          summaryGrid,
          milestoneBlock,
          segmentBlock,
          containersBlock,
          warningBlock);
      }

      const detailPanel = h('div', { className: 'otms-panel' },
        h('div', { className: 'otms-panel-head' }, h('h3', null, '天眼追踪详情'), h('span', null, selectedId ? ('订阅 ID ' + selectedId) : '请选择左侧订阅')),
        detailContent);

      const body = !listState.loading && !listState.error ? h('div', { className: 'otms-two-col' }, listPanel, detailPanel) : listPanel;
      return h('div', { className: 'otms-page-enter' }, head, body);
    }

    function TrackingPage({ onLaunch, launching }) {
      const [source, setSource] = useState('');
      const [status, setStatus] = useState(null);
      useEffect(() => {
        let alive = true;
        rpc('status').then((st) => {
          if (!alive) return;
          setStatus(st);
          setSource(st && st.sky && st.sky.configured ? 'sky' : 'booking');
        }).catch(() => {
          if (!alive) return;
          setStatus(null);
          setSource('booking');
        });
        return () => { alive = false; };
      }, []);
      if (!source) return h('div', { className: 'otms-page-enter' }, h(Spinner, { text: '正在检查在途数据源授权状态…' }));
      const skyOk = Boolean(status && status.sky && status.sky.configured);
      const sourceBar = h('div', { className: 'otms-panel', style: { padding: '10px 14px', marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
        h('div', { className: 'otms-strong' }, '数据源'),
        h('div', { className: 'otms-seg', role: 'group', 'aria-label': '在途跟踪数据源' },
          h('button', { type: 'button', className: 'otms-seg-btn' + (source === 'sky' ? ' is-active' : ''), onClick: () => setSource('sky') }, skyOk ? '天眼数据' : '天眼数据（未配置）'),
          h('button', { type: 'button', className: 'otms-seg-btn' + (source === 'booking' ? ' is-active' : ''), onClick: () => setSource('booking') }, '订舱进度')));
      const body = source === 'sky'
        ? h(SkyTrackingPage, { onLaunch, launching, skyConfigured: skyOk })
        : h(BookingTrackingPage, { onLaunch, launching });
      return h('div', { className: 'otms-page-enter' }, sourceBar, body);
    }

    function defaultScheduleForm() {
      const d = new Date(Date.now() + 7 * 24 * 3600 * 1000);
      const p = (n) => String(n).padStart(2, '0');
      return { pol: 'CNSHA', pod: 'USLAX', etd: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), weeksOut: '4', transit: 'direct', carrier: '' };
    }

    function SchedulePage({ onLaunch, launching }) {
      const [form, setForm] = useState(() => defaultScheduleForm());
      const [query, setQuery] = useState(() => ({ form: defaultScheduleForm(), page: 0, nonce: 0 }));
      const [state, setState] = useState({ loading: true, error: '', data: null });
      const [detail, setDetail] = useState({ open: false, loading: false, code: '', result: null });
      const reqRef = useRef(0);
      useEffect(() => {
        let alive = true;
        setState((s) => ({ ...s, loading: true, error: '' }));
        const f = query.form;
        rpc('schedule_search', { pol: f.pol, pod: f.pod, etd: f.etd, weeksOut: Number(f.weeksOut), transit: f.transit, carrier: f.carrier, page: query.page, size: 10 })
          .then((data) => { if (alive) setState({ loading: false, error: '', data }); })
          .catch((err) => { if (alive) setState({ loading: false, error: (err && err.message) || String(err), data: null }); });
        return () => { alive = false; };
      }, [query]);
      function submit(e) {
        e.preventDefault();
        setQuery({ form: { ...form }, page: 0, nonce: Date.now() });
      }
      async function openDetail(code) {
        setDetail({ open: true, loading: true, code: String(code), result: null });
        const seq = ++reqRef.current;
        try {
          const data = await rpc('schedule_detail', { solutionCode: String(code) });
          if (seq === reqRef.current) setDetail({ open: true, loading: false, code: String(code), result: data.result });
        } catch (err) {
          if (seq === reqRef.current) setDetail({ open: true, loading: false, code: String(code), result: { ok: false, message: (err && err.message) || String(err) } });
        }
      }
      const data = state.data || {};
      const res = data.result || null;
      const pageData = res && res.ok ? res.data : null;
      const rows = pageData && Array.isArray(pageData.content) ? pageData.content : [];
      const d = detail.result && detail.result.ok ? detail.result.data : null;
      return h('div', { className: 'otms-page-enter' },
        h(PageHead, { title: '船期查询' },
          h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/jusgo-schedule-uat 查询上海（CNSHA）到洛杉矶（USLAX）接下来两周的直达船期，并比较最早到达的船期。') }, 'AI 帮我查船期')),
        h('div', { className: 'otms-panel' },
          h('form', { className: 'otms-form', onSubmit: submit, style: { marginBottom: '14px' } },
            h('div', { className: 'otms-field' }, h('label', null, '起运港（五字码）'), h('input', { className: 'otms-input', value: form.pol, onChange: (e) => setForm({ ...form, pol: e.target.value.toUpperCase() }), placeholder: 'CNSHA' })),
            h('div', { className: 'otms-field' }, h('label', null, '目的港（五字码）'), h('input', { className: 'otms-input', value: form.pod, onChange: (e) => setForm({ ...form, pod: e.target.value.toUpperCase() }), placeholder: 'USLAX' })),
            h('div', { className: 'otms-field' }, h('label', null, '开船日期'), h('input', { className: 'otms-input', type: 'date', value: form.etd, onChange: (e) => setForm({ ...form, etd: e.target.value }) })),
            h('div', { className: 'otms-field' }, h('label', null, '周数窗口'), h('select', { className: 'otms-select', value: form.weeksOut, onChange: (e) => setForm({ ...form, weeksOut: e.target.value }) }, ['1', '2', '3', '4', '5', '6', '7', '8'].map((w) => h('option', { key: w, value: w }, w + ' 周')))),
            h('div', { className: 'otms-field' }, h('label', null, '直达 / 中转'), h('select', { className: 'otms-select', value: form.transit, onChange: (e) => setForm({ ...form, transit: e.target.value }) }, h('option', { value: '' }, '全部'), h('option', { value: 'direct' }, '直达'), h('option', { value: 'transit' }, '中转'))),
            h('div', { className: 'otms-field' }, h('label', null, '船公司（可选）'), h('input', { className: 'otms-input', value: form.carrier, onChange: (e) => setForm({ ...form, carrier: e.target.value.toUpperCase() }), placeholder: '如 EGLV / OOLU' })),
            h('div', { className: 'otms-actions' }, h('button', { type: 'submit', className: 'otms-btn primary', disabled: state.loading }, state.loading ? '查询中…' : '查询船期'))),
          state.loading ? h(Spinner, { text: '正在查询 JusGo UAT 船期…' }) : null,
          state.error ? h('div', null, h(Note, { kind: 'error' }, '船期查询失败：' + state.error), h('div', { className: 'otms-actions', style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'otms-btn small', onClick: () => setQuery((q) => ({ ...q, nonce: Date.now() })) }, '重试'))) : null,
          !state.loading && !state.error ? h('div', null,
            h(ErrNote, { result: res, fallback: '无法查询船期' }),
            pageData && rows.length === 0 ? h('div', { className: 'otms-empty' }, '当前条件下没有查询到船期。') : null,
            rows.length ? h('div', null,
              h('div', { className: 'otms-table-wrap' }, h('table', { className: 'otms-table' },
                h('thead', null, h('tr', null, h('th', null, '船司 / 航线'), h('th', null, '船名 / 航次'), h('th', null, '起运港 → 目的港'), h('th', null, 'ETD'), h('th', null, 'ETA'), h('th', null, '航程'), h('th', null, '直达 / 中转'), h('th', null, '截关(CY)'), h('th', null, '方案编码'))),
                h('tbody', null, rows.map((s, i) => h('tr', { key: s.solutionCode || i, className: 'otms-row-click', onClick: () => openDetail(s.solutionCode) },
                  h('td', null, h('div', { className: 'otms-strong' }, textValue(s.carrierCode || s.scac)), h('div', { className: 'otms-small otms-muted' }, textValue(s.displayName || s.routeCode))),
                  h('td', null, textValue(s.vessel), h('div', { className: 'otms-small otms-muted' }, textValue(s.voyage))),
                  h('td', { className: 'otms-nowrap' }, textValue(s.polCode || s.pol) + ' → ' + textValue(s.podCode || s.pod)),
                  h('td', { className: 'otms-nowrap' }, fmtTime(s.etd)),
                  h('td', { className: 'otms-nowrap' }, fmtTime(s.eta)),
                  h('td', { className: 'otms-nowrap' }, numberValue(s.transitTime) + ' 天'),
                  h('td', null, Number(s.isTransit) === 0 || s.transit === 0 ? h('span', { className: 'otms-badge is-ok' }, '直达') : h('span', { className: 'otms-badge is-warn' }, '中转')),
                  h('td', { className: 'otms-nowrap' }, fmtTime(s.cyCutoff)),
                  h('td', null, h('span', { className: 'otms-mono' }, textValue(s.solutionCode)))))))),
              h(Pager, { page: pageData.number || query.page, totalPages: pageData.totalPages, totalElements: pageData.totalElements, onPage: (p) => setQuery((q) => ({ ...q, page: Math.max(0, p) })) })) : null) : null),
        detail.open ? h(Modal, {
          title: '船期方案详情' + (d ? ' · ' + d.vessel + ' ' + d.voyage : ''),
          subtitle: '方案编码 ' + detail.code + ' · JusGo UAT',
          onClose: () => { reqRef.current += 1; setDetail({ open: false, loading: false, code: '', result: null }); },
          footer: d ? h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/jusgo-schedule-uat 请详细说明船期方案 ' + d.solutionCode + ' 的航段、共舱、截点与适合性，并提示需要注意的风险。') }, '在对话中分析此船期') : null,
        },
        detail.loading ? h(Spinner, { text: '正在读取船期详情…' }) : null,
        !detail.loading && detail.result && !detail.result.ok ? h(Note, { kind: 'error' }, '船期详情读取失败：' + (detail.result.message || '未知错误')) : null,
        d ? h('div', null,
          h('dl', { className: 'otms-detail-grid' },
            h(DetailItem, { label: '船司 / 航线' }, textValue(d.carrierCode || d.scac) + ' · ' + textValue(d.displayName || d.routeCode)),
            h(DetailItem, { label: '船名 / 航次' }, textValue(d.vessel) + ' / ' + textValue(d.voyage)),
            h(DetailItem, { label: '起运港' }, textValue(d.polCode) + ' · ' + textValue(d.polName) + ' · ' + textValue(d.polTerminalCn || d.polTerminal)),
            h(DetailItem, { label: '目的港' }, textValue(d.podCode) + ' · ' + textValue(d.podName) + ' · ' + textValue(d.podTerminalCn || d.podTerminal)),
            h(DetailItem, { label: 'ETD' }, fmtTime(d.etd) + ' （时区 UTC' + textValue(d.polTimeZone) + '）'),
            h(DetailItem, { label: 'ETA' }, fmtTime(d.eta) + ' （时区 UTC' + textValue(d.podTimeZone) + '）'),
            h(DetailItem, { label: 'ATD / ATA' }, fmtTime(d.atd) + ' / ' + fmtTime(d.ata)),
            h(DetailItem, { label: '静态排期 ETD / ETA' }, fmtTime(d.staticEtd) + ' / ' + fmtTime(d.staticEta)),
            h(DetailItem, { label: '航程 / 总时长' }, numberValue(d.transitTime) + ' 天 / ' + numberValue(d.totalDuration) + ' 天'),
            h(DetailItem, { label: '直达 / 中转' }, Number(d.transit) === 0 ? '直达' : '中转'),
            h(DetailItem, { label: '截关(CY)' }, fmtTime(d.cyCutoff)),
            h(DetailItem, { label: 'VGM / SI 截止' }, fmtTime(d.vgmCutoff) + ' / ' + fmtTime(d.siCutoff)),
            h(DetailItem, { label: '状态 / 数据来源' }, textValue(d.status) + ' · ' + textValue(d.dataSource)),
            h(DetailItem, { label: '更新时间' }, fmtTime(d.updateTime)),
            h(DetailItem, { label: '方案编码' }, h('span', { className: 'otms-mono' }, textValue(d.solutionCode))),
            h(DetailItem, { label: '方案描述' }, textValue(d.solutionDescription))),
          Array.isArray(d.shareCabins) && d.shareCabins.length ? h('div', { className: 'otms-subsection' }, h('h4', null, '共舱船司 / 航线'), h('div', { className: 'otms-chip-list' }, d.shareCabins.map((c, i) => h('span', { key: i, className: 'otms-chip' }, textValue(c.carrier) + ' · ' + textValue(c.routeCode || c.displayName))))) : null,
          Array.isArray(d.transits) && d.transits.length ? h('div', { className: 'otms-subsection' }, h('h4', null, '中转港 / 航段（' + d.transits.length + '）'), h('div', { className: 'otms-table-wrap' }, h('table', { className: 'otms-table' },
            h('tbody', null, d.transits.map((t, i) => h('tr', { key: i }, h('td', null, JSON.stringify(t).slice(0, 400))))))) ) : null) : null) : null);
    }

    function ExceptionsPage({ onLaunch, launching }) {
      const [state, setState] = useState({ loading: true, error: '', data: null });
      const [reload, setReload] = useState(0);
      const [selectedId, setSelectedId] = useState('');
      const [detailState, setDetailState] = useState({ loading: false, error: '', detail: null, alerts: null });
      const reqRef = useRef(0);
      async function loadDetail(id) {
        const seq = ++reqRef.current;
        setDetailState({ loading: true, error: '', detail: null, alerts: null });
        try {
          const data = await rpc('exception_detail', { id: String(id) });
          if (seq === reqRef.current) setDetailState({ loading: false, error: '', detail: data.detail, alerts: data.alertNodes });
        } catch (err) {
          if (seq === reqRef.current) setDetailState({ loading: false, error: (err && err.message) || String(err), detail: null, alerts: null });
        }
      }
      useEffect(() => {
        let alive = true;
        setState((s) => ({ ...s, loading: true, error: '' }));
        rpc('exceptions').then((data) => {
          if (!alive) return;
          setState({ loading: false, error: '', data });
          const rows = data.candidates && data.candidates.ok && data.candidates.data && Array.isArray(data.candidates.data.content) ? data.candidates.data.content : [];
          const chosen = rows.find((r) => r.shipmentId) || rows[0];
          if (chosen) {
            setSelectedId(String(chosen.id));
            void loadDetail(String(chosen.id));
          } else {
            reqRef.current += 1;
            setSelectedId('');
            setDetailState({ loading: false, error: '', detail: null, alerts: null });
          }
        }).catch((err) => { if (alive) setState({ loading: false, error: (err && err.message) || String(err), data: null }); });
        return () => { alive = false; };
      }, [reload]);
      const data = state.data || {};
      const sc = data.statusCounts && data.statusCounts.ok ? data.statusCounts.data : null;
      const bs = data.stats && data.stats.ok ? data.stats.data : null;
      const candidates = data.candidates || null;
      const rows = candidates && candidates.ok && candidates.data && Array.isArray(candidates.data.content) ? candidates.data.content : [];
      const detailRes = detailState.detail;
      const detail = detailRes && detailRes.ok ? detailRes.data : null;
      const alertsRes = detailState.alerts;
      const alerts = alertsRes && alertsRes.ok ? alertsRes.data : null;
      const nodes = alerts && Array.isArray(alerts.businessNodes) ? alerts.businessNodes : [];
      const flagged = nodes.filter((n) => {
        const st = String(n.nodeStatus || '').toUpperCase();
        return ['AT_RISK', 'DELAYED', 'EXCEPTION', 'OVERDUE'].includes(st) || n.overdue === true;
      });
      const head = h(PageHead, { title: '异常中心' },
        h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/jusgo-booking-uat 查询 UAT 异常订舱单与预警信息，列出状态、预警标题、航线与需要核实的项。') }, 'AI 分析异常订舱单'));

      const kpis = h('div', { className: 'otms-kpis' },
        h(Kpi, { label: '异常订舱单', value: sc ? sc.exceptionCount : '—', sub: '状态 = EXCEPTION' }),
        h(Kpi, { label: '当日待处理预警', value: bs ? bs.todayPendingWarningAlertCount : '—', sub: '订舱统计概览' }),
        h(Kpi, { label: '带预警/异常候选', value: candidates && candidates.ok ? rows.length : '—', sub: candidates && candidates.ok ? ('扫描最近 ' + numberValue(candidates.data.sourceRowCount) + ' 条订舱单') : '候选列表暂不可用' }),
        h(Kpi, { label: '全部订舱单', value: sc ? sc.totalCount : '—', sub: sc ? ('在途 ' + numberValue(sc.inTransitCount) + ' · 已关闭 ' + numberValue(sc.closedCount)) : '' }));

      const candidateRows = rows.map((o) => {
        const id = String(o.id);
        return h('tr', { key: id, className: 'otms-row-click' + (selectedId === id ? ' otms-row-selected' : ''), onClick: () => { setSelectedId(id); void loadDetail(id); } },
          h('td', null, h('div', { className: 'otms-strong otms-mono' }, textValue(o.orderNumber)), h('div', { className: 'otms-small otms-muted' }, fmtTime(o.lastUpdateTime))),
          h('td', null, h(Badge, { code: o.status, map: BOOKING_STATUS })),
          h('td', null, o.alertTitle ? h('div', { style: { color: 'var(--dsw-alias-state-warn-primary, #b7740d)', fontWeight: 600 } }, textValue(o.alertTitle)) : h('span', { className: 'otms-muted' }, '—'), o.alertLevel ? h('div', { className: 'otms-small otms-muted' }, textValue(o.alertLevel)) : null),
          h('td', { className: 'otms-nowrap' }, textValue(o.portOfLoading) + ' → ' + textValue(o.portOfDischarge)),
          h('td', null, textValue(o.carrierName || o.carrierCode), h('div', { className: 'otms-small otms-muted' }, textValue(o.vesselName))));
      });

      const candidatesPanel = h('div', { className: 'otms-panel' },
        h('div', { className: 'otms-panel-head' }, h('h3', null, '预警 / 异常订舱单'), h('span', null, '来自最近订舱单的 alertTitle / EXCEPTION 状态')),
        h(ErrNote, { result: candidates, fallback: '无法读取异常候选列表' }),
        rows.length === 0
          ? h('div', { className: 'otms-empty' }, '当前最近订舱单中未返回带预警或异常的记录。')
          : h('div', { className: 'otms-table-wrap' },
            h('table', { className: 'otms-table' },
              h('thead', null, h('tr', null, h('th', null, '订舱单号'), h('th', null, '状态'), h('th', null, '预警标题'), h('th', null, '航线'), h('th', null, '船司 / 船名'))),
              h('tbody', null, candidateRows))));

      let flaggedBlock = null;
      if (alertsRes && !alertsRes.ok) {
        flaggedBlock = h(Note, { kind: 'warn' }, '节点预警暂不可用：' + (alertsRes.message || '未知错误') + '。');
      } else if (flagged.length) {
        flaggedBlock = h('div', { className: 'otms-node-list' },
          h('div', { className: 'otms-node otms-node-head' }, h('div', null, '节点'), h('div', null, '状态'), h('div', null, '计划时间'), h('div', null, '实际时间'), h('div', null, '截止时间')),
          flagged.map((node, i) => h(NodeRow, { key: (node.nodeCode || 'node') + '-' + i, node })));
      } else {
        flaggedBlock = h('div', { className: 'otms-note' }, '未返回风险节点（共 ' + nodes.length + ' 个节点）。');
      }

      const timelineBlock = detail && Array.isArray(detail.statusTimeline) && detail.statusTimeline.length
        ? h('div', { className: 'otms-subsection' },
          h('h4', null, '状态时间线'),
          h('div', { className: 'otms-chip-list' }, detail.statusTimeline.map((s, i) => h('span', { key: i, className: 'otms-chip' },
            h(Badge, { code: s.status, map: BOOKING_STATUS }),
            h('span', { style: { marginLeft: '6px' } }, fmtTime(s.occurredTime))))))
        : null;

      const alertSummary = alerts && alerts.shipmentNumber
        ? h('div', { className: 'otms-small otms-muted', style: { marginTop: '8px' } }, '节点所属运单：' + textValue(alerts.shipmentNumber) + ' · 提单 ' + textValue(alerts.blNumber) + ' · ' + textValue(alerts.carrierName) + ' · ' + textValue(alerts.vesselName))
        : null;

      const detailBody = !detail ? null : h('div', null,
        detail.alertTitle ? h('div', { className: 'otms-alert-box', style: { marginBottom: '12px' } },
          h('strong', null, '订单预警：' + detail.alertTitle + (detail.alertLevel ? '（' + detail.alertLevel + '）' : ''))) : null,
        h('dl', { className: 'otms-detail-grid' },
          h(DetailItem, { label: '订舱单号' }, h('span', { className: 'otms-mono' }, textValue(detail.orderNumber))),
          h(DetailItem, { label: '状态 / 子状态' }, h(Badge, { code: detail.status, map: BOOKING_STATUS }), detail.subStatus ? h('div', { className: 'otms-small otms-muted', style: { marginTop: '4px' } }, detail.subStatus + ' · ' + statusMap(SUB_STATUS, detail.subStatus)) : null),
          h(DetailItem, { label: '托运人' }, textValue(detail.shipperName)),
          h(DetailItem, { label: '货代' }, textValue(detail.forwarderName)),
          h(DetailItem, { label: '航线' }, textValue(detail.portOfLoading) + ' → ' + textValue(detail.portOfDischarge)),
          h(DetailItem, { label: 'ETD / ETA' }, fmtTime(detail.etd) + ' / ' + fmtTime(detail.eta)),
          h(DetailItem, { label: '船名 / 航次' }, [detail.vesselName, detail.voyageNumber].filter(Boolean).join(' / ') || '—'),
          h(DetailItem, { label: '关联运单 ID' }, textValue(detail.shipmentId))),
        timelineBlock,
        h('div', { className: 'otms-subsection' },
          h('h4', null, '风险/异常节点（' + flagged.length + '）'),
          flaggedBlock,
          alertSummary),
        h('div', { className: 'otms-actions', style: { marginTop: '12px' } },
          h('button', { type: 'button', className: 'otms-btn small', disabled: launching, onClick: () => onLaunch('/jusgo-booking-uat 请查询订舱单 ' + detail.orderNumber + ' 的详情、节点预警与异常信息，逐项说明依据、待核实项与建议（只读）。') }, '在对话中分析此异常')));

      const detailPanel = h('div', { className: 'otms-panel' },
        h('div', { className: 'otms-panel-head' }, h('h3', null, '异常详情与风险节点'), h('span', null, selectedId ? ('订舱单 ID ' + selectedId) : '请选择左侧订舱单')),
        !selectedId ? h('div', { className: 'otms-empty' }, '请选择左侧带预警或异常的订舱单查看详情。') : null,
        detailState.loading ? h(Spinner, { text: '正在读取订舱单与节点预警…' }) : null,
        detailState.error ? h(Note, { kind: 'error' }, '异常详情读取失败：' + detailState.error) : null,
        !detailState.loading && detailRes && !detailRes.ok ? h(Note, { kind: 'error' }, '订舱单详情读取失败：' + (detailRes.message || '未知错误')) : null,
        detailBody);

      const pageBody = !state.loading && !state.error
        ? h('div', null, kpis, h('div', { className: 'otms-two-col' }, candidatesPanel, detailPanel))
        : null;

      return h('div', { className: 'otms-page-enter' },
        head,
        state.loading ? h(Spinner, { text: '正在读取订舱异常与预警数据…' }) : null,
        state.error ? h('div', null, h(Note, { kind: 'error' }, '异常数据加载失败：' + state.error), h('div', { className: 'otms-actions', style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'otms-btn small', onClick: () => setReload((x) => x + 1) }, '重试'))) : null,
        pageBody);

    }

    function BrandMark() {
      return h('svg', { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M3 17h18l-2.2 3H5.2L3 17Z' }),
        h('path', { d: 'M6 17V9h12v8M9 9V6h6v3' }),
        h('path', { d: 'M4 21c1.4 0 2.1-.8 2.8-1.5M9.2 21c1.4 0 2.1-.8 2.8-1.5M14.4 21c1.4 0 2.1-.8 2.8-1.5M19.6 21c1.1 0 1.7-.5 2.4-1.2' }));
    }

    function SidebarIcon(props) {
      const size = (props && props.size) || 22;
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M3 17h18l-2.2 3H5.2L3 17Z' }),
        h('path', { d: 'M6 17V9h12v8M9 9V6h6v3' }),
        h('path', { d: 'M4 21c1.4 0 2.1-.8 2.8-1.5M9.2 21c1.4 0 2.1-.8 2.8-1.5M14.4 21c1.4 0 2.1-.8 2.8-1.5' }));
    }

    const TABS = [
      { id: 'home', label: '工作台' },
      { id: 'plans', label: '运输计划' },
      { id: 'bookings', label: '订舱协同' },
      { id: 'tracking', label: '在途跟踪' },
      { id: 'schedule', label: '船期查询' },
      { id: 'exceptions', label: '异常中心' },
    ];

    function Panel({ ctx }) {
      const [tab, setTab] = useState('home');
      const [prompt, setPrompt] = useState('');
      const [launching, setLaunching] = useState(false);
      const [launchNotice, setLaunchNotice] = useState('');
      const [authOpen, setAuthOpen] = useState(false);
      const [authSummary, setAuthSummary] = useState(null);
      useEffect(() => {
        let alive = true;
        (async () => {
          try {
            const creds = ctx && ctx.remote && ctx.remote.credentials;
            if (!creds || typeof creds.describe !== 'function') {
              if (alive) setAuthSummary({ unavailable: true });
              return;
            }
            const response = await creds.describe(AUTH_ROWS.map((row) => row.ref));
            if (!alive) return;
            const map = response && response.value ? response.value : (response || {});
            const missing = AUTH_ROWS.filter((row) => !(map[row.ref] && map[row.ref].configured)).length;
            setAuthSummary({ missing, total: AUTH_ROWS.length });
          } catch (_) {
            if (alive) setAuthSummary({ unavailable: true });
          }
        })();
        return () => { alive = false; };
      }, []);
      async function launch(text) {
        const p = String(text == null ? '' : text).trim();
        if (!p || launching) return;
        setLaunching(true);
        setLaunchNotice('');
        try {
          await launchSession(ctx, p);
          setPrompt('');
        } catch (err) {
          const copied = await copyText(p);
          setPrompt(p);
          setTab('home');
          setLaunchNotice('未能自动发起对话：' + ((err && err.message) || String(err)) + '。' + (copied ? '指令已复制到剪贴板，' : '指令已填回下方输入框，') + '请到左侧对话中粘贴发送。');
        } finally {
          setLaunching(false);
        }
      }
      function navigate(id) { setTab(id); setLaunchNotice(''); }
      let page = null;
      if (tab === 'home') page = h(HomePage, { ctx, onNavigate: navigate, prompt, setPrompt, onLaunch: launch, launching, launchNotice });
      else if (tab === 'plans') page = h(PlansPage, { onLaunch: launch, launching });
      else if (tab === 'bookings') page = h(BookingsPage, { onLaunch: launch, launching });
      else if (tab === 'tracking') page = h(TrackingPage, { onLaunch: launch, launching });
      else if (tab === 'schedule') page = h(SchedulePage, { onLaunch: launch, launching });
      else if (tab === 'exceptions') page = h(ExceptionsPage, { onLaunch: launch, launching });
      return h('div', { className: 'otms-root', 'data-page': tab },
        h('div', { className: 'otms-shell' },
          h('div', { className: 'otms-top' },
            h('div', { className: 'otms-brand' },
              h('div', { className: 'otms-brand-mark' }, h(BrandMark)),
              h('div', { className: 'otms-brand-copy' },
                h('h1', null, 'JusGo 国际海运 TMS'),
                h('p', null, '国际海运 TMS 工作台'))),
            h('div', { className: 'otms-top-actions' },
              h('button', { type: 'button', className: 'otms-chip otms-chip-btn', onClick: () => setAuthOpen(true), title: '配置授权 Key', 'aria-haspopup': 'dialog' },
                authSummary && !authSummary.unavailable ? h('span', { className: 'otms-chip-dot' + (authSummary.missing ? ' warn' : ''), 'aria-hidden': 'true' }) : null,
                authSummary && !authSummary.unavailable && authSummary.missing ? '授权 Key · 缺 ' + authSummary.missing : '授权 Key'),
              h('span', { className: 'otms-chip' }, 'UAT'),
              h('span', { className: 'otms-chip' }, 'v' + VERSION))),
          h('div', { className: 'otms-nav', role: 'tablist', 'aria-label': '国际海运 TMS 页面' },
            TABS.map((t) => h('button', { key: t.id, type: 'button', role: 'tab', 'aria-selected': tab === t.id, className: 'otms-tab' + (tab === t.id ? ' is-active' : ''), onClick: () => navigate(t.id) }, t.label))),
          page),
        authOpen ? h(Modal, { title: '配置授权 Key', subtitle: '保存在本机 DSH 凭证存储；界面不显示或回传值本身', onClose: () => setAuthOpen(false) },
          h(AuthBoundary, null, h(AuthManager, { ctx }))) : null);
    }

    function Entry({ ctx }) {
      const store = ctx.layout.panelInfo;
      const active = useSyncExternalStore(
        (fn) => store.subscribe(fn),
        () => store.getSnapshot().activePanelId === PANEL_ID);
      return active ? h(Panel, { ctx }) : null;
    }

    exports.inject = ['slots', 'layout', 'sessions', 'remote', 'remote:credentials'];
    exports.apply = function apply(ctx) {
      const BoundPanel = () => h(Entry, { ctx });
      ctx.effect(() => {
        const style = document.createElement('style');
        style.dataset.jusgoOceanTms = 'true';
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => style.remove();
      }, 'jusgo-ocean-tms: scoped styles');
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, BoundPanel));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, label: () => 'JusGo 国际海运 TMS', order: 8 }, SidebarIcon));
      ctx.effect(() => () => {
        if (ctx.layout.panelInfo.getSnapshot().activePanelId === PANEL_ID) ctx.layout.selectPanel(null);
      }, 'jusgo-ocean-tms: lifecycle');
    };

    return exports;
  },
});
