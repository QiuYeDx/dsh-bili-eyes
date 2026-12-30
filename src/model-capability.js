// 工具结果进入发起调用的会话。按本轮实际请求判断，避免把全局模型的能力套到固定会话上。
export async function acceptsToolImages(llm, exec) {
  try {
    const session = exec?.agent?.session ?? exec?.session;
    const selected = session?.requestHeader?.()?.config ?? exec?.agent?.model?.current?.();
    if (!selected?.provider || !selected?.model || !llm?.resolveModelInfo) return false;
    const info = await llm.resolveModelInfo(selected.provider, selected.model, exec?.signal);
    if (!info.inputModalities?.includes('image') || exec?.signal?.aborted) return false;
    const next = exec?.agent?.model?.current?.();
    return !next || (next.provider === selected.provider && next.model === selected.model);
  } catch { return false; }
}
