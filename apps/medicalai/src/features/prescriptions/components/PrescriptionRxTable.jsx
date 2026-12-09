import React from 'react';

/**
 * Modular Medications ℞ Table
 */
export default function PrescriptionRxTable({
  medications = [],
  medicationTable = {},
  section = {},
  accentColor = '#1D3463',
}) {
  const densityKey = medicationTable.density === 'comfortable' ? 'relaxed' : (medicationTable.density || 'standard');
  const densityStyles = {
    compact: { cell: 'py-1.5 px-2 text-[10.5px]', header: 'py-1.5 px-2 text-[10px]' },
    standard: { cell: 'py-2 px-2.5 text-xs', header: 'py-2 px-2.5 text-[10.5px]' },
    relaxed: { cell: 'py-3 px-3 text-[13px]', header: 'py-2.5 px-3 text-[11px]' },
  }[densityKey] || {
    cell: 'py-2 px-2.5 text-xs',
    header: 'py-2 px-2.5 text-[10.5px]',
  };

  const showIndex = medicationTable.showIndex !== false;
  const showGeneric = medicationTable.showGenericName === true;
  const showDosage = medicationTable.showDosage !== false;
  const showFrequency = medicationTable.showFrequency !== false;
  const showDuration = medicationTable.showDuration !== false;
  const showMeal = medicationTable.showMealTiming !== false;
  const showInstructions = medicationTable.showInstructions !== false;

  const showSchedule = showFrequency || showDuration || showMeal;
  const scheduleLabel = [
    showFrequency && 'Frequency',
    showDuration && 'Duration',
    !showFrequency && !showDuration && showMeal && 'Meal',
  ].filter(Boolean).join(' & ');
  const columnPlan = [
    { key: 'medicine', weight: 2.2 },
    showSchedule && { key: 'schedule', weight: 1.35 },
    showInstructions && { key: 'instructions', weight: 1.45 },
  ].filter(Boolean);
  const weightTotal = columnPlan.reduce((sum, column) => sum + column.weight, 0) || 1;
  const cellClass = `${densityStyles.cell} align-top break-words whitespace-normal leading-snug`;
  const headerClass = `${densityStyles.header} align-bottom break-words whitespace-normal leading-snug`;

  return (
    <section className="rx-section-medications flex flex-col gap-3">
      <div className="flex items-baseline gap-2 min-w-0">
        <span className="font-serif text-lg leading-none" style={{ color: accentColor }}>℞</span>
        <h3 className="text-[12px] font-medium text-[#16233B]">
          {section.title || 'Medications'}
        </h3>
      </div>

      <div className="overflow-hidden">
        <table className="w-full table-fixed text-left text-xs border-collapse">
          <colgroup>
            {columnPlan.map((column) => (
              <col key={column.key} style={{ width: `${(column.weight / weightTotal) * 100}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr className="bg-slate-50 border-b border-[#DCE2EA] font-semibold text-[#637188]">
              <th className={headerClass}>Medicine</th>
              {showSchedule && <th className={headerClass}>{scheduleLabel}</th>}
              {showInstructions && <th className={headerClass}>Instructions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {medications.length > 0 ? (
              medications.map((med, idx) => {
                if (!med) return null;
                const freqStr = typeof med.frequency === 'string' ? med.frequency : '';
                const instStr = typeof med.instructions === 'string' ? med.instructions : '';

                const meal =
                  med.meal_timing ||
                  med.mealTiming ||
                  (freqStr.toLowerCase().includes('before') || instStr.toLowerCase().includes('before')
                    ? 'Before meals'
                    : freqStr.toLowerCase().includes('after') || instStr.toLowerCase().includes('after')
                    ? 'After meals'
                    : freqStr.toLowerCase().includes('with')
                    ? 'With meals'
                    : null);

                const frequency =
                  med.timesPerDay ||
                  (freqStr.includes('3 times')
                    ? '3 times daily'
                    : freqStr.includes('2 times')
                    ? 'Twice daily'
                    : freqStr.includes('1 time')
                    ? 'Once daily'
                    : freqStr || (med.frequency ? String(med.frequency) : 'As directed'));

                const strength = med.dosage || '';
                const count = med.quantity || med.qty || '';
                const quantityLine = [strength, count && count !== strength ? `Qty ${count}` : '']
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <tr key={idx} className="hover:bg-slate-50/60 transition-colors">
                    <td className={`${cellClass} text-[#16233B]`}>
                      <div className="flex gap-1.5 min-w-0">
                        {showIndex && (
                          <span className="font-mono text-[#8A97AB] shrink-0">{idx + 1}.</span>
                        )}
                        <div className="min-w-0">
                          <div className="font-bold">{med.name}</div>
                          {showDosage && quantityLine && (
                            <div className="font-mono font-medium text-[#154CC1]">{quantityLine}</div>
                          )}
                          {showGeneric && (
                            <div className="font-normal italic text-[#637188]">
                              {med.generic_name || med.genericName || '—'}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    {showSchedule && (
                      <td className={cellClass}>
                        {showFrequency && (
                          <div className="font-medium text-[#16233B]">{frequency}</div>
                        )}
                        {showDuration && (
                          <div className="font-mono text-[#637188]">{med.duration || '—'}</div>
                        )}
                        {showMeal && (
                          <div className="text-[#637188]">{meal || '—'}</div>
                        )}
                      </td>
                    )}
                    {showInstructions && (
                      <td className={`${cellClass} text-[#637188]`}>
                        {med.instructions || 'As advised'}
                      </td>
                    )}
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={columnPlan.length} className="py-3.5 text-center text-xs text-[#8A97AB] italic">
                  No medications prescribed. Clinical review and rest advised.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
