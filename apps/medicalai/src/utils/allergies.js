/** Read allergy names from a patient, a notes string, or an allergy list. */

export function parseAllergyList(source) {
  if (!source) return [];
  if (Array.isArray(source)) {
    return source.map((item) => String(item || '').trim()).filter((name) => name && !/^nkda$/i.test(name) && !/^none$/i.test(name));
  }
  if (typeof source === 'object') {
    const fromField = parseAllergyList(source.allergies);
    if (fromField.length) return fromField;
    return parseAllergyList(source.clinical_notes || source.reason || source.notes || '');
  }

  const text = String(source);
  const match = text.match(/\[Allergies:\s*([^\]]+)\]/i) || text.match(/allerg(?:y|ies)[:\s]+([^.\n\]]+)/i);
  if (!match) return [];
  return match[1]
    .split(/[,;]/)
    .map((name) => name.trim())
    .filter((name) => name && !/^nkda$/i.test(name) && !/^none$/i.test(name));
}

/** Replace any existing allergy tag in clinical notes with the current list. */
export function withAllergyNote(notes, allergies) {
  const cleaned = String(notes || '')
    .replace(/\[Allergies:[^\]]*\]/gi, '')
    .replace(/\s+\|\s+/g, ' | ')
    .replace(/^\s*\|\s*|\s*\|\s*$/g, '')
    .trim();
  const names = (Array.isArray(allergies) ? allergies : String(allergies || '').split(/[,;]/))
    .map((name) => String(name || '').trim())
    .filter(Boolean);
  if (!names.length) return cleaned;
  const tag = `[Allergies: ${names.join(', ')}]`;
  return cleaned ? `${cleaned} | ${tag}` : tag;
}
