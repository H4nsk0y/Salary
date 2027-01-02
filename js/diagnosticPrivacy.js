// Prefer stable technical codes; arbitrary error text is never guaranteed anonymous.
export function redactDiagnosticText(value, maxLength = 700) {
  return String(value || '')
    .replace(/https?:\/\/[^\s)]+/gi, '[url]')
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[token]')
    .replace(/((?:password|passwd|authorization|access_token|refresh_token|service_role|api[_-]?key)\s*["']?\s*[:=]\s*)["']?[^\s,;}"']+/gi, '$1[redacted]')
    .slice(0, maxLength);
}

export function diagnosticActionTarget(target) {
  // Attributes and labels can contain names, account IDs, or entered values.
  const tag = String(target?.tagName || '').toLowerCase();
  return /^[a-z][a-z0-9-]{0,40}$/.test(tag) ? tag : 'element';
}
