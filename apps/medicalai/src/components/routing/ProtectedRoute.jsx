import React from 'react';
import { Navigate, useLocation, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

/**
 * Route guard that ensures the user has an active, authenticated practitioner session.
 * Preserves the attempted destination in location.state.from for smooth post-login redirect.
 */
export default function ProtectedRoute() {
  const { currentDoctor, token, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="h-screen w-screen bg-[#EBEFF5] flex items-center justify-center">
        <div className="flex flex-col items-center gap-2.5">
          <div className="w-8 h-8 border-3 border-[#1D3463] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-semibold text-[#637188]">Verifying Operator Session...</span>
        </div>
      </div>
    );
  }

  if (!currentDoctor || !token) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
}
