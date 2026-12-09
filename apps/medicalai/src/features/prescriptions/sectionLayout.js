/** Turn an ordered section list into full-width rows and side-by-side pairs. */

export function groupPrescriptionRows(sections) {
  const visible = (Array.isArray(sections) ? sections : []).filter((section) => section && section.visible !== false);
  const rows = [];

  for (let index = 0; index < visible.length; index += 1) {
    const current = visible[index];
    const next = visible[index + 1];
    const place = current.align === 'left' || current.align === 'right' ? current.align : 'full';
    const nextPlace = next && (next.align === 'left' || next.align === 'right') ? next.align : 'full';
    const pairs = (place === 'left' && nextPlace === 'right') || (place === 'right' && nextPlace === 'left');

    if (pairs) {
      rows.push({
        type: 'pair',
        left: place === 'left' ? current : next,
        right: place === 'right' ? current : next,
      });
      index += 1;
    } else {
      rows.push({ type: 'full', section: current });
    }
  }

  return rows;
}

export function sectionGapFor(layout, paperSize) {
  if (layout?.spacing?.sectionGap) return layout.spacing.sectionGap;
  return paperSize === 'A5' ? '2.5mm' : '5.5mm';
}
