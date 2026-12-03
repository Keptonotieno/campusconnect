/**
 * Validates and sanitizes external or internal media URLs before rendering them in
 * `<a href>` or `<img>` tags, blocking `javascript:`, `data:`, `vbscript:`,
 * protocol-relative (`//`) URLs, and malformed control characters.
 */
export function safeExternalHref(
  raw?: unknown,
  options: { allowRelativeApiFiles?: boolean } = {}
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return undefined;
  }

  if (options.allowRelativeApiFiles && trimmed.startsWith('/api/files/')) {
    if (/^\/api\/files\/[a-zA-Z0-9_-]{8,80}(?:\?[a-zA-Z0-9_=&%-]*)?$/.test(trimmed)) {
      return trimmed;
    }
    return undefined;
  }

  if (trimmed.startsWith('//')) {
    return undefined;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined;
    }
    if (parsed.username || parsed.password) {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function sanitizeInstagramHandleClient(rawHandle?: unknown): string {
  const cleaned = String(rawHandle ?? '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return cleaned || 'campusconnect';
}
