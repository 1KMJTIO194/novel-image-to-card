/**
 * 剧情大纲测试（逐段补充，可选）
 *
 * 用户需求：「增加一个大致剧情内容用于 ai 生成参考，使剧情更合理更准确、
 * 角色卡人设不会错误遗漏；必须记载所有发生的事件，描述发生了什么、
 * 角色有什么动作、什么反应；每个段落进行补充；功能可选择」。
 *
 * 这里钉住：
 *   ① prompt 要求（覆盖全部事件 / 动作反应 / 只写已发生）
 *   ② 完整版默认开启：每批一次调用，且**后一段能看到前文大纲**（衔接）
 *   ③ 大纲作为参考进入人物档案 / 事件条目 / 剧情简介的 prompt
 *   ④ 卡里生成 [plot] 分段条目，keys 来自该段事件名（按事件触发）
 *   ⑤ 基础版默认关闭；可强制开/关
 *   ⑥ 生成失败时用事件清单兜底（不丢参考、不中断）
 *   ⑦ meta 记录开关与分段
 */
import path from 'node:path';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const failures = [];
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(`${name}${extra ? ' —— ' + extra : ''}`); console.log(`  ✗ ${name}${extra ? ' —— ' + extra : ''}`); }
};

const S = await import(pathToFileURL(path.join(ROOT, 'src/steps.js')).href);
const { runPipeline } = await import(pathToFileURL(path.join(ROOT, 'src/pipeline.js')).href);

// ============================================================
console.log('\n【1】prompt 要求');
{
  const p = S.STEP_PLOT_OUTLINE;
  ok('存在剧情大纲 prompt', typeof p === 'string' && p.length > 200, String(p?.length));
  ok('要求覆盖全部事件（一个都不能漏）', /每一个事件，一个都不能漏/.test(p), '');
  ok('要求写清谁做了什么 / 什么反应 / 结果', /谁做了什么/.test(p) && /反应/.test(p) && /结果/.test(p), '');
  ok('要求只写已发生的事（反剧透）', /只写\*\*已经发生\*\*的事/.test(p) && /不写后续预测/.test(p), '');
  ok('要求与前文衔接且不重复', /衔接/.test(p) && /不要重复前文/.test(p), '');
  ok('输出 JSON 带 plot 键', /"plot"/.test(p), '');
}

// ============================================================
const CHAPTERS = 9;
const BATCH = 3;
const chapterTitles = Array.from({ length: CHAPTERS }, (_, i) => `第${i + 1}章 段${i + 1}`);
const chapterTexts = chapterTitles.map((_, i) => `【CH${i + 1}】` + '林昭与沈砚查案，发生冲突并解决。'.repeat(60));

