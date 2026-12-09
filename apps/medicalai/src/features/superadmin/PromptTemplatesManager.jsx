import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Plus,
  Search,
  RefreshCw,
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  Building2,
  Trash2,
  Edit3,
  X,
  Play,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Info,
  CheckCircle2,
  Layers,
  Copy,
} from 'lucide-react';

const API_BASE = 'http://127.0.0.1:8001';

const MODALITIES = [
  'Radiology',
  'Histopathology',
  'Ophthalmology',
  'Dermatology',
  'General Physician',
];

const MODALITY_COLORS = {
  Radiology: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  Histopathology: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200' },
  Ophthalmology: { bg: 'bg-teal-50', text: 'text-teal-700', border: 'border-teal-200' },
  Dermatology: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  'General Physician': { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
};

const TEMPLATE_VARIABLES = [
  { label: 'Patient Name', token: '{{patient_name}}' },
  { label: 'Patient ID', token: '{{patient_id}}' },
  { label: 'Age', token: '{{age}}' },
  { label: 'Gender', token: '{{gender}}' },
  { label: 'Blood Group', token: '{{blood_group}}' },
  { label: 'Modality', token: '{{modality}}' },
  { label: 'Region', token: '{{anatomical_region}}' },
  { label: 'Indication', token: '{{indication}}' },
  { label: 'Findings', token: '{{findings}}' },
  { label: 'Impression', token: '{{impression}}' },
  { label: 'Prescriptions', token: '{{prescriptions}}' },
  { label: 'Allergies', token: '{{allergies}}' },
];

export default function PromptTemplatesManager({ hospitals = [], token, showNotification, hospitalId, onHospitalChange }) {
  const [templates, setTemplates] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedModality, setSelectedModality] = useState('ALL');
  const [selectedHospitalScope, setSelectedHospitalScope] = useState(hospitalId || 'GLOBAL');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal & Drawer states
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [isPreviewDrawerOpen, setIsPreviewDrawerOpen] = useState(false);
  const [previewTemplate, setPreviewTemplate] = useState(null);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    modality: 'Radiology',
    hospital_id: '',
    system_instruction: '',
    clinical_rubric: '',
    user_prompt_template: '',
    forbidden_terms: '',
    required_variables: ['patient_name', 'modality'],
    require_age_for_rx: true,
    enforce_domain_guardrail: true,
    is_active: true,
  });

  // Preview / Dry-run state
  const [previewContext, setPreviewContext] = useState({
    patient_name: 'Eleanor Vance',
    patient_id: 'PT-98042',
    age: '', // Empty to test missing age guardrail by default!
    gender: 'Female',
    blood_group: 'O+',
    indication: 'Persistent nocturnal cough and chest discomfort',
    findings: 'Patchy airspace consolidation in right lower lobe.',
    impression: 'Community-acquired pneumonia vs bronchopneumonia.',
    prescriptions: 'Amoxicillin 500mg PO TID (Discontinued)',
    allergies: 'Penicillin allergy noted with cutaneous rash',
  });
  const [previewResult, setPreviewResult] = useState(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [expandedCards, setExpandedCards] = useState({});

  const headers = useMemo(() => {
    const h = { 'Content-Type': 'application/json' };
    if (token) h['Authorization'] = `Bearer ${token}`;
    return h;
  }, [token]);

  const loadTemplates = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/prompt-templates/`, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setTemplates(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load prompt templates:', err);
      if (showNotification) showNotification('Failed to fetch prompt templates.', true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates();
  }, [headers]);

  useEffect(() => {
    if (hospitalId) setSelectedHospitalScope(hospitalId);
  }, [hospitalId]);

  const handleOpenCreateModal = () => {
    setEditingTemplate(null);
    setFormData({
      name: '',
      modality: selectedModality !== 'ALL' ? selectedModality : 'Radiology',
      hospital_id: selectedHospitalScope !== 'ALL' && selectedHospitalScope !== 'GLOBAL' ? selectedHospitalScope : '',
      system_instruction:
        'You are an expert diagnostic clinical specialist.\n' +
        'Analyze the provided study rigorously according to evidence-based clinical protocols.\n' +
        'Patient Name: {{patient_name}} (ID: {{patient_id}})\n' +
        'Age & Sex: {{age}} • {{gender}}\n' +
        'Clinical Indication: {{indication}}',
      clinical_rubric:
        '1. Systematic anatomical structure evaluation.\n' +
        '2. Distinct differential diagnoses stratified by probability.\n' +
        '3. Explicit identification of critical red flags and urgent interventional requirements.',
      user_prompt_template:
        'Review study findings for {{patient_name}}:\n' +
        'Observations:\n{{findings}}\n\nImpression:\n{{impression}}',
      forbidden_terms: 'computer science, python code, discharge patient, no further imaging',
      required_variables: ['patient_name', 'modality'],
      require_age_for_rx: true,
      enforce_domain_guardrail: true,
      is_active: true,
    });
    setIsEditModalOpen(true);
  };

  const handleOpenEditModal = (tmpl) => {
    setEditingTemplate(tmpl);
    setFormData({
      name: tmpl.name,
      modality: tmpl.modality,
      hospital_id: tmpl.hospital_id || '',
      system_instruction: tmpl.system_instruction || '',
      clinical_rubric: tmpl.clinical_rubric || '',
      user_prompt_template: tmpl.user_prompt_template || '',
      forbidden_terms: Array.isArray(tmpl.forbidden_terms) ? tmpl.forbidden_terms.join(', ') : '',
      required_variables: tmpl.required_variables || ['patient_name', 'modality'],
      require_age_for_rx: tmpl.require_age_for_rx !== false,
      enforce_domain_guardrail: tmpl.enforce_domain_guardrail !== false,
      is_active: tmpl.is_active !== false,
    });
    setIsEditModalOpen(true);
  };

  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      if (showNotification) showNotification('Template name is required.', true);
      return;
    }
    if (!formData.system_instruction.trim() || formData.system_instruction.length < 20) {
      if (showNotification) showNotification('System instruction must be at least 20 characters.', true);
      return;
    }

    try {
      const payload = {
        name: formData.name.trim(),
        modality: formData.modality,
        hospital_id: formData.hospital_id ? formData.hospital_id : null,
        system_instruction: formData.system_instruction.trim(),
        clinical_rubric: formData.clinical_rubric.trim(),
        user_prompt_template: formData.user_prompt_template.trim() || null,
        forbidden_terms: formData.forbidden_terms
          ? formData.forbidden_terms.split(',').map((t) => t.trim()).filter(Boolean)
          : [],
        required_variables: formData.required_variables,
        require_age_for_rx: formData.require_age_for_rx,
        enforce_domain_guardrail: formData.enforce_domain_guardrail,
        is_active: formData.is_active,
      };

      let res;
      if (editingTemplate) {
        res = await fetch(`${API_BASE}/api/v1/prompt-templates/${editingTemplate.id}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify(payload),
        });
      } else {
        res = await fetch(`${API_BASE}/api/v1/prompt-templates/`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `HTTP ${res.status}`);
      }

      setIsEditModalOpen(false);
      loadTemplates();
      if (showNotification) {
        showNotification(
          editingTemplate ? `Template "${formData.name}" updated successfully.` : `New template "${formData.name}" created.`
        );
      }
    } catch (err) {
      console.error('Error saving template:', err);
      if (showNotification) showNotification(err.message || 'Failed to save template.', true);
    }
  };

  const handleSetDefault = async (tmpl) => {
    if (!confirm(`Promote "${tmpl.name}" as the platform-wide active default for ${tmpl.modality}?`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/v1/prompt-templates/${tmpl.id}/set-default`, {
        method: 'POST',
        headers,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to promote default template');
      }
      loadTemplates();
      if (showNotification) showNotification(`"${tmpl.name}" is now the active default for ${tmpl.modality}.`);
    } catch (err) {
      console.error('Set default error:', err);
      if (showNotification) showNotification(err.message, true);
    }
  };

  const handleDeleteTemplate = async (tmpl) => {
    if (tmpl.is_default && !tmpl.hospital_id) {
      alert('Active platform default templates cannot be deleted directly. Promote another default first.');
      return;
    }
    if (!confirm(`Are you sure you want to delete template "${tmpl.name}"?`)) return;

    try {
      const res = await fetch(`${API_BASE}/api/v1/prompt-templates/${tmpl.id}`, {
        method: 'DELETE',
        headers,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to delete template');
      }
      loadTemplates();
      if (showNotification) showNotification(`Template "${tmpl.name}" deleted.`);
    } catch (err) {
      console.error('Delete error:', err);
      if (showNotification) showNotification(err.message, true);
    }
  };

  const handleOpenPreview = (tmpl) => {
    setPreviewTemplate(tmpl);
    setPreviewResult(null);
    setIsPreviewDrawerOpen(true);
    runPreviewDryRun(tmpl);
  };

  const runPreviewDryRun = async (tmpl) => {
    const target = tmpl || previewTemplate;
    if (!target) return;
    setIsPreviewLoading(true);
    try {
      const payload = {
        sample_patient: previewContext,
        sample_study: {
          findings: previewContext.findings,
          impression: previewContext.impression,
        },
      };
      const res = await fetch(`${API_BASE}/api/v1/prompt-templates/${target.id}/preview`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Preview failed');
      const data = await res.json();
      setPreviewResult(data);
    } catch (err) {
      console.error('Preview dry-run error:', err);
      if (showNotification) showNotification('Dry-run rendering failed.', true);
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const insertVariableToken = (field, token) => {
    setFormData((prev) => ({
      ...prev,
      [field]: prev[field] ? `${prev[field]} ${token}` : token,
    }));
  };

  const filteredTemplates = useMemo(() => {
    return templates.filter((t) => {
      if (selectedModality !== 'ALL' && t.modality !== selectedModality) return false;
      if (selectedHospitalScope === 'GLOBAL' && t.hospital_id !== null) return false;
      if (selectedHospitalScope !== 'ALL' && selectedHospitalScope !== 'GLOBAL' && t.hospital_id !== selectedHospitalScope)
        return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = t.name.toLowerCase().includes(q);
        const matchInst = (t.system_instruction || '').toLowerCase().includes(q);
        const matchMod = t.modality.toLowerCase().includes(q);
        if (!matchName && !matchInst && !matchMod) return false;
      }
      return true;
    });
  }, [templates, selectedModality, selectedHospitalScope, searchQuery]);


  useEffect(() => {
    if (!isEditModalOpen && !isPreviewDrawerOpen) return undefined;
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      setIsEditModalOpen(false);
      setIsPreviewDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isEditModalOpen, isPreviewDrawerOpen]);

  const scopeCounts = useMemo(() => {
    const counts = { ALL: templates.length, GLOBAL: 0 };
    hospitals.forEach((item) => { counts[item.id] = 0; });
    templates.forEach((item) => {
      if (!item.hospital_id) counts.GLOBAL += 1;
      else if (counts[item.hospital_id] !== undefined) counts[item.hospital_id] += 1;
    });
    return counts;
  }, [templates, hospitals]);

  const scopeTitle = selectedHospitalScope === 'ALL'
    ? 'All prompts'
    : selectedHospitalScope === 'GLOBAL'
      ? 'Global prompts'
      : `${hospitals.find((item) => item.id === selectedHospitalScope)?.name || 'Hospital'} prompts`;
  const scopeNote = selectedHospitalScope === 'GLOBAL'
    ? 'Used by every hospital that does not have its own prompt for that modality.'
    : selectedHospitalScope === 'ALL'
      ? 'Global prompts and the ones written for a single hospital.'
      : 'Used only at this hospital, in place of the global prompt for the same modality.';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-3 lg:h-[calc(100vh-11rem)] lg:min-h-[520px]">
      <div className="bg-white rounded-2xl border border-[#DCE2EA] p-2 overflow-y-auto">
        {[
          ['ALL', 'All'],
          ['GLOBAL', 'Global'],
          ...hospitals.map((item) => [item.id, item.name]),
        ].map(([id, label]) => {
          const selected = selectedHospitalScope === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSelectedHospitalScope(id);
                onHospitalChange?.(id);
              }}
              className={`w-full flex items-center justify-between gap-2 text-left px-3 py-2 rounded-xl cursor-pointer ${selected ? 'bg-[#1D3463] text-white' : 'text-[#16233B] hover:bg-[#F5F7FA]'}`}
            >
              <span className="text-[13px] font-medium truncate">{label}</span>
              <span className={`text-[12px] tabular-nums ${selected ? 'text-white/80' : 'text-[#637188]'}`}>{scopeCounts[id] || 0}</span>
            </button>
          );
        })}
      </div>
      <div className="min-w-0 flex flex-col min-h-0">
      <div className="mb-3">
        <h2 className="text-[15px] font-semibold">{scopeTitle}</h2>
        <p className="text-[12px] text-[#637188] mt-0.5">{scopeNote}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="inline-flex flex-wrap gap-1 rounded-full bg-[#EBEFF4] p-1">
          <button
            type="button"
            onClick={() => setSelectedModality('ALL')}
            className={`h-8 px-3 text-[13px] font-medium rounded-full cursor-pointer ${selectedModality === 'ALL' ? 'bg-[#1D3463] text-white' : 'text-[#637188]'}`}
          >
            All
          </button>
          {MODALITIES.map((mod) => (
            <button
              key={mod}
              type="button"
              onClick={() => setSelectedModality(mod)}
              className={`h-8 px-3 text-[13px] font-medium rounded-full cursor-pointer ${selectedModality === mod ? 'bg-[#1D3463] text-white' : 'text-[#637188]'}`}
            >
              {mod}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="w-4 h-4 text-[#637188] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            placeholder="Search prompts"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 w-44 pl-9 pr-3 text-[13px] bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] outline-none focus:border-[#266AFD]"
          />
        </div>
        <button
          type="button"
          onClick={handleOpenCreateModal}
          className="h-9 px-4 ml-auto inline-flex items-center gap-1.5 text-[13px] font-medium text-white bg-[#1D3463] rounded-full cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New prompt
        </button>
      </div>

      {isLoading ? (
        <p className="py-8 text-[13px] text-[#637188]">Loading prompts…</p>
      ) : filteredTemplates.length === 0 ? (
        <p className="py-8 text-[13px] text-[#637188]">
          {selectedHospitalScope !== 'ALL' && selectedHospitalScope !== 'GLOBAL' && !searchQuery && selectedModality === 'ALL'
            ? 'No prompt for this hospital. It uses the global prompts.'
            : 'No prompts match this filter.'}
        </p>
      ) : (
        <div className="lg:flex-1 lg:overflow-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#F5F7FA] text-left">
                {['Prompt', 'Modality', 'Scope', 'Checks', ''].map((heading) => (
                  <th key={heading || 'actions'} className="py-2 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredTemplates.map((tmpl) => {
                const targetHospital = tmpl.hospital_id ? hospitals.find((h) => h.id === tmpl.hospital_id) : null;
                return (
                  <tr key={tmpl.id} className="border-b border-[#DCE2EA]">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-[#16233B]">{tmpl.name}</div>
                      {!tmpl.is_active && <div className="text-[12px] text-[#AD1F1F]">Inactive</div>}
                    </td>
                    <td className="py-2.5 px-3">{tmpl.modality}</td>
                    <td className="py-2.5 px-3 text-[#637188]">
                      {tmpl.hospital_id ? (targetHospital ? targetHospital.name : 'One hospital') : 'All hospitals'}
                      {tmpl.is_default && !tmpl.hospital_id ? ' · Default' : ''}
                    </td>
                    <td className="py-2.5 px-3 text-[#637188]">
                      {tmpl.require_age_for_rx ? 'Age required' : 'Age optional'}
                      {' · '}
                      {tmpl.enforce_domain_guardrail ? 'Clinical only' : 'Open'}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-end gap-3">
                        <button type="button" onClick={() => handleOpenPreview(tmpl)} className="text-[13px] font-medium text-[#266AFD] cursor-pointer">Try</button>
                        <button type="button" onClick={() => handleOpenEditModal(tmpl)} className="text-[13px] font-medium text-[#16233B] cursor-pointer">Edit</button>
                        {!tmpl.is_default && !tmpl.hospital_id && (
                          <button type="button" onClick={() => handleSetDefault(tmpl)} className="text-[13px] font-medium text-[#147145] cursor-pointer">Make default</button>
                        )}
                        {(!tmpl.is_default || tmpl.hospital_id) && (
                          <button type="button" onClick={() => handleDeleteTemplate(tmpl)} className="text-[13px] font-medium text-[#AD1F1F] cursor-pointer">Delete</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}


      {/* ── Create / Edit Template Modal ── */}
      {isEditModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsEditModalOpen(false);
          }}
        >
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-[0_18px_50px_-20px_rgba(30,50,90,0.35)]">
            <div className="px-5 pt-4 pb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#16233B]">
                {editingTemplate ? editingTemplate.name : 'New prompt'}
              </h3>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="p-1 rounded-lg text-[#637188] hover:bg-[#EAEFF5] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTemplate} className="flex flex-col flex-1 min-h-0">
              <div className="px-5 pb-4 space-y-5 overflow-y-auto flex-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                  <label className="block sm:col-span-2">
                    <span className="text-[12px] text-[#637188]">Name</span>
                    <input
                      type="text"
                      required
                      placeholder="Chest radiograph"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="mt-1 w-full bg-transparent border-0 border-b border-[#D0D8E1] px-0 py-1.5 text-[13px] text-[#16233B] focus:outline-none focus:border-[#16233B]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[12px] text-[#637188]">Modality</span>
                    <select
                      value={formData.modality}
                      onChange={(e) => setFormData({ ...formData, modality: e.target.value })}
                      className="mt-1 w-full bg-transparent border-0 border-b border-[#D0D8E1] px-0 py-1.5 text-[13px] text-[#16233B] focus:outline-none focus:border-[#16233B]"
                    >
                      {MODALITIES.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[12px] text-[#637188]">Used by</span>
                    <select
                      value={formData.hospital_id}
                      onChange={(e) => setFormData({ ...formData, hospital_id: e.target.value })}
                      className="mt-1 w-full bg-transparent border-0 border-b border-[#D0D8E1] px-0 py-1.5 text-[13px] text-[#16233B] focus:outline-none focus:border-[#16233B]"
                    >
                      <option value="">All hospitals</option>
                      {hospitals.map((h) => (
                        <option key={h.id} value={h.id}>{h.name}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[12px] text-[#637188]">Instruction</span>
                    <span className="text-[11px] text-[#637188]">At least 20 characters</span>
                  </div>
                  <p className="mt-1 text-[12px] text-[#637188]">Insert</p>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                    {TEMPLATE_VARIABLES.map((v) => (
                      <button
                        key={v.token}
                        type="button"
                        onClick={() => insertVariableToken('system_instruction', v.token)}
                        className="text-[12px] text-[#266AFD] cursor-pointer"
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={8}
                    required
                    value={formData.system_instruction}
                    onChange={(e) => setFormData({ ...formData, system_instruction: e.target.value })}
                    placeholder="Who the model is, and what it must do."
                    className="mt-2 w-full bg-transparent border-0 border-b border-[#D0D8E1] px-0 py-1.5 text-[13px] leading-6 text-[#16233B] focus:outline-none focus:border-[#16233B] resize-y"
                  />
                </div>

                <label className="block">
                  <span className="text-[12px] text-[#637188]">Rubric</span>
                  <textarea
                    rows={4}
                    value={formData.clinical_rubric}
                    onChange={(e) => setFormData({ ...formData, clinical_rubric: e.target.value })}
                    placeholder="How a good answer is structured."
                    className="mt-1 w-full bg-transparent border-0 border-b border-[#D0D8E1] px-0 py-1.5 text-[13px] leading-6 text-[#16233B] focus:outline-none focus:border-[#16233B] resize-y"
                  />
                </label>

                <label className="block">
                  <span className="text-[12px] text-[#637188]">Phrases to block, separated by commas</span>
                  <input
                    type="text"
                    placeholder="discharge patient immediately"
                    value={formData.forbidden_terms}
                    onChange={(e) => setFormData({ ...formData, forbidden_terms: e.target.value })}
                    className="mt-1 w-full bg-transparent border-0 border-b border-[#D0D8E1] px-0 py-1.5 text-[13px] text-[#16233B] focus:outline-none focus:border-[#16233B]"
                  />
                </label>

                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  <label className="flex items-center gap-2 text-[13px] text-[#16233B] cursor-pointer">
                    <input type="checkbox" checked={formData.require_age_for_rx} onChange={(e) => setFormData({ ...formData, require_age_for_rx: e.target.checked })} className="accent-[#1D3463]" />
                    Require age before a dose
                  </label>
                  <label className="flex items-center gap-2 text-[13px] text-[#16233B] cursor-pointer">
                    <input type="checkbox" checked={formData.enforce_domain_guardrail} onChange={(e) => setFormData({ ...formData, enforce_domain_guardrail: e.target.checked })} className="accent-[#1D3463]" />
                    Stay on clinical questions
                  </label>
                  <label className="flex items-center gap-2 text-[13px] text-[#16233B] cursor-pointer">
                    <input type="checkbox" checked={formData.is_active} onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })} className="accent-[#1D3463]" />
                    Active
                  </label>
                </div>
              </div>

              <div className="px-5 py-3 flex items-center justify-end gap-4">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="text-[13px] font-medium text-[#637188] hover:text-[#16233B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 text-[13px] font-medium rounded-full bg-[#1D3463] text-white hover:bg-[#15274D] cursor-pointer"
                >
                  {editingTemplate ? 'Save' : 'Create prompt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Interactive Test & Preview Drawer ── */}
      {isPreviewDrawerOpen && previewTemplate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-end bg-slate-950/40"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsPreviewDrawerOpen(false);
          }}
        >
          <div role="dialog" aria-modal="true" aria-label={previewTemplate.name} className="bg-white w-full max-w-xl h-full flex flex-col overflow-hidden">
            <div className="px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#16233B]">{previewTemplate.name}</h3>
              <button
                type="button"
                onClick={() => setIsPreviewDrawerOpen(false)}
                className="p-1 rounded-lg text-[#637188] hover:bg-[#EAEFF5] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="p-4 space-y-4 overflow-y-auto flex-1">
              {/* Test Context Inputs */}
              <div className="space-y-2.5">

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-[#637188] block">Patient Name:</label>
                    <input
                      type="text"
                      value={previewContext.patient_name}
                      onChange={(e) => setPreviewContext({ ...previewContext, patient_name: e.target.value })}
                      className="w-full text-xs bg-white border border-[#DCE2EA] rounded px-2 py-1"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-[#637188] block">Age</label>
                    <input
                      type="text"
                      placeholder="e.g. 42 or leave empty"
                      value={previewContext.age}
                      onChange={(e) => setPreviewContext({ ...previewContext, age: e.target.value })}
                      className="w-full text-xs bg-white border border-[#DCE2EA] rounded px-2 py-1"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-[#637188] block">Documented Allergies:</label>
                  <input
                    type="text"
                    value={previewContext.allergies}
                    onChange={(e) => setPreviewContext({ ...previewContext, allergies: e.target.value })}
                    className="w-full text-xs bg-white border border-[#DCE2EA] rounded px-2 py-1"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[#637188] block">Current Medication Regimen:</label>
                  <input
                    type="text"
                    value={previewContext.prescriptions}
                    onChange={(e) => setPreviewContext({ ...previewContext, prescriptions: e.target.value })}
                    className="w-full text-xs bg-white border border-[#DCE2EA] rounded px-2 py-1"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => runPreviewDryRun(previewTemplate)}
                  disabled={isPreviewLoading}
                  className="w-full mt-2 py-1.5 text-xs font-semibold rounded-lg bg-[#154CC1] text-white hover:bg-[#0E3A99] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isPreviewLoading ? 'animate-spin' : ''}`} />
                  <span>Execute Dry-Run Render</span>
                </button>
              </div>

              {/* Render Output */}
              {previewResult && (
                <div className="space-y-3">
                  {/* Guardrail Warnings Banner */}
                  {previewResult.guardrail_warnings && previewResult.guardrail_warnings.length > 0 && (
                    <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-xs text-amber-900 space-y-1">
                      <div className="font-bold flex items-center gap-1 text-amber-800">
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                        <span>Safety Guardrail Triggers Activated:</span>
                      </div>
                      <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                        {previewResult.guardrail_warnings.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Rendered System Instruction */}
                  <div>
                    <span className="text-xs font-bold text-[#1D3463] block mb-1">
                      Rendered System Instruction Output:
                    </span>
                    <div className="p-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-xs font-mono whitespace-pre-wrap max-h-72 overflow-y-auto text-[#0F172A]">
                      {previewResult.rendered_system_instruction}
                    </div>
                  </div>

                  {/* Rendered User Prompt */}
                  {previewResult.rendered_user_prompt && (
                    <div>
                      <span className="text-xs font-bold text-[#1D3463] block mb-1">
                        Rendered User Prompt Context:
                      </span>
                      <div className="p-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-xs font-mono whitespace-pre-wrap max-h-48 overflow-y-auto text-[#0F172A]">
                        {previewResult.rendered_user_prompt}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
