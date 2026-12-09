import React, { useState } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import {
  Lock,
  User,
  ArrowRight,
  Eye,
  EyeOff,
  Sun,
  Moon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import AppLogo from '../../components/AppLogo';
import { getRoleDashboardPath } from '../../utils/roleUtils';

export default function LoginPage({ onLoginSuccess }) {
  const { login, authError, clearAuthError, currentDoctor, token } = useAuth();
  const { activeTheme, isDarkMode, toggleDarkMode } = useAppSettings();
  const navigate = useNavigate();
  const location = useLocation();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [focusedField, setFocusedField] = useState(null);

  const hasError = Boolean(errorMessage || authError);

  const clearError = () => {
    if (errorMessage) setErrorMessage(null);
    if (authError) clearAuthError();
  };

  const getInputStyle = (field) => {
    const isFocused = focusedField === field;
    const defaultBorder = isDarkMode ? '#1E2D45' : '#D0D8E1';
    const borderColor = hasError
      ? '#E13333'
      : isFocused
        ? primaryColor
        : defaultBorder;
    const boxShadow = hasError
      ? '0 0 0 3px rgba(225, 51, 51, 0.2)'
      : isFocused
        ? `0 0 0 3px ${primaryColor}20`
        : 'none';

    return {
      backgroundColor: isDarkMode ? '#0F1724' : '#F8FAFC',
      border: `1px solid ${borderColor}`,
      boxShadow,
      color: isDarkMode ? '#E2E8F0' : '#16233B',
    };
  };

  // If already authenticated, redirect to role's dashboard screen
  if (currentDoctor && token) {
    return <Navigate to={getRoleDashboardPath(currentDoctor?.role)} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setErrorMessage('Please enter your username and password.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const doc = await login(username.trim(), password);
      if (onLoginSuccess) {
        onLoginSuccess(doc);
      }
      const role = doc?.role || currentDoctor?.role;
      const targetPath = getRoleDashboardPath(role);
      navigate(targetPath, { replace: true });
    } catch (err) {
      setErrorMessage(
        err.message || 'Invalid credentials. Please verify your username and password.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const primaryColor = activeTheme?.primary || '#1D3463';

  return (
    <div
      className="min-h-screen w-screen font-sans flex items-center justify-center p-4 sm:p-6 overflow-y-auto transition-colors duration-300"
      style={{
        backgroundColor: isDarkMode ? '#0B101B' : '#F0F2F6',
        color: isDarkMode ? '#F1F5F9' : '#16233B',
      }}
    >
      {/* ── Theme Toggle (top-right corner) ── */}
      <button
        type="button"
        onClick={toggleDarkMode}
        title={isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Mode'}
        className="fixed top-4 right-4 w-8 h-8 rounded-full border flex items-center justify-center transition-all cursor-pointer z-10"
        style={{
          backgroundColor: isDarkMode ? '#1A2235' : '#FFFFFF',
          borderColor: isDarkMode ? '#2A3650' : '#DCE2EA',
          color: isDarkMode ? '#F59E0B' : '#637188',
        }}
      >
        {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      {/* ── Centered Login Card ── */}
      <div
        className="w-full max-w-sm rounded-2xl border shadow-lg transition-colors duration-300"
        style={{
          backgroundColor: isDarkMode ? '#131B2A' : '#FFFFFF',
          borderColor: isDarkMode ? '#1E2D45' : '#DCE2EA',
        }}
      >
        {/* ── Logo & Quote Intro ── */}
        <div className="flex flex-col items-center pt-10 pb-6 px-8">
          <AppLogo size="xl" />
          <h1
            className="mt-5 text-lg font-semibold tracking-tight text-center"
            style={{ color: isDarkMode ? '#F1F5F9' : '#16233B' }}
          >
            MedVision AI
          </h1>
          <p
            className="mt-3 text-[13px] text-center italic leading-relaxed max-w-[280px]"
            style={{ color: isDarkMode ? '#64748B' : '#94A3B8' }}
          >
            "Precision diagnostics, powered by intelligence."
          </p>
        </div>

        {/* ── Divider ── */}
        <div
          className="mx-8 h-px"
          style={{ backgroundColor: isDarkMode ? '#1E2D45' : '#E8ECF2' }}
        />

        {/* ── Login Form ── */}
        <div className="px-8 pt-6 pb-8">
          <h2
            className="text-sm font-semibold mb-4"
            style={{ color: isDarkMode ? '#CBD5E1' : '#16233B' }}
          >
            Sign in to continue
          </h2>

          <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {/* Username */}
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="login-username"
                className="text-xs font-medium flex items-center gap-1.5"
                style={{ color: isDarkMode ? '#94A3B8' : '#475569' }}
              >
                <User className="w-3.5 h-3.5" style={{ color: primaryColor }} />
                <span>Username</span>
              </label>
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                required
                autoFocus
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  clearError();
                }}
                placeholder="Enter your username"
                className="h-10 px-3.5 text-xs rounded-lg outline-none transition-all"
                style={getInputStyle('username')}
                onFocus={() => setFocusedField('username')}
                onBlur={() => setFocusedField(null)}
              />
            </div>

            {/* Password */}
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="login-password"
                className="text-xs font-medium flex items-center gap-1.5"
                style={{ color: isDarkMode ? '#94A3B8' : '#475569' }}
              >
                <Lock className="w-3.5 h-3.5" style={{ color: primaryColor }} />
                <span>Password</span>
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    clearError();
                  }}
                  placeholder="Enter your password"
                  className="w-full h-10 px-3.5 pr-9 text-xs rounded-lg outline-none transition-all"
                  style={getInputStyle('password')}
                  onFocus={() => setFocusedField('password')}
                  onBlur={() => setFocusedField(null)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                  style={{ color: isDarkMode ? '#475569' : '#94A3B8' }}
                  tabIndex={-1}
                >
                  {showPassword ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-1 h-10 text-xs font-semibold text-white rounded-lg transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-60"
              style={{
                backgroundColor: primaryColor,
                boxShadow: `0 1px 3px ${primaryColor}40`,
              }}
            >
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Signing in…</span>
                </span>
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
            {(errorMessage || authError) && (
              <p id="login-error" role="alert" className="text-xs font-medium text-[#AD1F1F]">
                {errorMessage || authError}
              </p>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
