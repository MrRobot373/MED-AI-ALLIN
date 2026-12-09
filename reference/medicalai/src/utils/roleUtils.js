/**
 * Utility functions for user role routing and RBAC resolution.
 */

/**
 * Resolves the primary dashboard route for a given user role.
 *
 * @param {string|null|undefined} role - User role ('doctor', 'admin', 'superadmin', 'receptionist')
 * @returns {string} The path to the role's primary dashboard screen
 */
export function getRoleDashboardPath(role) {
  const r = (role || 'doctor').toLowerCase().trim();
  if (r === 'superadmin') return '/superadmin';
  if (r === 'admin') return '/admin';
  if (r === 'receptionist') return '/reception';
  return '/dashboard';
}

/**
 * Safely retrieves the stored user's role from localStorage fallback.
 *
 * @returns {string} The normalized role string (defaults to 'doctor')
 */
export function getStoredUserRole() {
  try {
    const saved = localStorage.getItem('medai_current_doctor');
    if (saved) {
      const parsed = JSON.parse(saved);
      return (parsed?.role || 'doctor').toLowerCase().trim();
    }
  } catch (_) {}
  return 'doctor';
}
