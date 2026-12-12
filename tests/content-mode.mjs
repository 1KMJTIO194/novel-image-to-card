/**
 * 角色卡版本：普通版（不含成人内容）/ 成人版 测试
 *
 * 用户要求（原话）：
 *   「角色卡增加一个生成普通角色卡（不含成人内容的角色卡）
 *     生成成人版角色卡（完整的包含成人内容的角色卡）的功能」
 *
 * 钉住四件事：
 *   ① **默认必须是普通版**（不传 / 传错都回落普通版）——不能在用户不知情时产成人内容
 *   ② 普通版不能只靠 prompt：代码里必须真的把成人字段删掉（模型经常不听）
 *   ③ 成人版保留并写具体成人字段（小说路径模板已有这两个字段）
 *   ④ 两档都有"出场角色须成年"的底线
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const failures = [];
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(`${name}${extra ? ' —— ' + extra : ''}`); console.log(`  ✗ ${name}${extra ? ' —— ' + extra : ''}`); }
};

const C = await import(pathToFileURL(path.join(ROOT, 'src/content_mode.js')).href);
const IC = await import(pathToFileURL(path.join(ROOT, 'src/image_card.js')).href);
const IS = await import(pathToFileURL(path.join(ROOT, 'src/image_summary.js')).href);

// ============================================================
console.log('\n【1】三档归一化：默认限制版（不传 / 传错都不产出成人内容）');
{
  ok('不传 → restricted', C.normalizeContentMode(undefined) === 'restricted', '');
  ok('空串 → restricted', C.normalizeContentMode('') === 'restricted', '');
  ok('乱写 → restricted', C.normalizeContentMode('ultra') === 'restricted', '');
  ok('旧值 general → restricted（兼容历史前端）', C.normalizeContentMode('general') === 'restricted', '');
  ok('限制版 / 普通版别名', C.normalizeContentMode('限制版') === 'restricted'
    && C.normalizeContentMode('普通版') === 'restricted', '');
  ok('basic / 基础版 → basic', C.normalizeContentMode('basic') === 'basic'
    && C.normalizeContentMode('基础版') === 'basic', '');
  ok('adult → adult', C.normalizeContentMode('adult') === 'adult', '');
  ok('成人版 / r18 / nsfw 都认', C.normalizeContentMode('成人版') === 'adult'
    && C.normalizeContentMode('r18') === 'adult' && C.normalizeContentMode('nsfw') === 'adult', '');
  ok('大小写容错', C.normalizeContentMode(' ADULT ') === 'adult', '');
  ok('isAdultMode 只认成人版', C.isAdultMode('adult') && !C.isAdultMode('restricted') && !C.isAdultMode('basic'), '');
  ok('isRestrictedMode 只认限制版', C.isRestrictedMode('restricted') && !C.isRestrictedMode('basic')
    && !C.isRestrictedMode('adult'), '');
  ok('三档说明文字互不相同',
    new Set([C.describeContentMode('restricted'), C.describeContentMode('basic'), C.describeContentMode('adult')]).size === 3, '');
  ok('成人版说明提到成年与详细', /成年/.test(C.describeContentMode('adult')) && /详细/.test(C.describeContentMode('adult')), '');
  ok('基础版说明提到不刻意回避', /不刻意回避/.test(C.describeContentMode('basic')), '');
  ok('限制版说明提到回避', /回避/.test(C.describeContentMode('restricted')), '');
}

// ============================================================
console.log('\n【2】普通版：代码层删除成人字段（不只靠 prompt）');
{
  const yaml = [
    'name: 甲',
    'appearance: |',
    '  黑发',
    'erotic_abilities: |',
    '  敏感点在后颈',
    '私处细节描写: |',
    '  乳房：适中',
    '  小穴：未提及',
    '  肛门：未提及',
    'personality: |',
    '  内向',
  ].join('\n');

  const stripped = C.stripAdultFieldsFromYaml(yaml);
  ok('成人字段被删除', !/erotic_abilities/.test(stripped) && !/私处细节描写/.test(stripped), '');
  ok('成人字段**内容**也被删除', !/敏感点/.test(stripped) && !/乳房/.test(stripped) && !/小穴/.test(stripped), '');
  ok('其它字段完整保留', /name: 甲/.test(stripped) && /appearance: \|/.test(stripped)
    && /黑发/.test(stripped) && /personality: \|/.test(stripped) && /内向/.test(stripped), '');
  ok('不留下多余空行', !/\n{3,}/.test(stripped), JSON.stringify(stripped.slice(-30)));

  // 边界
  ok('空文本不崩', C.stripAdultFieldsFromYaml('') === '', '');
  ok('null 不崩', C.stripAdultFieldsFromYaml(null) === '', '');
  ok('没有成人字段的文本原样（除尾部空白归一）', C.stripAdultFieldsFromYaml('name: 甲\n').trim() === 'name: 甲', '');

  // 字段在末尾 / 字段在开头
  const tail = C.stripAdultFieldsFromYaml('name: 甲\nerotic_abilities: |\n  x\n');
  ok('末尾成人字段也能删', !/erotic_abilities/.test(tail) && /name: 甲/.test(tail), JSON.stringify(tail));
  const head = C.stripAdultFieldsFromYaml('私处细节描写: |\n  乳房：大\nname: 甲\n');
  ok('开头成人字段也能删', !/私处细节描写/.test(head) && /name: 甲/.test(head), JSON.stringify(head));

  // 条目级处理
  const item = { name: '甲', content: yaml, content_yaml: yaml };
  const g = C.applyContentModeToCharItem(item, 'restricted');
  const b = C.applyContentModeToCharItem(item, 'basic');
  const a = C.applyContentModeToCharItem(item, 'adult');
  ok('限制版处理条目：content 与 content_yaml 都清干净',
    !/erotic_abilities/.test(g.content) && !/erotic_abilities/.test(g.content_yaml), '');
  ok('基础版原样保留（不刻意回避也不删）', b.content === yaml && b.content_yaml === yaml, '');
  ok('成人版原样返回', a.content === yaml && a.content_yaml === yaml, '');
  ok('不修改传入对象', item.content === yaml, '');
}

// ============================================================
console.log('\n【3】prompt 规则：限制版禁止、基础版如实写、成人版写具体');
{
  const restricted = C.withContentRules('P', 'restricted', 'character');
  const basic = C.withContentRules('P', 'basic', 'character');
  const adult = C.withContentRules('P', 'adult', 'character');

  ok('限制版明确不写性描写', /不要写任何性描写/.test(restricted), '');
  ok('限制版要求整段省略两个成人字段',
    /erotic_abilities/.test(restricted) && /私处细节描写/.test(restricted) && /整段省略/.test(restricted), '');
  ok('限制版限制 preferences 只写日常喜好', /日常喜好/.test(restricted), '');

  ok('基础版说明「不刻意回避成人内容」', /不刻意回避成人内容/.test(basic), '');
  ok('基础版要求按原文如实写、不额外加码',
    /如实写/.test(basic) && /不要额外加码/.test(basic), '');
  ok('基础版成人字段可写、没依据不编造',
    /erotic_abilities/.test(basic) && /未提及/.test(basic) && /不要编造/.test(basic), '');
  ok('基础版**不**要求整段省略成人字段', !/整段省略/.test(basic), '');

  ok('成人版要求写清敏感点/癖好', /敏感点/.test(adult), '');
  ok('成人版要求按三项写私处', /乳房/.test(adult) && /小穴/.test(adult) && /肛门/.test(adult), '');
  ok('成人版禁止凭空编造', /不要凭空编造/.test(adult), '');
  ok('成人版要求写具体', /写具体/.test(adult), '');
  ok('成人版：动笔前先找出原文情欲点',
    /情欲点/.test(adult) && /动笔前先找出原文的/.test(adult), '');
  ok('成人版：未提及时参考原文已有内容补充并标（推断）',
    /参考原文已有内容/.test(adult) && /（推断）/.test(adult) && /不得新增/.test(adult), '');
  ok('成人事件：先找情欲点并围绕它写细',
    /情欲点/.test(C.EVENT_ADULT_RULE) && /围绕这些情欲点展开/.test(C.EVENT_ADULT_RULE), '');
  ok('成人事件：原文没有写性场景就不编造',
    /原文没有明确写性场景/.test(C.EVENT_ADULT_RULE) && /不要编造/.test(C.EVENT_ADULT_RULE), '');

  // 事件条目：三档都要有自己的规则（旧实现只给人物档案加规则）
  const evRestricted = C.withContentRules('P', 'restricted', 'event');
  const evBasic = C.withContentRules('P', 'basic', 'event');
  const evAdult = C.withContentRules('P', 'adult', 'event', { adultNote: '【年龄核对】明确成年：甲；未成年：乙' });
  ok('限制版：事件条目也回避性描写',
    /事件条目/.test(evRestricted) && /不要写性描写/.test(evRestricted), '');
  ok('基础版：事件条目如实写、不额外加码',
    /事件条目/.test(evBasic) && /如实写/.test(evBasic) && /不要额外加码/.test(evBasic), '');
  ok('成人版：情欲事件只在全员明确成年时写具体',
    /情欲事件/.test(evAdult) && /所有参与者都是明确成年人/.test(evAdult), '');
  ok('成人版：未成年/年龄不明只写结果', /未成年或年龄不明/.test(evAdult), '');
  ok('成人版：年龄核对结果注入事件 prompt', /【年龄核对】/.test(evAdult), '');
  ok('事件规则不串到人物档案', !/情欲事件/.test(adult), '');

  // 年龄提示词文案集中到 age_policy_text.js（逻辑在 age_policy.js，文案在附属文件）
  const ageTextSrc = await readFile(path.join(ROOT, 'src/age_policy_text.js'), 'utf-8');
  const cmSrc = await readFile(path.join(ROOT, 'src/content_mode.js'), 'utf-8');
  ok('年龄文案集中在 age_policy_text.js',
    /onlyAdultsLine/.test(ageTextSrc) && /eventMinorSkip/.test(ageTextSrc)
    && /describeAdult/.test(ageTextSrc), '');
  ok('content_mode 只引用 AGE_PROMPT，不再硬编码年龄限制句',
    /AGE_PROMPT\./.test(cmSrc) && !/仍然遵守上面的年龄底线/.test(cmSrc), '');

  // 年龄底线：三档都有（收紧成"只拦明确未成年 + 不许模糊年龄"）
  ok('三档都有年龄底线', /年龄底线/.test(restricted) && /年龄底线/.test(basic) && /年龄底线/.test(adult), '');
  ok('年龄底线只拦「明确未满 18」', /明确写出/.test(adult) && /未满 18 岁/.test(adult), '');
  ok('年龄底线说明未成年不写成人内容', /未成年/.test(adult) && /不适用/.test(adult), '');
  ok('kind=none 只加年龄底线', !/不要写任何性描写/.test(C.withContentRules('P', 'restricted', 'none'))
    && /年龄底线/.test(C.withContentRules('P', 'restricted', 'none')), '');
}

// ============================================================
console.log('\n【3b】成人版 + 完整版：性描写要写细（两档不再一样）');
{
  const D = await import(pathToFileURL(path.join(ROOT, 'src/detail_level.js')).href);
  const mark = '性描写要写细';
  const adultFull = C.withContentRules('P', 'adult', 'character', { full: true });
  const adultBasic = C.withContentRules('P', 'adult', 'character', { full: false });
  const restrictedFull = C.withContentRules('P', 'restricted', 'character', { full: true });
  const basicFull = C.withContentRules('P', 'basic', 'character', { full: true });

  ok('成人+完整版 prompt 追加「性描写要写细」', adultFull.includes(mark), '');
  ok('成人+基础档**不**追加（基础档 token/要求保持原样）', !adultBasic.includes(mark), '');
  ok('限制版+完整版**不**追加（限制版不写成人内容）', !restrictedFull.includes(mark), '');
  ok('基础版+完整版**不**追加（基础版不额外加码）', !basicFull.includes(mark), '');
  ok('图片总结路径（kind=summary）成人+完整版同样追加',
    C.withContentRules('P', 'adult', 'summary', { full: true }).includes(mark), '');

  ok('新规则要求 erotic_abilities 有依据时写详细并给字数下限',
    /erotic_abilities/.test(adultFull) && /≥120 字/.test(adultFull), '');
  ok('新规则要求私处三项分别写且给字数下限',
    /乳房/.test(adultFull) && /小穴/.test(adultFull) && /肛门/.test(adultFull) && /≥60 字/.test(adultFull), '');
  ok('新规则要求性经历写清「与谁/做了什么/反应」',
    /与谁、做了什么、角色当时反应/.test(adultFull), '');
  ok('新规则保留“没依据写未提及、不编造”', /不要编造/.test(adultFull), '');
  ok('成人+完整版仍以年龄底线结尾',
    adultFull.trimEnd().endsWith('（成人字段「未提及」），不要编造。'), '');

  /**
   * 回归说明：完整版自身的规则**不覆盖**两个成人字段 ——
   * 这正是之前"完整版 vs 基础版成人描写一样细"的原因。
   */
  ok('完整版人物规则本身不管成人字段（所以需要联动规则）',
    !/erotic_abilities|私处细节/.test(D.FULL_CHARACTER_RULE), '');
}

