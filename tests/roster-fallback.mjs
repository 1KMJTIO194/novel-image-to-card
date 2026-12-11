/**
 * 人物名单兜底测试：原文**没有专有名字**时，从事件参与者回收角色。
 *
 * 事故背景（task_1796933392624）：
 *   9132 字、6 个剧情事件、世界观 21 条，但 `人物 0`。
 *   原因不是模型坏了，而是名单 prompt 只收"专有名字"，
 *   而这篇通篇用「老师 / 辣妹 / 麻花辫女生」这类描述性称呼 → 名单被清空。
 *
 * 这里钉住：
 *   ① 名单为空 + 事件 participants 有描述性角色 → 能回收成人物条目
 *   ② 代词 / 群体词 / 没在原文出现的词不回收
 *   ③ 回收的角色会真的生成档案并进卡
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

const { runPipeline, rosterFromEventParticipants } = await import(
  pathToFileURL(path.join(ROOT, 'src/pipeline.js')).href
);

// ============================================================
console.log('\n【1】纯函数：从事件参与者回收');
{
  const text = '老师走进教室，辣妹在座位上，麻花辫女生低着头。老师宣布检查，辣妹不服。';
  const r = rosterFromEventParticipants([
    { participants: ['老师', '辣妹'] },
    { participants: ['老师', '麻花辫女生'] },
    { participants: ['她', '众人', '学生们', '路人', '校外的人'] },
  ], text);
  ok('回收出现过的描述性角色', r.some(x => x.name === '老师') && r.some(x => x.name === '辣妹'), JSON.stringify(r));
  ok('过滤代词/群体词/原文没有的人',
    !r.some(x => ['她', '众人', '学生们', '路人', '校外的人'].includes(x.name)), JSON.stringify(r));
  ok('去重（老师只出现一次）', r.filter(x => x.name === '老师').length === 1, '');
}

// ============================================================
console.log('\n【2】真跑 pipeline：名单为空时人物不再为 0');
{
  const text = [
    '第一章 检查',
    '老师走进教室，辣妹在座位上翘着腿，麻花辫女生低着头。老师宣布开始检查，辣妹不服，麻花辫女生沉默。'.repeat(20),
    '第二章 放学',
    '老师留下辣妹谈话，麻花辫女生先走了。老师叹气，辣妹撇嘴。'.repeat(20),
  ].join('\n');

  const calls = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    const sys = (body.messages || []).find(m => m.role === 'system')?.content || '';
    const user = (body.messages || []).find(m => m.role === 'user')?.content || '';
    calls.push({ sys, user });

    let out = {};
    if (/章节级多任务抽取器/.test(sys)) {
      out = {
        mentions: [],
        events: [
          { name: '事件1', chapter: '第1块', quote: '老师走进教室', canon: '老师进教室检查。', pressure: 'core', participants: ['老师', '辣妹'] },
          { name: '事件2', chapter: '第1块', quote: '麻花辫女生沉默', canon: '麻花辫女生沉默。', pressure: 'flexible', participants: ['麻花辫女生'] },
        ],
      };
    } else if (/人物名单抽取器/.test(sys)) {
      // 关键：模型按"只收专名"的规则返回空名单
      out = { characters: [] };
    } else if (/人物档案抽取器/.test(sys)) {
      const name = (/角色名：([^\n]+)/.exec(user) || [])[1] || '人物';
      out = { name, content_yaml: `name: ${name}\nappearance: |\n  描写${name}\n` };
    } else if (/事件条目撰写器|事件条目抽取器/.test(sys)) {
      out = { events: [] };
    } else if (/剧情梗概撰写器|剧情简介撰写器/.test(sys)) {
      out = { synopsis: '简介。' };
    } else if (/时间线锚点/.test(sys)) {
      out = { origin: { raw: '开场', event: '事件1' } };
    } else if (/阶段划分器/.test(sys)) {
      out = { phases: [] };
    } else if (/人设变化抽取器/.test(sys)) {
      out = { deltas: [] };
    } else if (/世界观抽取器|世界观与物品抽取器/.test(sys)) {
      out = { worldbook: [], items: [] };
    } else if (/热门作品/.test(sys)) {
      out = { popular: false };
    } else if (/分批阅读助手/.test(sys)) {
      out = { summary: '摘要' };
    } else if (/角色卡基础字段|生成 SillyTavern/.test(sys)) {
      out = { name: '无专名测试', description: 'x', personality: 'x', scenario: 'x', first_mes: '你好' };
    }

    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }], usage: {} }),
      { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const dir = await mkdtemp(path.join(tmpdir(), 'n2c-roster-fallback-'));
  try {
    const novel = path.join(dir, 'n.txt');
    await writeFile(novel, text, 'utf-8');
    const taskDir = path.join(dir, 'task_x');
    const events = [];
    const emit = (ev, data) => { if (ev === 'progress' && data?.msg) events.push(String(data.msg)); };
    const r = await runPipeline({
      outDir: taskDir, novelPath: novel,
      baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'k', model: 'm', title: '无专名测试',
      outputMode: 'card', detailLevel: 'basic', contentMode: 'restricted',
      maxCharacters: 5, charBatchSize: 1, concurrency: 1, chunkMaxLen: 3000,
    }, emit);
    const card = JSON.parse(await readFile(path.join(taskDir, 'character_card.json'), 'utf-8'));
    const entries = card.data.character_book.entries.filter(e => /^\[character/.test(e.comment || ''));
    const names = entries.map(e => (String(e.comment).match(/] (.+)$/) || [])[1]);
    const count = r?.meta?.counts?.characters ?? -1;

    ok('meta 里人物数不再为 0', count > 0, String(count));
    ok('卡里有人物条目', entries.length > 0, String(entries.length));
    ok('回收的是事件里有戏份的描述性角色（老师 / 辣妹 / 麻花辫女生）',
      names.includes('老师') && names.includes('辣妹'), JSON.stringify(names));
    ok('没有把「我 / 众人 / 学生们」这类指代收进来',
      !names.some(n => ['我', '众人', '学生们'].includes(n)), JSON.stringify(names));
    ok('日志明确提示这是兜底、建议核对',
      events.some(m => /从事件参与者回收/.test(m)), JSON.stringify(events.filter(m => /回收/.test(m))));
    ok('人物档案调用确实按这些名字发过',
      calls.some(c => /人物档案抽取器/.test(c.sys) && c.user.includes('老师')), '');
  } finally {
    globalThis.fetch = orig;
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

console.log(`\n${'='.repeat(46)}`);
console.log(`  人物名单兜底测试：通过 ${pass} · 失败 ${fail}`);
console.log(`${'='.repeat(46)}\n`);
if (failures.length) { console.log('失败明细：'); for (const f of failures) console.log('  - ' + f); }
process.exit(fail ? 1 : 0);