async function run({ detailLevel = 'full', plotOutline, plotFail = false } = {}) {
  const calls = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    const sys = (body.messages || []).find(m => m.role === 'system')?.content || '';
    const user = (body.messages || []).find(m => m.role === 'user')?.content || '';
    const kind = /剧情大纲撰写器/.test(sys) ? 'plot'
      : /章节级多任务抽取器/.test(sys) ? 'chapter'
        : /事件条目抽取器|事件条目撰写器/.test(sys) ? 'event'
          : /剧情梗概撰写器/.test(sys) ? 'synopsis'
            : /人物档案抽取器/.test(sys) ? 'profile'
              : /人物名单抽取器/.test(sys) ? 'roster'
                : /世界观与物品抽取器|世界观抽取器/.test(sys) ? 'worldbook'
                  : /阶段划分器/.test(sys) ? 'phases'
                    : /人设变化抽取器/.test(sys) ? 'deltas'
                      : /时间线锚点/.test(sys) ? 'origin'
                        : /热门作品/.test(sys) ? 'popular'
                          : /分批阅读助手/.test(sys) ? 'batch-summary'
                            : /角色卡基础字段|生成 SillyTavern/.test(sys) ? 'card-fields'
                              : 'other';
    calls.push({ kind, sys, user });

    let out = {};
    if (kind === 'plot') {
      if (plotFail) throw new Error('模拟大纲失败');
      // 每段带一个独有标记，便于验证"后一段看到了前文大纲"
      const m = /本段章节：([^\n]+)/.exec(user);
      out = { plot: `【本段事件】${(m ? m[1] : '段').slice(0, 12)} 里林昭查案、沈砚配合，知府反应惊慌。` };
    } else if (kind === 'chapter') {
      const title = (user.match(/章节：([^\n]+)/) || [])[1] || '';
      const n = (title.match(/第(\d+)章/) || [])[1] || '0';
      out = {
        mentions: [{ time: '春', event: `事件${n}`, pressure: 'core' }],
        events: [{ name: `事件${n}`, canon: `第 ${n} 段`, pressure: 'core' }],
      };
    } else if (kind === 'event') {
      const names = [...user.matchAll(/"name":\s*"([^"]+)"/g)].map(m => m[1]);
      out = names.map(n => ({ name: n, keys: [n], content_yaml: `name: ${n}\n起因: |\n  x\n经过: |\n  y` }));
    } else if (kind === 'synopsis') out = { synopsis: '整部作品的剧情梗概。'.repeat(20) };
    else if (kind === 'profile') {
      const name = (/角色名：([^\n]+)/.exec(user) || [])[1] || 'x';
      out = { name, content_yaml: `name: ${name}\nappearance: |\n  描述` };
    } else if (kind === 'roster') out = { characters: [{ name: '林昭', aliases: [] }, { name: '沈砚', aliases: [] }] };
    else if (kind === 'worldbook') {
      out = {
        worldbook: [1, 2].map(i => ({ category: 'map_world', name: `设定${i}`, keys: [`设定${i}`], content: '设定'.repeat(20) })),
        items: [],
      };
    } else if (kind === 'phases') out = { phases: [] };
    else if (kind === 'deltas') out = { deltas: [] };
    else if (kind === 'origin') out = { origin: { event: '事件1' } };
    else if (kind === 'popular') out = { popular: false };
    else if (kind === 'batch-summary') out = { summary: '摘要' };
    else if (kind === 'card-fields') out = { name: '大纲测试卡', description: 'x', personality: 'x', scenario: 'x', first_mes: '你好' };

    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }], usage: {} }),
      { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const dir = await mkdtemp(path.join(tmpdir(), 'n2c-plot-'));
  try {
    await writeFile(path.join(dir, 'n.txt'), chapterTitles.map((t, i) => `${t}\n${chapterTexts[i]}`).join('\n'), 'utf-8');
    const taskDir = path.join(dir, 'task_x');
    await runPipeline({
      outDir: taskDir, novelPath: path.join(dir, 'n.txt'),
      baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'k', model: 'm', title: '剧情大纲测试',
      outputMode: 'card', detailLevel, batchChapters: BATCH,
      ...(plotOutline === undefined ? {} : { plotOutline }),
    }, () => {});
    const card = JSON.parse(await readFile(path.join(taskDir, 'character_card.json'), 'utf-8'));
    const meta = JSON.parse(await readFile(path.join(taskDir, 'meta.json'), 'utf-8'));
    let worldbook = null;
    try { worldbook = JSON.parse(await readFile(path.join(taskDir, 'worldbook.json'), 'utf-8')); } catch { /* 可能没有 */ }
    return { calls, card, meta, worldbook };
  } finally {
    globalThis.fetch = orig;
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const plotCalls = (calls) => calls.filter(c => c.kind === 'plot');
const plotEntries = (card) => (card.data.character_book.entries || []).filter(e => /^\[plot\]/.test(e.comment || ''));

// ============================================================
console.log('\n【2】完整版默认开启');
{
  const { calls, card, meta, worldbook } = await run({ detailLevel: 'full' });
  ok('每批一次大纲调用（9 章 / 每批 3 章 = 3 段）', plotCalls(calls).length === BATCH, String(plotCalls(calls).length));
  ok('第 2 段调用带上了前文大纲（衔接）',
    /前文剧情大纲/.test(plotCalls(calls)[1]?.user || ''), String(plotCalls(calls)[1]?.user || '').slice(0, 120));
  ok('第 1 段不重复喂前文', !/前文剧情大纲/.test(plotCalls(calls)[0]?.user || ''), '');

  const pe = plotEntries(card);
  ok('卡里有 [plot] 分段条目', pe.length === BATCH, String(pe.length));
  ok('[plot] 条目 keys 来自该段事件名',
    pe.every(e => e.keys.length > 0 && e.keys.every(k => /^事件\d+$/.test(k))), JSON.stringify(pe.map(e => e.keys)));
  ok('[plot] 条目不是常驻（按需触发）', pe.every(e => e.constant === false && e.enabled === true), '');
  ok('[plot] 正文包含该段剧情', pe.every(e => /林昭查案/.test(e.content)), '');

  const profileCalls = calls.filter(c => c.kind === 'profile');
  ok('人物档案的 prompt 带了大纲参考', profileCalls.length > 0 && profileCalls.every(c => c.user.includes('剧情大纲（参考')),
    String(profileCalls.length));
  const evCalls = calls.filter(c => c.kind === 'event');
  ok('事件条目的 prompt 带了本段大纲参考',
    evCalls.length > 0 && evCalls.every(c => c.user.includes('剧情大纲')), String(evCalls.length));
  const synCalls = calls.filter(c => c.kind === 'synopsis');
  ok('剧情简介的 prompt 带了大纲（比分批摘要更完整）',
    synCalls.length === 1 && synCalls[0].user.includes('分段剧情大纲'), '');

  ok('meta 记录开关为 true', meta.options?.plotOutline === true, JSON.stringify(meta.options?.plotOutline));
  ok('meta 记录分段数（3 段）', meta.plotOutline?.segments?.length === BATCH, JSON.stringify(meta.plotOutline));
  ok('A 包 worldbook 里也有 [plot] 条目',
    (worldbook?.entries || []).filter(e => /^\[plot\]/.test(e.comment || '')).length === BATCH,
    String((worldbook?.entries || []).length));
}

// ============================================================
console.log('\n【3】基础版默认关闭');
{
  const { calls, card, meta } = await run({ detailLevel: 'basic' });
  ok('没有大纲调用', plotCalls(calls).length === 0, String(plotCalls(calls).length));
  ok('卡里没有 [plot] 条目', plotEntries(card).length === 0, String(plotEntries(card).length));
  ok('meta 记录开关为 false', meta.options?.plotOutline === false, JSON.stringify(meta.options?.plotOutline));
  ok('人物档案 prompt 不含大纲参考',
    calls.filter(c => c.kind === 'profile').every(c => !c.user.includes('剧情大纲（参考')), '');
}

// ============================================================
console.log('\n【4】强制开关');
{
  const on = await run({ detailLevel: 'basic', plotOutline: true });
  ok('基础版 + 强制开 → 有大纲调用', plotCalls(on.calls).length === BATCH, String(plotCalls(on.calls).length));
  ok('基础版 + 强制开 → 卡里有 [plot] 条目', plotEntries(on.card).length === BATCH, String(plotEntries(on.card).length));

  const off = await run({ detailLevel: 'full', plotOutline: false });
  ok('完整版 + 强制关 → 没有大纲调用', plotCalls(off.calls).length === 0, String(plotCalls(off.calls).length));
  ok('完整版 + 强制关 → 卡里没有 [plot]', plotEntries(off.card).length === 0, '');
}

// ============================================================
console.log('\n【5】大纲生成失败 → 事件清单兜底，不中断');
{
  const { calls, card, meta } = await run({ detailLevel: 'full', plotFail: true });
  ok('任务没有因为大纲失败而中断', plotCalls(calls).length >= BATCH, `${plotCalls(calls).length} 次调用（含重试）`);
  const pe = plotEntries(card);
  ok('失败也生成了 [plot] 条目（用事件清单兜底）', pe.length === BATCH, String(pe.length));
  ok('兜底正文带事件名与说明', pe.every(e => /【事件\d+】/.test(e.content)), JSON.stringify(pe[0]?.content?.slice(0, 80)));
  ok('meta 仍记录分段', meta.plotOutline?.segments?.length === BATCH, '');
}

console.log(`\n${'='.repeat(46)}`);
console.log(`  剧情大纲测试：通过 ${pass} · 失败 ${fail}`);
console.log(`${'='.repeat(46)}\n`);
if (failures.length) { console.log('失败明细：'); for (const f of failures) console.log('  - ' + f); }
process.exit(fail ? 1 : 0);
