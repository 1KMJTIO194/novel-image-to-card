/**
 * 角色卡内容版本：**限制版 / 基础版 / 成人版**。
 *
 * 用户要求（原话）：
 *   「增加为限制版，基础版，成人版三个版本：
 *     限制版回避成人内容，基础版不用刻意回避成人内容，
 *     成人版增加对成人内容的详细描写」
 *
 * 三档语义：
 *   · **限制版（默认）**：明确不写成人内容；代码层**删除**成人字段（不只靠 prompt）。
 *     这是默认值 —— 不能在用户不知情时产出成人内容。
 *   · **基础版**：不刻意回避，也不刻意展开。原文有成人内容就如实写，
 *     没有就不编造；成人字段可写可不写，不加细节要求。
 *   · **成人版**：要求把成人字段写具体（敏感点/癖好/边界/私处分项）；
 *     完整版档位下再追加字数与细节要求（`ADULT_FULL_DETAIL_RULE`）。
 *
 * 不变的两条底线：
 *   ① **年龄底线**：出场角色须成年；资料显示/暗示未成年时不写其成人内容（三档都加）。
 *   ② 限制版的成人字段由**代码**兜底删除（模型经常无视"不要写"）。
 *
 * 兼容：旧值 `general` / `普通版` 一律映射为 `restricted`（历史前端/脚本仍在传）。
 */

/** 合法版本（顺序即 UI 展示顺序） */
export const CONTENT_MODES = ['restricted', 'basic', 'adult'];

/** 旧名保留：历史代码/测试里叫 general，语义等于限制版 */
export const GENERAL_MODE = 'restricted';

/**
 * 归一化。默认限制版；`adult` / `成人版` / `r18` / `nsfw` 认作成人版；
 * `basic` / `基础版` 认作基础版；`general` / `普通版` / 乱值 → 限制版。
 */
export function normalizeContentMode(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (s === 'adult' || s === 'r18' || s === '18+' || s === '成人版' || s === 'nsfw') return 'adult';
  if (s === 'basic' || s === '基础版' || s === 'standard' || s === 'normal') return 'basic';
  return 'restricted';
}

export function isAdultMode(mode) {
  return normalizeContentMode(mode) === 'adult';
}

/** 限制版：唯一会**删除**成人字段的版本 */
export function isRestrictedMode(mode) {
  return normalizeContentMode(mode) === 'restricted';
}

/** 成人字段名（限制版要移除的键） */
export const ADULT_FIELD_KEYS = ['erotic_abilities', '私处细节描写'];

/**
 * 三档都要遵守的底线：出场角色须成年。
 *
 * 放在共用的规则里：限制版/基础版本来就不刻意写成人内容，这条只是把理由说清；
 * 成人版靠它兜住"资料里出现未成年角色"的情况。
 */
export const ADULT_BASELINE_RULE = [
  '',
  '【年龄底线】',
  '本卡涉及的角色必须全部为**成年人（18 岁及以上）**。',
  '如果资料显示或暗示某角色未成年，则**不要**为该角色写任何性/露骨内容；',
  '成人字段一律写「不适用」。',
].join('\n');

/**
 * 限制版：明确不写成人内容（GENERAL_MODE_RULE 是历史名字，保留兼容）。
 */
export const RESTRICTED_MODE_RULE = [
  '',
  '【本卡为限制版（回避成人内容）】',
  '- 不要写任何性描写、性行为、性器官描写或性暗示内容。',
  '- `erotic_abilities` 与 `私处细节描写` 这两个字段**整段省略**，不要写、也不要留空行占位。',
  '- `preferences` 只写日常喜好与厌恶（食物、场所、事物、人），不要写性偏好。',
  '- 性格、关系、经历照常写细，只是不涉及成人内容。',
].join('\n');
/** 历史名字（旧代码/文档引用 general 模式） */
export const GENERAL_MODE_RULE = RESTRICTED_MODE_RULE;

/**
 * 基础版：**不刻意回避**成人内容。
 *
 * 用户原话「基础版不用刻意回避成人内容」——所以这里既不禁止、也不额外加码：
 * 原文写了什么就如实写，原文没写的不要编造；想更细请选成人版。
 */
export const BASIC_MODE_RULE = [
  '',
  '【本卡为基础版（不刻意回避成人内容）】',
  '- 按原文/资料**如实写**：原文有性/露骨内容时正常写出来，不必刻意回避或淡化。',
  '- 但**不要额外加码**：不要求展开细节、不要求补写资料没提到的性设定（想要详细描写请选成人版）。',
  '- `erotic_abilities` / `私处细节描写`：原文有依据时可以写；没有依据就写「未提及」，不要编造。',
  '- 只写**成年角色**的性内容（见下方年龄底线）。',
].join('\n');

/** 成人版：把成人字段写具体（但仍受事实与年龄底线约束） */
export const ADULT_MODE_RULE = [
  '',
  '【本卡为成人版（完整包含成人内容）】',
  '- `erotic_abilities`：写清性方面的特殊设定、敏感点、癖好与边界，写具体，不要用含糊词。',
  '- `私处细节描写`：按「乳房 / 小穴 / 肛门」三项分别描写；只写资料能支持的，',
  '  资料没写到的部位写「未提及」，**不要凭空编造**。',
  '- `preferences` 可以包含性偏好，与日常喜好分开写。',
  '- 描写要具体、有细节，但不要写与角色设定冲突的内容。',
  '- 仍然遵守上面的年龄底线：未成年角色不写成人内容。',
].join('\n');

