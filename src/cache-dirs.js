// 自定义路径只作为父目录。分镜库会自动淘汰旧文件，不能直接交给它用户选的目录。
import fs from 'node:fs';
import path from 'node:path';

const marker = '.bili-eyes-cache-v1';
const owned = {
  results: /^[a-f0-9]{16}(?:\.json|-\d+\.png)$/,
  storyboard: /^[a-f0-9]{20}\.json$/,
  media: /^BV[0-9A-Za-z]{10}-p\d+-\d+p\.mp4$/,
};
export function cachePath(base, kind) {
  if (!base) return '';
  return kind === 'results' ? base : path.join(base, '.dsh-bili-eyes-' + kind);
}

function checkDir(dir, kind, create = false) {
  if (!dir || !path.isAbsolute(dir) || path.resolve(dir) === path.parse(dir).root) throw new Error('路径太短或不是绝对路径');
  if (!Object.hasOwn(owned, kind)) throw new Error('未知缓存类型');
  if (kind !== 'results' && path.basename(dir) !== '.dsh-bili-eyes-' + kind) throw new Error('不是专用缓存目录');
  if (create) fs.mkdirSync(dir, { recursive: true });
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('不能使用链接或文件作为缓存目录');
  if (kind === 'results') return true;
  const tag = path.join(dir, marker);
  if (create && !fs.readdirSync(dir).length) fs.writeFileSync(tag, kind, { flag: 'wx' });
  if (!fs.lstatSync(tag, { throwIfNoEntry: false })?.isFile() || fs.readFileSync(tag, 'utf8') !== kind)
    throw new Error('缓存目录缺少插件标记，请选择其他目录：' + dir);
  return true;
}

export function prepareCache(base, kind) {
  const dir = cachePath(base, kind);
  checkDir(dir, kind, true);
  return dir;
}

// 统计和删除使用同一份规则。只进入 yt-dlp 的哈希子目录，不递归删除目录。
function scan(dir, kind, remove) {
  const info = { dir, files: 0, bytes: 0 };
  if (!checkDir(dir, kind)) return info;
  function visit(folder, pattern, nested = false) {
    for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, e.name);
      if (!nested && kind === 'media' && e.isDirectory() && /^[a-f0-9]{20}$/.test(e.name)) {
        if (fs.lstatSync(file).isDirectory()) visit(file, /^(?:meta\.json|video\.mp4)$/, true);
      } else if (e.isFile() && pattern.test(e.name)) {
        const st = fs.lstatSync(file, { throwIfNoEntry: false });
        if (!st?.isFile()) continue;
        if (remove) fs.unlinkSync(file);
        info.files++;
        info.bytes += st.size;
      }
    }
  }
  visit(dir, owned[kind]);
  return info;
}

export function dirStats(dir, kind) {
  try { return scan(dir, kind, false); }
  catch (e) { return { dir, bytes: 0, files: 0, error: e.message }; }
}

export function clearDir(dir, kind) { return scan(dir, kind, true); }
