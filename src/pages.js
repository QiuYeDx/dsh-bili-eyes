// 每个来源一次最多取 10 页。尚未追到原位置时，把续页参数和已收集的消息一起保存。
// 完整追到边界后才推进正式游标。分页中断不影响其他来源。
export async function collectPages(scans, key, read, first = false) {
  const saved = scans[key];
  const rows = new Map((saved?.rows ?? []).map((x) => [x.id, x]));
  let offset = saved?.offset;
  const seen = new Set();
  for (let i = 0; i < 10; i++) {
    let page;
    try { page = await read(offset); }
    catch (e) {
      // 续页令牌可能已过期。正式游标未推进，下次可以从头补齐。
      if (saved) delete scans[key];
      throw e;
    }
    let fresh = 0;
    for (const x of page.rows) {
      if (!rows.has(x.id)) { rows.set(x.id, x); fresh++; }
    }
    if (first || page.end || page.next == null) {
      delete scans[key];
      return [...rows.values()];
    }
    const token = JSON.stringify(page.next);
    if (!fresh || seen.has(token) || token === JSON.stringify(offset)) {
      delete scans[key];
      throw new Error('分页没有前进，下轮从首页重查');
    }
    seen.add(token);
    offset = page.next;
  }
  scans[key] = { offset, rows: [...rows.values()] };
  return null;
}