/**
 * 成人版 **+ 完整版**：性描写要写细。
 *
 * 为什么需要单加这一条（实测检查发现的问题）：
 *   `ADULT_MODE_RULE` 在两档都生效，但 `FULL_CHARACTER_RULE` 的字数下限只覆盖
 *   appearance / clothing / background / personality / 言行举止，
 *   **完全没有提两个成人字段** —— 也就是说"完整版"和"基础版"在
 *   `erotic_abilities` / `私处细节描写` 上的要求一模一样，
 *   完整版多花的 token 没有换来更细的性描写。
 *
 * 所以这条只在「成人版 + 完整版」同时成立时追加：给成人字段明确细节与字数要求，
 * 但**不突破**两条底线 —— 没依据就写「未提及」不编造；未成年角色写「不适用」。
 */
export const ADULT_FULL_DETAIL_RULE = [
  '',
  '【成人版 · 完整版：性描写要写细】',
  '- `erotic_abilities` 有资料依据时必须写详细（≥120 字）：',
  '  写清敏感部位（哪里 + 被怎么刺激 + 角色当时的反应）、癖好与边界、',
  '  特殊体质或功法对性事的影响；确实没有依据才写「未提及」。',
  '- `私处细节描写` 按「乳房 / 小穴 / 肛门」三项分别写：外观（形状/颜色/毛发/状态）',
  '  与相关经历（被谁怎么对待、角色什么反应）；有依据的一项 ≥60 字，',
  '  没依据的写「未提及」，**不要编造**。',
  '- 性经历要写到「与谁、做了什么、角色当时反应/结果」；可以写在 `erotic_abilities`',
  '  或 `background` 里，但必须是原文明确写出/发生过的事。',
  '- 与性相关的身体细节（乳量、体型、皮肤触感等）可以并入 `appearance` / `clothing`',
  '  对应部位，按完整版的分层要求写全。',
  '- 底线不变：只写**成年角色**；资料显示/暗示未成年时成人字段写「不适用」，',
  '  不写任何性内容；不要写原文没有的桥段。',
].join('\n');

/**
 * 给 prompt 追加版本规则。
 *
 * @param {string} prompt 原 prompt
 * @param {'restricted'|'basic'|'adult'} mode
 * @param {'character'|'summary'|'none'} [kind]
 *    character —— 小说路径的人物档案（含成人字段模板）
 *    summary   —— 图片路径的信息总结（人物字段里没有成人键，但可能写进 appearance 等）
 *    none      —— 只加年龄底线
 * @param {{full?:boolean}} [opts]
 *   full —— 是否完整版；成人版 + 完整版时追加 `ADULT_FULL_DETAIL_RULE`
 */
export function withContentRules(prompt, mode, kind = 'none', { full = false } = {}) {
  const m = normalizeContentMode(mode);
  let out = String(prompt || '');
  if (kind === 'character' || kind === 'summary') {
    if (m === 'adult') {
      out += ADULT_MODE_RULE;
      if (full) out += ADULT_FULL_DETAIL_RULE;
    } else if (m === 'basic') {
      out += BASIC_MODE_RULE;
    } else {
      out += RESTRICTED_MODE_RULE;
    }
  }
  out += ADULT_BASELINE_RULE;
  return out;
}

/**
 * 从一段 **content_yaml 文本**里删掉成人字段（连同它们的缩进子块）。
 *
 * 为什么是文本级而不是解析 YAML 再序列化：
 *   这一段最终是**原样塞进世界书**的文本，用户/其他工具按 YAML 读它。
 *   解析再 dump 会改变缩进与 `|` 块风格（甚至丢掉注释），风险比删几行更大。
 *   这里只做"按行删块"，其余一个字不动。
 *
 * @param {string} text content_yaml 文本
 * @returns {string}
 */
export function stripAdultFieldsFromYaml(text) {
  const s = String(text || '');
  if (!s.trim()) return s;

  const keep = [];
  let skipping = false;
  for (const line of s.split('\n')) {
    /** 顶层键行（不缩进、`key:` 形式） */
    const topKey = /^([A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5]*)\s*:/.exec(line);
    if (topKey) {
      const key = topKey[1];
      // 成人字段本身 → 开始跳过
      if (ADULT_FIELD_KEYS.includes(key)) { skipping = true; continue; }
      // 其它顶层键 → 结束跳过
      skipping = false;
      keep.push(line);
      continue;
    }
    // 缩进行：跳过字段内 / 空行：正常保留（空行不影响块识别）
    if (skipping && /^\s+\S/.test(line)) continue;
    if (skipping && line.trim() === '') continue;
    keep.push(line);
  }

  // 收拾连续空行（删掉字段后可能留下两个空行）
  return keep.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n';
}

/**
 * 按版本处理一条人物条目（小说路径的产出）。
 *
 * **只有限制版会删成人字段**；基础版/成人版原样保留。
 *
 * @param {object} item 人物条目（含 content / content_yaml）
 * @param {'restricted'|'basic'|'adult'} mode
 * @returns {object} 新对象（不修改入参）
 */
export function applyContentModeToCharItem(item, mode) {
  if (!item || typeof item !== 'object') return item;
  if (!isRestrictedMode(mode)) return item;
  const next = { ...item };
  if (typeof next.content === 'string') next.content = stripAdultFieldsFromYaml(next.content);
  if (typeof next.content_yaml === 'string') next.content_yaml = stripAdultFieldsFromYaml(next.content_yaml);
  return next;
}

/** 给用户看的版本说明（UI / 日志用） */
export function describeContentMode(mode) {
  switch (normalizeContentMode(mode)) {
    case 'adult':
      return '成人版（详细描写成人内容；出场角色须全员成年）';
    case 'basic':
      return '基础版（不刻意回避成人内容；不额外展开细节）';
    default:
      return '限制版（回避成人内容）';
  }
}