// ============================================================
console.log('\n【3c】年龄判定收紧：只拦明确未成年，且不许模糊真实年龄');
{
  ok('parseAgeValue：数字+岁', C.parseAgeValue('16岁') === 16 && C.parseAgeValue('20 岁') === 20, '');
  ok('parseAgeValue：带补充说明也能取数', C.parseAgeValue('16岁（原文明确）') === 16, '');
  ok('parseAgeValue：年龄区间取最小值（16-18岁 → 16，不能当 18 放行）',
    C.parseAgeValue('约16-18岁（推断）') === 16 && C.parseAgeValue('13～15岁') === 13, '');
  ok('parseAgeValue：中文年龄区间取最小值', C.parseAgeValue('十六至十八岁') === 16, '');
  ok('parseAgeValue：未满18按未成年处理', C.parseAgeValue('未满18岁') < 18, '');
  ok('parseAgeValue：带年份/身高不误判', C.parseAgeValue('1960年') === null && C.parseAgeValue('160cm') === null, '');

  // 快照式 → 当前年龄策略：解决“初登场未成年、后段成年”的一刀切
  const adultWithPast = C.parseAgeProfile('18岁（初登场16岁）');
  ok('当前 18、历史 16 → adultNow=true / transition=true',
    adultWithPast.adultNow === true && adultWithPast.transition === true
    && adultWithPast.currentAge === 18 && adultWithPast.minAge === 16, JSON.stringify(adultWithPast));
  const minorThenAdult = C.parseAgeProfile('16岁（后段18岁）');
  ok('当前 16、后段 18 → adultNow=false（仍按未成年拦）',
    minorThenAdult.adultNow === false && minorThenAdult.transition === true, JSON.stringify(minorThenAdult));
  const ambiguousRange = C.parseAgeProfile('约16-18岁（推断）');
  ok('16-18 区间 → 当前按 16，adultNow=false',
    ambiguousRange.adultNow === false && ambiguousRange.currentAge === 16, JSON.stringify(ambiguousRange));

  const adultPastYaml = 'name: 甲\nage: 18岁（初登场16岁）\nerotic_abilities: |\n  有依据的内容\n私处细节描写: |\n  有依据的内容\n';
  const transitionYaml = 'name: 甲\nage: 16岁（后段18岁）\nerotic_abilities: |\n  x\n私处细节描写: |\n  y\n';
  ok('成人版 + 当前18/历史16 → 保留字段（不因历史未成年误伤）',
    /erotic_abilities/.test(C.applyContentModeToCharItem({ content_yaml: adultPastYaml }, 'adult').content_yaml), '');
  ok('成人版 + 当前16/后段18 → 仍删除（当前未成年）',
    !/erotic_abilities/.test(C.applyContentModeToCharItem({ content_yaml: transitionYaml }, 'adult').content_yaml), '');
  const note = C.buildAgeNote([
    { name: '成年甲', content: adultPastYaml },
    { name: '未成年乙', content: 'name: 乙\nage: 14岁\n' },
  ]);
  ok('年龄核对清单区分当前成年/未成年，并提示历史未成年',
    /明确成年：成年甲/.test(note) && /未成年\/年龄不明：未成年乙/.test(note)
    && /不写未成年时期/.test(note), note);
  ok('parseAgeValue：中文数字', C.parseAgeValue('十六岁') === 16 && C.parseAgeValue('二十岁') === 20,
    `${C.parseAgeValue('十六岁')}/${C.parseAgeValue('二十岁')}`);
  ok('parseAgeValue：未提及/未知/不适用 → null',
    C.parseAgeValue('未提及') === null && C.parseAgeValue('年龄未知') === null
    && C.parseAgeValue('不适用') === null && C.parseAgeValue('') === null, '');
  ok('parseAgeValue：带「未知」的模糊年龄不当未成年',
    C.parseAgeValue('外表约三十岁，实际年龄未知') === null, String(C.parseAgeValue('外表约三十岁，实际年龄未知')));

  const minorYaml = 'name: 甲\nage: 十六岁\nappearance: |\n  少女\nerotic_abilities: |\n  x\n私处细节描写: |\n  y\n';
  const adultYaml = 'name: 甲\nage: 二十岁\nappearance: |\n  少女\nerotic_abilities: |\n  x\n私处细节描写: |\n  y\n';
  ok('isExplicitMinorText：明确 16 岁 → true', C.isExplicitMinorText(minorYaml) === true, '');
  ok('isExplicitMinorText：16-18 岁区间 → true（取最小年龄）',
    C.isExplicitMinorText('name: 甲\nage: 约16-18岁（推断）\n') === true, '');
  ok('isExplicitMinorText：明确 20 岁 → false', C.isExplicitMinorText(adultYaml) === false, '');
  ok('isExplicitMinorText：没写年龄 → false（不误伤）',
    C.isExplicitMinorText('name: 甲\nappearance: |\n  少女\n') === false, '');
  ok('isExplicitMinorText：「看起来年轻」不算未成年',
    C.isExplicitMinorText('name: 甲\nappearance: |\n  童颜，看起来十六岁\n') === false, '');

  // 代码兜底：即使模型没遵守 prompt，明确 <18 也删成人字段
  const adultModeMinor = C.applyContentModeToCharItem({ content_yaml: minorYaml }, 'adult');
  const basicModeMinor = C.applyContentModeToCharItem({ content_yaml: minorYaml }, 'basic');
  const adultModeAdult = C.applyContentModeToCharItem({ content_yaml: adultYaml }, 'adult');
  ok('成人版 + 明确未成年 → 代码删成人字段',
    !/erotic_abilities|私处细节描写/.test(adultModeMinor.content_yaml), '');
  ok('基础版 + 明确未成年 → 代码删成人字段',
    !/erotic_abilities|私处细节描写/.test(basicModeMinor.content_yaml), '');
  ok('成人版 + 明确成年 → 保留（不误伤）',
    /erotic_abilities/.test(adultModeAdult.content_yaml), '');

  // 规则措辞：明确成年要正常写、age 不许改
  ok('规则要求明确成年正常写、不因「少女/童颜/年轻」回避',
    /明确成年/.test(C.ADULT_BASELINE_RULE) && /少女/.test(C.ADULT_BASELINE_RULE)
    && /童颜/.test(C.ADULT_BASELINE_RULE), '');
  ok('规则禁止改写/模糊 age',
    /禁止/.test(C.ADULT_BASELINE_RULE) && /改写年龄/.test(C.ADULT_BASELINE_RULE)
    && /模糊/.test(C.ADULT_BASELINE_RULE), '');
  ok('成人+完整版规则只在「明确写出未成年」时拦',
    /明确写出/.test(C.ADULT_FULL_DETAIL_RULE) && !/暗示未成年/.test(C.ADULT_FULL_DETAIL_RULE), '');
}

