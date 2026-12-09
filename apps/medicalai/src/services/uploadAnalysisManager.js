/**
 * Persistent Upload & AI Analysis Background Manager
 * 
 * Guarantees that study uploads and multi-modal AI inference:
 * 1. Remain active and immune when modals/drawers are closed.
 * 2. Persist across page refreshes (F5) via localStorage + backend status polling.
 * 3. Can ONLY be cancelled if the user explicitly clicks the "Cancel Analysis" button.
 */

const STORAGE_KEY = 'medai_active_analysis_tasks';
const API_BASE = 'http://127.0.0.1:8001';

class UploadAnalysisManager {
  constructor() {
    this.tasks = new Map();
    this.activeControllers = new Map();
    this.subscribers = new Set();
    this.pollingInterval = null;
    this.loadFromStorage();
    this.setupWindowEvents();
  }

  loadFromStorage() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const now = Date.now();
          parsed.forEach((t) => {
            // Keep tasks newer than 24 hours
            if (now - (t.startedAt || 0) < 24 * 60 * 60 * 1000) {
              this.tasks.set(t.id, t);
            }
          });
        }
      }
    } catch (e) {
      console.warn('[UploadAnalysisManager] Failed to load tasks from storage:', e);
    }
  }

  saveToStorage() {
    try {
      const arr = Array.from(this.tasks.values());
      localStorage.setItem(STORAGE_KEY, JSON.stringify(arr));
      this.notifySubscribers();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('medai_analysis_task_updated'));
      }
    } catch (e) {
      console.warn('[UploadAnalysisManager] Failed to persist tasks to storage:', e);
    }
  }

  setupWindowEvents() {
    if (typeof window === 'undefined') return;

    // React to tasks updated in other tabs or components
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY) {
        this.loadFromStorage();
        this.notifySubscribers();
      }
    });

    // Start background polling recovery on focus
    window.addEventListener('focus', () => {
      this.recoverAndPollActiveTasks();
    });
  }

  subscribe(callback) {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  notifySubscribers() {
    const all = Array.from(this.tasks.values());
    this.subscribers.forEach((cb) => {
      try {
        cb(all);
      } catch (err) {
        console.error('[UploadAnalysisManager] Subscriber error:', err);
      }
    });
  }

  getAllTasks() {
    return Array.from(this.tasks.values());
  }

  matchesPatientId(taskPid, queryId) {
    if (!taskPid || !queryId) return false;
    const a = String(taskPid).trim().toLowerCase();
    const b = String(queryId).trim().toLowerCase();
    if (a === b) return true;
    const stripA = a.replace(/^(?:pt|pat|p|patient)-/i, '');
    const stripB = b.replace(/^(?:pt|pat|p|patient)-/i, '');
    return Boolean(stripA && stripB && stripA === stripB);
  }

  getTaskForPatient(patientId) {
    if (!patientId) return null;
    const tasks = Array.from(this.tasks.values())
      .filter((t) => this.matchesPatientId(t.patientId, patientId))
      .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));

    // 1. Return the active running task if any
    const active = tasks.find((t) => t.status === 'uploading' || t.status === 'analyzing');
    if (active) return active;

    // 2. Only return recently completed task (within last 30s) so stale completed badges don't persist on reopen
    const recentCompleted = tasks.find(
      (t) => t.status === 'completed' && t.completedAt && (Date.now() - t.completedAt < 30000)
    );
    if (recentCompleted) return recentCompleted;

    // 3. Return recent error or cancelled task only if within last 15s
    const recentOther = tasks.find(
      (t) => (t.status === 'error' || t.status === 'cancelled') && t.completedAt && (Date.now() - t.completedAt < 15000)
    );
    return recentOther || null;
  }

  isScanAnalyzing(scanId, fileName = null) {
    if (!scanId && !fileName) return false;
    const tasks = Array.from(this.tasks.values());
    return tasks.some((t) => {
      const isRunning = t.status === 'uploading' || t.status === 'analyzing';
      if (!isRunning) return false;
      if (scanId && (t.scanId === scanId || t.id === scanId)) return true;
      if (
        fileName &&
        t.fileName &&
        (t.fileName === fileName || fileName.includes(t.fileName) || t.fileName.includes(fileName))
      ) {
        return true;
      }
      return false;
    });
  }

  isPatientHasActiveTask(patientId) {
    if (!patientId) return false;
    const tasks = Array.from(this.tasks.values());
    return tasks.some((t) => {
      const isRunning = t.status === 'uploading' || t.status === 'analyzing';
      return isRunning && this.matchesPatientId(t.patientId, patientId);
    });
  }

  /**
   * Starts an upload and subsequent AI analysis task that runs in the background
   * independent of any component unmounting.
   */
  async startUploadAndAnalysis({
    patientId,
    patientName,
    age,
    gender,
    modality,
    region,
    clinicalIndication,
    clinicalSymptoms,
    department,
    reportType,
    file,
    doctorId,
    token,
  }) {
    if (!file || !patientId) {
      throw new Error('File and patient ID are required.');
    }

    const taskId = `task_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const isPdf = Boolean(file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf'));
    const isGeneralDoc = isPdf || modality === 'General Reports';

    const abortController = new AbortController();
    this.activeControllers.set(taskId, abortController);

    const task = {
      id: taskId,
      patientId,
      patientName: patientName || 'Patient',
      fileName: file.name,
      fileSize: file.size,
      fileType: file.type,
      modality: modality || (isGeneralDoc ? 'General Reports' : 'X-Ray'),
      region: region || (isGeneralDoc ? 'General / Laboratory Panel' : 'Chest / Thorax (PA View)'),
      department: isGeneralDoc ? 'general' : (department || 'radiology'),
      reportType: isGeneralDoc ? 'General' : (reportType || 'Radiology'),
      scanId: null,
      status: 'uploading',
      progressMsg: isGeneralDoc
        ? 'Uploading clinical report PDF to secure vault...'
        : 'Uploading medical study to PACS storage vault...',
      startedAt: Date.now(),
      completedAt: null,
      error: null,
    };

    this.tasks.set(taskId, task);
    this.saveToStorage();

    // Execute in background
    (async () => {
      try {
        const formData = new FormData();
        formData.append('patient_id', task.patientId);
        formData.append('patient_name', task.patientName);
        if (age !== '' && age !== null && age !== undefined) {
          formData.append('age', String(age));
        }
        if (gender) {
          formData.append('gender', gender);
        }
        formData.append('modality', task.modality);
        formData.append('anatomical_region', task.region);
        formData.append('clinical_indication', clinicalIndication || 'Diagnostic examination');
        if (clinicalSymptoms) {
          formData.append('clinical_symptoms', clinicalSymptoms);
        }
        formData.append('department', task.department);
        formData.append('report_type', task.reportType);

        if (isPdf) {
          formData.append('report_file', file);
        } else {
          formData.append('scan_file', file);
        }
        if (doctorId) {
          formData.append('doctor_id', doctorId);
        }

        const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

        // Phase 1: Upload to storage vault
        const uploadResp = await fetch(`${API_BASE}/api/v1/radiology/upload`, {
          method: 'POST',
          headers: authHeaders,
          body: formData,
          signal: abortController.signal,
        });

        if (!uploadResp.ok) {
          const errJson = await uploadResp.json().catch(() => ({}));
          throw new Error(errJson.detail || 'Failed to upload study to medical vault.');
        }

        const uploadData = await uploadResp.json();
        const scanId = uploadData.scan_id;

        // Update task with scanId and transition to analysis state
        task.scanId = scanId;
        task.status = 'analyzing';
        task.progressMsg = isGeneralDoc
          ? 'MedGemma extracting laboratory panels & synthesizing findings...'
          : 'MedGemma multimodal AI analyzing imaging physics & lesion telemetry...';
        this.saveToStorage();

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('medai_queue_updated'));
        }

        // Phase 2: Trigger AI Multi-Modal Analysis
        const analyzeResp = await fetch(`${API_BASE}/api/v1/radiology/${scanId}/analyze`, {
          method: 'POST',
          headers: authHeaders,
          signal: abortController.signal,
        });

        if (!analyzeResp.ok) {
          const errJson = await analyzeResp.json().catch(() => ({}));
          throw new Error(errJson.detail || 'AI diagnostic analysis returned an error.');
        }

        const analyzeData = await analyzeResp.json();

        // Mark Completed
        task.status = 'completed';
        task.completedAt = Date.now();
        task.progressMsg = isGeneralDoc
          ? 'Clinical laboratory interpretation complete'
          : 'Multimodal AI scan analysis complete';
        task.analysisSummary = {
          modality: analyzeData.modality,
          region: analyzeData.anatomical_region,
          hasRedFlags: Boolean(analyzeData.has_critical_red_flag),
        };
        this.saveToStorage();

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('medai_queue_updated'));
        }
      } catch (err) {
        if (err.name === 'AbortError') {
          task.status = 'cancelled';
          task.progressMsg = 'Upload / Analysis cancelled by clinician';
          task.completedAt = Date.now();
        } else {
          task.status = 'error';
          task.error = err.message || 'Diagnostic intake pipeline failed.';
          task.progressMsg = 'Failed';
        }
        this.saveToStorage();
      } finally {
        this.activeControllers.delete(taskId);
      }
    })();

    return task;
  }

  /**
   * Explicitly cancels an ongoing analysis or upload upon user button click.
   */
  async cancelTask(taskId, token) {
    const task = this.tasks.get(taskId);
    if (!task) return;

    // 1. Abort active browser fetch if running in this session
    const controller = this.activeControllers.get(taskId);
    if (controller) {
      try {
        controller.abort();
      } catch (_) {}
      this.activeControllers.delete(taskId);
    }

    // 2. Call backend cancel endpoint if scan was already registered
    if (task.scanId) {
      try {
        const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
        await fetch(`${API_BASE}/api/v1/radiology/${task.scanId}/cancel`, {
          method: 'POST',
          headers: authHeaders,
        });
      } catch (err) {
        console.warn('[UploadAnalysisManager] Backend cancel warning:', err);
      }
    }

    task.status = 'cancelled';
    task.progressMsg = 'Cancelled by clinician';
    task.completedAt = Date.now();
    this.saveToStorage();

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('medai_queue_updated'));
    }
  }

  /**
   * Dismisses a completed, error, or cancelled task from the view.
   */
  dismissTask(taskId) {
    if (this.tasks.has(taskId)) {
      this.tasks.delete(taskId);
      this.saveToStorage();
    }
  }

  /**
   * Recovers tasks from storage after page refresh and polls backend for their completion.
   */
  recoverAndPollActiveTasks(token) {
    const analyzingTasks = Array.from(this.tasks.values()).filter(
      (t) => t.status === 'analyzing' && t.scanId
    );

    if (analyzingTasks.length === 0) {
      if (this.pollingInterval) {
        clearInterval(this.pollingInterval);
        this.pollingInterval = null;
      }
      return;
    }

    if (this.pollingInterval) return;

    const poll = async () => {
      const active = Array.from(this.tasks.values()).filter(
        (t) => t.status === 'analyzing' && t.scanId
      );

      if (active.length === 0) {
        if (this.pollingInterval) {
          clearInterval(this.pollingInterval);
          this.pollingInterval = null;
        }
        return;
      }

      const authToken = token || (typeof window !== 'undefined' ? localStorage.getItem('medai_auth_token') : null);
      const headers = authToken ? { Authorization: `Bearer ${authToken}` } : {};

      for (const t of active) {
        try {
          const resp = await fetch(`${API_BASE}/api/v1/radiology/${t.scanId}`, { headers });
          if (resp.ok) {
            const scan = await resp.json();
            if (scan.status === 'AWAITING_REVIEW' || scan.status === 'VERIFIED') {
              t.status = 'completed';
              t.progressMsg = 'AI Clinical Synthesis Completed';
              t.completedAt = Date.now();
              t.analysisSummary = {
                modality: scan.modality,
                region: scan.anatomical_region,
                hasRedFlags: scan.has_critical_red_flag,
              };
              this.saveToStorage();
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('medai_queue_updated'));
              }
            } else if (scan.status === 'CANCELLED') {
              t.status = 'cancelled';
              t.progressMsg = 'Cancelled';
              t.completedAt = Date.now();
              this.saveToStorage();
            }
          } else if (resp.status === 404) {
            t.status = 'cancelled';
            t.progressMsg = 'Record removed';
            this.saveToStorage();
          }
        } catch (_) {}
      }
    };

    poll();
    this.pollingInterval = setInterval(poll, 3000);
  }
}

export const uploadAnalysisManager = new UploadAnalysisManager();

// Automatically start polling recovery on script load
if (typeof window !== 'undefined') {
  setTimeout(() => {
    uploadAnalysisManager.recoverAndPollActiveTasks();
  }, 1000);
}

import { useState, useEffect } from 'react';

/**
 * React hook to bind any component to real-time upload and analysis tasks.
 */
export function useUploadAnalysis(patientId = null) {
  const [tasks, setTasks] = useState(() => uploadAnalysisManager.getAllTasks());

  useEffect(() => {
    const unsub = uploadAnalysisManager.subscribe((all) => {
      setTasks(all);
    });
    return unsub;
  }, []);

  const activeTask = patientId ? uploadAnalysisManager.getTaskForPatient(patientId) : null;
  const isRunning = Boolean(activeTask && (activeTask.status === 'uploading' || activeTask.status === 'analyzing'));

  return {
    activeTask,
    isRunning,
    allTasks: tasks,
    startUpload: (payload) => uploadAnalysisManager.startUploadAndAnalysis(payload),
    cancelTask: (taskId, token) => uploadAnalysisManager.cancelTask(taskId, token),
    dismissTask: (taskId) => uploadAnalysisManager.dismissTask(taskId),
  };
}
