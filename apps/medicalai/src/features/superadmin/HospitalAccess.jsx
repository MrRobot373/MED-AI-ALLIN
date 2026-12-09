import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  ClipboardList,
  Cloud,
  Lock,
  MessageSquare,
  ScanLine,
  Server,
  Shield,
  ShieldCheck,
  Stethoscope,
  Sparkles,
  FileText,
  Users,
  Database,
  Building2,
} from 'lucide-react';
import { FEATURE_CATALOG, FEATURE_CATEGORIES, mergeFeatureMatrix } from '../../utils/featureMatrixCatalog';

const MODULE_ICONS = {
  admissions: ClipboardList,
  workstation: Stethoscope,
  radiology: ScanLine,
  scan_chat: MessageSquare,
  rag_chat: BookOpen,
  audit_governance: ShieldCheck,
};

const ROLE_MARKS = [
  ['admin', Shield, 'Admin'],
  ['doctor', Stethoscope, 'Doctor'],
  ['receptionist', ClipboardList, 'Desk'],
];

const CATEGORY_META = {
  ai_clinical: {
    icon: Sparkles,
  },
  radiology_imaging: {
    icon: ScanLine,
  },
  encounters_prescriptions: {
    icon: FileText,
  },
  admissions_queues: {
    icon: Users,
  },
  patient_records: {
    icon: Database,
  },
  hospital_admin: {
    icon: Building2,
  },
};

const COLUMN_CATEGORIES = [
  ['ai_clinical', 'radiology_imaging', 'encounters_prescriptions'],
  ['admissions_queues', 'patient_records', 'hospital_admin'],
];

