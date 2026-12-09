/**
 * Clinical Audit Trail API Service
 * Fetches and normalizes chronological patient visit audit trails from backend.
 */

const API_BASE = 'http://127.0.0.1:8001';

export async function fetchPatientAuditTrail(patientId, token = null) {
  if (!patientId) return [];

  const authToken = token || (typeof window !== 'undefined' ? localStorage.getItem('medai_auth_token') : null);
  const headers = {
    'Content-Type': 'application/json',
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  };

  try {
    const res = await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(patientId)}/audit-trail`, {
      headers,
    });

    if (!res.ok) {
      console.warn(`[AuditTrailService] Server returned status ${res.status}`);
      return [];
    }

    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch (err) {
    console.warn('[AuditTrailService] Failed to fetch audit trail:', err);
    return [];
  }
}

/**
 * Format ISO date string into readable clinical format.
 */
export function formatAuditDate(dateStr) {
  if (!dateStr) return 'Recent';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

/**
 * Format ISO date string with time.
 */
export function formatAuditDateTime(dateStr) {
  if (!dateStr) return 'N/A';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}