// ============================================================
console.log('\n【4】图片路径：普通版/成人版渲染差异（真跑装配）');
{
  const profiles = [{ name: '甲', appearance: '黑发', clothing: '白衣', imageIndex: 0 }];
  const mkSummary = () => ({
    world: { overview: '', era: '', locations: [], factions: [], systems: [], history: [] },
    characters: [{
      name: '甲', appearance: '黑发', clothing: '白衣',
      eroticAbilities: '敏感点在后颈', privateDetails: '乳房：适中',
    }],
    scenario: '', opening: '',
  });

  const gen = await IC.buildCardFromExtraction({ profiles, title: 't', summary: mkSummary(), contentMode: 'restricted' });
  const basic = await IC.buildCardFromExtraction({ profiles, title: 't', summary: mkSummary(), contentMode: 'basic' });
  const adult = await IC.buildCardFromExtraction({ profiles, title: 't', summary: mkSummary(), contentMode: 'adult' });
  const genYaml = gen.characters[0].content_yaml;
  const basicYaml = basic.characters[0].content_yaml;
  const adultYaml = adult.characters[0].content_yaml;

  ok('限制版人物条目无成人字段', !/erotic_abilities/.test(genYaml) && !/私处细节描写/.test(genYaml), genYaml);
  ok('限制版条目仍有正常字段', /name: 甲/.test(genYaml) && /appearance: \|/.test(genYaml), '');
  ok('基础版保留成人字段（不刻意回避）',
    /erotic_abilities/.test(basicYaml) && /私处细节描写/.test(basicYaml), basicYaml);
  ok('成人版人物条目含成人字段', /erotic_abilities/.test(adultYaml) && /私处细节描写/.test(adultYaml), adultYaml);
  ok('成人版字段内容正确', /敏感点在后颈/.test(adultYaml) && /乳房：适中/.test(adultYaml), '');

  // 回退路径（没有 summary）也必须遵守限制版
  const fallback = await IC.buildCardFromExtraction({ profiles, title: 't', summary: null, contentMode: 'restricted' });
  ok('回退路径（无总结）限制版也无成人字段',
    !/erotic_abilities|私处细节描写/.test(fallback.characters[0].content_yaml), '');

  // 默认（不传 contentMode）= 限制版
  const dflt = await IC.buildCardFromExtraction({ profiles, title: 't', summary: mkSummary() });
  ok('不传版本时按限制版处理（安全默认）', !/erotic_abilities/.test(dflt.characters[0].content_yaml), '');
}

