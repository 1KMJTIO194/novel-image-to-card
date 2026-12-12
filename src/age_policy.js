/**
 * 年龄策略（唯一实现）。
 *
 * 背景：年龄规则原先散在 content_mode / pipeline / image_summary / image_card 里，
 * 修一处漏一处；而且旧策略取“出现过的最小年龄”，导致「初登场 16 岁、后段 18 岁」
 * 这类角色被永久按未成年处理 —— 即使用户只想写成年阶段的剧情。
 *
 * 本文件集中三件事：
 *   ① 年龄文本解析（数字 / 中文 / 区间 / 未成年声明）
 *   ② 当前年龄策略（currentAge 优先，而不是 minAge）
 *   ③ 给 prompt 用的年龄底线文本与年龄核对清单
 *
 * 安全原则（不可关闭）：
 *   · **当前/故事开始时**未满 18 → 不写成人内容（区间按最小值，绝不能靠 18 放行）
 *   · 当前已成年、但资料提到未成年时期 → 成人内容只针对当前成年状态，
 *     **禁止描写未成年时期的性场景**
 *   · 年龄不明 → 不写具体性内容（prompt 约束；字段内容保持「未提及」）
 *   · 没有任何“看起来年轻/童颜”的推断判定 —— 只认明确年龄文本
 */

export const ADULT_AGE = 18;

/**
 * 三档共用的年龄底线。放在这里，content_mode 只负责把它拼进 prompt。
 */
export const ADULT_BASELINE_RULE = [
  '',
  '【年龄底线：只拦明确未成年】',
  '- **只有原文/资料明确写出**角色未满 18 岁（如「十六岁」「15 岁」「未成年」「初中生」），',
  '  才不写该角色的性/露骨内容，成人字段写「不适用」。',
  '- 原文明确成年（具体年龄 ≥18、已婚、成年、长辈等）→ **正常写**成人内容；',
  '  不要因为「少女」「童颜」「看起来年轻」「身材娇小」这类描写而回避、淡化或打折扣。',
  '- `age` 字段必须**忠于原文**：原文给了年龄就照写；没写就按模板规则给推断值并标「（推断）」。',
  '  **禁止**为了规避年龄规则改写年龄、把成年角色写成未成年，或把 age 写成「不适用 / 年龄未知」来模糊年龄。',
  '- 当前成年、但资料提到其未成年时期：成人内容**只写当前成年状态**；',
  '  不得描写未成年时期的性场景，也不要把过去的未成年经历写成性内容。',
  '- 原文没写年龄、也无法从身份/设定判断是否成年时：不写具体性内容（成人字段「未提及」），不要编造。',
].join('\n');

/** 中文数字（1-99 的常见写法）→ 数字 */
export function cnToNumber(s) {
  const d = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const str = String(s || '');
  if (str === '十') return 10;
  if (/^十[一二三四五六七八九]$/.test(str)) return 10 + d[str[1]];
  if (/^[一二三四五六七八九]十$/.test(str)) return d[str[0]] * 10;
  if (/^[一二三四五六七八九]十[一二三四五六七八九]$/.test(str)) return d[str[0]] * 10 + d[str[2]];
  return d[str] || null;
}

/** 位置上是否落在某个区间匹配里（防止把 16-18 的 18 当成独立的“当前年龄”） */
function inRanges(pos, ranges) {
  return ranges.some(([a, b]) => pos >= a && pos < b);
}

/**
 * 解析年龄文本，返回“当前年龄 + 全部年龄”。
 *
 * 关键：**currentAge 取文本中第一个年龄**，区间取最小值。
 *  - `16岁（后段18岁）` → current=16（当前未成年，拦）
 *  - `18岁（初登场16岁）` → current=18（当前成年；历史未成年只作背景，不写性内容）
 *  - `约16-18岁` → current=16（区间跨 18，按最保守）
 *  - `约35-40岁` → current=35
 *
 * @param {string} value
 * @returns {{known:boolean, currentAge:number|null, minAge:number|null, maxAge:number|null,
 *   ages:number[], hasMinorPhase:boolean, transition:boolean, adultNow:boolean, reason:string}}
 */
