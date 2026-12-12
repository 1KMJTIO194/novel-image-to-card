/**
 * DSH 插件（浏览器侧）：小说 / 图片 → 角色卡 的工作面板。
 *
 * 格式约束（见 DSH 插件文档 ui-plugin.md）：
 *   · 必须注册成 `window.__ModuleLoader__.load({ id, factory })`，**id 等于包名**
 *   · React 从宿主模块表取（`require('react')`），不打包自己的 React
 *   · 不能 require 任何 `@deepseek-ai/dsh-client-ui-*`（版本会变，抛错会让整个 slot 崩掉）
 *   · 不用 JSX（没有构建步骤），一律 React.createElement
 *   · 容器与控件只用主题 token `--dsw-alias-*`
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-novel2card',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    /** 与插件的宿主路由前缀保持一致 */
    const API = '/novel2card';

    // ---------- 样式（组件内渲染，卸载即消失） ----------
    const CSS = `
.n2c-root{font:13px/1.6 var(--dsw-font-family,system-ui,sans-serif);color:var(--dsw-alias-text-primary,#e6e6e6);display:flex;flex-direction:column;gap:12px;padding:16px 18px;height:100%;box-sizing:border-box;max-width:1180px;margin:0 auto;overflow:hidden}
.n2c-header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.n2c-brand{display:flex;align-items:center;gap:10px;min-width:0}
.n2c-logo{width:38px;height:38px;border-radius:11px;display:flex;align-items:center;justify-content:center;font-size:20px;flex:0 0 auto;background:linear-gradient(135deg,var(--dsw-alias-accent,rgba(59,130,246,.28)),transparent 78%);border:1px solid var(--dsw-alias-border,rgba(255,255,255,.14))}
.n2c-title{font-size:16px;font-weight:600;letter-spacing:.01em;line-height:1.3}
.n2c-sub{font-size:11.5px;color:var(--dsw-alias-text-tertiary,#7b8794);line-height:1.4}
.n2c-header-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.n2c-badge{font-size:11px;padding:2px 9px;border-radius:99px;border:1px solid var(--dsw-alias-border,rgba(255,255,255,.14));color:var(--dsw-alias-text-secondary,#9aa4b2);white-space:nowrap}
.n2c-badge[data-tone="run"]{color:var(--dsw-alias-accent,#60a5fa);border-color:var(--dsw-alias-accent,#60a5fa)}
.n2c-badge[data-tone="ok"]{color:var(--dsw-alias-success,#22c55e);border-color:var(--dsw-alias-success,#22c55e)}
.n2c-badge[data-tone="err"]{color:var(--dsw-alias-danger,#ef4444);border-color:var(--dsw-alias-danger,#ef4444)}
.n2c-badge[data-tone="warn"]{color:var(--dsw-alias-warning,#f59e0b);border-color:var(--dsw-alias-warning,#f59e0b)}
.n2c-tabs{display:flex;gap:4px;padding:4px;border:1px solid var(--dsw-alias-border,rgba(255,255,255,.12));border-radius:11px;background:var(--dsw-alias-bg-input,rgba(255,255,255,.03));align-self:flex-start;max-width:100%;overflow-x:auto}
.n2c-tab{display:flex;align-items:center;gap:6px;padding:6px 13px;border-radius:8px;border:0;background:transparent;color:var(--dsw-alias-text-secondary,#9aa4b2);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
.n2c-tab:hover:not(:disabled){background:var(--dsw-alias-bg-button-hover,rgba(255,255,255,.08));color:var(--dsw-alias-text-primary,#e6e6e6)}
.n2c-tab[data-on="1"]{background:var(--dsw-alias-accent,#3b82f6);color:#fff;box-shadow:0 2px 10px rgba(0,0,0,.18)}
.n2c-tab:disabled{opacity:.55;cursor:not-allowed}
.n2c-tab-icon{font-size:13px;line-height:1}
.n2c-layout{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:14px;flex:1;min-height:0}
.n2c-main,.n2c-rail{display:flex;flex-direction:column;gap:12px;min-height:0;overflow-y:auto;padding-right:2px}
.n2c-rail{gap:10px}
.n2c-section{background:var(--dsw-alias-bg-card,rgba(255,255,255,.025));border:1px solid var(--dsw-alias-border,rgba(255,255,255,.12));border-radius:13px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0}
.n2c-section-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0}
.n2c-step{font-size:10.5px;font-weight:600;letter-spacing:.1em;color:var(--dsw-alias-text-tertiary,#7b8794)}
.n2c-section-title{font-size:13px;font-weight:600;margin:0;line-height:1.4}
.n2c-section-sub{font-size:11.5px;color:var(--dsw-alias-text-tertiary,#7b8794);min-width:0}
.n2c-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start}
.n2c-span2{grid-column:1/-1}
.n2c-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.n2c-col{display:flex;flex-direction:column;gap:6px;min-width:0}
.n2c-label{font-size:12px;color:var(--dsw-alias-text-secondary,#9aa4b2)}
.n2c-input,.n2c-textarea,.n2c-select{background:var(--dsw-alias-bg-input,rgba(255,255,255,.04));color:inherit;border:1px solid var(--dsw-alias-border,rgba(255,255,255,.14));border-radius:7px;padding:7px 9px;font:inherit;width:100%;box-sizing:border-box;transition:border-color .15s ease,background .15s ease}
.n2c-input:hover,.n2c-textarea:hover,.n2c-select:hover{border-color:var(--dsw-alias-border-hover,rgba(255,255,255,.26))}
.n2c-textarea{min-height:132px;resize:vertical;font-family:var(--dsw-font-mono,ui-monospace,monospace);font-size:12px;line-height:1.55}
.n2c-btn{background:var(--dsw-alias-bg-button,rgba(255,255,255,.08));color:inherit;border:1px solid var(--dsw-alias-border,rgba(255,255,255,.16));border-radius:7px;padding:6px 12px;font:inherit;cursor:pointer;transition:background .15s ease,border-color .15s ease,opacity .15s ease}
.n2c-btn:hover:not(:disabled){background:var(--dsw-alias-bg-button-hover,rgba(255,255,255,.14))}
.n2c-btn:disabled{opacity:.5;cursor:not-allowed}
.n2c-btn-primary{background:var(--dsw-alias-accent,#3b82f6);border-color:transparent;color:#fff}
.n2c-btn-primary:hover:not(:disabled){background:var(--dsw-alias-accent-hover,var(--dsw-alias-accent,#3b82f6))}
.n2c-btn-sm{padding:3px 8px;font-size:11px;border-radius:6px}
.n2c-status-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.n2c-status-text{font-size:12.5px;font-weight:600}
.n2c-dot{width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-text-tertiary,#7b8794);flex:0 0 auto}
.n2c-dot[data-tone="run"]{background:var(--dsw-alias-accent,#60a5fa);box-shadow:0 0 0 3px var(--dsw-alias-accent-soft,rgba(59,130,246,.18))}
.n2c-dot[data-tone="ok"]{background:var(--dsw-alias-success,#22c55e)}
.n2c-dot[data-tone="err"]{background:var(--dsw-alias-danger,#ef4444)}
.n2c-dot[data-tone="warn"]{background:var(--dsw-alias-warning,#f59e0b)}
.n2c-log{flex:1;min-height:110px;max-height:32vh;overflow:auto;background:var(--dsw-alias-bg-code,rgba(0,0,0,.25));border:1px solid var(--dsw-alias-border,rgba(255,255,255,.08));border-radius:8px;padding:9px 10px;font-family:var(--dsw-font-mono,ui-monospace,monospace);font-size:11.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word}
.n2c-log-rail{min-height:96px;max-height:26vh}
.n2c-err{color:var(--dsw-alias-danger,#ef4444)}
.n2c-err-box{border:1px solid var(--dsw-alias-danger,#ef4444);border-radius:8px;padding:7px 9px;font-size:12px;background:rgba(239,68,68,.08)}
.n2c-ok{color:var(--dsw-alias-success,#22c55e)}
.n2c-hint{font-size:11.5px;color:var(--dsw-alias-text-tertiary,#7b8794);line-height:1.5}
.n2c-bar{height:4px;background:var(--dsw-alias-bg-button,rgba(255,255,255,.1));border-radius:4px;overflow:hidden}
.n2c-bar>i{display:block;height:100%;background:var(--dsw-alias-accent,#3b82f6);transition:width .3s ease;border-radius:4px}
.n2c-card{border:1px solid var(--dsw-alias-border,rgba(255,255,255,.12));border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;background:var(--dsw-alias-bg-card,rgba(255,255,255,.025))}
.n2c-file{display:flex;justify-content:space-between;gap:8px;font-size:12px;align-items:center;min-width:0}
.n2c-file>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.n2c-pill{font-size:10.5px;padding:1px 7px;border-radius:99px;background:var(--dsw-alias-bg-button,rgba(255,255,255,.1));color:var(--dsw-alias-text-secondary,#9aa4b2);white-space:nowrap}
.n2c-details{border-top:1px dashed var(--dsw-alias-border,rgba(255,255,255,.14));padding-top:10px}
.n2c-details>summary{cursor:pointer;font-size:11.5px;color:var(--dsw-alias-text-secondary,#9aa4b2);user-select:none}
.n2c-details[open]>summary{color:var(--dsw-alias-text-primary,#e6e6e6)}
.n2c-path{font-family:var(--dsw-font-mono,ui-monospace,monospace);font-size:11px;line-height:1.5;word-break:break-all;user-select:all;color:var(--dsw-alias-text-secondary,#9aa4b2);background:var(--dsw-alias-bg-code,rgba(0,0,0,.2));border-radius:6px;padding:6px 8px}
.n2c-task-row{display:flex;align-items:center;gap:6px;padding:5px 0;border-bottom:1px dashed var(--dsw-alias-border,rgba(255,255,255,.08));font-size:11.5px}
.n2c-task-row:last-child{border-bottom:0}
.n2c-task-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-text-secondary,#9aa4b2)}
.n2c-task-actions{display:flex;gap:4px;flex:0 0 auto}
.n2c-empty{font-size:11.5px;color:var(--dsw-alias-text-tertiary,#7b8794);padding:4px 0}
.n2c-panel-icon{display:inline-flex;align-items:center;justify-content:center;line-height:1;border-radius:6px;opacity:.72}
.n2c-panel-icon[data-active="1"]{opacity:1;background:var(--dsw-alias-bg-button,rgba(255,255,255,.12))}
.n2c-modal-backdrop{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:20px}
.n2c-modal{width:100%;max-width:760px;max-height:86vh;overflow:auto;background:var(--dsw-alias-bg-panel,var(--dsw-alias-bg-card,rgba(22,26,32,.98)));border:1px solid var(--dsw-alias-border,rgba(255,255,255,.16));border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:12px;box-shadow:0 24px 80px rgba(0,0,0,.45)}
.n2c-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.n2c-modal-title{font-size:15px;font-weight:600;line-height:1.4}
.n2c-modal-actions{border-top:1px dashed var(--dsw-alias-border,rgba(255,255,255,.14));padding-top:10px;justify-content:flex-end}
.n2c-preview-block{border:1px solid var(--dsw-alias-border,rgba(255,255,255,.1));border-radius:8px;padding:7px 9px;background:var(--dsw-alias-bg-input,rgba(255,255,255,.03))}
.n2c-preview-block>summary{cursor:pointer;font-size:12px;color:var(--dsw-alias-text-secondary,#9aa4b2);user-select:none}
.n2c-preview-text{margin-top:6px;font-size:12px;line-height:1.65;white-space:pre-wrap;word-break:break-word;max-height:34vh;overflow:auto;color:var(--dsw-alias-text-primary,#e6e6e6)}
.n2c-preview-stats{gap:6px}
.n2c-library{display:grid;grid-template-columns:300px minmax(0,1fr);gap:12px;flex:1;min-height:0}
.n2c-library-list,.n2c-library-detail{background:var(--dsw-alias-bg-card,rgba(255,255,255,.025));border:1px solid var(--dsw-alias-border,rgba(255,255,255,.12));border-radius:13px;padding:12px;display:flex;flex-direction:column;gap:8px;min-height:0;overflow-y:auto}
.n2c-task-list-scroll{display:flex;flex-direction:column;gap:5px;overflow-y:auto;min-height:0;padding-right:2px}
.n2c-task-item{display:flex;flex-direction:column;gap:3px;text-align:left;width:100%;box-sizing:border-box;padding:8px 9px;border-radius:8px;border:1px solid transparent;background:var(--dsw-alias-bg-input,rgba(255,255,255,.03));color:inherit;font:inherit;cursor:pointer}
.n2c-task-item:hover{background:var(--dsw-alias-bg-button-hover,rgba(255,255,255,.09))}
.n2c-task-item[data-on="1"]{border-color:var(--dsw-alias-accent,#3b82f6);background:var(--dsw-alias-bg-button,rgba(255,255,255,.08))}
.n2c-task-item-title{font-size:12px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.n2c-task-item-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.n2c-artifact-pre{margin:0;padding:10px;border-radius:8px;background:var(--dsw-alias-bg-code,rgba(0,0,0,.28));border:1px solid var(--dsw-alias-border,rgba(255,255,255,.1));font-family:var(--dsw-font-mono,ui-monospace,monospace);font-size:11.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word;max-height:58vh;overflow:auto;color:var(--dsw-alias-text-primary,#e6e6e6)}
.n2c-modal-wide{max-width:900px}
@media (max-width:900px){.n2c-root{overflow:auto;padding:12px}.n2c-layout{grid-template-columns:1fr;overflow:visible}.n2c-main,.n2c-rail{overflow:visible}.n2c-form-grid{grid-template-columns:1fr}.n2c-library{grid-template-columns:1fr}.n2c-library-list{max-height:40vh}.n2c-logo{width:34px;height:34px;font-size:18px}}

`;

    function useStyles() {
      useEffect(() => {
        const el = document.createElement('style');
        el.setAttribute('data-novel2card', '1');
        el.textContent = CSS;
        document.head.appendChild(el);
        return () => { try { el.remove(); } catch (_) { /* 已移除 */ } };
      }, []);
    }

    const Field = (props) => h('label', { className: 'n2c-col' },
      h('span', { className: 'n2c-label' }, props.label),
      props.children);

    /**
     * 通用分区卡片。
     *
     * ⚠️ 必须定义在 Panel **外面**：定义在 Panel 内会每次渲染都生成新的组件类型，
     * React 会把整棵子树卸载重挂 —— 输入框每敲一个字就丢焦点。
     */
    const Section = (props) => h('section', { className: 'n2c-section' },
      h('div', { className: 'n2c-section-head' },
        h('span', { className: 'n2c-step' }, props.step),
        h('h3', { className: 'n2c-section-title' }, props.title),
        props.sub ? h('span', { className: 'n2c-section-sub' }, props.sub) : null),
      props.children);

    /** 三种指令快捷按钮 */
    const INSTRUCTION_PRESETS = [
      '只合并角色，角色设定必须符合原卡世界观',
      '把地图与势力也合并进去，沿用原卡已有的地名与势力名',
      '角色与世界观都要，新角色不要引入原卡没有的体系',
    ];

    /**
     * 「完善已有卡」的输入区。
     *
     * 抽成独立组件的原因很实际：这段嵌在三层三元里时括号极难数对
     * （我在这里连续数错过两次，客户端的语法错会让整个 slot 崩掉）。
     * 独立出来既好写也好读。
     */
    function AugmentFields(props) {
      const {
        cardRef, text, setText, instruction, setInstruction, strategy, setStrategy,
        integrateCharacters, setIntegrateCharacters,
      } = props;

      const cardField = h(Field, { label: '已有角色卡（character_card.json）' },
        h('input', { className: 'n2c-input', type: 'file', accept: '.json', ref: cardRef }));

      const novelField = h(Field, { label: '新剧情文本' },
        h('textarea', {
          className: 'n2c-textarea', value: text,
          onChange: e => setText(e.target.value),
          placeholder: '粘贴新增的章节内容…',
        }));

      // 完善指令：会拼进每个抽取步骤，并与「已有卡世界观摘要」一起生效
      const instructionField = h(Field, { label: '完善指令（可选，最多 2000 字）' },
        h('textarea', {
          className: 'n2c-textarea', style: { minHeight: '76px' },
          value: instruction, onChange: e => setInstruction(e.target.value),
          placeholder: '例如：只把小说里的角色并进已有卡，角色设定要符合原卡世界观；'
            + '地图与势力也纳入，但沿用原卡已有的地名与势力名。',
        }));

      const strategySelect = h('select', {
        className: 'n2c-select', value: strategy, onChange: e => setStrategy(e.target.value),
      },
      h('option', { value: 'merge' }, 'merge（默认，追加进已有条目）'),
      h('option', { value: 'append' }, 'append（只新增，不动已有）'),
      h('option', { value: 'overwrite' }, 'overwrite（替换已有条目）'));

      const presetButtons = INSTRUCTION_PRESETS.map(t => h('button', {
        key: t, className: 'n2c-btn', type: 'button', title: t,
        onClick: () => setInstruction(t),
      }, t.slice(0, 14) + '…'));

      /** 人设整合：把新剧情整合进已有人物条目（每个匹配角色多 1 次调用） */
      const integrateRow = h('div', { className: 'n2c-row', style: { alignItems: 'center', gap: 6 } },
        h('input', {
          type: 'checkbox', checked: integrateCharacters !== false,
          onChange: e => setIntegrateCharacters(e.target.checked),
        }),
        h('span', { className: 'n2c-hint' },
          '人设整合：新剧情整合进已有人物条目（冲突以新剧情为准，推荐）'));

      return h('div', { className: 'n2c-col' },
        cardField,
        novelField,
        instructionField,
        h('div', { className: 'n2c-row' }, h(Field, { label: '合并策略' }, strategySelect)),
        integrateRow,
        h('div', { className: 'n2c-hint' },
          '指令会作为高优先级规则加进事件 / 世界观 / 人物 / 档案四个抽取步骤；'
          + '已有卡的世界观摘要也会一并喂进去（所以"符合原卡世界观"是默认行为）。'),
        h('div', { className: 'n2c-row', style: { flexWrap: 'wrap', gap: '6px' } }, presetButtons));
    }

    // ---------- 主面板 ----------
    function Panel() {
      useStyles();
      const [tab, setTab] = useState('generate');
      const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com/v1');
      const [apiKey, setApiKey] = useState('');
      const [model, setModel] = useState('deepseek-flash');
      const [title, setTitle] = useState('');
      const [text, setText] = useState('');
      const [strategy, setStrategy] = useState('merge');
      /** 完善模式：人设整合（默认开；关掉则沿用纯文本追加合并） */
      const [integrateCharacters, setIntegrateCharacters] = useState(true);
      const [chapterRange, setChapterRange] = useState('all');
      /** 生成档位：basic（默认，token 省）/ full（更细致，token 更多） */
      const [detailLevel, setDetailLevel] = useState('basic');
      /**
       * 剧情大纲：auto = 跟随档位（完整版默认开）；on / off 强制。
       * 逐段补充全部事件的连续叙事，作为人物档案参考并写入卡（[plot] 条目）。
       */
      const [plotOutline, setPlotOutline] = useState('auto');
      /**
       * 角色卡内容版本：restricted（默认，回避成人内容）/ basic（不刻意回避）/
       * adult（详细描写成人内容）。默认必须是限制版 —— 不能让用户不知情就生成成人内容。
       */
      const [contentMode, setContentMode] = useState('restricted');
      /**
       * 角色卡格式：enhanced（默认，含状态栏美化与变量树）/ plain（普通卡，都无）。
       * 默认保持完整卡，与旧行为一致。
       */
      const [cardFormat, setCardFormat] = useState('enhanced');
      /** 完善指令：会拼进每个抽取步骤的 prompt */
      const [instruction, setInstruction] = useState('');

      /** Agent 工具的默认接口配置（GET /tool-config；只含脱敏字段） */
      const [toolConfig, setToolConfig] = useState(null);
      const [savingToolConfig, setSavingToolConfig] = useState(false);

      const [running, setRunning] = useState(false);
      const [taskId, setTaskId] = useState(null);
      const [logs, setLogs] = useState([]);
      const [pct, setPct] = useState(0);
      const [status, setStatus] = useState(null);
      const [error, setError] = useState(null);
      const [artifacts, setArtifacts] = useState([]);
      const [tasks, setTasks] = useState([]);
      /** 角色卡预览弹层：{ taskId, card } / null */
      const [cardView, setCardView] = useState(null);
      const [cardLoading, setCardLoading] = useState(false);
      const [cardError, setCardError] = useState(null);
      /** 任务库：搜索 / 打开的历史任务详情 / 文本产物预览 */
      const [taskQuery, setTaskQuery] = useState('');
      const [libraryTask, setLibraryTask] = useState(null);
      const [libraryLoading, setLibraryLoading] = useState(false);
      const [libraryError, setLibraryError] = useState(null);
      const [artifactView, setArtifactView] = useState(null);
      /** 本任务的产物目录（绝对路径），用于"打开目录 / 复制路径" */
      const [outDir, setOutDir] = useState('');

      const esRef = useRef(null);
      const cardRef = useRef(null);
      const imgRef = useRef(null);
      const novelRef = useRef(null);
      const logRef = useRef(null);

      /**
       * 写一行日志。
       *
       * 放在最前面（而不是紧挨着使用处）：`openFolder` / `copyPath` 的
       * `useCallback` 依赖数组会**立即求值** `pushLog`，声明在后会踩 TDZ
       *（ReferenceError: Cannot access 'pushLog' before initialization）。
       */
      const pushLog = (line) => setLogs(prev => [...prev.slice(-300), line]);

      // 结束时拉产物
      const loadArtifacts = useCallback(async (id) => {
        try {
          const r = await fetch(`${API}/task?id=${encodeURIComponent(id)}`);
          const j = await r.json();
          setArtifacts(j.artifacts || []);
          if (j.outDir) setOutDir(j.outDir);
          if (j.status) setStatus(j.status);
          if (j.error) setError(j.error);
        } catch (_) { /* 忽略 */ }
      }, []);

      /**
       * 在面板里打开角色卡预览。
       *
       * 走 `GET /novel2card/card?id=...`：服务端按 taskId 从磁盘定位产物目录并解析
       * `character_card.json`，**不依赖内存里的 job** —— 插件重载后的旧任务也能看。
       */
      const openCard = useCallback(async (id) => {
        if (!id) return;
        setCardView({ taskId: id, card: null });
        setCardError(null);
        setCardLoading(true);
        try {
          const r = await fetch(`${API}/card?id=${encodeURIComponent(id)}`);
          const j = await r.json();
          if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
          setCardView({ taskId: id, card: j.card });
        } catch (e) {
          setCardError(e.message);
        } finally {
          setCardLoading(false);
        }
      }, []);

      const closeCard = useCallback(() => {
        setCardView(null);
        setCardError(null);
        setCardLoading(false);
      }, []);

      /** 拉任务列表（磁盘历史 + 内存运行中，由服务端合并） */
      const loadTasks = useCallback(async () => {
        try {
          const r = await fetch(`${API}/tasks`);
          const j = await r.json();
          setTasks(j.tasks || []);
        } catch (_) { /* 忽略 */ }
      }, []);

      /** 打开任务库里的某个任务，拉详情与产物清单 */
      const openLibraryTask = useCallback(async (id) => {
        if (!id) return;
        setLibraryLoading(true);
        setLibraryError(null);
        try {
          const r = await fetch(`${API}/task?id=${encodeURIComponent(id)}`);
          const j = await r.json();
          if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
          setLibraryTask(j);
        } catch (e) {
          setLibraryError(e.message);
          setLibraryTask(null);
        } finally {
          setLibraryLoading(false);
        }
      }, []);

      /** 查看文本类产物（worldbook / variables / timeline / README / log…） */
      const openArtifact = useCallback(async (taskId, name) => {
        if (!name) return;
        if (name === 'character_card.json') { openCard(taskId); return; }
        setArtifactView({ taskId, name, text: '读取中…' });
        try {
          const r = await fetch(`${API}/file?id=${encodeURIComponent(taskId)}&name=${encodeURIComponent(name)}`);
          if (!r.ok) {
            const j = await r.json().catch(() => ({}));
            throw new Error(j.error || `HTTP ${r.status}`);
          }
          const text = await r.text();
          setArtifactView({ taskId, name, text });
        } catch (e) {
          setArtifactView({ taskId, name, text: `读取失败：${e.message}` });
        }
      }, [openCard]);

      /**
       * 在系统文件管理器里打开产物目录。
       *
       * 为什么要做：用户反馈「dsh 上生成的角色卡都保存在了哪里，我翻文件找有点麻烦」——
       * 插件的数据目录在 `~/.dsh/novel2card/output/task_<时间戳>/` 下，
       * 每层都带时间戳，手动找确实难受。这个按钮直接把它打开。
       */
      const openFolder = useCallback(async () => {
        if (!taskId) return;
        try {
          const r = await fetch(`${API}/reveal`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ taskId }),
          });
          const j = await r.json();
          if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
          pushLog(`已在文件管理器中打开：${j.outDir || outDir}`);
        } catch (e) {
          // 打不开不是致命错误：路径仍然显示在面板上，可以复制
          pushLog(`打开目录失败（可直接复制路径）：${e.message}`);
        }
      }, [taskId, outDir, pushLog]);

      /** 复制产物目录路径到剪贴板 */
      const copyPath = useCallback(async () => {
        if (!outDir) return;
        try {
          await navigator.clipboard.writeText(outDir);
          pushLog(`已复制路径：${outDir}`);
        } catch {
          pushLog(`复制失败，请手动选择：${outDir}`);
        }
      }, [outDir, pushLog]);

      /**
       * 打开某个任务的目录 / 在文件管理器里选中某个文件。
       *
       * 与 `openFolder` 的区别：这个可以**指定任务**（历史任务用），
       * 也可以指定文件名（「定位角色卡」用，Windows 上是 explorer /select）。
       * 服务端在插件重载后仍能按 taskId 找到目录，所以历史任务打不开的情况已修掉。
       *
       * @param {string} id 任务 id
       * @param {string} [name] 产物文件名（可选）
       */
      const reveal = useCallback(async (id, name) => {
        if (!id) return;
        try {
          const r = await fetch(`${API}/reveal`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(name ? { taskId: id, name } : { taskId: id }),
          });
          const j = await r.json();
          if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
          const where = j.filePath || j.outDir || '';
          pushLog(name
            ? `已在文件管理器中定位：${where}`
            : `已在文件管理器中打开：${where}`);
          return j;
        } catch (e) {
          // 打不开不是致命错误：路径仍然显示在面板上，可以复制
          pushLog(`打开失败（可直接复制路径）：${e.message}`);
          return null;
        }
      }, [pushLog]);

      /** 复制角色卡文件的完整路径（不是目录） */
      const copyCardPath = useCallback(async () => {
        const base = outDir || '';
        if (!base) return;
        const sep = base.includes('\\') ? '\\' : '/';
        const full = `${base.replace(/[\\/]+$/, '')}${sep}character_card.json`;
        try {
          await navigator.clipboard.writeText(full);
          pushLog(`已复制：${full}`);
        } catch {
          pushLog(`复制失败，请手动选择：${full}`);
        }
      }, [outDir, pushLog]);

      useEffect(() => {
        // 记住上次填的接口配置，省得每次重输
        try {
          const saved = JSON.parse(localStorage.getItem('novel2card.llm') || 'null');
          if (saved) {
            if (saved.baseUrl) setBaseUrl(saved.baseUrl);
            if (saved.apiKey) setApiKey(saved.apiKey);
            if (saved.model) setModel(saved.model);
          }
        } catch (_) { /* 忽略 */ }
        loadTasks();
        // 工具默认配置状态（DSH 聊天里的 novel2card_* 工具用）
        fetch(`${API}/tool-config`).then(r => r.json()).then(j => setToolConfig(j.config || null)).catch(() => {});
        return () => { try { esRef.current?.close(); } catch (_) { /* 忽略 */ } };
      }, []);

      // 切到任务库时刷新（磁盘历史任务可能在其他页面新增）
      useEffect(() => {
        if (tab === 'library') loadTasks();
      }, [tab, loadTasks]);

      useEffect(() => {
        try { localStorage.setItem('novel2card.llm', JSON.stringify({ baseUrl, apiKey, model })); } catch (_) { /* 忽略 */ }
      }, [baseUrl, apiKey, model]);

      /**
       * 把当前接口配置保存成「工具默认配置」。
       *
       * 为什么需要这一步：面板配置在浏览器 localStorage，而 DSH 聊天里的
       * novel2card_* 工具跑在宿主进程，读不到 localStorage。保存后工具才能直接用。
       */
      const saveToolDefaults = useCallback(async () => {
        setSavingToolConfig(true);
        try {
          const r = await fetch(`${API}/tool-config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ baseUrl, apiKey, model }),
          });
          const j = await r.json();
          if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`);
          setToolConfig(j.config || null);
          pushLog('✅ 已保存为工具默认配置：DSH 聊天里可以直接调用 novel2card_* 工具');
        } catch (e) {
          pushLog(`❌ 保存工具配置失败：${e.message}`);
        } finally {
          setSavingToolConfig(false);
        }
      }, [baseUrl, apiKey, model, pushLog]);

      useEffect(() => {
        if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
      }, [logs]);

      const openStream = useCallback((id) => {
        const es = new EventSource(`${API}/stream?id=${encodeURIComponent(id)}`);
        esRef.current = es;
        es.addEventListener('progress', (ev) => {
          let d = {};
          try { d = JSON.parse(ev.data); } catch (_) { /* 忽略 */ }
          pushLog(`[${d.step || ''}] ${d.step === 'WARN' ? '⚠ ' : ''}${d.msg || ''}`);
          setPct(p => Math.max(p, Math.min(95, p + 4)));
        });
        es.addEventListener('error', (ev) => {
          let d = {};
          try { d = JSON.parse(ev.data); } catch (_) { /* 忽略 */ }
          if (d.message) { pushLog(`❌ ${d.message}`); setError(d.message); }
        });
        es.addEventListener('files', (ev) => {
          let d = {};
          try { d = JSON.parse(ev.data); } catch (_) { /* 忽略 */ }
          pushLog(`✓ 产出 ${(d.files || []).length} 个文件`);
        });
        es.addEventListener('done', (ev) => {
          let d = {};
          try { d = JSON.parse(ev.data); } catch (_) { /* 忽略 */ }
          setPct(100);
          setRunning(false);
          setStatus(d.status);
          if (d.error) setError(d.error);
          es.close();
          loadArtifacts(id);
          fetch(`${API}/tasks`).then(r => r.json()).then(j => setTasks(j.tasks || [])).catch(() => {});
        });
        es.onerror = () => { es.close(); setRunning(false); };
      }, [loadArtifacts]);

      const start = useCallback(async () => {
        setError(null); setLogs([]); setPct(3); setArtifacts([]); setStatus(null);
        if (!baseUrl.trim() || !model.trim()) { setError('请填写 Base URL 与模型名'); return; }
        if (tab === 'image-card' && !(imgRef.current?.files?.length)) { setError('图片任务需要先选择图片'); return; }
        if (tab === 'augment' && !cardRef.current?.files?.[0]) { setError('完善任务需要先选择已有的 character_card.json'); return; }
        if (tab !== 'image-card' && !text.trim() && !novelRef.current?.files?.[0]) {
          setError('请粘贴小说文本或选择 .txt 文件'); return;
        }

        setRunning(true);
        try {
          const fd = new FormData();
          fd.append('kind', tab);
          fd.append('baseUrl', baseUrl.trim());
          fd.append('apiKey', apiKey.trim());
          fd.append('model', model.trim());
          fd.append('title', title.trim() || (tab === 'augment' ? '完善后的角色卡' : 'DSH 生成的角色卡'));
          fd.append('chapterRange', chapterRange || 'all');
          // 生成档位（完善任务忽略）
          fd.append('detailLevel', detailLevel === 'full' ? 'full' : 'basic');
          // 剧情大纲：auto / on / off（只对「小说 → 卡」生效）
          if (tab === 'generate') fd.append('plotOutline', plotOutline);
          // 角色卡版本（完善任务忽略：完善是改用户已有的卡，不该改它的性质）
          fd.append('contentMode', contentMode);
          // 角色卡格式（同样的理由，完善任务忽略）
          fd.append('cardFormat', cardFormat === 'plain' ? 'plain' : 'enhanced');
          if (tab === 'augment') {
            fd.append('strategy', strategy);
            // 人设整合（默认开）：把新剧情整合进已有人物条目
            fd.append('integrateCharacters', integrateCharacters === false ? 'false' : 'true');
            fd.append('novelText', text);
            fd.append('card', cardRef.current.files[0], cardRef.current.files[0].name);
            // 完善指令（服务端也会再校验一次长度）
            const inst = instruction.trim();
            if (inst) fd.append('instruction', inst);
          } else if (tab === 'image-card') {
            for (const f of imgRef.current.files) fd.append('images', f, f.name);
          } else {
            if (novelRef.current?.files?.[0]) fd.append('novel', novelRef.current.files[0], novelRef.current.files[0].name);
            else fd.append('novelText', text);
          }
          const r = await fetch(`${API}/generate`, { method: 'POST', body: fd });
          const j = await r.json();
          if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
          setTaskId(j.taskId);
          pushLog(`任务 ${j.taskId} 已创建（${j.kind}）`);
          openStream(j.taskId);
        } catch (e) {
          setError(e.message);
          setRunning(false);
        }
      }, [tab, baseUrl, apiKey, model, title, text, strategy, chapterRange, instruction, integrateCharacters, detailLevel, contentMode, cardFormat, plotOutline, openStream]);

      const cancel = useCallback(async () => {
        if (!taskId) return;
        try {
          await fetch(`${API}/cancel`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ taskId }),
          });
          pushLog('已请求取消');
        } catch (e) { setError(e.message); }
      }, [taskId]);

      const TAB_META = [
        { id: 'generate', icon: '✍️', label: '小说 → 卡' },
        { id: 'augment', icon: '🧩', label: '完善已有卡' },
        { id: 'image-card', icon: '🖼️', label: '图片 → 卡' },
        { id: 'library', icon: '📚', label: '任务库' },
      ];

      const statusLabel = running ? '生成中'
        : status === 'done' ? '已完成'
          : status === 'error' ? '失败'
            : status === 'cancelled' ? '已取消' : '待开始';
      const statusTone = running ? 'run'
        : status === 'done' ? 'ok'
          : status === 'error' ? 'err'
            : status === 'cancelled' ? 'warn' : 'idle';

      /** 设置项：label + 控件 + 可选说明；wide 占满两列 */
      const setting = (label, control, hint, wide) => h('div', {
        className: wide ? 'n2c-col n2c-span2' : 'n2c-col',
      },
      h('span', { className: 'n2c-label' }, label),
      control,
      hint ? h('div', { className: 'n2c-hint' }, hint) : null);

      const titleField = h(Field, { label: '角色卡名称（可选）' },
        h('input', {
          className: 'n2c-input', value: title, onChange: e => setTitle(e.target.value),
          placeholder: '留空则用「DSH 生成的角色卡」',
        }));

      const inputBlock = tab === 'augment'
        ? h(AugmentFields, {
          cardRef, text, setText, instruction, setInstruction, strategy, setStrategy,
          integrateCharacters, setIntegrateCharacters,
        })
        : tab === 'image-card'
          ? h('div', { className: 'n2c-col' },
            h(Field, { label: '图片（最多 60 张，超过 6 张自动分批）' },
              h('input', { className: 'n2c-input', type: 'file', accept: 'image/*', multiple: true, ref: imgRef })))
          : h('div', { className: 'n2c-col' },
            h(Field, { label: '小说文本' },
              h('textarea', {
                className: 'n2c-textarea', value: text,
                onChange: e => setText(e.target.value),
                placeholder: '粘贴小说正文…（文件较大时建议用下面的 .txt 上传，可自动识别 GBK 等编码）',
              })),
            h(Field, { label: '或上传 .txt（支持 GBK / Big5，自动检测编码）' },
              h('input', { className: 'n2c-input', type: 'file', accept: '.txt,text/plain', ref: novelRef })));

      const settingsGrid = h('div', { className: 'n2c-form-grid' },
        tab !== 'augment'
          ? setting('生成档位',
            h('select', {
              className: 'n2c-select', value: detailLevel, onChange: e => setDetailLevel(e.target.value),
            },
            h('option', { value: 'basic' }, '基础版（默认，token 少）'),
            h('option', { value: 'full' }, '完整版（更细，token 更多）')),
            '完整版会写全字段、加长档案，成本更高')
          : null,
        tab !== 'image-card'
          ? setting('章节范围',
            h('input', {
              className: 'n2c-input', value: chapterRange,
              onChange: e => setChapterRange(e.target.value), placeholder: 'all / 1-10 / 1,3,5',
            }), 'all = 全部章节')
          : null,
        tab === 'generate'
          ? setting('剧情大纲',
            h('select', {
              className: 'n2c-select', value: plotOutline, onChange: e => setPlotOutline(e.target.value),
            },
            h('option', { value: 'auto' }, '跟随档位（完整版默认开）'),
            h('option', { value: 'on' }, '开启（token 更多）'),
            h('option', { value: 'off' }, '关闭')),
            '逐段记录全部事件，供人设与事件条目参考')
          : null,
        tab !== 'augment'
          ? setting('角色卡内容版本',
            h('select', {
              className: 'n2c-select', value: contentMode, onChange: e => setContentMode(e.target.value),
            },
            h('option', { value: 'restricted' }, '限制版（默认，回避成人）'),
            h('option', { value: 'basic' }, '基础版（不刻意回避）'),
            h('option', { value: 'adult' }, '成人版（详细描写）')),
            '三档都只写成年角色；限制版由代码移除成人字段')
          : null,
        tab !== 'augment'
          ? setting('角色卡格式',
            h('select', {
              className: 'n2c-select', value: cardFormat, onChange: e => setCardFormat(e.target.value),
            },
            h('option', { value: 'enhanced' }, '完整卡（默认，带美化与变量）'),
            h('option', { value: 'plain' }, '普通卡（导入即用）')),
            '完整卡含正文卡片、状态栏与 MVU；普通卡都不需要')
          : null,
      );

      /** 接口与工具默认配置：折叠在设置卡片底部，不挤占主表单 */
      const apiDetails = h('details', { className: 'n2c-details' },
        h('summary', null, '模型接口设置（Base URL / API Key / 模型）'),
        h('div', { className: 'n2c-col', style: { marginTop: 10, gap: 10 } },
          h('div', { className: 'n2c-form-grid' },
            h(Field, { label: 'Base URL' }, h('input', {
              className: 'n2c-input', value: baseUrl, onChange: e => setBaseUrl(e.target.value),
              placeholder: 'https://api.deepseek.com/v1', spellCheck: false,
            })),
            h(Field, { label: '模型' }, h('input', {
              className: 'n2c-input', value: model, onChange: e => setModel(e.target.value),
              placeholder: 'deepseek-flash', spellCheck: false,
            })),
            h('div', { className: 'n2c-col n2c-span2' },
              h('span', { className: 'n2c-label' }, 'API Key'),
              h('input', {
                className: 'n2c-input', type: 'password', value: apiKey,
                onChange: e => setApiKey(e.target.value), placeholder: 'sk-...（本机服务可留空）',
                autoComplete: 'off', spellCheck: false,
              }))),
          h('div', { className: 'n2c-hint' },
            '插件用你在这里填的接口，不读取 DSH 的模型配置（两者可能指向不同的服务商）。'),
          h('div', { className: 'n2c-row', style: { alignItems: 'center' } },
            h('button', {
              className: 'n2c-btn', type: 'button', disabled: savingToolConfig,
              onClick: saveToolDefaults,
            }, savingToolConfig ? '保存中…' : '保存为工具默认配置'),
            h('span', {
              className: 'n2c-hint',
              text: toolConfig?.configured
                ? `工具默认：${toolConfig.model}${toolConfig.hasApiKey ? '（已存 Key）' : '（无 Key）'}`
                : 'DSH 聊天工具尚未配置接口',
            })),
          h('div', { className: 'n2c-hint' },
            '保存后，DSH 聊天里可以直接说「用 novel2card_generate 把 D:\\书.txt 做成角色卡」——'
            + '工具与这个面板走同一套生成流程，产物在同一个任务目录。')));

      const startButton = h('button', {
        className: 'n2c-btn n2c-btn-primary', type: 'button',
        disabled: running, onClick: start,
      }, running ? '生成中…' : '开始生成');

      const header = h('header', { className: 'n2c-header' },
        h('div', { className: 'n2c-brand' },
          h('div', { className: 'n2c-logo' }, '🃏'),
          h('div', null,
            h('div', { className: 'n2c-title' }, '角色卡生成器'),
            h('div', { className: 'n2c-sub' }, '小说 / 图片 → SillyTavern 角色卡'))),
        h('div', { className: 'n2c-header-actions' },
          h('span', { className: 'n2c-badge', 'data-tone': statusTone }, statusLabel),
          tab === 'library' ? null : startButton));

      const tabs = h('nav', { className: 'n2c-tabs' }, TAB_META.map(t => h('button', {
        key: t.id,
        className: 'n2c-tab',
        'data-on': tab === t.id ? '1' : '0',
        type: 'button',
        disabled: running,
        onClick: () => { if (!running) { setTab(t.id); setError(null); } },
      },
      h('span', { className: 'n2c-tab-icon' }, t.icon),
      t.label)));

      const inputSection = h(Section, {
        step: '01',
        title: tab === 'augment' ? '已有卡与新剧情' : tab === 'image-card' ? '图片输入' : '小说输入',
        sub: tab === 'generate' ? '粘贴正文或上传 .txt' : tab === 'augment' ? '上传原卡 + 新章节' : '选图后自动分批',
      },
      titleField,
      inputBlock);

      const settingsSection = h(Section, {
        step: '02',
        title: '生成设置',
        sub: '影响产物内容与 Token 成本',
      },
      settingsGrid,
      apiDetails);

      const statusCard = h(Section, {
        step: '03',
        title: '运行状态',
        sub: taskId ? taskId : '',
      },
      h('div', { className: 'n2c-status-row' },
        h('div', { className: 'n2c-row' },
          h('span', { className: 'n2c-dot', 'data-tone': statusTone }),
          h('strong', { className: 'n2c-status-text' }, statusLabel),
          h('span', { className: 'n2c-hint' }, running ? `${pct}%` : '')),
        running
          ? h('button', { className: 'n2c-btn n2c-btn-sm', type: 'button', onClick: cancel }, '中止')
          : null),
      h('div', { className: 'n2c-bar' }, h('i', { style: { width: `${pct}%` } })),
      error ? h('div', { className: 'n2c-err n2c-err-box' }, error) : null,
      h('div', { className: 'n2c-log n2c-log-rail', ref: logRef },
        logs.join('\n') || '（等待事件…）'));

      const artifactsCard = (artifacts.length || outDir)
        ? h(Section, { step: 'OUT', title: `产物（${artifacts.length}）`, sub: '下载 / 定位文件' },
          h('div', { className: 'n2c-col', style: { gap: 6 } },
            artifacts.map((a) => {
              const dl = a.name === 'character_card.json'
                ? h('a', {
                  className: 'n2c-btn n2c-btn-sm',
                  style: { textDecoration: 'none' },
                  href: `${API}/file?id=${encodeURIComponent(taskId)}&name=${encodeURIComponent(a.name)}`,
                  download: a.name,
                }, '下载')
                : null;
              return h('div', { key: a.name, className: 'n2c-file' },
                h('span', null, a.name),
                h('span', { className: 'n2c-row' },
                  h('span', { className: 'n2c-hint' }, `${(a.size / 1024).toFixed(1)} KB`),
                  a.name === 'character_card.json'
                    ? h('button', {
                      type: 'button', className: 'n2c-btn n2c-btn-sm',
                      onClick: () => openCard(taskId),
                    }, '查看角色卡')
                    : null,
                  dl));
            })),
          outDir
            ? h('div', { className: 'n2c-col', style: { marginTop: 4, gap: 6 } },
              h('div', { className: 'n2c-label' }, '角色卡文件位置'),
              h('div', { className: 'n2c-path' }, outDir),
              h('div', { className: 'n2c-row', style: { gap: 6 } },
                h('button', { type: 'button', className: 'n2c-btn n2c-btn-sm', onClick: openFolder }, '📂 打开目录'),
                h('button', {
                  type: 'button', className: 'n2c-btn n2c-btn-sm',
                  onClick: () => reveal(taskId, 'character_card.json'),
                }, '📄 定位角色卡'),
                h('button', { type: 'button', className: 'n2c-btn n2c-btn-sm', onClick: copyPath }, '复制路径'),
                h('button', { type: 'button', className: 'n2c-btn n2c-btn-sm', onClick: copyCardPath }, '复制卡片路径')))
            : null)
        : null;

      const historyCard = tasks.length > 1
        ? h(Section, { step: 'HIST', title: `历史任务（${tasks.length}）`, sub: '最近 12 个' },
          h('div', { className: 'n2c-col' },
            tasks.slice(0, 12).map(t => h('div', {
              key: t.taskId, className: 'n2c-task-row', title: t.outDir || '（目录未知）',
            },
            h('span', { className: 'n2c-task-title' }, t.title || '未命名'),
            h('span', { className: 'n2c-pill' }, t.status),
            h('span', { className: 'n2c-task-actions' },
              h('button', {
                type: 'button', className: 'n2c-btn n2c-btn-sm',
                disabled: !t.outDir, onClick: () => reveal(t.taskId),
              }, '📂'),
              h('button', {
                type: 'button', className: 'n2c-btn n2c-btn-sm',
                disabled: !t.outDir, onClick: () => reveal(t.taskId, 'character_card.json'),
              }, '📄'),
              h('button', {
                type: 'button', className: 'n2c-btn n2c-btn-sm',
                disabled: !t.outDir, onClick: () => openCard(t.taskId),
              }, '👁'))))))
        : null;

      /** 任务库：列表 + 详情 + 文本产物预览（参考网页版「任务与产物 / 角色卡内容」） */
      const fmtTime = (s) => {
        if (!s) return '';
        const d = new Date(s);
        return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('zh-CN', {
          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
        });
      };
      const q = taskQuery.trim().toLowerCase();
      const filteredTasks = tasks.filter(t => !q
        || String(t.title || '').toLowerCase().includes(q)
        || String(t.taskId || '').toLowerCase().includes(q));

      const taskListItem = (t) => h('button', {
        key: t.taskId,
        type: 'button',
        className: 'n2c-task-item',
        'data-on': libraryTask?.taskId === t.taskId ? '1' : '0',
        onClick: () => openLibraryTask(t.taskId),
      },
      h('div', { className: 'n2c-task-item-title' }, t.title || '未命名任务'),
      h('div', { className: 'n2c-task-item-meta' },
        h('span', { className: 'n2c-pill' }, t.status || 'unknown'),
        t.hasCard ? h('span', { className: 'n2c-hint' }, '有卡') : null,
        h('span', { className: 'n2c-hint' }, fmtTime(t.finishedAt || t.createdAt || t.startedAt) || t.taskId)));

      const viewableArtifact = (name) => /\.(json|jsonl|md|txt|log|ya?ml)$/i.test(name)
        || name === 'character_card.json';

      const artifactRow = (a) => h('div', { key: a.name, className: 'n2c-file' },
        h('span', null, a.name),
        h('span', { className: 'n2c-row' },
          h('span', { className: 'n2c-hint' }, `${(a.size / 1024).toFixed(1)} KB`),
          viewableArtifact(a.name)
            ? h('button', {
              type: 'button', className: 'n2c-btn n2c-btn-sm',
              onClick: () => openArtifact(libraryTask.taskId, a.name),
            }, a.name === 'character_card.json' ? '查看角色卡' : '查看')
            : null,
          h('a', {
            className: 'n2c-btn n2c-btn-sm',
            style: { textDecoration: 'none' },
            href: `${API}/file?id=${encodeURIComponent(libraryTask.taskId)}&name=${encodeURIComponent(a.name)}`,
            download: a.name,
          }, '下载')));

      const libraryDetail = libraryLoading
        ? h('div', { className: 'n2c-hint' }, '读取任务详情…')
        : libraryError
          ? h('div', { className: 'n2c-err n2c-err-box' }, libraryError)
          : !libraryTask
            ? h('div', { className: 'n2c-empty' }, '从左侧选一个任务，查看它的产物、日志与角色卡')
            : h('div', { className: 'n2c-col', style: { gap: 10 } },
              h('div', { className: 'n2c-row', style: { justifyContent: 'space-between' } },
                h('div', { className: 'n2c-col', style: { gap: 2 } },
                  h('div', { className: 'n2c-modal-title' }, libraryTask.title || '未命名任务'),
                  h('div', { className: 'n2c-hint' },
                    `${libraryTask.taskId} · ${libraryTask.status || 'unknown'}`)),
                h('div', { className: 'n2c-row' },
                  h('button', {
                    type: 'button', className: 'n2c-btn n2c-btn-sm',
                    onClick: () => reveal(libraryTask.taskId),
                  }, '📂 打开目录'),
                  h('button', {
                    type: 'button', className: 'n2c-btn n2c-btn-sm',
                    onClick: () => reveal(libraryTask.taskId, 'character_card.json'),
                  }, '📄 定位卡'))),
              (() => {
                const c = libraryTask.meta?.counts || {};
                const parts = [
                  c.chars ? `${c.chars} 字` : '',
                  c.chapters ? `${c.chapters} 章` : '',
                  c.characters !== undefined ? `${c.characters} 人物` : '',
                  c.worldbookEntries !== undefined ? `${c.worldbookEntries} 世界书` : '',
                  c.events !== undefined ? `${c.events} 事件` : '',
                ].filter(Boolean);
                return parts.length
                  ? h('div', { className: 'n2c-row' }, parts.map(p => h('span', { key: p, className: 'n2c-pill' }, p)))
                  : null;
              })(),
              h('div', { className: 'n2c-label' }, `产物（${(libraryTask.artifacts || []).length}）`),
              h('div', { className: 'n2c-col', style: { gap: 2 } },
                (libraryTask.artifacts || []).map(artifactRow)),
              h('div', { className: 'n2c-hint' },
                '「查看」打开文本产物；角色卡用弹层预览。这里的任务来自磁盘，插件重载后旧任务也能打开。'));

      const libraryView = h('div', { className: 'n2c-library' },
        h('div', { className: 'n2c-library-list' },
          h('div', { className: 'n2c-row' },
            h('input', {
              className: 'n2c-input', value: taskQuery,
              onChange: e => setTaskQuery(e.target.value),
              placeholder: '搜索标题 / 任务 ID…',
            }),
            h('button', {
              type: 'button', className: 'n2c-btn n2c-btn-sm',
              onClick: loadTasks,
            }, '刷新')),
          h('div', { className: 'n2c-task-list-scroll' },
            filteredTasks.length
              ? filteredTasks.map(taskListItem)
              : h('div', { className: 'n2c-empty' },
                tasks.length ? '没有匹配的任务' : '还没有任务'))),
        h('div', { className: 'n2c-library-detail' }, libraryDetail));

      const artifactModal = artifactView
        ? h('div', {
          className: 'n2c-modal-backdrop',
          onClick: () => setArtifactView(null),
        },
        h('div', {
          className: 'n2c-modal n2c-modal-wide',
          onClick: e => e.stopPropagation(),
        },
        h('div', { className: 'n2c-modal-head' },
          h('div', { className: 'n2c-col', style: { gap: 2 } },
            h('div', { className: 'n2c-modal-title' }, artifactView.name),
            h('div', { className: 'n2c-hint' }, artifactView.taskId)),
          h('button', {
            type: 'button', className: 'n2c-btn n2c-btn-sm',
            onClick: () => setArtifactView(null),
          }, '✕')),
        h('pre', { className: 'n2c-artifact-pre' }, artifactView.text),
        h('div', { className: 'n2c-row n2c-modal-actions' },
          h('a', {
            className: 'n2c-btn n2c-btn-primary n2c-btn-sm',
            style: { textDecoration: 'none' },
            href: `${API}/file?id=${encodeURIComponent(artifactView.taskId)}&name=${encodeURIComponent(artifactView.name)}`,
            download: artifactView.name,
          }, '下载文件'),
          h('button', {
            type: 'button', className: 'n2c-btn n2c-btn-sm',
            onClick: () => setArtifactView(null),
          }, '关闭'))))
        : null;

      /**
       * 角色卡预览弹层。
       *
       * 只读展示：卡名 / 描述 / 性格 / 场景 / 开场白 / 世界书条目（折叠）。
       * 数据来自 `/novel2card/card`，所以插件重载后的旧任务也能打开。
       */
      const cardModal = cardView
        ? h('div', {
          className: 'n2c-modal-backdrop',
          onClick: closeCard,
        },
        h('div', {
          className: 'n2c-modal',
          onClick: e => e.stopPropagation(),
        },
        h('div', { className: 'n2c-modal-head' },
          h('div', { className: 'n2c-col', style: { gap: 2 } },
            h('div', { className: 'n2c-modal-title' },
              cardView.card?.data?.name || cardView.card?.name || '角色卡预览'),
            h('div', { className: 'n2c-hint' }, cardView.taskId)),
          h('button', {
            type: 'button', className: 'n2c-btn n2c-btn-sm', onClick: closeCard,
          }, '✕')),

        cardLoading
          ? h('div', { className: 'n2c-hint' }, '正在读取 character_card.json…')
          : cardError
            ? h('div', { className: 'n2c-err n2c-err-box' }, cardError)
            : cardView.card
              ? (() => {
                const d = cardView.card.data || cardView.card;
                const entries = d.character_book?.entries || [];
                const regexCount = d.extensions?.regex_scripts?.length || 0;
                const field = (label, value) => value
                  ? h('details', { className: 'n2c-preview-block' },
                    h('summary', null, label),
                    h('div', { className: 'n2c-preview-text' }, value))
                  : null;
                return h('div', { className: 'n2c-col', style: { gap: 8 } },
                  h('div', { className: 'n2c-row n2c-preview-stats' },
                    h('span', { className: 'n2c-pill' }, `世界书 ${entries.length}`),
                    h('span', { className: 'n2c-pill' }, `正则 ${regexCount}`),
                    d.character_version
                      ? h('span', { className: 'n2c-pill' }, `版本 ${d.character_version}`)
                      : null),
                  field('描述', d.description),
                  field('性格', d.personality),
                  field('场景', d.scenario),
                  field('开场白', d.first_mes),
                  h('div', { className: 'n2c-label', style: { marginTop: 2 } },
                    `世界书条目（${entries.length}）`),
                  h('div', { className: 'n2c-col', style: { gap: 4 } },
                    entries.map((en, i) => h('details', {
                      key: `${en.comment || en.id || i}`,
                      className: 'n2c-preview-block',
                    },
                    h('summary', null, en.comment || `条目 ${i + 1}`),
                    h('div', { className: 'n2c-preview-text' }, en.content || '')))));
              })()
              : h('div', { className: 'n2c-hint' }, '没有可预览的角色卡'),

        h('div', { className: 'n2c-row n2c-modal-actions' },
          h('a', {
            className: 'n2c-btn n2c-btn-primary n2c-btn-sm',
            style: { textDecoration: 'none' },
            href: `${API}/file?id=${encodeURIComponent(cardView.taskId)}&name=character_card.json`,
            download: 'character_card.json',
          }, '下载角色卡'),
          h('button', {
            type: 'button', className: 'n2c-btn n2c-btn-sm',
            onClick: () => reveal(cardView.taskId, 'character_card.json'),
          }, '📄 定位文件'),
          h('button', { type: 'button', className: 'n2c-btn n2c-btn-sm', onClick: closeCard }, '关闭'))))
        : null;

      return h('div', { className: 'n2c-root' },
        header,
        tabs,
        tab === 'library'
          ? libraryView
          : h('div', { className: 'n2c-layout' },
            h('div', { className: 'n2c-main' }, inputSection, settingsSection),
            h('aside', { className: 'n2c-rail' }, statusCard, artifactsCard, historyCard)),
        cardModal,
        artifactModal);

    }

    /**
     * 只声明 `slots`。
     *
     * `layout`（`ctx.layout.selectPanel` 等）**不放进 inject** —— 那样在没有 layout
     * 服务的组合里整个条目都不会激活，侧栏图标也不会出现。真正必需的是 slots。
     * 需要 layout 时用 `ctx.layout` 直接读，并用 try/catch 兜住。
     */
    return {
      inject: ['slots'],
      apply(ctx) {
        /**
         * 面板 key。
         *
         * ⚠️ 这个字符串**必须同时**用于 `main` 槽位的 key 与 `sidebar.panellist`
         * 条目的 id —— DSH 的机制就是这样把两者对起来的：
         *   main（keyed）：「Central panel selected by sidebar entry id」
         *   sidebar.panellist（list）：「Each list id addresses the matching main panel;
         *                              the sidebar owns the button」
         */
        const PANEL_KEY = 'novel2card';

        /**
         * 侧栏图标。
         *
         * ownerProps 提供 `{ size, active }` —— 只需画一个方形图标，
         * 按钮本体（点击、选中态、tooltip）由 sidebar 自己渲染。
         */
        function SidebarIcon(props) {
          useStyles();
          const size = (props && props.size) || 20;
          const active = !!(props && props.active);
          return h('span', {
            className: 'n2c-panel-icon',
            'data-active': active ? '1' : '0',
            style: { width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.85) + 'px' },
            'aria-hidden': true,
          }, '🃏');
        }

        // ① 中央面板（main 是 keyed 槽位，key 必须与侧栏条目的 id 一致）
        ctx.slots.inject('main', () => ctx.slots.register(
          { name: 'main', key: PANEL_KEY },
          Panel,
        ));

        // ② 侧栏图标（id = 上面那个 key，点了由 sidebar 切到对应面板）
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
          {
            name: 'sidebar.panellist',
            id: PANEL_KEY,
            order: 20,
            // label 用 thunk：每次投影都重读，便于以后接 locale
            label: () => '角色卡生成',
          },
          SidebarIcon,
        ));

        /**
         * 兜底：如果这个版本的 sidebar 不认 id → main key 的对应关系，
         * 至少让 `ctx.layout.selectPanel()` 可用（用户可以从命令或后续 UI 调用）。
         * 这里不做多余的自动切换，避免和 sidebar 自己的行为打架。
         */
        try {
          if (ctx.layout && typeof ctx.layout.selectPanel !== 'function') {
            console.warn('[novel2card] ctx.layout.selectPanel 不可用；面板已注册到 main，'
              + '但侧栏按钮可能无法切换过去');
          }
        } catch { /* 忽略 */ }
      },
    };
  },
});