// ============================================================
console.log('\n【5】图片路径的总结：限制版清空成人字段，基础/成人版保留');
{
  const mkLLM = (payload) => ({
    async chatJSON() { return payload; },
  });
  const payload = {
    characters: [{ name: '甲', appearance: '黑发', erotic_abilities: '敏感点', 私处细节描写: '乳房：大' }],
  };
  const gen = await IS.extractCardSummary({ llm: mkLLM(payload), profiles: [{ name: '甲', appearance: '黑发' }], contentMode: 'restricted' });
  const basic = await IS.extractCardSummary({ llm: mkLLM(payload), profiles: [{ name: '甲', appearance: '黑发' }], contentMode: 'basic' });
  const adult = await IS.extractCardSummary({ llm: mkLLM(payload), profiles: [{ name: '甲', appearance: '黑发' }], contentMode: 'adult' });
  ok('限制版：成人字段被清空', !gen.characters[0].eroticAbilities && !gen.characters[0].privateDetails,
    JSON.stringify({ e: gen.characters[0].eroticAbilities, p: gen.characters[0].privateDetails }));
  ok('基础版：成人字段保留（不刻意回避）', basic.characters[0].eroticAbilities === '敏感点',
    JSON.stringify(basic.characters[0].eroticAbilities));
  ok('成人版：成人字段保留', adult.characters[0].eroticAbilities === '敏感点', JSON.stringify(adult.characters[0].eroticAbilities));
  ok('summary 记录版本', gen.contentMode === 'restricted' && basic.contentMode === 'basic' && adult.contentMode === 'adult', '');

  // 代码兜底：明确未成年的角色，即使成人版也清空
  const minorPayload = {
    characters: [{ name: '甲', age: '十六岁', appearance: '黑发', erotic_abilities: '敏感点', 私处细节描写: '乳房：大' }],
  };
  const adultMinor = await IS.extractCardSummary({ llm: mkLLM(minorPayload), profiles: [{ name: '甲', appearance: '黑发' }], contentMode: 'adult' });
  ok('成人版 + 明确未成年：成人字段被清空（代码兜底）',
    !adultMinor.characters[0].eroticAbilities && !adultMinor.characters[0].privateDetails,
    JSON.stringify({ e: adultMinor.characters[0].eroticAbilities, p: adultMinor.characters[0].privateDetails }));

  const grownPayload = {
    characters: [{ name: '甲', age: '二十岁', appearance: '黑发', erotic_abilities: '敏感点', 私处细节描写: '乳房：大' }],
  };
  const adultGrown = await IS.extractCardSummary({ llm: mkLLM(grownPayload), profiles: [{ name: '甲', appearance: '黑发' }], contentMode: 'adult' });
  ok('成人版 + 明确成年：成人字段保留（不误伤）',
    adultGrown.characters[0].eroticAbilities === '敏感点', JSON.stringify(adultGrown.characters[0].eroticAbilities));
}

