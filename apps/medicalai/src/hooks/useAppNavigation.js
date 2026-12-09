import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getRoleDashboardPath, getStoredUserRole } from '../utils/roleUtils';

/**
 * Universal Navigation Adapter for MedicalAI.
 * Translates existing tab navigation calls into proper browser history pushes.
 */
export function useAppNavigation() {
  const navigate = useNavigate();
  const { currentDoctor } = useAuth();

  const handleNavigate = (tabId, options = {}) => {
    switch (tabId) {
      case 'dashboard':
        navigate('/dashboard');
        break;

      case 'patients': {
        const pId = options.patientId || options.patient?.id || options.patient?.patient_id;
        if (pId) {
          navigate(`/patients/${pId}`, { state: { patient: options.patient } });
        } else {
          navigate('/patients');
        }
        break;
      }

      case 'scans':
      case 'radiology': {
        const params = new URLSearchParams();
        if (options.department) params.set('dept', options.department);
        const pId =
          options.patientId ||
          options.patient?.patient_id ||
          options.patient?.patientId ||
          options.patient?.id;
        if (pId) params.set('patientId', pId);
        const sId = options.scanId || options.scan_id || options.patient?.scan_id;
        if (sId) params.set('scanId', sId);
        const query = params.toString() ? `?${params.toString()}` : '';
        navigate(`/radiology${query}`, { state: { patient: options.patient } });
        break;
      }

      case 'reception':
        navigate('/reception');
        break;

      case 'admin':
        navigate('/admin');
        break;

      case 'admin_overview':
        navigate('/admin?tab=overview');
        break;

      case 'admin_doctors':
        navigate('/admin?tab=doctors');
        break;

      case 'admin_receptionists':
        navigate('/admin?tab=receptionists');
        break;

      case 'admin_patients':
        navigate('/admin?tab=patients');
        break;

      case 'admin_prescription_studio':
        navigate('/admin?tab=prescription_studio');
        break;

      case 'superadmin':
        navigate('/superadmin');
        break;

      case 'settings':
        navigate('/settings');
        break;

      case 'overview':
      default: {
        const role = currentDoctor?.role || getStoredUserRole();
        navigate(getRoleDashboardPath(role));
        break;
      }
    }
  };

  return { handleNavigate, navigate };
}

export default useAppNavigation;
