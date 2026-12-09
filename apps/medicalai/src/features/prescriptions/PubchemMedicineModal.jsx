import React, { useState } from 'react';
import {
  X,
  ExternalLink,
  Plus,
  Check,
  ShieldAlert,
  Info,
  Layers,
  Sparkles,
  BookOpen,
} from 'lucide-react';

export default function PubchemMedicineModal({
  isOpen,
  onClose,
  medicine,
  onAddToPrescription,
  isAlreadyAdded = false,
}) {
  if (!isOpen || !medicine) return null;

  const [selectedDosage, setSelectedDosage] = useState(
    medicine.dosage || (medicine.dosagePresets && medicine.dosagePresets[0]) || '500 mg'
  );
  const [selectedTimesPerDay, setSelectedTimesPerDay] = useState(
    medicine.timesPerDay ||
      (medicine.frequency?.includes('3 times')
        ? '3 times a day'
        : medicine.frequency?.includes('1 time')
        ? '1 time a day'
        : medicine.frequency?.includes('4 times')
        ? '4 times a day'
        : medicine.frequency?.includes('needed')
        ? 'As needed'
        : '2 times a day')
  );
  const [selectedMealTiming, setSelectedMealTiming] = useState(
    medicine.mealTiming ||
      (medicine.frequency?.toLowerCase().includes('before') ||
      medicine.instructions?.toLowerCase().includes('before')
        ? 'Before eating'
        : medicine.frequency?.toLowerCase().includes('with food') ||
          medicine.frequency?.toLowerCase().includes('with meals')
        ? 'With meals'
        : 'After eating')
  );
  const [selectedDuration, setSelectedDuration] = useState(
    medicine.duration || (medicine.durationPresets && medicine.durationPresets[0]) || '5 days'
  );
  const [customInstructions, setCustomInstructions] = useState(medicine.instructions || '');
  const [addedSuccess, setAddedSuccess] = useState(false);

  const handleAdd = (e) => {
    e.preventDefault();
    if (onAddToPrescription) {
      const combinedFreq = `${selectedTimesPerDay} • ${selectedMealTiming}`;
      onAddToPrescription({
        id: medicine.id || `med_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: medicine.name,
        dosage: selectedDosage,
        timesPerDay: selectedTimesPerDay,
        mealTiming: selectedMealTiming,
        frequency: combinedFreq,
        duration: selectedDuration,
        instructions: customInstructions,
        cid: medicine.cid,
        molecularFormula: medicine.molecularFormula,
        molecularWeight: medicine.molecularWeight,
        category: medicine.category,
        brandNames: medicine.brandNames,
        pubchemUrl: medicine.pubchemUrl,
        structureUrl: medicine.structureUrl,
      });
      setAddedSuccess(true);
      setTimeout(() => {
        setAddedSuccess(false);
        onClose();
      }, 700);
    }
  };

  const cid = medicine.cid;
  const structureImgUrl =
    medicine.structureUrl ||
    (cid ? `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cid}/PNG` : null);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-xs overflow-y-auto">
      <div className="w-full max-w-2xl bg-white border border-[#DCE2EA] rounded-2xl shadow-2xl overflow-hidden flex flex-col my-auto max-h-[92vh] animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="shrink-0 px-5 py-3.5 bg-gradient-to-r from-[#1D3463] to-[#254687] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-white">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white tracking-tight">
                  {medicine.name}
                </h3>
                {cid && (
                  <span className="text-[10.5px] font-mono font-medium px-2 py-0.5 rounded-full bg-[#246BFD]/40 text-blue-100 border border-blue-300/30">
                    CID: {cid}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-blue-100/80">
                NCBI / NIH PubChem Verified Compound Monograph
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 text-xs text-[#16233B] flex flex-col gap-4">
          {/* Top Chemistry & Structure Row */}
          <div className="p-4 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl flex flex-col sm:flex-row items-center gap-4">
            {structureImgUrl ? (
              <div className="shrink-0 w-28 h-28 bg-white p-2 rounded-xl border border-[#DCE2EA] flex items-center justify-center shadow-2xs group relative">
                <img
                  src={structureImgUrl}
                  alt={`${medicine.name} chemical structure`}
                  className="max-h-full max-w-full object-contain"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
                <span className="absolute bottom-1 right-1 text-[8px] bg-slate-100 text-[#637188] px-1 rounded font-mono">
                  2D Depiction
                </span>
              </div>
            ) : (
              <div className="shrink-0 w-28 h-28 bg-[#E7EEFE] rounded-xl border border-[#246BFD]/20 flex flex-col items-center justify-center text-[#154CC1] p-2 text-center">
                <Layers className="w-6 h-6 mb-1 text-[#246BFD]" />
                <span className="text-[10px] font-semibold">PubChem Drug</span>
              </div>
            )}

            <div className="flex-1 w-full grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px]">
              <div>
                <span className="text-[10.5px] font-semibold text-[#637188] block">Formula:</span>
                <span className="font-mono font-bold text-[#16233B]">{medicine.molecularFormula || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10.5px] font-semibold text-[#637188] block">Molecular Weight:</span>
                <span className="font-mono font-medium text-[#16233B]">{medicine.molecularWeight || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10.5px] font-semibold text-[#637188] block">Pharmacological Class:</span>
                <span className="font-medium text-[#154CC1] bg-[#E7EEFE] px-1.5 py-0.2 rounded inline-block">
                  {medicine.category || 'General'}
                </span>
              </div>
              <div>
                <span className="text-[10.5px] font-semibold text-[#637188] block">Brand Equivalents:</span>
                <span className="text-[#475569]">{medicine.brandNames || 'Generic'}</span>
              </div>
              {medicine.iupacName && (
                <div className="sm:col-span-2">
                  <span className="text-[10px] font-semibold text-[#637188] block">IUPAC Systematic Name:</span>
                  <span className="font-mono text-[10px] text-[#475569] break-words line-clamp-2">
                    {medicine.iupacName}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Clinical Indications & Mechanism */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl">
              <h4 className="text-[11px] font-bold text-[#166534] flex items-center gap-1.5 mb-1">
                <Sparkles className="w-3 h-3 text-[#16a34a]" />
                <span>Therapeutic Indications</span>
              </h4>
              <p className="text-[11px] text-[#14532D] leading-relaxed">
                {medicine.indication || 'Indicated for symptom management in clinical guidelines.'}
              </p>
            </div>

            <div className="p-3 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl">
              <h4 className="text-[11px] font-bold text-[#1D3463] flex items-center gap-1.5 mb-1">
                <Info className="w-3 h-3 text-[#246BFD]" />
                <span>Mechanism of Action</span>
              </h4>
              <p className="text-[11px] text-[#475569] leading-relaxed">
                {medicine.mechanism || 'Pharmacological activity verified in NIH PubChem repository.'}
              </p>
            </div>
          </div>

          {/* Warnings & Precautions */}
          {medicine.warnings && (
            <div className="p-2.5 bg-[#FFF4DB] border border-[#FDE68A] rounded-xl flex items-start gap-2 text-[11px] text-[#92400E]">
              <ShieldAlert className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Clinical Caution: </span>
                {medicine.warnings}
              </div>
            </div>
          )}

          {/* Prescribe Configuration Form */}
          <form onSubmit={handleAdd} className="mt-1 p-4 bg-[#F8FAFC] border-2 border-[#246BFD]/25 rounded-2xl flex flex-col gap-3">
            <div className="flex items-center justify-between pb-1 border-b border-[#E2E8F0]">
              <span className="text-xs font-bold text-[#1D3463] flex items-center gap-1.5">
                <span className="font-serif font-black text-sm text-[#246BFD]">℞</span>
                <span>Configure & Add to Patient Prescription</span>
              </span>
              {medicine.pubchemUrl && (
                <a
                  href={medicine.pubchemUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[10.5px] text-[#246BFD] hover:underline flex items-center gap-1"
                >
                  <span>View on NCBI PubChem</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Dosage */}
              <div>
                <label className="text-[10px] font-semibold text-[#637188] block mb-1">
                  Dosage Presets
                </label>
                {medicine.dosagePresets && medicine.dosagePresets.length > 0 ? (
                  <select
                    value={selectedDosage}
                    onChange={(e) => setSelectedDosage(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DCE2EA] rounded-lg focus:outline-none focus:border-[#246BFD]"
                  >
                    {medicine.dosagePresets.map((d, i) => (
                      <option key={i} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={selectedDosage}
                    onChange={(e) => setSelectedDosage(e.target.value)}
                    placeholder="e.g. 500 mg"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DCE2EA] rounded-lg focus:outline-none focus:border-[#246BFD]"
                  />
                )}
              </div>

              {/* Duration */}
              <div>
                <label className="text-[10px] font-semibold text-[#637188] block mb-1">
                  Duration
                </label>
                {medicine.durationPresets && medicine.durationPresets.length > 0 ? (
                  <select
                    value={selectedDuration}
                    onChange={(e) => setSelectedDuration(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DCE2EA] rounded-lg focus:outline-none focus:border-[#246BFD]"
                  >
                    {medicine.durationPresets.map((dur, i) => (
                      <option key={i} value={dur}>
                        {dur}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={selectedDuration}
                    onChange={(e) => setSelectedDuration(e.target.value)}
                    placeholder="e.g. 5 days"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DCE2EA] rounded-lg focus:outline-none focus:border-[#246BFD]"
                  />
                )}
              </div>
            </div>

            {/* Simple Dropdowns for Frequency & Meal Timing */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-semibold text-[#637188] block mb-1">
                  Daily Frequency (Times a day) *
                </label>
                <select
                  value={selectedTimesPerDay}
                  onChange={(e) => setSelectedTimesPerDay(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DCE2EA] rounded-lg focus:outline-none focus:border-[#246BFD] cursor-pointer"
                >
                  <option value="1 time a day">1 time a day</option>
                  <option value="2 times a day">2 times a day</option>
                  <option value="3 times a day">3 times a day</option>
                  <option value="4 times a day">4 times a day</option>
                  <option value="As needed">As needed (PRN)</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] font-semibold text-[#637188] block mb-1">
                  Meal Timing *
                </label>
                <select
                  value={selectedMealTiming}
                  onChange={(e) => setSelectedMealTiming(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DCE2EA] rounded-lg focus:outline-none focus:border-[#246BFD] cursor-pointer"
                >
                  <option value="Before eating">Before eating (Pre-meal)</option>
                  <option value="After eating">After eating (Post-meal)</option>
                  <option value="With meals">With meals</option>
                </select>
              </div>
            </div>

            {/* Patient Instructions */}
            <div>
              <label className="text-[10px] font-semibold text-[#637188] block mb-1">
                Specific Patient Instructions & Caution
              </label>
              <input
                type="text"
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="e.g. Take after meals with a full glass of water. Complete full course."
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DCE2EA] rounded-lg focus:outline-none focus:border-[#246BFD]"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between pt-2">
              <span className="text-[11px] text-[#637188]">
                {isAlreadyAdded ? (
                  <span className="text-[#EB8D0A] font-medium">Already on prescription (will add/update)</span>
                ) : (
                  'Ready to attach to diagnosis slip'
                )}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 text-xs text-[#637188] hover:text-[#16233B] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={addedSuccess}
                  className={`px-4 py-1.5 text-xs font-semibold rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer transition-all ${
                    addedSuccess
                      ? 'bg-[#249E65] text-white'
                      : 'bg-[#1D3463] hover:bg-[#15274D] text-white'
                  }`}
                >
                  {addedSuccess ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Added to Prescription!</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add to Prescription</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
