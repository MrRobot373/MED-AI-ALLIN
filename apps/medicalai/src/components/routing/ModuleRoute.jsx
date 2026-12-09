import React from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { getRoleDashboardPath, getStoredUserRole } from '../../utils/roleUtils';
import { Lock } from 'lucide-react';

export function AccessRevokedView({ moduleName, moduleCode, hospitalName, hospitalTier, onGoBack }) {
  return (
    <div className="flex-1 w-full h-full flex flex-col items-center justify-center p-6 bg-white rounded-2xl border border-[#DCE2EA] shadow-xs text-center">
      <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200 mb-4 shadow-xs">
        <Lock className="w-7 h-7 text-amber-600" />
      </div>
      <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-mono font-bold bg-amber-100/80 text-amber-850 border border-amber-250 mb-2">
        <span>ACCESS REVOKED • MODULE: {String(moduleCode || 'RESTRICTED').toUpperCase()}</span>
      </div>
      <h2 className="text-base sm:text-lg font-bold text-[#16233B] tracking-tight">
        {moduleName || 'Module'} Access Disabled
      </h2>
      <p className="text-xs text-[#637188] max-w-md mt-1.5 leading-relaxed">
        Access to this clinical capability has been revoked for <strong className="text-[#16233B]">{hospitalName || 'your facility'}</strong> by Platform SuperAdmin or is not included in your <span className="font-mono font-bold text-[#154CC1]">{hospitalTier || 'STARTER'}</span> subscription tier boundary.
      </p>
      <div className="mt-5 flex items-center gap-2.5">
        <button
          type="button"
          onClick={onGoBack}
          className="px-4 py-2 text-xs font-semibold text-white bg-[#1D3463] hover:bg-[#15274D] rounded-xl transition-all shadow-xs cursor-pointer"
        >
          Return to Permitted View
        </button>
      </div>
    </div>
  );
}

/**
 * Route guard that validates role boundaries and subscription module entitlements.
 * Displays AccessRevokedView inside the layout rather than unmounting the app shell.
 */
export default function ModuleRoute({
  children,
  moduleCode,
  moduleName,
  allowedRoles,
}) {
  const { currentDoctor, hasModuleAccess, hospitalName, hospitalTier } = useAuth();
  const navigate = useNavigate();

  const userRole = (currentDoctor?.role || '').toLowerCase().trim();
  if (!userRole) {
    return <Navigate to="/login" replace />;
  }
  const returnPath = getRoleDashboardPath(userRole);

  // Strict role boundary enforcement: immediately redirect unauthorized roles back to their permitted dashboard
  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(userRole)) {
    return <Navigate to={returnPath} replace />;
  }

  // Module entitlement validation
  if (moduleCode && !hasModuleAccess(moduleCode)) {
    return (
      <AccessRevokedView
        moduleName={moduleName || 'Clinical Module'}
        moduleCode={moduleCode}
        hospitalName={hospitalName}
        hospitalTier={hospitalTier}
        onGoBack={() => navigate(returnPath)}
      />
    );
  }

  return children;
}
