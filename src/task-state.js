// 暂停的是定时调度，不改原有开关和写权限。取消针对当前运行编号，防止过期按钮误停下一轮。
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const FILE = path.join(DATA_DIR, 'task-pauses.json');
export const TASKS = ['inbox', 'guard', 'auto'];
const running = new Map();
const stopped = new Map();

export function pausedTasks() {
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!Array.isArray(saved)) throw new Error();
    return new Set(saved.filter((id) => TASKS.includes(id)));
  } catch (e) {
    if (e.code === 'ENOENT') return new Set();
    throw new Error('无法读取 task-pauses.json，后台调度已暂停');
  }
}

export function taskControl({ task, operation, runId }) {
  if (!TASKS.includes(task)) throw new Error('未知后台任务');
  if (operation === 'cancel') {
    const current = running.get(task);
    if (!current || current.id !== runId || current.signal.aborted) throw new Error('这轮任务已结束或正在停止');
    current.controller.abort(new Error('已取消本轮任务'));
    return { stopping: true };
  }
  if (!['pause', 'resume'].includes(operation)) throw new Error('未知调度操作');
  const paused = pausedTasks();
  if (operation === 'pause') paused.add(task);
  else paused.delete(task);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify([...paused]));
  fs.renameSync(tmp, FILE);
  return { paused: paused.has(task) };
}

export function taskStatus(task) {
  const run = running.get(task);
  return {
    active: run ? { id: run.id, started: run.started, phase: run.phase, stopping: run.signal.aborted } : null,
    cancelledAt: stopped.get(task) ?? null,
  };
}

export function beginTask(task, phase) {
  if (!TASKS.includes(task) || running.has(task)) throw new Error('无法重复启动任务');
  const controller = new AbortController();
  const run = { id: randomUUID(), started: Date.now(), phase, controller, signal: controller.signal,
    finish() {
      if (running.get(task) !== run) return;
      running.delete(task);
      if (controller.signal.aborted) stopped.set(task, Date.now());
      else stopped.delete(task);
    },
  };
  running.set(task, run);
  return run;
}

export function taskSignal(task) { return running.get(task)?.signal; }