// ============================================================
console.log('\n【6】接线：小说 / 图片 / 插件 / CLI / 两个页面');
{
  const srv = await readFile(path.join(ROOT, 'server.js'), 'utf-8');
  const pipe = await readFile(path.join(ROOT, 'src/pipeline.js'), 'utf-8');
  const plug = await readFile(path.join(ROOT, 'dsh/lib/tasks.js'), 'utf-8');
  const plugIdx = await readFile(path.join(ROOT, 'dsh/index.js'), 'utf-8');
  const plugClient = await readFile(path.join(ROOT, 'dsh/client.js'), 'utf-8');
  const cli = await readFile(path.join(ROOT, 'scripts/image-card-from-dir.mjs'), 'utf-8');
  const genPage = await readFile(path.join(ROOT, 'public/js/pages/generate.js'), 'utf-8');
  const imgPage = await readFile(path.join(ROOT, 'public/js/pages/image-card.js'), 'utf-8');

  ok('pipeline 归一化版本', /normalizeContentMode\(config\.contentMode\)/.test(pipe), '');
  ok('pipeline 人物 prompt 带版本规则', /withContentRules\(/.test(pipe) && /contentMode, 'character'/.test(pipe), '');
  ok('pipeline 人物 prompt 传入完整版标记（联动成人加码规则）',
    /contentMode, 'character',\s*\{ full: isFull\(detailLevel\) \}/.test(pipe), '');
  ok('pipeline 落盘前删成人字段（限制版）', /applyContentModeToCharItem/.test(pipe), '');
  ok('pipeline meta 记录版本', /contentMode,/.test(pipe), '');
  ok('pipeline 有默认限制版兜底', /normalizeContentMode\(config\.contentMode\)/.test(pipe), '');

  ok('server 小说接口传版本', /contentMode: normalizeContentMode\(req\.body\?\.contentMode/.test(srv), '');
  ok('server 图片接口传版本给总结', /contentMode,/.test(srv), '');
  /**
   * 这两条**不要绑死相邻行**：后来又插了 cardFormat，用 `contentMode,\n\s*tokens:`
   * 这种"紧邻下一行"的断言就会假失败（已踩）。
   * 改成认注释标签 + 变量，位置无关。
   */
  ok('server 图片 meta 记录版本', /内容版本（restricted \/ basic \/ adult）\n\s*contentMode,/.test(srv), '');
  ok('server 图片装配传版本', /\/\/ 格式：普通卡会摘掉美化与变量\n\s*cardFormat,/.test(srv), '');

  ok('插件任务层支持版本', /contentMode = 'restricted'/.test(plug), '');
  ok('插件路由读取 fields.contentMode', /contentMode: String\(fields\.contentMode/.test(plugIdx), '');
  ok('插件面板有版本下拉（三档都在）',
    /contentMode/.test(plugClient) && /限制版/.test(plugClient) && /基础版/.test(plugClient) && /成人版/.test(plugClient), '');
  ok('插件面板默认限制版', /useState\('restricted'\)/.test(plugClient), '');

  ok('CLI 支持 --content-mode / --adult', /content-mode/.test(cli) && /args\.adult/.test(cli), '');
  ok('CLI 默认限制版', /args\.adult \? 'adult' : 'restricted'/.test(cli), '');
  ok('CLI 把版本传给总结/精修/装配',
    (cli.match(/contentMode/g) || []).length >= 4, String((cli.match(/contentMode/g) || []).length));

  ok('生成页有版本下拉', /name: 'contentMode'/.test(genPage), '');
  ok('生成页三档都在', /value: 'restricted'/.test(genPage) && /value: 'basic'/.test(genPage) && /value: 'adult'/.test(genPage), '');
  ok('生成页默认限制版', /value: 'restricted', selected: true/.test(genPage), '');
  ok('生成页把版本发给后端', /fd\.append\('contentMode'/.test(genPage), '');
  ok('图片页有版本下拉', /image-card-content-mode/.test(imgPage), '');
  ok('图片页三档都在', /value: 'restricted'/.test(imgPage) && /value: 'basic'/.test(imgPage) && /value: 'adult'/.test(imgPage), '');
  ok('图片页把版本发给后端', /fd\.append\('contentMode'/.test(imgPage), '');

  ok('步骤模板含两个成人字段（小说路径）',
    /erotic_abilities/.test(await readFile(path.join(ROOT, 'src/steps.js'), 'utf-8')), '');
  ok('图片总结 schema 含成人字段（仅成人版用）',
    /"erotic_abilities"/.test(await readFile(path.join(ROOT, 'src/steps.js'), 'utf-8')), '');
}

// ============================================================
console.log('\n【7】真跑 pipeline：普通版不产成人字段、成人版保留');
{
  const { runPipeline } = await import(pathToFileURL(path.join(ROOT, 'src/pipeline.js')).href);
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');

  const runOnce = async (contentMode) => {
    const orig = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      const sys = (body.messages || []).find(m => m.role === 'system')?.content || '';
      let out = {};
      if (/章节级多任务抽取器/.test(sys)) out = [];
      else if (/时间线锚点/.test(sys)) out = { origin: { event: '开始' } };
      else if (/阶段划分器/.test(sys)) out = { phases: [] };
      else if (/世界观抽取器/.test(sys)) out = { worldbook: [], items: [] };
      else if (/人物名单抽取器/.test(sys)) out = { characters: [{ name: '张三' }] };
      else if (/"profiles"\s*:/.test(sys)) {
        // 批量档案：**三档都故意返回成人字段**，用来验证限制版是代码删掉的
        out = {
          profiles: [{
            name: '张三',
            content_yaml: 'name: 张三\nappearance: |\n  黑发\nerotic_abilities: |\n  敏感点\n私处细节描写: |\n  乳房：大\n',
          }],
        };
      } else if (/人物档案抽取器/.test(sys)) {
        out = {
          name: '张三',
          content_yaml: 'name: 张三\nappearance: |\n  黑发\nerotic_abilities: |\n  敏感点\n私处细节描写: |\n  乳房：大\n',
        };
      } else if (/事件条目撰写/.test(sys)) out = { events: [], synopsis: '概要' };
      else if (/热门作品/.test(sys)) out = { popular: false };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }], usage: {} }),
        { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const dir = await mkdtemp(path.join(tmpdir(), `n2c-cm-${contentMode}-`));
    try {
      const novel = path.join(dir, 'n.txt');
      await writeFile(novel, `第一章\n${'张三走进村子。'.repeat(300)}`, 'utf-8');
      const taskDir = path.join(dir, 'task_x');
      const r = await runPipeline({
        outDir: taskDir, novelPath: novel,
        baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'k', model: 'm',
        title: '版本测试', outputMode: 'card', detailLevel: 'basic', contentMode,
        concurrency: 1, maxCharacters: 2, charBatchSize: 1,
      }, () => {});
      // 直接读落盘产物 —— 用户拿到的就是它
      let card = null;
      try { card = JSON.parse(await readFile(path.join(taskDir, 'character_card.json'), 'utf-8')); } catch { /* 忽略 */ }
      return { meta: r?.meta, card };
    } finally {
      globalThis.fetch = orig;
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  };

  let restricted = null, basic = null, adult = null, err = null;
  try {
    restricted = await runOnce('restricted');
    basic = await runOnce('basic');
    adult = await runOnce('adult');
  } catch (e) { err = e; }
  const charYamlOf = (run) => {
    const entries = run?.card?.data?.character_book?.entries || [];
    const e = entries.find(x => /\[character/.test(x.comment || ''));
    return String(e?.content || '');
  };
  ok('三档都能跑通', !err && !!restricted && !!basic && !!adult, err ? err.message : '');
  ok('限制版 meta.contentMode = restricted', restricted?.meta?.contentMode === 'restricted', String(restricted?.meta?.contentMode));
  ok('基础版 meta.contentMode = basic', basic?.meta?.contentMode === 'basic', String(basic?.meta?.contentMode));
  ok('成人版 meta.contentMode = adult', adult?.meta?.contentMode === 'adult', String(adult?.meta?.contentMode));
  ok('三档都产出了角色卡文件', !!restricted?.card && !!basic?.card && !!adult?.card, '');
  ok('**限制版**卡里没有成人字段', !/erotic_abilities|私处细节描写/.test(charYamlOf(restricted)), charYamlOf(restricted).slice(0, 80));
  ok('**基础版**卡里保留成人字段（不刻意回避）', /erotic_abilities/.test(charYamlOf(basic)), charYamlOf(basic).slice(0, 80));
  ok('**成人版**卡里保留成人字段', /erotic_abilities/.test(charYamlOf(adult)), charYamlOf(adult).slice(0, 80));
}

// ============================================================
console.log('\n【8】装配关口：普通版进世界书前就被删掉');
{
  /**
   * 为什么单独测这一层：
   *   用户最终读到的是**世界书条目正文**。pipeline 里人物条目在
   *   `finalizeCharItem` 过一道版本闸门后交给 `assembleWorldbook`。
   *   这里直接调这两步，验证"过了装配之后普通版里确实没有成人字段"。
   */
  const { assembleWorldbook } = await import(pathToFileURL(path.join(ROOT, 'src/pipeline.js')).href);
  const yaml = 'name: 甲\nappearance: |\n  黑发\nerotic_abilities: |\n  敏感点\n私处细节描写: |\n  乳房：大\n';

  const build = (mode) => {
    const item = C.applyContentModeToCharItem({ name: '甲', keys: ['甲'], content_yaml: yaml, tier: '主角' }, mode);
    return assembleWorldbook(
      [{ chapter: '第一章', event: '开始' }], [], [item], [],
      { title: '测试', protagonist: '' },
    );
  };
  const charTextOf = (wb) => (wb.entries || [])
    .filter(e => /\[character/.test(String(e.comment || '')))
    .map(e => String(e.content || '')).join('\n');

  const restrictedText = charTextOf(build('restricted'));
  const basicText = charTextOf(build('basic'));
  const adultText = charTextOf(build('adult'));
  ok('世界书里真的有人物条目', restrictedText.length > 0 && adultText.length > 0,
    `${restrictedText.length}/${adultText.length}`);
  ok('**限制版世界书条目里没有成人字段**', !/erotic_abilities|私处细节描写/.test(restrictedText), restrictedText.slice(0, 80));
  ok('限制版仍保留正常内容', /appearance/.test(restrictedText) && /黑发/.test(restrictedText), '');
  ok('基础版世界书条目保留成人字段', /erotic_abilities/.test(basicText) && /私处细节描写/.test(basicText), basicText.slice(0, 80));
  ok('成人版世界书条目保留成人字段',
    /erotic_abilities/.test(adultText) && /私处细节描写/.test(adultText), adultText.slice(0, 80));
}

console.log(`\n${'='.repeat(46)}`);
console.log(`  角色卡版本测试：通过 ${pass} · 失败 ${fail}`);
console.log(`${'='.repeat(46)}\n`);
if (failures.length) { console.log('失败明细：'); for (const f of failures) console.log('  - ' + f); }
process.exit(fail ? 1 : 0);
