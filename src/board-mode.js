// “自动”只看标题和分 P 名，不请求 OCR 或模型。字幕多不等于画面上的小字多。
const TEXT_TITLE = /课件|板书|网课|录屏|屏幕录制|幻灯片|代码(?:讲解|演示|实战)|编程(?:课|教学|教程)|文档解读|论文精读|表格教程|公式推导|(?:^|[^a-z])(?:ppt|powerpoint|excel|slides?|screencast|coding tutorial)(?![a-z])/i;

export function resolveBoardMode(cfg, { mode, title, part, source } = {}) {
  // 保留主人设置的成本边界。试看片和库调用可以显式比较两种模式。
  if (source === 'tool' && cfg.boardMode === 'standard') return 'standard';
  const requested = mode || cfg.boardMode;
  if (requested === 'text') return 'text';
  if (requested === 'auto' && TEXT_TITLE.test([title, part].filter(Boolean).join(' '))) return 'text';
  return 'standard';
}

export function textLimits(span, sheets, cfg) {
  // 短片用 2×2，其他片段每张最多 3×3。限制总帧数和图数，避免长课件无限增图。
  const maxSheets = Math.min(sheets, Math.max(1, Math.min(8, Number(cfg.textMaxSheets) || 2)));
  const tier = span <= 60 ? 2 : 3;
  const perSheet = tier * tier;
  return {
    maxSheets, maxFrames: perSheet * maxSheets, minFrames: perSheet,
    maxCanvasSide: 1280, budget: 1_048_576,
    tierMap: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, tier])),
  };
}

export function boardSummary(mode, sheets) {
  const pixels = sheets.reduce((n, s) => n + s.width * s.height, 0);
  return { boardMode: mode, pixels, frames: sheets.reduce((n, s) => n + s.cells.length, 0) };
}
