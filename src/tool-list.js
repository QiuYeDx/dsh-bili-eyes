// 工具清单：给 QQ / 微信这类桥接做白名单用，不用再按名字一个个打补丁。
//   import { READ_TOOLS, WRITE_TOOLS } from 'dsh-bili-eyes/tool-list';
// READ_TOOLS 不包含私人收件箱。推荐和收藏列表仍可能带有账号偏好。
// 桥接要不要在群聊里放开它们，由桥接决定。
// 只允许这两个只读工具名。保持历史常量不变，桥接按实际配置取得清单。
export const COMMENT_NAMES = Object.freeze(['bili_comments', 'bili_eyes_comments']);
export const commentsName = (cfg) => COMMENT_NAMES.includes(cfg?.commentsTool) ? cfg.commentsTool : COMMENT_NAMES[0];

export const READ_TOOLS = Object.freeze(['bili_look', 'bili_look_zoom', 'bili_find', 'bili_feed', 'bili_comments', 'bili_surf']);
// 需由插件核实会话身份。dsh-qq 主人私聊与群聊共用工具列表，不能依赖白名单做授权。
export const PRIVATE_TOOLS = Object.freeze(['bili_inbox', 'bili_save_video']);
export const WRITE_TOOLS = Object.freeze(['bili_like', 'bili_fav', 'bili_comment', 'bili_dm', 'bili_post', 'bili_follow', 'bili_confirm']);
export const ALL_TOOLS = Object.freeze([...READ_TOOLS, ...PRIVATE_TOOLS, ...WRITE_TOOLS]);

export function toolsFor(cfg) {
  const name = commentsName(cfg);
  return name === COMMENT_NAMES[0] ? ALL_TOOLS : Object.freeze([...readToolsFor(cfg), ...PRIVATE_TOOLS, ...WRITE_TOOLS]);
}

export function readToolsFor(cfg) {
  const name = commentsName(cfg);
  return name === COMMENT_NAMES[0] ? READ_TOOLS : Object.freeze(READ_TOOLS.map((t) => t === COMMENT_NAMES[0] ? name : t));
}
