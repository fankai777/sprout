// DOM descriptors are untrusted hints, never executable selectors on the server.
export function normalizeSelection(value, currentVersion) {
  if (value == null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Object.assign(new Error('元素选择格式不正确。'), { status: 400 });
  if (!currentVersion || value.versionId !== currentVersion)
    throw Object.assign(new Error('所选元素来自旧版本，请返回最新预览重新选择。'), { status: 409 });
  const field = (key, limit, required = false) => {
    if (
      typeof value[key] !== 'string' ||
      value[key].length > limit ||
      (required && !value[key].trim())
    )
      throw Object.assign(new Error('元素定位信息不完整或超过长度限制，请重新选择。'), {
        status: 400,
      });
    return value[key];
  };
  const result = {
    versionId: currentVersion,
    tag: field('tag', 32, true),
    selector: field('selector', 700, true),
    text: field('text', 200),
    label: field('label', 160),
    classes: field('classes', 400),
    section: field('section', 160),
    styles: {},
  };
  for (const key of ['color', 'backgroundColor', 'fontSize', 'borderRadius', 'padding']) {
    const item = value.styles?.[key];
    if (typeof item === 'string' && item.length <= 120) result.styles[key] = item;
  }
  return result;
}
