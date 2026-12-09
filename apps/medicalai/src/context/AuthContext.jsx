import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { getDefaultFeatureMatrix, mergeFeatureMatrix } from '../utils/featureMatrixCatalog';
import { formatApiDetail } from '../utils/apiError';

function apiError(detail, fallback) {
  return new Error(formatApiDetail(detail, fallback));
}

const API_BASE = 'http://127.0.0.1:8001';

const getAuthApiBase = () => {
  if (typeof window !== 'undefined' && ['5173', '5174', '5175', '4173'].includes(window.location.port)) {
    return '';
  }
  return API_BASE;
};

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [currentDoctor, setCurrentDoctor] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_current_doctor');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [token, setToken] = useState(() => {
    return localStorage.getItem('medai_auth_token') || null;
  });

  const [doctors, setDoctors] = useState([]);
  const [isLoading, setIsLoading] = useState(() => {
    try {
      return !!localStorage.getItem('medai_auth_token');
    } catch {
      return false;
    }
  });
  const [authError, setAuthError] = useState(null);

  // Fetch list of registered doctors (scoped by hospital on backend via token)
  const fetchDoctors = async (explicitToken) => {
    try {
      const activeToken = explicitToken !== undefined ? explicitToken : (localStorage.getItem('medai_auth_token') || token);
      const headers = activeToken ? { Authorization: `Bearer ${activeToken}` } : {};
      const resp = await fetch(`${API_BASE}/api/v1/auth/doctors`, { headers });
      if (resp.ok) {
        const data = await resp.json();
        setDoctors(data);
        return data;
      }
    } catch (err) {
      console.error('Failed to load doctors list:', err);
    }
    return [];
  };

  // Initial authentication check & fast session verification
  useEffect(() => {
    let isMounted = true;

    async function initAuth() {
      let existingToken = null;
      try {
        existingToken = localStorage.getItem('medai_auth_token');
      } catch {}

      // If unauthenticated, immediately display login screen with 0ms delay
      if (!existingToken) {
        if (isMounted) {
          setCurrentDoctor(null);
          setToken(null);
          setIsLoading(false);
        }
        // Fetch default doctor list in background for role switchers
        fetchDoctors(null);
        return;
      }

      // Skip network verification if stored JWT is already expired client-side
      try {
        const parts = existingToken.split('.');
        if (parts.length === 3) {
          const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
          if (payload?.exp && payload.exp * 1000 <= Date.now()) {
            localStorage.removeItem('medai_auth_token');
            localStorage.removeItem('medai_current_doctor');
            if (isMounted) {
              setCurrentDoctor(null);
              setToken(null);
              setIsLoading(false);
            }
            fetchDoctors(null);
            return;
          }
        }
      } catch {}

      // Deduplicate in-flight /auth/me verification across StrictMode double-mounts
      const verifySession = async () => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2500);
        try {
          const resp = await fetch(`${getAuthApiBase()}/api/v1/auth/me`, {
            headers: { Authorization: `Bearer ${existingToken}` },
            credentials: 'include',
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (resp.ok) {
            return { ok: true, doc: await resp.json() };
          }
          return { ok: false, status: resp.status };
        } catch (err) {
          clearTimeout(timeoutId);
          return { ok: false, error: err };
        }
      };

      if (!window.__medaiAuthVerifyPromise || window.__medaiAuthVerifyToken !== existingToken) {
        window.__medaiAuthVerifyToken = existingToken;
        window.__medaiAuthVerifyPromise = verifySession().finally(() => {
          setTimeout(() => {
            if (window.__medaiAuthVerifyToken === existingToken) {
              window.__medaiAuthVerifyPromise = null;
            }
          }, 500);
        });
      }

      try {
        const result = await window.__medaiAuthVerifyPromise;
        if (result.ok && result.doc) {
          if (isMounted) {
            setCurrentDoctor(result.doc);
            setToken(existingToken);
            localStorage.setItem('medai_current_doctor', JSON.stringify(result.doc));
            // Unblock UI immediately — do not wait for secondary roster calls
            setIsLoading(false);
          }
          // Fetch hospital doctor roster in the background
          fetchDoctors(existingToken);
          return;
        } else if (result.status === 401 || result.status === 403) {
          // Token is genuinely invalid or revoked
          if (isMounted) {
            localStorage.removeItem('medai_auth_token');
            localStorage.removeItem('medai_current_doctor');
            setCurrentDoctor(null);
            setToken(null);
            setIsLoading(false);
          }
          fetchDoctors(null);
          return;
        } else if (result.error) {
          console.warn('Session verification timeout or transient network issue, using cached session:', result.error);
        }
      } catch (err) {
        console.warn('Session verification error:', err);
      }

      // Fallback: If network timed out or brief connection blip, use cached doctor session
      if (isMounted) {
        try {
          const savedDoc = localStorage.getItem('medai_current_doctor');
          if (savedDoc) {
            setCurrentDoctor(JSON.parse(savedDoc));
            setToken(existingToken);
          }
        } catch {}
        setIsLoading(false);
      }
      fetchDoctors(existingToken);
    }

    initAuth();

    return () => {
      isMounted = false;
    };
  }, []);

  const login = async (usernameOrEmail, password) => {
    setAuthError(null);
    try {
      const resp = await fetch(`${getAuthApiBase()}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          username_or_email: usernameOrEmail,
          password: password,
        }),
      });

      if (!resp.ok) {
        const errorData = await resp.json().catch(() => ({}));
        throw apiError(errorData.detail, 'Login failed. Please verify credentials.');
      }

      const data = await resp.json();
      setToken(data.access_token);
      setCurrentDoctor(data.doctor);
      localStorage.setItem('medai_auth_token', data.access_token);
      localStorage.setItem('medai_current_doctor', JSON.stringify(data.doctor));
      await fetchDoctors(data.access_token);
      return data.doctor;
    } catch (err) {
      setAuthError(err.message);
      throw err;
    }
  };

  const register = async (doctorData) => {
    setAuthError(null);
    try {
      const resp = await fetch(`${getAuthApiBase()}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(doctorData),
      });

      if (!resp.ok) {
        const errorData = await resp.json().catch(() => ({}));
        throw apiError(errorData.detail, 'Registration failed.');
      }

      const data = await resp.json();
      setToken(data.access_token);
      setCurrentDoctor(data.doctor);
      localStorage.setItem('medai_auth_token', data.access_token);
      localStorage.setItem('medai_current_doctor', JSON.stringify(data.doctor));
      await fetchDoctors(data.access_token);
      return data.doctor;
    } catch (err) {
      setAuthError(err.message);
      throw err;
    }
  };

  const addStaffMember = async (staffData) => {
    setAuthError(null);
    try {
      const activeToken = localStorage.getItem('medai_auth_token') || token;
      const headers = {
        'Content-Type': 'application/json',
      };
      if (activeToken) {
        headers['Authorization'] = `Bearer ${activeToken}`;
      }

      const payload = {
        ...staffData,
        hospital_id: staffData.hospital_id || currentDoctor?.hospital_id || undefined,
        availability_status: staffData.availability_status || 'available',
      };

      const resp = await fetch(`${API_BASE}/api/v1/admin/users`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      if (!resp.ok) {
        const errorData = await resp.json().catch(() => ({}));
        throw apiError(errorData.detail, 'Failed to add staff member.');
      }

      const data = await resp.json();
      await fetchDoctors(activeToken);
      return data;
    } catch (err) {
      setAuthError(err.message);
      throw err;
    }
  };

  const switchDoctorQuick = async (doctorId) => {
    // Look up doctor in cached list
    const doc = doctors.find((d) => d.id === doctorId);
    if (!doc) return;

    const defaultPass =
      doc.role === 'superadmin'
        ? 'superadmin123'
        : doc.role === 'admin'
        ? 'admin123'
        : doc.role === 'receptionist'
        ? 'reception123'
        : 'doctor123';

    // Log in as that practitioner using role default password
    await login(doc.username, defaultPass);
  };

  const updateDoctorProfile = async (doctorId, updateData) => {
    setAuthError(null);
    try {
      const activeToken = token || localStorage.getItem('medai_auth_token');
      const resp = await fetch(`${API_BASE}/api/v1/auth/doctors/${doctorId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify(updateData),
      });

      if (!resp.ok) {
        const errorData = await resp.json().catch(() => ({}));
        throw apiError(errorData.detail, 'Failed to update profile.');
      }

      const updated = await resp.json();
      if (currentDoctor?.id === doctorId) {
        setCurrentDoctor(updated);
        localStorage.setItem('medai_current_doctor', JSON.stringify(updated));
      }
      await fetchDoctors();
      return updated;
    } catch (err) {
      setAuthError(err.message);
      throw err;
    }
  };

  const deleteDoctor = async (doctorId) => {
    setAuthError(null);
    try {
      const resp = await fetch(`${API_BASE}/api/v1/auth/doctors/${doctorId}`, {
        method: 'DELETE',
        headers: {
          Authorization: token ? `Bearer ${token}` : '',
        },
      });

      if (!resp.ok) {
        const errorData = await resp.json().catch(() => ({}));
        throw apiError(errorData.detail, 'Failed to delete staff member.');
      }

      await fetchDoctors();
      return true;
    } catch (err) {
      setAuthError(err.message);
      throw err;
    }
  };

  const logout = () => {
    fetch(`${getAuthApiBase()}/api/v1/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    }).catch(() => {});
    setToken(null);
    setCurrentDoctor(null);
    setDoctors([]);
    localStorage.removeItem('medai_auth_token');
    localStorage.removeItem('medai_current_doctor');
    localStorage.removeItem('medai_active_diagnose_patient_id');
    try {
      sessionStorage.clear();
    } catch {
      // Ignore storage access restrictions
    }
  };

  // ── Real-Time Hospital Event Hub (WebSocket with Auto-Reconnect) ──
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);
  const wsRef = useRef(null);

  useEffect(() => {
    if (!token || !currentDoctor) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setIsRealtimeConnected(false);
      return;
    }

    let isSubscribed = true;
    let reconnectTimeout = null;

    const connectRealtime = () => {
      try {
        const wsUrl = `ws://127.0.0.1:8001/api/v1/events/ws?token=${token}`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (!isSubscribed) {
            ws.close();
            return;
          }
          setIsRealtimeConnected(true);
        };

        ws.onmessage = (event) => {
          if (!isSubscribed) return;
          try {
            const msg = JSON.parse(event.data);
            if (!msg || !msg.event) return;

            // Dispatch reactive UI events across all open screens and components
            if (typeof window !== 'undefined') {
              if (msg.event === 'QUEUE_UPDATED' || msg.event === 'PATIENT_ADMITTED') {
                window.dispatchEvent(new CustomEvent('medai_queue_updated', { detail: msg.data }));
                window.dispatchEvent(new CustomEvent('medai_patient_registered', { detail: msg.data }));
              } else if (msg.event === 'PRESCRIPTION_UPDATED') {
                window.dispatchEvent(new CustomEvent('medai_prescription_updated', { detail: msg.data }));
              } else if (msg.event === 'PATIENT_CALLED') {
                window.dispatchEvent(new CustomEvent('medai_patient_called', { detail: msg.data }));
              } else if (msg.event === 'STUDY_READY' || msg.event === 'STUDY_VERIFIED') {
                window.dispatchEvent(new CustomEvent('medai_study_ready', { detail: msg.data }));
              } else if (msg.event === 'STAFF_ADDED' || msg.event === 'STAFF_UPDATED') {
                const activeToken = localStorage.getItem('medai_auth_token') || token;
                fetchDoctors(activeToken);
                window.dispatchEvent(new CustomEvent('medai_staff_updated', { detail: msg.data }));
              }
            }
          } catch (_) {}
        };

        ws.onclose = () => {
          if (!isSubscribed) return;
          setIsRealtimeConnected(false);
          // Auto reconnect after 3 seconds
          reconnectTimeout = setTimeout(() => {
            if (isSubscribed) connectRealtime();
          }, 3000);
        };

        ws.onerror = () => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.close();
          }
        };
      } catch (err) {
        console.warn('Realtime connection notice:', err);
      }
    };

    const connectTimer = setTimeout(() => {
      if (isSubscribed) connectRealtime();
    }, 50);

    return () => {
      isSubscribed = false;
      clearTimeout(connectTimer);
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (wsRef.current) {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.close();
        }
        wsRef.current = null;
      }
    };
  }, [token, currentDoctor?.id]);

  const broadcastPatientCall = (patientId, patientName, room) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: 'CALL_PATIENT',
        patient_id: patientId,
        patient_name: patientName,
        room: room,
      }));
    }
  };

  // RBAC Permission Catalog
  const PERMISSION_MATRIX = {
    superadmin: ['*'],
    admin: [
      'hospitals:read_own',
      'hospitals:update_own',
      'hospital:telemetry',
      'users:manage',
      'patients:manage',
      'scans:view',
      'encounters:view',
    ],
    receptionist: [
      'patients:intake',
      'patients:admit',
      'doctors:availability',
      'scans:upload',
      'queue:view',
      'queue:manage',
      'patients:reassign',
    ],
    doctor: [
      'workstation:access',
      'patients:diagnose',
      'scans:verify',
      'scans:upload',
      'encounters:write',
      'encounters:release',
      'prescriptions:write',
      'chat:rag',
    ],
  };

  const role = currentDoctor?.role?.toLowerCase() || 'guest';
  const hospitalId = currentDoctor?.hospital_id || null;
  const availabilityStatus = currentDoctor?.availability_status || 'offline';
  const isSuperAdmin = role === 'superadmin';
  const isAdmin = role === 'admin';
  const isDoctor = role === 'doctor';
  const isReceptionist = role === 'receptionist';

  // Multi-Tenant Access Entitlements
  const hospitalModules = currentDoctor?.enabled_modules || [];
  const hospitalTier = (currentDoctor?.subscription_tier || 'STARTER').toUpperCase();
  const hospitalName = currentDoctor?.hospital_name || 'Hospital Facility';
  const isHospitalActive = currentDoctor?.is_hospital_active !== false;

  const hasPermission = (permission) => {
    if (!currentDoctor) return false;
    if (isSuperAdmin) return true;
    const allowed = PERMISSION_MATRIX[role] || [];
    return allowed.includes(permission) || allowed.includes('*');
  };

  const hasModuleAccess = (moduleKey) => {
    if (!currentDoctor) return false;
    if (isSuperAdmin) return true;
    if (currentDoctor?.is_hospital_active === false) return false;
    const mods = currentDoctor?.enabled_modules;
    if (!Array.isArray(mods)) return true;
    return mods.includes(moduleKey);
  };

  const canAccess = (featureKey) => {
    if (!currentDoctor) return false;
    if (isSuperAdmin) return true;
    if (currentDoctor?.is_hospital_active === false) return false;

    const matrix = currentDoctor?.feature_matrix;
    if (matrix && matrix[featureKey]) {
      const allowed = matrix[featureKey][role];
      if (allowed !== undefined) return Boolean(allowed);
    }
    const defaults = getDefaultFeatureMatrix();
    return Boolean(defaults[featureKey]?.[role]);
  };

  // Synchronize facility module entitlements & subscription status from server
  const syncHospitalAccess = async () => {
    const activeToken = token || localStorage.getItem('medai_auth_token');
    if (!activeToken) return null;
    try {
      const resp = await fetch(`${API_BASE}/api/v1/auth/hospital-access`, {
        headers: { Authorization: `Bearer ${activeToken}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        setCurrentDoctor((prev) => {
          if (!prev) return prev;
          const updated = {
            ...prev,
            hospital_name: data.hospital_name || prev.hospital_name,
            subscription_tier: data.subscription_tier || prev.subscription_tier,
            enabled_modules: Array.isArray(data.enabled_modules) ? data.enabled_modules : prev.enabled_modules,
            feature_matrix: data.feature_matrix || prev.feature_matrix,
            is_hospital_active: data.is_active !== undefined ? data.is_active : prev.is_hospital_active,
          };
          localStorage.setItem('medai_current_doctor', JSON.stringify(updated));
          return updated;
        });
        return data;
      }
    } catch (err) {
      console.warn('Failed to sync hospital access parameters:', err);
    }
    return null;
  };

  // Cross-tab and window event listener for real-time access revocation synchronization
  useEffect(() => {
    if (!token) return;

    // Sync on tab re-focus
    const handleFocus = () => {
      syncHospitalAccess();
    };
    window.addEventListener('focus', handleFocus);

    // Sync on in-app revocation broadcast event
    const handleCustomSync = (e) => {
      const targetHospId = e.detail?.hospital_id;
      if (!targetHospId || targetHospId === currentDoctor?.hospital_id) {
        syncHospitalAccess();
      }
    };
    window.addEventListener('medai_sync_hospital_access', handleCustomSync);

    // BroadcastChannel cross-tab instant sync
    let channel = null;
    try {
      channel = new BroadcastChannel('medai_hospital_channel');
      channel.onmessage = (event) => {
        if (event.data?.type === 'HOSPITAL_UPDATED' || event.data?.type === 'HOSPITAL_DEACTIVATED') {
          syncHospitalAccess();
        }
      };
    } catch {
      // Ignore fallback if unsupported
    }

    // Storage event for other tabs
    const handleStorage = (e) => {
      if (e.key === 'medai_hospital_revocation_event') {
        syncHospitalAccess();
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('medai_sync_hospital_access', handleCustomSync);
      window.removeEventListener('storage', handleStorage);
      if (channel) channel.close();
    };
  }, [token, currentDoctor?.hospital_id]);

  // ── SuperAdmin Multi-Tenant API Operations ──
  const fetchHospitals = async () => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/superadmin/hospitals`, {
        headers: { Authorization: token ? `Bearer ${token}` : '' },
      });
      if (resp.ok) {
        return await resp.json();
      }
    } catch (err) {
      console.error('Failed to fetch hospitals:', err);
    }
    return [];
  };

  const onboardHospital = async (payload) => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/superadmin/hospitals`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw apiError(err.detail, 'Failed to onboard hospital.');
      }
      const data = await resp.json();
      await fetchDoctors(token);
      return data;
    } catch (err) {
      console.error('Onboard hospital error:', err);
      throw err;
    }
  };

  const updateHospital = async (hospId, payload) => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/superadmin/hospitals/${hospId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw apiError(err.detail, 'Failed to update hospital.');
      }
      const data = await resp.json();

      // If active practitioner belongs to this hospital, immediately apply the revoked/updated modules
      if (currentDoctor?.hospital_id === hospId) {
        setCurrentDoctor((prev) => {
          const patched = {
            ...prev,
            subscription_tier: data.subscription_tier || payload.subscription_tier || prev.subscription_tier,
            enabled_modules: data.enabled_modules || payload.enabled_modules || prev.enabled_modules,
            feature_matrix: data.feature_matrix || payload.feature_matrix || prev.feature_matrix,
            is_hospital_active: data.is_active !== undefined ? data.is_active : (payload.is_active !== undefined ? payload.is_active : prev.is_hospital_active),
          };
          localStorage.setItem('medai_current_doctor', JSON.stringify(patched));
          return patched;
        });
      }

      // Broadcast to other windows / tabs
      try {
        const bc = new BroadcastChannel('medai_hospital_channel');
        bc.postMessage({ type: 'HOSPITAL_UPDATED', hospital_id: hospId, payload: data });
        bc.close();
      } catch {}

      window.dispatchEvent(
        new CustomEvent('medai_sync_hospital_access', {
          detail: { hospital_id: hospId, payload: data },
        })
      );

      try {
        localStorage.setItem(
          'medai_hospital_revocation_event',
          JSON.stringify({ hospital_id: hospId, timestamp: Date.now() })
        );
      } catch {}

      return data;
    } catch (err) {
      console.error('Update hospital error:', err);
      throw err;
    }
  };

  const deleteHospital = async (hospId, hard = true) => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/superadmin/hospitals/${hospId}?hard=${hard}`, {
        method: 'DELETE',
        headers: { Authorization: token ? `Bearer ${token}` : '' },
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw apiError(err.detail, 'Failed to delete hospital.');
      }
      const data = await resp.json();

      if (currentDoctor?.hospital_id === hospId) {
        setCurrentDoctor((prev) => {
          const patched = { ...prev, is_hospital_active: false };
          localStorage.setItem('medai_current_doctor', JSON.stringify(patched));
          return patched;
        });
      }

      try {
        const bc = new BroadcastChannel('medai_hospital_channel');
        bc.postMessage({ type: 'HOSPITAL_DELETED', hospital_id: hospId });
        bc.close();
      } catch {}

      window.dispatchEvent(
        new CustomEvent('medai_sync_hospital_access', {
          detail: { hospital_id: hospId, is_active: false, is_deleted: true },
        })
      );

      return data;
    } catch (err) {
      console.error('Delete hospital error:', err);
      throw err;
    }
  };

  const deactivateHospital = async (hospId) => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/superadmin/hospitals/${hospId}`, {
        method: 'DELETE',
        headers: { Authorization: token ? `Bearer ${token}` : '' },
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw apiError(err.detail, 'Failed to deactivate hospital.');
      }
      const data = await resp.json();

      if (currentDoctor?.hospital_id === hospId) {
        setCurrentDoctor((prev) => {
          const patched = { ...prev, is_hospital_active: false };
          localStorage.setItem('medai_current_doctor', JSON.stringify(patched));
          return patched;
        });
      }

      try {
        const bc = new BroadcastChannel('medai_hospital_channel');
        bc.postMessage({ type: 'HOSPITAL_DEACTIVATED', hospital_id: hospId });
        bc.close();
      } catch {}

      window.dispatchEvent(
        new CustomEvent('medai_sync_hospital_access', {
          detail: { hospital_id: hospId, is_active: false },
        })
      );

      try {
        localStorage.setItem(
          'medai_hospital_revocation_event',
          JSON.stringify({ hospital_id: hospId, timestamp: Date.now() })
        );
      } catch {}

      return data;
    } catch (err) {
      console.error('Deactivate hospital error:', err);
      throw err;
    }
  };

  const fetchHospitalOps = async (hospId) => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/superadmin/hospitals/${hospId}/ops`, {
        headers: { Authorization: token ? `Bearer ${token}` : '' },
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw apiError(err.detail, 'Failed to fetch hospital operational telemetry.');
      }
      return await resp.json();
    } catch (err) {
      console.error('Fetch hospital ops error:', err);
      throw err;
    }
  };

  const fetchHospitalFeatures = async (hospId) => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/superadmin/hospitals/${hospId}/features`, {
        headers: { Authorization: token ? `Bearer ${token}` : '' },
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw apiError(err.detail, 'Failed to fetch hospital feature matrix.');
      }
      return await resp.json();
    } catch (err) {
      console.error('Fetch hospital features error:', err);
      throw err;
    }
  };

  const updateHospitalFeatures = async (hospId, featureMatrix) => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/superadmin/hospitals/${hospId}/features`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ feature_matrix: featureMatrix }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw apiError(err.detail, 'Failed to update hospital feature matrix.');
      }
      const data = await resp.json();

      // If active practitioner belongs to this hospital, immediately apply the updated feature matrix
      if (currentDoctor?.hospital_id === hospId) {
        setCurrentDoctor((prev) => {
          const patched = {
            ...prev,
            feature_matrix: data.feature_matrix,
          };
          localStorage.setItem('medai_current_doctor', JSON.stringify(patched));
          return patched;
        });
      }

      // Broadcast to other windows / tabs
      try {
        const bc = new BroadcastChannel('medai_hospital_channel');
        bc.postMessage({ type: 'HOSPITAL_UPDATED', hospital_id: hospId, feature_matrix: data.feature_matrix });
        bc.close();
      } catch {}

      window.dispatchEvent(
        new CustomEvent('medai_sync_hospital_access', {
          detail: { hospital_id: hospId, feature_matrix: data.feature_matrix },
        })
      );

      return data;
    } catch (err) {
      console.error('Update hospital features error:', err);
      throw err;
    }
  };

  const fetchPlatformStats = async () => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/superadmin/platform/stats`, {
        headers: { Authorization: token ? `Bearer ${token}` : '' },
      });
      if (resp.ok) {
        return await resp.json();
      }
    } catch (err) {
      console.error('Failed to fetch platform stats:', err);
    }
    return null;
  };

  const updateAvailabilityStatus = async (newStatus) => {
    if (!currentDoctor?.id) return;
    const optimisticDoctor = { ...currentDoctor, availability_status: newStatus };
    setCurrentDoctor(optimisticDoctor);
    localStorage.setItem('medai_current_doctor', JSON.stringify(optimisticDoctor));
    setDoctors((prev) =>
      prev.map((d) => (d.id === currentDoctor.id ? { ...d, availability_status: newStatus } : d))
    );

    try {
      const resp = await fetch(`${API_BASE}/api/v1/auth/doctors/${currentDoctor.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ availability_status: newStatus }),
      });
      if (resp.ok) {
        const updated = await resp.json();
        setCurrentDoctor(updated);
        localStorage.setItem('medai_current_doctor', JSON.stringify(updated));
        setDoctors((prev) =>
          prev.map((d) => (d.id === updated.id ? updated : d))
        );
        return updated;
      }
    } catch (err) {
      console.error('Failed to update doctor availability status on server:', err);
    }
    return optimisticDoctor;
  };

  return (
    <AuthContext.Provider
      value={{
        currentDoctor,
        token,
        role,
        hospitalId,
        availabilityStatus,
        isSuperAdmin,
        isAdmin,
        isDoctor,
        isReceptionist,
        doctors,
        isLoading,
        authError,
        clearAuthError: () => setAuthError(null),
        login,
        register,
        addStaffMember,
        logout,
        switchDoctorQuick,
        updateDoctorProfile,
        deleteDoctor,
        updateAvailabilityStatus,
        hasPermission,
        hasModuleAccess,
        canAccess,
        hasFeature: canAccess,
        syncHospitalAccess,
        hospitalModules,
        hospitalTier,
        hospitalName,
        isHospitalActive,
        refreshDoctors: fetchDoctors,
        fetchHospitals,
        fetchHospitalOps,
        fetchHospitalFeatures,
        updateHospitalFeatures,
        onboardHospital,
        updateHospital,
        deactivateHospital,
        deleteHospital,
        fetchPlatformStats,
        isRealtimeConnected,
        broadcastPatientCall,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
