/**
 * 任务注册表：把核心流程跑起来并把事件流分发给客户端。
 *
 * 为什么不用 `server.js` 里的那套：那个文件顶层有 `app.listen()` 与整套 express 路由，
 * import 它会在宿主进程里**再起一个 HTTP 服务器**。所以这里独立实现，
 * 但复用的是同一批核心模块（`src/pipeline.js` / `src/augment.js` / `src/image_card.js`），
 * 所以产物、算法、行为与本地版完全一致。
 */
import { mkdir, writeFile, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { importCore } from './loader.js';

/** 任务表（进程内；插件重载后丢失，产物仍在磁盘上） */
const jobs = new Map();

/** 事件缓冲上限：够晚连的客户端回放，不至于吃光内存 */
const MAX_BUFFER = 4000;

export function getJob(taskId) {
  return jobs.get(taskId) || null;
}

export function listJobs() {
  return [...jobs.values()].map(j => ({
    taskId: j.taskId,
    kind: j.kind,
    title: j.title,
    startedAt: j.startedAt,
    status: j.status,
    error: j.error || null,
  })).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

function newTaskId() {
  return `task_${Date.now()}`;
}

/**
 * 建任务骨架并返回 job。`run` 由调用方在返回后异步启动。
 *
 * @param {{kind:string, title:string, baseDir:string, input:object}} opts
 */
export async function createJob({ kind, title, baseDir, input = {} }) {
  const taskId = newTaskId();
  const outDir = path.join(baseDir, 'output', taskId);
  await mkdir(outDir, { recursive: true });

  const job = {
    taskId,
    kind,
    title: title || '未命名',
    startedAt: new Date().toISOString(),
    status: 'running',
    error: null,
    outDir,
    input,
    events: [],
    listeners: new Set(),
    controller: new AbortController(),
    paused: false,
    done: null,          // Promise，供撤销/等待
  };
  jobs.set(taskId, job);

  job.emit = (event, data) => {
    const rec = { event, data, ts: Date.now() };
    if (event !== 'checkpoint') {
      job.events.push(rec);
      if (job.events.length > MAX_BUFFER) job.events.shift();
    }
    for (const fn of job.listeners) {
      try { fn(rec); } catch { /* 单个监听器出错不影响任务 */ }
    }
  };

  /** SSE 订阅：先回放已有事件，再继续推送 */
  job.subscribe = (fn) => {
    for (const rec of job.events) {
      try { fn(rec); } catch { /* 同上 */ }
    }
    job.listeners.add(fn);
    return () => job.listeners.delete(fn);
  };

  job.finish = (status, error = null) => {
    job.status = status;
    if (error) job.error = error;
    job.emit('__end', { status, error });   // 内部事件，路由层据此结束 SSE
  };

  return job;
}

/**
 * 启动一次「从零生成角色卡」。
 *
 * 输入文本必须落到磁盘：`runPipeline` 是文件路径驱动的（它自己负责编码检测）。
 */
export async function startGenerate(job, {
  novelText = '', novelPath = null, imagePaths = [],
  baseUrl, apiKey, model, title, userMode = 'auto', outputMode = 'card',
  chapterRange = 'all', limits = null, preset = null,
  // 生成档位：basic（默认）/ full（更细、更耗 token）
  detailLevel = 'basic',
  // 角色卡版本：general（默认，不含成人内容）/ adult
  contentMode = 'restricted',
  // 角色卡格式：enhanced（默认，含美化与变量）/ plain（普通卡，都无）
  cardFormat = 'enhanced',
  // 高级项，与本地版同名同义
  options = {},
}) {
  const { runPipeline } = await importCore('pipeline.js');

  let srcPath = novelPath;
  if (!srcPath) {
    srcPath = path.join(job.outDir, 'novel.txt');
    await writeFile(srcPath, String(novelText || ''), 'utf-8');
  }

  await writeFile(path.join(job.outDir, 'project.json'), JSON.stringify({
    taskId: job.taskId,
    title,
    source: novelPath ? path.basename(novelPath) : '（面板粘贴的文本）',
    createdAt: job.startedAt,
    userMode,
    model,
    outputMode,
    via: 'dsh-plugin',
  }, null, 2), 'utf-8');

  job.emit('start', { taskId: job.taskId, startedAt: job.startedAt });
  job.emit('progress', { step: 'Init', msg: `任务 ${job.taskId} 已创建`, ts: Date.now() });

  const config = {
    outDir: job.outDir,
    novelPath: srcPath,
    imagePaths,
    baseUrl: String(baseUrl || '').replace(/\/+$/, ''),
    apiKey,
    model,
    title,
    userMode,
    outputMode,
    chapterRange: chapterRange || 'all',
    limits: limits || undefined,
    preset: preset || null,
    signal: job.controller.signal,
    isPaused: () => job.paused === true,
    resumeBatches: false,
    // 生成档位（pipeline 内部按档位追加要求）
    detailLevel,
    // 角色卡版本（pipeline 内部按版本追加规则 + 删成人字段）
    contentMode,
    // 角色卡格式（plain 会跳过状态栏、摘掉美化与变量）
    cardFormat,
    ...options,
  };
  return runPipeline(config, job.emit);
}

/**
 * 启动一次「完善已有角色卡」。
 */
export async function startAugment(job, {
  cardPath, novelText, novelPath = null, strategy = 'merge',
  baseUrl, apiKey, model, chapterRange = 'all', preset = null, options = {},
  // 完善指令：拼进每个抽取步骤的 prompt（见 src/augment_context.js）
  instruction = undefined,
}) {
  const { runAugment } = await importCore('augment.js');

  let srcPath = novelPath;
  if (!srcPath && novelText) {
    srcPath = path.join(job.outDir, 'novel.txt');
    await writeFile(srcPath, String(novelText), 'utf-8');
  }

  job.emit('start', { taskId: job.taskId, startedAt: job.startedAt });
  job.emit('progress', {
    step: 'Init',
    msg: `增补任务已创建（策略：${strategy}${instruction ? '，带完善指令' : ''}）`,
    ts: Date.now(),
  });

  return runAugment({
    // 复用插件侧已经建好的任务 id 与产物目录：面板 / 工具都按 job.taskId 找产物
    taskId: job.taskId,
    outDir: job.outDir,
    cardPath,
    cardFileName: path.basename(cardPath),
    novelPath: srcPath,
    novelText,
    strategy,
    chapterRange: chapterRange || 'all',
    // 用户指令（undefined 时 augment 里会走"未填指令"的分支并打日志）
    instruction,
    baseUrl: String(baseUrl || '').replace(/\/+$/, ''),
    apiKey,
    model,
    preset: preset || null,
    signal: job.controller.signal,
    ...options,
  }, job.emit);
}

/**
 * 启动一次「图片生成角色卡」。
 */
export async function startImageCard(job, {
  imagePaths, title, hint = '', wantWorldbook = true,
  baseUrl, apiKey, model, preset = null,
  batchSize = undefined, concurrency = undefined,
  // 生成档位：basic（默认）/ full（更细、更耗 token）
  detailLevel = 'basic',
  // 角色卡版本：general（默认，不含成人内容）/ adult
  contentMode = 'restricted',
  // 角色卡格式：enhanced（默认，含美化与变量）/ plain（普通卡，都无）
  cardFormat = 'enhanced',
}) {
  const {
    extractCharactersFromImages, buildCardFromExtraction, writeImageCardOutputs, summarizeCard,
    DEFAULT_VISION_BATCH, DEFAULT_VISION_CONCURRENCY,
  } = await importCore('image_card.js');

  const emit = job.emit;
  emit('start', { taskId: job.taskId, startedAt: job.startedAt });
  emit('progress', { step: 'Init', msg: `图片任务已创建（${imagePaths.length} 张）`, ts: Date.now() });

  const vision = await extractCharactersFromImages({
    imagePaths, hint,
    baseUrl: String(baseUrl || '').replace(/\/+$/, ''),
    apiKey, model, preset,
    batchSize: batchSize || DEFAULT_VISION_BATCH,
    concurrency: concurrency || DEFAULT_VISION_CONCURRENCY,
    send: emit,
  });

  if (!vision.quality?.usable) {
    throw new Error(`模型 ${model} 没有给出可用的视觉分析（${vision.quality?.detail || '未识别出角色'}）。`
      + '请换用支持视觉的模型。');
  }

  /**
   * 把图片里的信息总结成**设定**。
   *
   * ⚠️ 这一段**必须**和本地 Web 版（server.js）保持一致。
   * 踩过两次坑：
   *   ① 最初只把它接进了 server.js，忘了插件这条路 ——
   *      用户用的正是插件，于是插件生成的卡仍然是"只有外貌 + 一个开场占位"。
   *   ② 再往前一版做成了"抽剧情"（事件/故事线/阶段），但用户要的是
   *      「总结图片里的内容信息」，不要「图片里发生了什么剧情」——
   *      所以现在是 **信息 → 设定** 的归纳，不产出剧情事件。
   *
   * 总结失败返回 null，装配段回退到"只有画面事实"的模式。
   */
  let settingSummary = null;
  /**
   * 图片路径的 token 记账：视觉抽取、总结、外观精修用的是**两个 LLM 实例**
   *（视觉走 extractCharactersFromImages 内部，总结/精修走这里新建的 summaryLlm），
   * 原来 meta 只记了视觉那一份 → 图片卡成本被低估。现在合并。
   */
  let summaryUsage = null;
  try {
    const [{ extractCardSummary }, { makeLLM }] = await Promise.all([
      importCore('image_summary.js'),
      importCore('llm.js'),
    ]);
    emit('progress', { step: 'Summary', msg: '总结图片里的信息，归纳成角色与世界的设定…', ts: Date.now() });
    const summaryLlm = makeLLM({
      baseUrl: String(baseUrl || '').replace(/\/+$/, ''),
      apiKey, model,
    }, preset || null);
    settingSummary = await extractCardSummary({
      llm: summaryLlm,
      profiles: vision.profiles,
      hint: String(hint || '').trim() || undefined,
      // 档位：基础版省 token / 完整版写更细
      detailLevel,
      // 版本：普通版禁止成人内容 / 成人版允许并写具体
      contentMode,
      send: (ev) => emit(ev.step || 'Summary', ev.msg, ev),
    });
    summaryUsage = summaryLlm.usage;
    if (settingSummary) {
      emit('progress', {
        step: 'Summary',
        msg: `设定总结完成：人物 ${settingSummary.characters.length} 人 · `
          + `地点 ${settingSummary.world.locations.length} · 势力 ${settingSummary.world.factions.length} · `
          + `体系 ${settingSummary.world.systems.length}`,
        ts: Date.now(),
      });

      /**
       * 主要角色的外貌/服装精修 —— 必须和 Web 版保持一致。
       *
       * 用户反馈过：主要 NPC 的外貌服装写得太薄、有遗漏。
       * 这里是它们单独再跑一次"只看外观"的带图请求。
       */
      try {
        const { refineMainAppearance } = await importCore('image_detail.js');
        const refined = await refineMainAppearance({
          llm: summaryLlm,
          summary: settingSummary,
          images: imagePaths.map((p, i) => ({ index: i, path: p })),
          profiles: vision.profiles,
          // 档位决定精修人数与每人看图数
          detailLevel,
          contentMode,
          send: (ev) => emit(ev.step || 'Detail', ev.msg, ev),
        });
        if (refined.refined.length) {
          emit('progress', {
            step: 'Detail',
            msg: `主要角色外观精修完成：${refined.refined.map(r => r.name).join('、')}`
              + (refined.skipped.length ? `（跳过 ${refined.skipped.length} 个）` : ''),
            ts: Date.now(),
          });
        }
      } catch (e) {
        emit('progress', {
          step: 'WARN',
          msg: `主要角色外观精修失败（保留原有描述）：${e.message}`,
          ts: Date.now(),
        });
      }
    } else {
      emit('progress', {
        step: 'Summary',
        msg: '没能总结出设定，将只按画面事实生成（卡会比较薄）',
        ts: Date.now(),
      });
    }
  } catch (e) {
    // 总结失败不能让整个任务挂掉 —— 回退到画面事实仍然能出一张卡
    emit('progress', {
      step: 'WARN',
      msg: `总结图片信息失败，将只按画面事实生成人物档案：${e.message}`,
      ts: Date.now(),
    });
  }

  const result = await buildCardFromExtraction({
    profiles: vision.profiles,
    title,
    summary: settingSummary,
    wantWorldbook: wantWorldbook !== false,
    contentMode,
    cardFormat,
  });
  const sum = summarizeCard(result);
  emit('progress', {
    step: 'Assemble',
    msg: `角色 ${sum.characters} 人 / 世界书 ${sum.worldbook} 条 / ${sum.entries} 条条目`,
    ts: Date.now(),
  });

  const written = await writeImageCardOutputs(job.outDir, result, {
    imagePaths,
    vision: { raw: vision.raw, profiles: vision.profiles },
    // 设定总结单独落盘（card_summary.json），与 Web 版行为一致
    cardSummary: settingSummary,
    meta: {
      taskId: job.taskId, kind: 'image-card', title,
      createdAt: job.startedAt, model,
      imageCount: imagePaths.length,
      // 版本与格式：事后核对"这张卡为什么没有状态栏 / 为什么有成人字段"
      contentMode, cardFormat,
      counts: { images: imagePaths.length, characters: sum.characters, worldbook: sum.worldbook, entries: sum.entries },
      visionVerified: !!vision.quality?.verified,
      sawImage: vision.sawImage,
      // token 记账：视觉抽取 + 信息总结 + 外观精修（两个 LLM 实例合并）
      ...(await (async () => {
        const { mergeUsage } = await importCore('llm.js');
        const merged = mergeUsage(vision.usage, summaryUsage);
        return {
          usage: {
            calls: merged.calls.length,
            inputChars: merged.inputChars,
            outputChars: merged.outputChars,
            byStep: merged.byStep,
          },
        };
      })()),
    },
  });

  emit('files', { taskId: job.taskId, taskDir: job.outDir, files: written, summary: null });
  return { taskId: job.taskId, outDir: job.outDir, ...result, written };
}

/** 列出任务产物（文件名 + 字节数） */
export async function listArtifacts(outDir) {
  const names = await readdir(outDir).catch(() => []);
  const out = [];
  for (const n of names) {
    if (n === 'batches' || n === 'images') continue;
    const st = await stat(path.join(outDir, n)).catch(() => null);
    if (st?.isFile()) out.push({ name: n, size: st.size });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** 读一个产物文件（限定在任务目录内，防目录穿越） */
export async function readArtifact(outDir, name) {
  const base = path.resolve(outDir);
  const target = path.resolve(base, name);
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error('非法文件名');
  }
  return readFile(target);
}

/** 删除任务记录与产物 */
export async function removeJob(taskId) {
  const job = jobs.get(taskId);
  if (job) {
    job.controller.abort();
    jobs.delete(taskId);
    await rm(job.outDir, { recursive: true, force: true });
    return true;
  }
  return false;
}
