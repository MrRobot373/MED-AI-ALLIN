/** Turn a FastAPI error body into one readable sentence. */

export function formatApiDetail(detail, fallback = 'Request failed.') {
  if (detail == null || detail === '') return fallback;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (typeof item === 'string') return item;
        if (!item || typeof item !== 'object') return '';
        const loc = Array.isArray(item.loc)
          ? item.loc.filter((part) => part !== 'body' && part !== 'query').join(' ')
          : '';
        const msg = item.msg || item.message || '';
        if (loc && msg) return `${loc}: ${msg}`;
        return msg || '';
      })
      .filter(Boolean);
    return messages.join('. ') || fallback;
  }
  if (typeof detail === 'object') {
    return detail.msg || detail.message || fallback;
  }
  return String(detail);
}