export function parseAgeProfile(value) {
  const text = String(value || '').trim();
  const empty = {
    known: false, currentAge: null, minAge: null, maxAge: null,
    ages: [], hasMinorPhase: false, transition: false, adultNow: false, reason: '',
  };
  if (!text) return { ...empty, reason: 'empty' };
  if (/(未提及|未知|不详|不适用|不明确|存疑)/.test(text)) return { ...empty, reason: 'unknown' };

  /** 每个条目：{ index, age }，区间 age 取最小值 */
  const entries = [];
  const ranges = [];

  // 阿拉伯数字区间：16-18岁 / 16~18岁 / 16至18岁
  for (const m of text.matchAll(/(\d{1,3})\s*[-–—~～至到]\s*(\d{1,3})\s*(?:周?岁)/g)) {
    entries.push({ index: m.index, age: Number(m[1]), max: Number(m[2]) });
    ranges.push([m.index, m.index + m[0].length]);
  }
  // 中文数字区间：十六至十八岁
  for (const m of text.matchAll(/([一二三四五六七八九十]{1,4})\s*(?:至|到|[-–—~～])\s*([一二三四五六七八九十]{1,4})\s*(?:周?岁)/g)) {
    const a = cnToNumber(m[1]); const b = cnToNumber(m[2]);
    if (a) entries.push({ index: m.index, age: a, max: b || a });
    ranges.push([m.index, m.index + m[0].length]);
  }
  // 阿拉伯数字 + 岁（排除区间内部）
  for (const m of text.matchAll(/(\d{1,3})\s*(?:周?岁)/g)) {
    if (inRanges(m.index, ranges)) continue;
    entries.push({ index: m.index, age: Number(m[1]), max: Number(m[1]) });
  }
  // 中文数字 + 岁（排除区间内部）
  for (const m of text.matchAll(/([一二三四五六七八九十]{1,4})\s*(?:周?岁)/g)) {
    if (inRanges(m.index, ranges)) continue;
    const n = cnToNumber(m[1]);
    if (n) entries.push({ index: m.index, age: n, max: n });
  }
  // 「未满18」明确未成年：按 17 处理
  const under = /(?:未满|不满|不到)\s*(\d{1,3})/.exec(text);
  if (under) entries.push({ index: under.index, age: Math.max(1, Number(under[1]) - 1), max: Math.max(1, Number(under[1]) - 1) });
  // 没有年龄数字，但明确写「未成年」→ 按 17；只写「成年」→ 按 18
  if (!entries.length) {
    if (/未成年/.test(text)) return { ...empty, known: true, currentAge: 17, minAge: 17, maxAge: 17, ages: [17], hasMinorPhase: true, adultNow: false, reason: 'minor-word' };
    if (/成年/.test(text)) return { ...empty, known: true, currentAge: 18, minAge: 18, maxAge: 18, ages: [18], adultNow: true, reason: 'adult-word' };
    // 裸数字（如 `16`）
    const lead = /^\s*(\d{1,3})\s*$/.exec(text);
    if (lead) entries.push({ index: 0, age: Number(lead[1]), max: Number(lead[1]) });
  }
  if (!entries.length) return { ...empty, reason: 'no-number' };

  entries.sort((a, b) => a.index - b.index);
  const ages = [...new Set(entries.flatMap(e => [e.age, e.max]).filter(Number.isFinite))];
  const currentAge = entries[0].age;
  const minAge = Math.min(...ages);
  const maxAge = Math.max(...ages);
  return {
    known: true,
    currentAge,
    minAge,
    maxAge,
    ages,
    hasMinorPhase: minAge < ADULT_AGE,
    transition: minAge < ADULT_AGE && maxAge >= ADULT_AGE,
    adultNow: currentAge >= ADULT_AGE,
    reason: 'parsed',
  };
}

/** 从 content_yaml 的 `age:` / `年龄:` 字段解析年龄策略 */
export function parseAgeProfileFromYaml(text) {
  const lines = String(text || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:age|年龄)\s*[:：]\s*(.*)$/i.exec(lines[i]);
    if (!m) continue;
    let v = m[1].trim();
    if (!v) v = String(lines[i + 1] || '').trim();
    return parseAgeProfile(v);
  }
  return parseAgeProfile('');
}

/** 兼容旧 API：返回年龄文本里的“最小明确年龄”（仅用于展示/测试；放行请用 isAdultNowText） */
export function parseAgeValue(value) {
  const p = parseAgeProfile(value);
  return p.known && p.minAge !== null ? p.minAge : null;
}

/** 兼容旧 API：从 content_yaml 的 age 字段取最小明确年龄 */
export function parseAgeFromYaml(text) {
  const p = parseAgeProfileFromYaml(text);
  return p.known && p.minAge !== null ? p.minAge : null;
}

/**
 * 只有明确 <18 才拦（保留旧 API 语义：最小年龄）。
 * 成人内容代码闸门用 `isAdultNowText`，不要再用这个做放行判断。
 */
export function isExplicitMinorText(text) {
  const p = parseAgeProfileFromYaml(text);
  return p.known && p.minAge !== null && p.minAge < ADULT_AGE;
}

/** 当前年龄是否明确成年（当前/故事开始时；区间按最小） */
export function isAdultNowText(text) {
  return parseAgeProfileFromYaml(text).adultNow === true;
}

/** 当前年龄是否明确未成年（区间按最小；未知不算） */
export function isMinorNowText(text) {
  const p = parseAgeProfileFromYaml(text);
  return p.known && p.currentAge !== null && p.currentAge < ADULT_AGE;
}

/**
 * 给事件条目用的年龄核对清单。
 * @param {Array<{name:string, content?:string, content_yaml?:string}>} characters
 */
export function buildAgeNote(characters = []) {
  const adult = [];
  const nonAdult = [];
  for (const c of characters) {
    const p = parseAgeProfileFromYaml(c?.content || c?.content_yaml || '');
    if (p.adultNow) adult.push(c.name);
    else nonAdult.push(c.name);
  }
  return `【本卡角色年龄核对（事件条目用）】明确成年：${adult.join('、') || '（无）'}；`
    + `未成年/年龄不明：${nonAdult.join('、') || '（无）'}。`
    + '涉及未成年或年龄不明角色的事件，一律不写性细节；'
    + '当前成年但有过未成年阶段的角色，只写当前成年状态，不写未成年时期。';
}
