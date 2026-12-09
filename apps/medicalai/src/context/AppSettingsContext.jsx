// Centralized Application Settings & Customization Context
// Manages AI Engine Models, App-wide Color Themes, Hospital Headings, Custom Logos, and Branding

import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { useAuth } from './AuthContext';
import {
  getStoredLayout,
  setStoredLayout,
  LAYOUT_UPDATED_EVENT,
} from '../features/prescriptions/prescriptionLayoutStore.js';

const AppSettingsContext = createContext(null);

// ── Color Utilities for Dynamic Theme Shade Derivation ──
function hexToHsl(hex) {
  let hx = (hex || '#1D3463').replace('#', '');
  if (hx.length === 3) hx = hx.split('').map((c) => c + c).join('');
  if (hx.length !== 6) return { h: 220, s: 50, l: 30 };
  const r = parseInt(hx.substring(0, 2), 16) / 255;
  const g = parseInt(hx.substring(2, 4), 16) / 255;
  const b = parseInt(hx.substring(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
      default:
        break;
    }
    h = Math.round(h * 60);
  }
  return { h, s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToHex(h, s, l) {
  const sDec = Math.max(0, Math.min(100, s)) / 100;
  const lDec = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * lDec - 1)) * sDec;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lDec - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h >= 0 && h < 60) {
    r = c; g = x; b = 0;
  } else if (h >= 60 && h < 120) {
    r = x; g = c; b = 0;
  } else if (h >= 120 && h < 180) {
    r = 0; g = c; b = x;
  } else if (h >= 180 && h < 240) {
    r = 0; g = x; b = c;
  } else if (h >= 240 && h < 300) {
    r = x; g = 0; b = c;
  } else {
    r = c; g = 0; b = x;
  }
  const toHex = (val) => Math.round((val + m) * 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// ── Common Surface Foundations ──
// All themes share the exact same clean neutral hospital surfaces in light mode,
// and the exact same unified dark diagnostic surfaces in dark mode.
// Only brand elements (primary buttons, accents, borders, soft badge tints, highlights) change per theme.
export const COMMON_LIGHT_SURFACES = {
  pageBg: '#EBEFF5',
  cardBg: '#FFFFFF',
  cardBorder: '#DCE2EA',
  subpanelBg: '#F8FAFC',
  tertiaryBg: '#F1F5F9',
  hoverBg: '#F5F7FA',
  headerBg: 'rgba(255, 255, 255, 0.90)',
};

export const COMMON_DARK_SURFACES = {
  pageBg: '#0B0C0E',         // Clean, grounded clinical matte charcoal-black
  cardBg: '#13151A',         // High-clarity workstation card background
  cardBorder: '#20242C',     // Subtle, crisp hairline borders
  subpanelBg: '#0E1014',     // Recessed clinical inset
  tertiaryBg: '#181B22',     // Soft badge/button background
  hoverBg: '#1C2028',        // Interactive hover
  headerBg: 'rgba(14, 16, 20, 0.95)',
};

export function deriveThemeShades(primaryHex, accentHex) {
  const { h: hp, s: sp, l: lp } = hexToHsl(primaryHex);
  const { h: ha, s: sa, l: la } = hexToHsl(accentHex);

  // In dark mode, primary action buttons must be luminous enough to pop against dark cards (~54-58% lightness)
  const darkPrimary = lp < 45 ? hslToHex(hp, Math.max(sp, 60), 55) : primaryHex;
  const darkPrimaryHover = hslToHex(hp, Math.max(sp, 60), 48);

  const darkAccent = hslToHex(ha, Math.min(sa + 10, 95), Math.max(la, 64));
  const darkAccentHover = hslToHex(ha, Math.min(sa + 10, 95), Math.min(la + 15, 80));

  const darkCardBorder = '#20242C';
  const lightCardBorder = hslToHex(hp, Math.min(Math.round(sp * 0.3), 30), 88);

  return {
    light: {
      ...COMMON_LIGHT_SURFACES,
      primary: primaryHex,
      primaryHover: hslToHex(hp, sp, Math.max(lp - 8, 15)),
      accent: accentHex,
      accentHover: hslToHex(ha, sa, Math.max(la - 8, 20)),
      softBg: hslToHex(hp, Math.max(sp, 60), 96),
      cardBorder: lightCardBorder,
      highlightText: accentHex,
    },
    dark: {
      ...COMMON_DARK_SURFACES,
      primary: darkPrimary,
      primaryHover: darkPrimaryHover,
      accent: darkAccent,
      accentHover: darkAccentHover,
      softBg: `rgba(${parseInt(darkPrimary.slice(1, 3), 16)}, ${parseInt(darkPrimary.slice(3, 5), 16)}, ${parseInt(darkPrimary.slice(5, 7), 16)}, 0.18)`,
      cardBorder: darkCardBorder,
      highlightText: darkAccent,
    },
  };
}

// ── 6 Core Hospital Themes with Hand-Crafted Light & Dark Shades ──
export const THEME_PALETTES = {
  'clinical-navy': {
    id: 'clinical-navy',
    name: 'Clinical Navy',
    subtitle: 'Balanced Hospital Diagnostic Default',
    light: {
      ...COMMON_LIGHT_SURFACES,
      primary: '#1D3463',
      primaryHover: '#15274D',
      accent: '#246BFD',
      accentHover: '#154CC1',
      softBg: '#E7EEFE',
      cardBorder: '#DCE2EA',
      highlightText: '#154CC1',
    },
    dark: {
      ...COMMON_DARK_SURFACES,
      primary: '#246BFD',
      primaryHover: '#1D4ED8',
      accent: '#3B82F6',
      accentHover: '#60A5FA',
      softBg: 'rgba(36, 107, 253, 0.12)',
      cardBorder: '#20242C',
      highlightText: '#60A5FA',
    },
  },
  'slate-indigo': {
    id: 'slate-indigo',
    name: 'Slate Indigo',
    subtitle: 'Modern AI Health & Deep Learning Tech',
    light: {
      ...COMMON_LIGHT_SURFACES,
      primary: '#312E81',
      primaryHover: '#242168',
      accent: '#6366F1',
      accentHover: '#4F46E5',
      softBg: '#EEF2FF',
      cardBorder: '#CBD5E1',
      highlightText: '#4F46E5',
    },
    dark: {
      ...COMMON_DARK_SURFACES,
      primary: '#6366F1',
      primaryHover: '#4F46E5',
      accent: '#818CF8',
      accentHover: '#A5B4FC',
      softBg: 'rgba(99, 102, 241, 0.18)',
      cardBorder: '#2E3558',
      highlightText: '#818CF8',
    },
  },
  'emerald-care': {
    id: 'emerald-care',
    name: 'Emerald Health',
    subtitle: 'Vitality, Wellness & Surgical Precision',
    light: {
      ...COMMON_LIGHT_SURFACES,
      primary: '#064E3B',
      primaryHover: '#04382A',
      accent: '#10B981',
      accentHover: '#059669',
      softBg: '#D1FAE5',
      cardBorder: '#A7F3D0',
      highlightText: '#047857',
    },
    dark: {
      ...COMMON_DARK_SURFACES,
      primary: '#10B981',
      primaryHover: '#059669',
      accent: '#34D399',
      accentHover: '#6EE7B7',
      softBg: 'rgba(16, 185, 129, 0.18)',
      cardBorder: '#1A382E',
      highlightText: '#34D399',
    },
  },
  'nordic-teal': {
    id: 'nordic-teal',
    name: 'Nordic Teal',
    subtitle: 'Calm Scandinavian Clinical Serenity',
    light: {
      ...COMMON_LIGHT_SURFACES,
      primary: '#134E4A',
      primaryHover: '#0E3936',
      accent: '#14B8A6',
      accentHover: '#0D9488',
      softBg: '#CCFBF1',
      cardBorder: '#99F6E4',
      highlightText: '#0F766E',
    },
    dark: {
      ...COMMON_DARK_SURFACES,
      primary: '#14B8A6',
      primaryHover: '#0D9488',
      accent: '#2DD4BF',
      accentHover: '#5EEAD4',
      softBg: 'rgba(20, 184, 166, 0.18)',
      cardBorder: '#1A3B3E',
      highlightText: '#2DD4BF',
    },
  },
  'crimson-health': {
    id: 'crimson-health',
    name: 'Cardio Crimson',
    subtitle: 'Cardiology, Acute Care & Emergency Pulse',
    light: {
      ...COMMON_LIGHT_SURFACES,
      primary: '#881337',
      primaryHover: '#6A0F2B',
      accent: '#F43F5E',
      accentHover: '#E11D48',
      softBg: '#FFE4E6',
      cardBorder: '#FECDD3',
      highlightText: '#BE123C',
    },
    dark: {
      ...COMMON_DARK_SURFACES,
      primary: '#F43F5E',
      primaryHover: '#E11D48',
      accent: '#FB7185',
      accentHover: '#FDA4AF',
      softBg: 'rgba(244, 63, 94, 0.18)',
      cardBorder: '#3C202A',
      highlightText: '#FB7185',
    },
  },
  'sapphire-clinical': {
    id: 'sapphire-clinical',
    name: 'Sapphire Clinical',
    subtitle: 'Modern Outpatient & Advanced Diagnostics',
    light: {
      ...COMMON_LIGHT_SURFACES,
      primary: '#1E40AF',
      primaryHover: '#1D3589',
      accent: '#3B82F6',
      accentHover: '#2563EB',
      softBg: '#EFF6FF',
      cardBorder: '#BFDBFE',
      highlightText: '#1D4ED8',
    },
    dark: {
      ...COMMON_DARK_SURFACES,
      primary: '#3B82F6',
      primaryHover: '#2563EB',
      accent: '#60A5FA',
      accentHover: '#93C5FD',
      softBg: 'rgba(59, 130, 246, 0.18)',
      cardBorder: '#1F3456',
      highlightText: '#60A5FA',
    },
  },
  'royal-plum': {
    id: 'royal-plum',
    name: 'Royal Plum',
    subtitle: 'Oncology, Neurology & Specialty Care',
    ...deriveThemeShades('#581C87', '#9333EA'),
  },
  'amber-triage': {
    id: 'amber-triage',
    name: 'Amber Pulse',
    subtitle: 'High-Contrast Triage & Acute Intake',
    ...deriveThemeShades('#92400E', '#D97706'),
  },
  'ocean-cyan': {
    id: 'ocean-cyan',
    name: 'Ocean Cyan',
    subtitle: 'Respiratory, ICU & Pulmonary Care',
    ...deriveThemeShades('#155E75', '#06B6D4'),
  },
  'slate-graphite': {
    id: 'slate-graphite',
    name: 'Slate Graphite',
    subtitle: 'Neutral Monochrome Radiology Suite',
    ...deriveThemeShades('#334155', '#64748B'),
  },
};

export const AI_MODELS_CATALOG = [
  {
    id: 'on_premises_server',
    name: 'On-Premises Hospital Server LLM',
    provider: 'Hospital Dedicated Hardware',
    badge: '100% On-Premise & Air-Gapped',
    description: 'Deploys deep clinical inference directly onto hospital datacenter server hardware with zero internet egress.',
    contextWindow: '32K Context',
    speed: 'Local Latency (<10ms)',
    visionSupported: true,
    localOption: true,
  },
  {
    id: 'company_cloud_server',
    name: 'Company Server-Hosted LLM',
    provider: 'MedVision Enterprise Cluster',
    badge: 'Company Cloud Gateway',
    description: 'High-throughput enterprise AI cluster hosted on dedicated company servers and delivered via private encrypted link.',
    contextWindow: '128K Context',
    speed: 'High-Throughput (GPU Cluster)',
    visionSupported: true,
    localOption: false,
  },
];

export function AppSettingsProvider({ children }) {
  // ── UI Density & Font Scaling State (Persisted across refreshes) ──
  const [uiDensity, setUiDensity] = useState(() => {
    return localStorage.getItem('medai_ui_density') || 'comfortable';
  });

  const updateUiDensity = (density) => {
    setUiDensity(density);
    localStorage.setItem('medai_ui_density', density);
    const root = document.documentElement;
    if (density === 'compact') {
      root.style.fontSize = '14px';
    } else if (density === 'large') {
      root.style.fontSize = '16.5px';
    } else {
      root.style.fontSize = '15px';
    }
    root.setAttribute('data-density', density);
  };

  useEffect(() => {
    const root = document.documentElement;
    if (uiDensity === 'compact') {
      root.style.fontSize = '14px';
    } else if (uiDensity === 'large') {
      root.style.fontSize = '16.5px';
    } else {
      root.style.fontSize = '15px';
    }
    root.setAttribute('data-density', uiDensity);
  }, [uiDensity]);

  // ── 1. Color Theme & Mode State ──
  const [themeId, setThemeId] = useState(() => {
    const saved = localStorage.getItem('medai_theme_id');
    if (!saved || saved === 'midnight-dark') return 'clinical-navy';
    if (saved === 'deep-sapphire') return 'sapphire-clinical';
    if (saved === 'cardio-crimson') return 'crimson-health';
    return THEME_PALETTES[saved] ? saved : 'clinical-navy';
  });

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedDark = localStorage.getItem('medai_dark_mode');
    if (savedDark !== null) return savedDark === 'true';
    const savedTheme = localStorage.getItem('medai_theme_id');
    return savedTheme === 'midnight-dark';
  });

  const toggleDarkMode = () => {
    const applyToggle = () => {
      setIsDarkMode((prev) => {
        const next = !prev;
        localStorage.setItem('medai_dark_mode', String(next));
        return next;
      });
    };

    if (
      typeof document !== 'undefined' &&
      typeof document.startViewTransition === 'function' &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      document.startViewTransition(() => {
        flushSync(applyToggle);
      });
    } else {
      applyToggle();
    }
  };

  const [customTheme, setCustomTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_custom_theme');
      return saved
        ? JSON.parse(saved)
        : {
            id: 'custom',
            name: 'Custom Studio Palette',
            subtitle: 'Personalized Clinical Theme',
            primary: '#1D3463',
            accent: '#246BFD',
          };
    } catch {
      return {
        id: 'custom',
        name: 'Custom Studio Palette',
        subtitle: 'Personalized Clinical Theme',
        primary: '#1D3463',
        accent: '#246BFD',
      };
    }
  });

  const updateCustomTheme = (updates) => {
    setCustomTheme((prev) => {
      const next = { ...prev, ...updates };
      localStorage.setItem('medai_custom_theme', JSON.stringify(next));
      return next;
    });
  };

  const [customColors, setCustomColors] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_custom_colors');
      return saved ? JSON.parse(saved) : { primary: '#1D3463', accent: '#246BFD' };
    } catch {
      return { primary: '#1D3463', accent: '#246BFD' };
    }
  });

  // Resolve custom theme shades for both light and dark modes
  const resolvedCustomPalette = useMemo(() => {
    const p = customTheme?.primary || customColors?.primary || '#1D3463';
    const a = customTheme?.accent || customColors?.accent || '#246BFD';
    const derived = deriveThemeShades(p, a);
    return {
      id: 'custom',
      name: customTheme?.name || 'Custom Studio Palette',
      subtitle: customTheme?.subtitle || 'Personalized Clinical Theme',
      light: {
        ...derived.light,
        ...(customTheme?.pageBg && customTheme.pageBg !== '#EBEFF5' ? { pageBg: customTheme.pageBg } : {}),
      },
      dark: {
        ...derived.dark,
        ...COMMON_DARK_SURFACES,
      },
    };
  }, [customTheme, customColors]);

  // Construct mode-evaluated palettes where every theme exposes matching shades for current mode
  const allPalettes = useMemo(() => {
    const raw = {
      ...THEME_PALETTES,
      custom: resolvedCustomPalette,
    };
    const resolved = {};
    for (const [key, palette] of Object.entries(raw)) {
      const shades = isDarkMode ? palette.dark : palette.light;
      resolved[key] = {
        id: palette.id,
        name: palette.name,
        subtitle: palette.subtitle,
        light: palette.light,
        dark: palette.dark,
        ...shades,
        isDark: isDarkMode,
      };
    }
    return resolved;
  }, [isDarkMode, resolvedCustomPalette]);

  const activeTheme = allPalettes[themeId] || allPalettes['clinical-navy'];

  // Apply theme to CSS custom properties & document body & inject app-wide overrides
  useEffect(() => {
    const root = document.documentElement;
    const theme = activeTheme;

    // Synchronize design system tokens
    root.style.setProperty('--color-brand-primary', theme.primary);
    root.style.setProperty('--color-brand-primary-hover', theme.primaryHover);
    root.style.setProperty('--color-brand-accent', theme.accent);
    root.style.setProperty('--color-brand-accent-hover', theme.accentHover);
    root.style.setProperty('--color-brand-soft-bg', theme.softBg);
    root.style.setProperty('--color-brand-page-bg', theme.pageBg);
    root.style.setProperty('--color-brand-card-border', theme.cardBorder);

    root.style.setProperty('--color-gms-canvas', theme.pageBg);
    root.style.setProperty('--color-gms-primary', theme.accent);
    root.style.setProperty('--color-gms-primary-soft', theme.softBg);
    root.style.setProperty('--color-gms-primary-soft-fg', theme.accentHover);
    root.style.setProperty('--color-gms-strong', theme.primary);
    root.style.setProperty('--color-gms-strong-hover', theme.primaryHover);
    root.style.setProperty('--color-gms-border', theme.cardBorder);

    // CSS variables for theme and mode shades
    root.style.setProperty('--theme-primary', theme.primary);
    root.style.setProperty('--theme-primary-hover', theme.primaryHover);
    root.style.setProperty('--theme-accent', theme.accent);
    root.style.setProperty('--theme-accent-hover', theme.accentHover);
    root.style.setProperty('--theme-soft-bg', theme.softBg);
    root.style.setProperty('--theme-page-bg', theme.pageBg);
    root.style.setProperty('--theme-card-bg', theme.cardBg);
    root.style.setProperty('--theme-card-border', theme.cardBorder);
    root.style.setProperty('--theme-subpanel-bg', theme.subpanelBg);
    root.style.setProperty('--theme-tertiary-bg', theme.tertiaryBg);
    root.style.setProperty('--theme-hover-bg', theme.hoverBg);
    root.style.setProperty('--theme-header-bg', theme.headerBg);
    root.style.setProperty('--theme-highlight-text', theme.highlightText);

    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      document.body.classList.add('dark-theme');
      document.body.style.backgroundColor = theme.pageBg;
      document.body.style.color = '#F1F5F9';
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.remove('dark-theme');
      document.body.style.backgroundColor = theme.pageBg;
      document.body.style.color = '#16233B';
    }

    // Dynamic style injection to apply theme across every screen and every module
    let styleTag = document.getElementById('medai-dynamic-theme-style');
    if (!styleTag) {
      styleTag = document.createElement('style');
      styleTag.id = 'medai-dynamic-theme-style';
      document.head.appendChild(styleTag);
    }
    styleTag.textContent = `
      :root {
        --theme-primary: ${theme.primary};
        --theme-primary-hover: ${theme.primaryHover};
        --theme-accent: ${theme.accent};
        --theme-accent-hover: ${theme.accentHover};
        --theme-soft-bg: ${theme.softBg};
        --theme-page-bg: ${theme.pageBg};
        --theme-card-bg: ${theme.cardBg};
        --theme-card-border: ${theme.cardBorder};
        --theme-subpanel-bg: ${theme.subpanelBg};
        --theme-tertiary-bg: ${theme.tertiaryBg};
        --theme-hover-bg: ${theme.hoverBg};
        --theme-header-bg: ${theme.headerBg};
        --theme-highlight-text: ${theme.highlightText};
      }
      .bg-\\[\\#1D3463\\] {
        background-color: ${theme.primary} !important;
      }
      .hover\\:bg-\\[\\#15274D\\]:hover, .hover\\:bg-\\[\\#16274A\\]:hover {
        background-color: ${theme.primaryHover} !important;
      }
      .text-\\[\\#1D3463\\] {
        color: ${theme.highlightText} !important;
      }
      .border-\\[\\#1D3463\\] {
        border-color: ${theme.primary} !important;
      }
      .bg-\\[\\#246BFD\\] {
        background-color: ${theme.accent} !important;
      }
      .hover\\:bg-\\[\\#154CC1\\]:hover, .hover\\:bg-\\[\\#1a5bdf\\]:hover {
        background-color: ${theme.accentHover} !important;
      }
      .text-\\[\\#246BFD\\] {
        color: ${theme.accent} !important;
      }
      .border-\\[\\#246BFD\\] {
        border-color: ${theme.accent} !important;
      }
      .bg-\\[\\#E7EEFE\\],
      .bg-\\[\\#E7EEFE\\]\\/90,
      .bg-\\[\\#E7EEFE\\]\\/80,
      .bg-\\[\\#E7EEFE\\]\\/70,
      .bg-\\[\\#E7EEFE\\]\\/60,
      .bg-\\[\\#E7EEFE\\]\\/50,
      .bg-\\[\\#E7EEFE\\]\\/40,
      .bg-\\[\\#E7EEFE\\]\\/30,
      .bg-\\[\\#E7EEFE\\]\\/20,
      .bg-\\[\\#E7EEFE\\]\\/10 {
        background-color: ${theme.softBg} !important;
      }
      .text-\\[\\#154CC1\\] {
        color: ${theme.accentHover} !important;
      }
      .dark .border-white,
      .dark-theme .border-white,
      .dark .border-\\[white\\],
      .dark-theme .border-\\[white\\],
      .dark .border-\\[\\#ffffff\\],
      .dark-theme .border-\\[\\#ffffff\\],
      .dark .border-\\[\\#FFFFFF\\],
      .dark-theme .border-\\[\\#FFFFFF\\],
      .dark .border-\\[\\#fff\\],
      .dark-theme .border-\\[\\#fff\\],
      .dark .border-white\\/90,
      .dark-theme .border-white\\/90,
      .dark .border-white\\/80,
      .dark-theme .border-white\\/80,
      .dark .border-white\\/70,
      .dark-theme .border-white\\/70,
      .dark .border-white\\/60,
      .dark-theme .border-white\\/60,
      .dark .border-white\\/50,
      .dark-theme .border-white\\/50,
      .dark .border-white\\/40,
      .dark-theme .border-white\\/40,
      .dark .border-white\\/30,
      .dark-theme .border-white\\/30,
      .dark .border-white\\/25,
      .dark-theme .border-white\\/25,
      .dark .border-white\\/20,
      .dark-theme .border-white\\/20,
      .dark .border-white\\/15,
      .dark-theme .border-white\\/15,
      .dark .border-white\\/10,
      .dark-theme .border-white\\/10 {
        border-color: ${theme.cardBorder} !important;
      }
      .dark .rounded-full.border-white,
      .dark-theme .rounded-full.border-white,
      .dark span.border-white.rounded-full,
      .dark-theme span.border-white.rounded-full,
      .dark span.border-2.border-white,
      .dark-theme span.border-2.border-white {
        border-color: ${theme.cardBg} !important;
      }
      .dark [class*="ring-offset-"],
      .dark-theme [class*="ring-offset-"] {
        --tw-ring-offset-color: ${theme.cardBg} !important;
      }
      .dark .border-\\[\\#EBEFF4\\],
      .dark-theme .border-\\[\\#EBEFF4\\],
      .dark .border-\\[\\#EBEFF4\\]\\/40,
      .dark-theme .border-\\[\\#EBEFF4\\]\\/40,
      .dark .border-\\[\\#EBEFF4\\]\\/60,
      .dark-theme .border-\\[\\#EBEFF4\\]\\/60,
      .dark .border-\\[\\#EBEFF4\\]\\/80,
      .dark-theme .border-\\[\\#EBEFF4\\]\\/80,
      .dark .border-\\[\\#EBEFF5\\],
      .dark-theme .border-\\[\\#EBEFF5\\],
      .dark .border-\\[\\#F5F7FA\\],
      .dark-theme .border-\\[\\#F5F7FA\\],
      .dark .border-\\[\\#F3F4F6\\],
      .dark-theme .border-\\[\\#F3F4F6\\],
      .dark .border-\\[\\#E5E7EB\\],
      .dark-theme .border-\\[\\#E5E7EB\\],
      .dark .border-\\[\\#EAECF0\\],
      .dark-theme .border-\\[\\#EAECF0\\],
      .dark .border-\\[\\#F8FAFC\\],
      .dark-theme .border-\\[\\#F8FAFC\\],
      .dark hr,
      .dark-theme hr,
      .dark .border-\\[\\#DCE2EA\\],
      .dark-theme .border-\\[\\#DCE2EA\\],
      .dark .border-\\[\\#D0D8E1\\],
      .dark-theme .border-\\[\\#D0D8E1\\],
      .dark .border-\\[\\#CBD5E1\\],
      .dark-theme .border-\\[\\#CBD5E1\\],
      .dark .border-\\[\\#E2E8F0\\],
      .dark-theme .border-\\[\\#E2E8F0\\],
      .dark .border-\\[\\#EEF2F6\\],
      .dark-theme .border-\\[\\#EEF2F6\\],
      .dark .border-\\[\\#F0F3F7\\],
      .dark-theme .border-\\[\\#F0F3F7\\],
      .dark .border-\\[\\#F1F5F9\\],
      .dark-theme .border-\\[\\#F1F5F9\\],
      .dark [class*="divide-"] > :not([hidden]) ~ :not([hidden]),
      .dark-theme [class*="divide-"] > :not([hidden]) ~ :not([hidden]),
      .dark .divide-\\[\\#EBEFF4\\] > :not([hidden]) ~ :not([hidden]),
      .dark-theme .divide-\\[\\#EBEFF4\\] > :not([hidden]) ~ :not([hidden]),
      .dark .divide-\\[\\#EBEFF5\\] > :not([hidden]) ~ :not([hidden]),
      .dark-theme .divide-\\[\\#EBEFF5\\] > :not([hidden]) ~ :not([hidden]),
      .dark .divide-\\[\\#F5F7FA\\] > :not([hidden]) ~ :not([hidden]),
      .dark-theme .divide-\\[\\#F5F7FA\\] > :not([hidden]) ~ :not([hidden]),
      .dark .divide-\\[\\#F1F5F9\\] > :not([hidden]) ~ :not([hidden]),
      .dark-theme .divide-\\[\\#F1F5F9\\] > :not([hidden]) ~ :not([hidden]),
      .dark .divide-\\[\\#DCE2EA\\] > :not([hidden]) ~ :not([hidden]),
      .dark-theme .divide-\\[\\#DCE2EA\\] > :not([hidden]) ~ :not([hidden]),
      .dark .divide-\\[\\#E2E8F0\\] > :not([hidden]) ~ :not([hidden]),
      .dark-theme .divide-\\[\\#E2E8F0\\] > :not([hidden]) ~ :not([hidden]) {
        border-color: ${theme.cardBorder} !important;
      }
      .dark div[class*="w-px"][class*="bg-\\[\\#EBEFF4\\]"],
      .dark-theme div[class*="w-px"][class*="bg-\\[\\#EBEFF4\\]"],
      .dark div[class*="w-px"][class*="bg-\\[\\#EBEFF5\\]"],
      .dark-theme div[class*="w-px"][class*="bg-\\[\\#EBEFF5\\]"],
      .dark div[class*="w-px"][class*="bg-\\[\\#DCE2EA\\]"],
      .dark-theme div[class*="w-px"][class*="bg-\\[\\#DCE2EA\\]"],
      .dark div[class*="w-px"][class*="bg-\\[\\#E2E8F0\\]"],
      .dark-theme div[class*="w-px"][class*="bg-\\[\\#E2E8F0\\]"],
      .dark div[class*="w-px"][class*="bg-\\[\\#F1F5F9\\]"],
      .dark-theme div[class*="w-px"][class*="bg-\\[\\#F1F5F9\\]"],
      .dark div[class*="h-px"][class*="bg-\\[\\#EBEFF4\\]"],
      .dark-theme div[class*="h-px"][class*="bg-\\[\\#EBEFF4\\]"],
      .dark div[class*="h-px"][class*="bg-\\[\\#EBEFF5\\]"],
      .dark-theme div[class*="h-px"][class*="bg-\\[\\#EBEFF5\\]"],
      .dark div[class*="h-px"][class*="bg-\\[\\#DCE2EA\\]"],
      .dark-theme div[class*="h-px"][class*="bg-\\[\\#DCE2EA\\]"],
      .dark div[class*="h-px"][class*="bg-\\[\\#E2E8F0\\]"],
      .dark-theme div[class*="h-px"][class*="bg-\\[\\#E2E8F0\\]"],
      .dark div[class*="h-px"][class*="bg-\\[\\#F1F5F9\\]"],
      .dark-theme div[class*="h-px"][class*="bg-\\[\\#F1F5F9\\]"],
      .dark span[class*="w-px"][class*="bg-\\[\\#DCE2EA\\]"],
      .dark-theme span[class*="w-px"][class*="bg-\\[\\#DCE2EA\\]"],
      .dark span[class*="h-px"][class*="bg-\\[\\#DCE2EA\\]"],
      .dark-theme span[class*="h-px"][class*="bg-\\[\\#DCE2EA\\]"] {
        background-color: ${theme.cardBorder} !important;
      }
      /* Clean matte clinical surfaces for dark mode */
      .dark .bg-\\[\\#131B2A\\],
      .dark-theme .bg-\\[\\#131B2A\\],
      .dark .bg-\\[\\#141924\\],
      .dark-theme .bg-\\[\\#141924\\],
      .dark .bg-\\[\\#141924\\]\\/90,
      .dark-theme .bg-\\[\\#141924\\]\\/90,
      .dark .bg-\\[\\#141924\\]\\/85,
      .dark-theme .bg-\\[\\#141924\\]\\/85,
      .dark .bg-\\[\\#141924\\]\\/60,
      .dark-theme .bg-\\[\\#141924\\]\\/60,
      .dark .bg-\\[\\#0C0F18\\],
      .dark-theme .bg-\\[\\#0C0F18\\],
      .dark .bg-\\[\\#090D16\\],
      .dark-theme .bg-\\[\\#090D16\\] {
        background-color: ${theme.cardBg} !important;
      }
      .dark .bg-\\[\\#0F172A\\],
      .dark-theme .bg-\\[\\#0F172A\\],
      .dark .bg-\\[\\#161B27\\],
      .dark-theme .bg-\\[\\#161B27\\],
      .dark .bg-\\[\\#161B26\\],
      .dark-theme .bg-\\[\\#161B26\\],
      .dark .bg-\\[\\#121620\\],
      .dark-theme .bg-\\[\\#121620\\],
      .dark .bg-\\[\\#151D2A\\],
      .dark-theme .bg-\\[\\#151D2A\\] {
        background-color: ${theme.subpanelBg} !important;
      }
      .dark .border-\\[\\#243348\\],
      .dark-theme .border-\\[\\#243348\\],
      .dark .border-\\[\\#272C3A\\],
      .dark-theme .border-\\[\\#272C3A\\],
      .dark .border-\\[\\#25354F\\],
      .dark-theme .border-\\[\\#25354F\\],
      .dark .border-\\[\\#31394D\\],
      .dark-theme .border-\\[\\#31394D\\] {
        border-color: ${theme.cardBorder} !important;
      }
    `;

    localStorage.setItem('medai_theme_id', themeId);
    localStorage.setItem('medai_dark_mode', String(isDarkMode));
  }, [themeId, activeTheme, isDarkMode]);

  // ── 2. Application Heading & Branding State ──
  const [branding, setBranding] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_hospital_branding');
      return saved
        ? JSON.parse(saved)
        : {
            appTitle: 'GMS Clinical AI',
            hospitalName: 'Life Care Medico Hospital',
            departmentTagline: 'Center for Advanced Clinical AI & Diagnostic Medicine',
            phone: '+1 (555) 019-2000',
            email: 'outpatient@lifecare.org',
            address: '742 Healthcare Boulevard, Medical District, Suite 400',
            contactInfo: 'NABH & ISO-9001 Certified • Tel: +1 (555) 019-2000 • outpatient@lifecare.org',
            accreditationBadge: 'NABH & ISO-9001 Accredited',
          };
    } catch {
      return {
        appTitle: 'GMS Clinical AI',
        hospitalName: 'Life Care Medico Hospital',
        departmentTagline: 'Center for Advanced Clinical AI & Diagnostic Medicine',
        phone: '+1 (555) 019-2000',
        email: 'outpatient@lifecare.org',
        address: '742 Healthcare Boulevard, Medical District, Suite 400',
        contactInfo: 'NABH & ISO-9001 Certified • Tel: +1 (555) 019-2000 • outpatient@lifecare.org',
        accreditationBadge: 'NABH & ISO-9001 Accredited',
      };
    }
  });

  const updateBranding = (updates) => {
    setBranding((prev) => {
      const next = { ...prev, ...updates };
      localStorage.setItem('medai_hospital_branding', JSON.stringify(next));
      if (next.appTitle) {
        document.title = `${next.appTitle} — ${next.hospitalName || 'Clinical Platform'}`;
      }
      return next;
    });
  };

  useEffect(() => {
    if (branding.appTitle) {
      document.title = `${branding.appTitle} — ${branding.hospitalName || 'Clinical Platform'}`;
    }
  }, [branding.appTitle, branding.hospitalName]);

  const auth = useAuth();
  const currentDoctor = auth?.currentDoctor;

  // Keep hospital branding consistent with authenticated facility
  useEffect(() => {
    if (currentDoctor?.hospital_name && currentDoctor.role !== 'superadmin') {
      setBranding((prev) => {
        if (prev.hospitalName === currentDoctor.hospital_name) return prev;
        const next = { ...prev, hospitalName: currentDoctor.hospital_name };
        try {
          localStorage.setItem('medai_hospital_branding', JSON.stringify(next));
        } catch {}
        return next;
      });
    }
  }, [currentDoctor?.hospital_name, currentDoctor?.role]);

  useEffect(() => {
    const serverName = (currentDoctor?.ai_name || '').trim();
    if (!serverName) return;
    setBranding((prev) => {
      if (prev.appTitle === serverName) return prev;
      const next = { ...prev, appTitle: serverName };
      try {
        localStorage.setItem('medai_hospital_branding', JSON.stringify(next));
      } catch {}
      if (typeof document !== 'undefined') {
        document.title = `${serverName} — ${next.hospitalName || 'Clinical Platform'}`;
      }
      return next;
    });
  }, [currentDoctor?.ai_name]);

  // ── 3. Application Logo State ──
  const [logoConfig, setLogoConfig] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_app_logo_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        // If it was the legacy initial default 'gms', migrate to 'official'
        if (parsed.presetIcon === 'gms' && !parsed.customImageUrl) {
          return {
            ...parsed,
            type: 'official',
            presetIcon: 'official',
          };
        }
        return parsed;
      }
      return {
        type: 'official', // 'official' | 'preset' | 'custom'
        presetIcon: 'official', // 'official' | 'heart' | 'stethoscope' | 'brain' | 'shield' | 'building'
        customImageUrl: null,
        monogramText: 'GMS',
        textColor: '#E13333',
        bgColor: '#FFFFFF',
      };
    } catch {
      return {
        type: 'official',
        presetIcon: 'official',
        customImageUrl: null,
        monogramText: 'GMS',
        textColor: '#E13333',
        bgColor: '#FFFFFF',
      };
    }
  });

  const [hospitalLogo, setHospitalLogo] = useState(() => {
    try {
      return localStorage.getItem('medai_hospital_logo') || null;
    } catch {
      return null;
    }
  });

  const updateHospitalLogo = (dataUrl) => {
    try {
      if (dataUrl) localStorage.setItem('medai_hospital_logo', dataUrl);
      else localStorage.removeItem('medai_hospital_logo');
    } catch {}
    setHospitalLogo(dataUrl || null);
  };

  const updateLogo = (updates) => {
    setLogoConfig((prev) => {
      const next = { ...prev, ...updates };
      localStorage.setItem('medai_app_logo_config', JSON.stringify(next));
      return next;
    });
  };

  // ── 4. AI Model Management State ──
  const [aiConfig, setAiConfig] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_active_ai_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        const mode = parsed.deploymentMode || (parsed.selectedModel === 'custom_api' ? 'company_cloud_server' : 'on_premises_server');
        return {
          ...parsed,
          deploymentMode: mode,
          selectedModel: mode,
          onPremisesUrl: parsed.onPremisesUrl || 'http://127.0.0.1:11434',
          onPremisesModelTag: parsed.onPremisesModelTag || 'medgemma-clinical-v1',
          companyGatewayUrl: parsed.companyGatewayUrl || 'https://ai-gateway.medvision.internal/v1',
        };
      }
      return {
        deploymentMode: 'on_premises_server',
        selectedModel: 'on_premises_server',
        onPremisesUrl: 'http://127.0.0.1:11434',
        onPremisesModelTag: 'medgemma-clinical-v1',
        companyGatewayUrl: 'https://ai-gateway.medvision.internal/v1',
        temperature: 0.2,
        confidenceThreshold: 85,
        claheEnhancement: true,
        autoFlagCritical: true,
        groundingVerification: true,
        autoGenerateImpression: true,
        suggestPrescriptionsFromImpression: true,
      };
    } catch {
      return {
        deploymentMode: 'on_premises_server',
        selectedModel: 'on_premises_server',
        onPremisesUrl: 'http://127.0.0.1:11434',
        onPremisesModelTag: 'medgemma-clinical-v1',
        companyGatewayUrl: 'https://ai-gateway.medvision.internal/v1',
        temperature: 0.2,
        confidenceThreshold: 85,
        claheEnhancement: true,
        autoFlagCritical: true,
        groundingVerification: true,
        autoGenerateImpression: true,
        suggestPrescriptionsFromImpression: true,
      };
    }
  });

  const updateAiConfig = (updates) => {
    setAiConfig((prev) => {
      const next = { ...prev, ...updates };
      localStorage.setItem('medai_active_ai_config', JSON.stringify(next));
      return next;
    });
  };

  // ── 5. Hospital Prescription Layout State ──
  const hospitalId = currentDoctor?.hospital_id;
  const [prescriptionLayout, setPrescriptionLayout] = useState(() => getStoredLayout(hospitalId));

  useEffect(() => {
    setPrescriptionLayout(getStoredLayout(hospitalId));

    const handleLayoutUpdate = (e) => {
      if (e.detail?.layout && (!e.detail.hospitalId || e.detail.hospitalId === hospitalId)) {
        setPrescriptionLayout(e.detail.layout);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(LAYOUT_UPDATED_EVENT, handleLayoutUpdate);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener(LAYOUT_UPDATED_EVENT, handleLayoutUpdate);
      }
    };
  }, [hospitalId]);

  const updatePrescriptionLayout = (newLayout) => {
    setPrescriptionLayout(newLayout);
    setStoredLayout(hospitalId, newLayout);
  };

  return (
    <AppSettingsContext.Provider
      value={{
        // Theme
        themeId,
        setThemeId,
        activeTheme,
        isDarkMode,
        toggleDarkMode,
        customColors,
        setCustomColors,
        customTheme,
        updateCustomTheme,
        allPalettes,
        // Branding & Headings
        branding,
        updateBranding,
        // Logo
        logoConfig,
        updateLogo,
        hospitalLogo,
        updateHospitalLogo,
        // AI Model
        aiConfig,
        updateAiConfig,
        aiModelsCatalog: AI_MODELS_CATALOG,
        // UI Density & Font Scaling
        uiDensity,
        updateUiDensity,
        // Prescription Layout Studio & Print Engine
        prescriptionLayout,
        updatePrescriptionLayout,
      }}
    >
      {children}
    </AppSettingsContext.Provider>
  );
}

export function useAppSettings() {
  const context = useContext(AppSettingsContext);
  if (!context) {
    throw new Error('useAppSettings must be used within an AppSettingsProvider');
  }
  return context;
}
