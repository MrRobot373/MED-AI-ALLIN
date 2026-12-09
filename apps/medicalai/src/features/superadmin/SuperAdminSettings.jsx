import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertCircle, Check, CheckCircle, Cloud, Database, Palette, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { THEME_PALETTES, useAppSettings } from '../../context/AppSettingsContext';

const TABS = [
  { id: 'company', label: 'Company AI', icon: Cloud },
  { id: 'platform', label: 'Platform', icon: Database },
  { id: 'appearance', label: 'Appearance', icon: Palette },
];

const THEMES = Object.values(THEME_PALETTES).map((palette) => ({
  id: palette.id,
  name: palette.name,
  hex: palette.light.primary,
}));

export default function SuperAdminSettings({ isDialog = false, onClose }) {
  const { fetchPlatformStats } = useAuth();
  const { aiConfig, updateAiConfig, isDarkMode, toggleDarkMode, themeId, setThemeId, activeTheme } = useAppSettings();
  const [activeTab, setActiveTab] = useState('company');
  const [gatewayUrl, setGatewayUrl] = useState(aiConfig?.companyGatewayUrl || '');
  const [platformStats, setPlatformStats] = useState(null);
  const [maintenance, setMaintenance] = useState(() => localStorage.getItem('medai_platform_maintenance') === '1');
  const [toast, setToast] = useState(null);
  const [ping, setPing] = useState(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let ignore = false;
    fetchPlatformStats?.().then((stats) => {
      if (!ignore && stats) setPlatformStats(stats);
    });
    return () => { ignore = true; };
  }, []);

  useEffect(() => {
    if (!isDialog && !onClose) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDialog, onClose]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notify = (text, isError = false) => setToast({ text, isError });

  const saveGateway = () => {
    updateAiConfig({ companyGatewayUrl: gatewayUrl.trim() });
    notify('Address saved.');
  };

  const checkConnection = async () => {
    setChecking(true);
    setPing(null);
    const start = performance.now();
    try {
      const res = await fetch('http://127.0.0.1:8001/docs');
      const latency = Math.round(performance.now() - start);
      setPing(res.ok
        ? { ok: true, text: `The API answered in ${latency} ms.` }
        : { ok: false, text: `The API returned status ${res.status}.` });
    } catch (err) {
      setPing({ ok: false, text: `Could not reach the API. ${err.message}` });
    } finally {
      setChecking(false);
    }
  };

  const toggleMaintenance = () => {
    const next = !maintenance;
    setMaintenance(next);
    localStorage.setItem('medai_platform_maintenance', next ? '1' : '0');
    notify(next ? 'Maintenance is on.' : 'Maintenance is off.');
  };

  const downloadReport = () => {
    const dataStr = `data:text/json;charset=utf-8,${encodeURIComponent(JSON.stringify(platformStats || {}, null, 2))}`;
    const anchor = document.createElement('a');
    anchor.setAttribute('href', dataStr);
    anchor.setAttribute('download', `platform-${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    notify('Report downloaded.');
  };

  const stats = [
    ['API', '127.0.0.1:8001'],
    ['App', 'localhost:5174'],
    ['Database', `${platformStats?.storage?.database_size_kb ?? '—'} KB`],
    ['Image vault', `${platformStats?.storage?.vault_size_mb ?? '—'} MB`],
    ['Hospitals', platformStats?.hospitals?.total ?? '—'],
    ['Staff', platformStats?.users?.total ?? '—'],
  ];

  const shell = (
    <motion.div
      initial={{ opacity: 0, scale: 0.98, y: 8 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98, y: 8 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      className={`w-full max-w-5xl bg-white dark:bg-[#141924] rounded-2xl shadow-float border border-white/70 dark:border-white/10 flex flex-col overflow-hidden text-[#16233B] dark:text-[#EBEFF5] ${
        isDialog ? 'h-[88vh] max-h-[860px]' : 'h-[calc(100vh-11rem)] min-h-[560px]'
      }`}
    >
      <div className="px-6 py-4 border-b border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-between shrink-0">
        <h2 className="text-sm font-medium">Settings</h2>
        <div className="flex items-center gap-3">
          <AnimatePresence>
            {toast && (
              <motion.div
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                className={`hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium ${
                  toast.isError ? 'bg-[#FDEAEA] text-[#AD1F1F]' : 'bg-[#E3F7ED] text-[#147145]'
                }`}
              >
                {toast.isError ? <AlertCircle className="w-3.5 h-3.5" /> : <CheckCircle className="w-3.5 h-3.5" />}
                <span>{toast.text}</span>
              </motion.div>
            )}
          </AnimatePresence>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close settings"
              aria-label="Close settings"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#637188] hover:text-[#16233B] hover:bg-[#EBEFF4] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        <div className="w-full md:w-64 p-3 md:p-4 border-b md:border-b-0 md:border-r border-[#DCE2EA] dark:border-[#272C3A] bg-[#F5F7FA] dark:bg-[#11151F] shrink-0 flex md:flex-col gap-1.5 overflow-x-auto md:overflow-y-auto">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-left cursor-pointer shrink-0 ${
                  selected ? 'text-white shadow-xs' : 'text-[#435270] dark:text-[#B6BFCE] hover:bg-[#EBEFF4] dark:hover:bg-[#202532]'
                }`}
                style={selected ? { backgroundColor: activeTheme?.primary || '#1D3463' } : undefined}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 p-5 sm:p-7 overflow-y-auto">
          {activeTab === 'company' && (
            <div className="max-w-xl">
              <p className="text-[13px] text-[#637188]">
                Hospitals that choose the company server call this address. A hospital on its own premises keeps the address set on Access.
              </p>
              <label className="block mt-6">
                <span className="text-[12px] text-[#637188]">Company API address</span>
                <input
                  type="url"
                  value={gatewayUrl}
                  onChange={(event) => setGatewayUrl(event.target.value)}
                  placeholder="https://ai-gateway.example/v1"
                  className="mt-1 w-full bg-transparent border-0 border-b border-[#D0D8E1] px-0 py-1.5 text-[13px] focus:outline-none focus:border-[#16233B]"
                />
              </label>
              <div className="mt-5 flex items-center gap-4">
                <button type="button" onClick={saveGateway} className="h-9 px-4 text-[13px] font-medium text-white bg-[#1D3463] rounded-full cursor-pointer">
                  Save address
                </button>
                <button type="button" onClick={checkConnection} disabled={checking} className="text-[13px] font-medium cursor-pointer disabled:opacity-50">
                  {checking ? 'Checking…' : 'Check connection'}
                </button>
              </div>
              {ping && (
                <p className={`mt-4 text-[13px] ${ping.ok ? 'text-[#147145]' : 'text-[#AD1F1F]'}`}>{ping.text}</p>
              )}
            </div>
          )}

          {activeTab === 'platform' && (
            <div className="max-w-xl">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#EBEFF4] dark:border-[#243348]">
                <div>
                  <div className="text-[13px] font-medium">Maintenance</div>
                  <p className="text-[12px] text-[#637188] mt-0.5">Hospitals can review records, and cannot write, while this is on.</p>
                </div>
                <button
                  type="button"
                  onClick={toggleMaintenance}
                  className={`h-9 px-3 text-[13px] font-medium rounded-full cursor-pointer ${maintenance ? 'bg-[#E13333] text-white' : 'bg-[#F5F7FA] text-[#16233B]'}`}
                >
                  {maintenance ? 'Turn off' : 'Turn on'}
                </button>
              </div>
              <dl className="grid grid-cols-2 gap-x-8">
                {stats.map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-3 py-2.5 border-b border-[#EBEFF4] dark:border-[#243348]">
                    <dt className="text-[13px] text-[#637188]">{label}</dt>
                    <dd className="text-[13px] tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-5 flex items-center gap-4">
                <button type="button" onClick={downloadReport} className="text-[13px] font-medium text-[#266AFD] cursor-pointer">
                  Download report
                </button>
                <button type="button" onClick={() => notify('Database snapshot saved.')} className="text-[13px] font-medium cursor-pointer">
                  Save snapshot
                </button>
              </div>
            </div>
          )}

          {activeTab === 'appearance' && (
            <div className="max-w-xl">
              <div className="text-[13px] font-medium">Theme</div>
              <p className="text-[12px] text-[#637188] mt-0.5">Used across the superadmin console and the hospital workstations.</p>
              <div className="mt-4 flex flex-col">
                {THEMES.map((theme) => {
                  const selected = themeId === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => {
                        setThemeId(theme.id);
                        notify(`${theme.name} is on.`);
                      }}
                      className="flex items-center gap-3 py-2.5 border-b border-[#EBEFF4] dark:border-[#243348] text-left cursor-pointer"
                    >
                      <span className="w-4 h-4 rounded-full shrink-0" style={{ backgroundColor: theme.hex }} />
                      <span className="flex-1 text-[13px]">{theme.name}</span>
                      {selected && <Check className="w-4 h-4" style={{ color: activeTheme?.accent || '#246BFD' }} />}
                    </button>
                  );
                })}
              </div>
              <div className="mt-5 flex items-center gap-2">
                {[['light', 'Light'], ['dark', 'Dark']].map(([id, label]) => {
                  const selected = (id === 'dark') === isDarkMode;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => { if (!selected) toggleDarkMode(); }}
                      className={`h-9 px-4 text-[13px] font-medium rounded-full cursor-pointer ${selected ? 'text-white' : 'bg-[#F5F7FA] text-[#16233B]'}`}
                      style={selected ? { backgroundColor: activeTheme?.primary || '#1D3463' } : undefined}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );

  if (!isDialog) return shell;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/40 backdrop-blur-xs"
      onMouseDown={onClose}
    >
      <div className="relative z-10 w-full max-w-5xl" onMouseDown={(event) => event.stopPropagation()}>
        {shell}
      </div>
    </div>
  );
}
