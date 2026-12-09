import React from 'react';
import {
  Heart,
  Stethoscope,
  Brain,
  Shield,
  Building2,
  Activity,
} from 'lucide-react';
import { useAppSettings } from '../context/AppSettingsContext';
import { useAuth } from '../context/AuthContext';
import defaultAppLogo from '../assets/app-logo.png';

export default function AppLogo({
  className,
  size = 'md',
  showText = false,
  textClassName = '',
}) {
  const { logoConfig, branding, isDarkMode, activeTheme } = useAppSettings();
  const auth = useAuth();
  const currentDoctor = auth?.currentDoctor;
  const hospitalName = auth?.hospitalName;

  const displayedHospitalName =
    currentDoctor?.role === 'superadmin'
      ? 'Platform Infrastructure'
      : (currentDoctor?.hospital_name || hospitalName || branding?.hospitalName || 'Life Care Medico Hospital');

  // Determine container dimensions & icon size
  const sizeClasses = {
    sm: 'w-7 h-7 rounded-lg',
    md: 'w-8 h-8 rounded-xl',
    lg: 'w-11 h-11 rounded-2xl',
    xl: 'w-16 h-16 rounded-2xl',
  };

  const iconClasses = {
    sm: 'w-3.5 h-3.5',
    md: 'w-4 h-4',
    lg: 'w-6 h-6',
    xl: 'w-8 h-8',
  };

  const textSizes = {
    sm: 'text-[9.5px]',
    md: 'text-[11px]',
    lg: 'text-sm font-black',
    xl: 'text-lg font-black',
  };

  const containerClass = className || sizeClasses[size] || sizeClasses.md;
  const iconClass = iconClasses[size] || iconClasses.md;
  const textSize = textSizes[size] || textSizes.md;

  const isOfficial =
    !logoConfig ||
    logoConfig.type === 'official' ||
    logoConfig.presetIcon === 'official' ||
    (!logoConfig.customImageUrl && (!logoConfig.presetIcon || logoConfig.presetIcon === 'gms'));

  const renderIcon = () => {
    if (logoConfig?.type === 'custom' && logoConfig?.customImageUrl) {
      return (
        <img
          src={logoConfig.customImageUrl}
          alt={branding?.appTitle || 'App Logo'}
          className="w-full h-full object-contain rounded-md"
        />
      );
    }

    if (logoConfig?.type === 'preset' && logoConfig.presetIcon !== 'official' && logoConfig.presetIcon !== 'gms') {
      switch (logoConfig.presetIcon) {
        case 'heart':
          return <Heart className={`${iconClass} text-[#E13333] fill-[#E13333]/20`} />;
        case 'stethoscope':
          return <Stethoscope className={`${iconClass} text-[#246BFD]`} />;
        case 'brain':
          return <Brain className={`${iconClass} text-[#6366F1]`} />;
        case 'shield':
          return <Shield className={`${iconClass} text-[#10B981]`} />;
        case 'building':
          return <Building2 className={`${iconClass} text-[#1D3463]`} />;
        default:
          break;
      }
    }

    return (
      <img
        src={defaultAppLogo}
        alt={branding?.appTitle || 'Medical AI'}
        className="w-full h-full object-contain rounded-full shadow-2xs"
      />
    );
  };

  return (
    <div className="flex items-center gap-2.5">
      <div
        style={{
          backgroundColor: isOfficial ? 'transparent' : (logoConfig?.bgColor || (isDarkMode ? activeTheme?.cardBg || '#131B2A' : '#FFFFFF')),
        }}
        className={`${containerClass} ${
          isOfficial ? '' : 'border border-[#DCE2EA] shadow-xs'
        } flex items-center justify-center shrink-0 p-0 overflow-hidden transition-all`}
      >
        {renderIcon()}
      </div>

      {showText && (
        <div className={`min-w-0 ${textClassName}`}>
          <h1 className="text-sm font-semibold text-[#16233B] tracking-tight leading-tight truncate">
            {branding?.appTitle || 'GMS Clinical AI'}
          </h1>
          <span className="text-[10px] text-[#637188] block truncate leading-tight">
            {displayedHospitalName}
          </span>
        </div>
      )}
    </div>
  );
}