function Switch({ on, label, onClick, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`w-9 h-5 rounded-full relative shrink-0 ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${on ? 'bg-[#1D3463]' : 'bg-[#D0D8E1]'}`}
    >
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white ${on ? 'left-4' : 'left-0.5'}`} />
    </button>
  );
}

export default function HospitalAccess({ hospitals, modules, tiers, onSave, hospitalId, onHospitalChange }) {
  const [selectedId, setSelectedId] = useState(hospitalId || hospitals[0]?.id || '');
  const [tier, setTier] = useState('PRO');
  const [enabled, setEnabled] = useState([]);
  const [matrix, setMatrix] = useState({});
  const [deployment, setDeployment] = useState('on_premises_server');
  const [premisesUrl, setPremisesUrl] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (hospitalId && hospitals.some((item) => item.id === hospitalId)) setSelectedId(hospitalId);
  }, [hospitalId, hospitals]);

  const hospital = hospitals.find((item) => item.id === selectedId) || hospitals[0];
  const boundary = tiers[tier] || tiers.PRO;
  const loadedStamp = useRef('');

  useEffect(() => {
    if (!hospital) return;
    const stamp = `${hospital.id}:${hospital.subscription_tier}:${(hospital.enabled_modules || []).join(',')}:${hospital.ai_deployment || ''}:${hospital.on_premises_url || ''}`;
    if (loadedStamp.current === stamp) return;
    loadedStamp.current = stamp;
    const nextTier = (hospital.subscription_tier || 'PRO').toUpperCase();
    const nextBoundary = tiers[nextTier] || tiers.PRO;
    const current = Array.isArray(hospital.enabled_modules) ? hospital.enabled_modules : nextBoundary.allowed;
    setTier(nextTier);
    setEnabled(current.filter((id) => nextBoundary.allowed.includes(id)));
    setMatrix(mergeFeatureMatrix(hospital.feature_matrix));
    setDeployment(hospital.ai_deployment === 'company_cloud_server' ? 'company_cloud_server' : 'on_premises_server');
    setPremisesUrl(hospital.on_premises_url || '');
  }, [hospital, tiers]);

  const changeTier = (nextTier) => {
    const nextBoundary = tiers[nextTier] || tiers.PRO;
    setTier(nextTier);
    setEnabled((prev) => {
      const kept = prev.filter((id) => nextBoundary.allowed.includes(id));
      return kept.length ? kept : [...nextBoundary.allowed];
    });
  };

  const toggleModule = (id) => {
    if (!boundary.allowed.includes(id)) return;
    setEnabled((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const toggleRole = (featureId, role) => {
    setMatrix((prev) => {
      const current = prev[featureId] || { admin: false, doctor: false, receptionist: false };
      return { ...prev, [featureId]: { ...current, [role]: !current[role] } };
    });
  };

  const save = async () => {
    if (!hospital) return;
    setSaving(true);
    try {
      await onSave(hospital.id, {
        subscription_tier: tier,
        enabled_modules: enabled.filter((id) => boundary.allowed.includes(id)),
        feature_matrix: matrix,
        ai_deployment: deployment,
        on_premises_url: premisesUrl.trim(),
      });
    } finally {
      setSaving(false);
    }
  };

  if (!hospital) {
    return <p className="text-[13px] text-[#637188]">Onboard a hospital before setting access.</p>;
  }

  const limit = boundary.maxDoctors === 'Unlimited'
    ? 'Unlimited doctors and studies.'
    : `Up to ${boundary.maxDoctors} doctors and ${boundary.maxDailyScans} studies a day.`;

  const onPremises = deployment === 'on_premises_server';

  return (
    <div className="flex flex-col gap-3 xl:h-[calc(100vh-11rem)] xl:min-h-[560px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <select
          aria-label="Hospital"
          value={hospital.id}
          onChange={(event) => {
            setSelectedId(event.target.value);
            onHospitalChange?.(event.target.value);
          }}
          className="h-9 max-w-[240px] px-2 text-[13px] text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg"
        >
          {hospitals.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}{item.is_active ? '' : ' (suspended)'}
            </option>
          ))}
        </select>
        <div className="inline-flex rounded-full bg-[#EBEFF4] p-0.5">
          {[
            ['STARTER', 'Starter'],
            ['PRO', 'Pro'],
            ['ENTERPRISE', 'Enterprise'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => changeTier(id)}
              className={`h-8 px-3 text-[13px] font-medium rounded-full cursor-pointer ${tier === id ? 'bg-[#1D3463] text-white' : 'text-[#637188]'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[12px] text-[#637188] min-w-0 flex-1">{limit}</p>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="h-9 px-4 text-[13px] font-medium text-white bg-[#1D3463] rounded-full cursor-pointer disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save access'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-3 items-start">
        <section className="bg-white rounded-2xl border border-[#DCE2EA] px-3 py-2">
          <h2 className="text-[13px] font-semibold py-1.5">Included</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            {modules.map((mod) => {
              const allowed = boundary.allowed.includes(mod.id);
              const on = allowed && enabled.includes(mod.id);
              const Icon = MODULE_ICONS[mod.id] || Shield;
              return (
                <div key={mod.id} className="flex items-center justify-between gap-3 py-1.5 border-t border-[#EBEFF4] dark:border-[#243348]">
                  <span className="flex items-center gap-2 min-w-0 text-[13px]" title={mod.desc}>
                    <Icon className="w-3.5 h-3.5 shrink-0 text-[#637188]" />
                    <span className="truncate">{mod.label}</span>
                  </span>
                  {allowed ? (
                    <Switch on={on} label={mod.label} onClick={() => toggleModule(mod.id)} />
                  ) : (
                    <span className="inline-flex shrink-0 text-[#637188]" title="Not in this tier">
                      <Lock className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-[#DCE2EA] p-3">
          <h2 className="text-[13px] font-semibold">Model</h2>
          <div className="mt-2 grid grid-cols-1 gap-2">
            <label className={`rounded-xl border p-3 cursor-pointer ${onPremises ? 'border-[#1D3463] bg-[#F5F7FA]' : 'border-[#DCE2EA]'}`}>
              <span className="flex items-center gap-2 text-[13px] font-medium">
                <Server className="w-4 h-4 shrink-0" />
                <input type="radio" name="ai-deployment" checked={onPremises} onChange={() => setDeployment('on_premises_server')} className="accent-[#1D3463]" />
                On the premises
              </span>
              {onPremises && (
                <input
                  type="url"
                  value={premisesUrl}
                  onChange={(event) => setPremisesUrl(event.target.value)}
                  placeholder="http://hospital-ai:11434"
                  aria-label="Hospital server address"
                  className="mt-2 w-full bg-transparent border-0 border-b border-[#D0D8E1] dark:border-[#243348] px-0 py-1 text-[13px] text-[#16233B] focus:outline-none focus:border-[#16233B]"
                />
              )}
            </label>
            <label className={`rounded-xl border p-3 cursor-pointer ${onPremises ? 'border-[#DCE2EA]' : 'border-[#1D3463] bg-[#F5F7FA]'}`}>
              <span className="flex items-center gap-2 text-[13px] font-medium">
                <Cloud className="w-4 h-4 shrink-0" />
                <input type="radio" name="ai-deployment" checked={!onPremises} onChange={() => setDeployment('company_cloud_server')} className="accent-[#1D3463]" />
                Company server
              </span>
              {!onPremises && (
                <p className="mt-1 text-[12px] text-[#637188]">Uses the address in Settings.</p>
              )}
            </label>
          </div>
        </section>
      </div>

      <section className="bg-white rounded-2xl border border-[#DCE2EA] flex flex-col min-h-0 xl:flex-1 overflow-hidden shadow-2xs">
        {/* Fixed Non-Scrolling Header Bar */}
        <div className="px-4 py-2.5 bg-white border-b border-[#EBEFF4] dark:border-[#243348] shrink-0 z-10">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-8">
            <div className="flex items-center gap-3">
              <h2 className="flex-1 text-[13px] font-semibold text-[#16233B]">Who can use it</h2>
              {ROLE_MARKS.map(([role, Icon, label]) => (
                <span key={role} className="w-9 inline-flex justify-center text-[#637188]" title={label}>
                  <Icon className="w-4 h-4" />
                  <span className="sr-only">{label}</span>
                </span>
              ))}
            </div>

            <div className="hidden xl:flex items-center gap-3">
              <h2 className="flex-1 text-[13px] font-semibold text-[#16233B]">Who can use it</h2>
              {ROLE_MARKS.map(([role, Icon, label]) => (
                <span key={role} className="w-9 inline-flex justify-center text-[#637188]" title={label}>
                  <Icon className="w-4 h-4" />
                  <span className="sr-only">{label}</span>
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Dedicated Scrollable Content Area */}
        <div className="flex-1 overflow-y-auto px-4 py-2 min-h-0">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-8">
            {COLUMN_CATEGORIES.map((catIds, colIdx) => (
              <div key={colIdx} className="flex flex-col">
                {catIds.map((catId, catIdx) => {
                  const cat = FEATURE_CATEGORIES.find((c) => c.id === catId);
                  const catFeatures = FEATURE_CATALOG.filter((f) => f.category === catId);
                  const CatIcon = CATEGORY_META[catId]?.icon || Sparkles;

                  return (
                    <div key={catId} className="flex flex-col">
                      <div className={`${catIdx > 0 ? 'pt-4' : 'pt-1.5'} pb-1 text-[11px] font-bold text-[#1D3463] dark:text-[#88ACFC] uppercase tracking-wider flex items-center gap-1.5 border-b border-[#EBEFF4] dark:border-[#243348]`}>
                        <CatIcon className="w-3.5 h-3.5 text-[#1D3463] dark:text-[#88ACFC]" />
                        <span>{cat?.name || catId}</span>
                      </div>

                      {catFeatures.map((feature) => {
                        const roles = matrix[feature.id] || feature.defaults;
                        return (
                          <div key={feature.id} className="flex items-center gap-3 py-1.5 border-t border-[#EBEFF4] dark:border-[#243348] first:border-t-0">
                            <span className="flex-1 min-w-0 truncate text-[13px] text-[#16233B]" title={feature.description}>
                              {feature.name}
                            </span>
                            {ROLE_MARKS.map(([role]) => (
                              <span key={role} className="w-9 inline-flex justify-center">
                                <Switch
                                  on={Boolean(roles[role])}
                                  label={`${feature.name} for ${role}`}
                                  onClick={() => toggleRole(feature.id, role)}
                                />
                              </span>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
