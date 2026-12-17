import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import type { LabId, Mode, ProjectData } from '../model/types';
import { createDefaultProject } from '../model/defaultProject';
import { loadStoredProject, saveStoredProject } from '../storage/db';

export type InspectorTab = 'properties' | 'tests' | 'energy';
export type ToastTone = 'info' | 'success' | 'warning' | 'error';
export type SaveStatus = 'loading' | 'saving' | 'saved' | 'error';

export interface ToastMessage {
  id: string;
  message: string;
  tone: ToastTone;
}

export interface UiState {
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  traceOpen: boolean;
  libraryOpen: boolean;
  challengesOpen: boolean;
  leftRailToolsOpen: boolean;
  labReloadToken: number;
}

interface StoreValue {
  project: ProjectData;
  loaded: boolean;
  saveStatus: SaveStatus;
  lastSavedAt?: number;
  storageError?: string;
  toasts: ToastMessage[];
  ui: UiState;
  updateProject: (updater: (project: ProjectData) => ProjectData) => void;
  replaceProject: (project: ProjectData) => Promise<void>;
  navigate: (lab: LabId) => void;
  setMode: (mode: Mode) => void;
  setUi: (partial: Partial<UiState>) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  toggleInspector: () => void;
  saveNow: () => Promise<void>;
  toast: (message: string, tone?: ToastTone) => void;
  dismissToast: (id: string) => void;
  markVisited: (lab: LabId) => void;
  completeLab: (lab: LabId) => void;
  setPrediction: (lab: LabId, answerIndex: number, correct: boolean) => void;
  reloadLab: () => void;
}

const StoreContext = createContext<StoreValue | null>(null);

function initialUi(): UiState {
  const wide = typeof window !== 'undefined' ? window.innerWidth >= 1100 : true;
  return {
    inspectorOpen: wide,
    inspectorTab: 'properties',
    traceOpen: wide,
    libraryOpen: false,
    challengesOpen: false,
    leftRailToolsOpen: false,
    labReloadToken: 0
  };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [project, setProjectState] = useState<ProjectData>(() => createDefaultProject());
  const [loaded, setLoaded] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('loading');
  const [lastSavedAt, setLastSavedAt] = useState<number | undefined>(undefined);
  const [storageError, setStorageError] = useState<string | undefined>(undefined);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [ui, setUiState] = useState<UiState>(initialUi);
  const skipNextSave = useRef(true);
  const toastCounter = useRef(0);
  const saveTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await loadStoredProject();
      if (cancelled) return;
      if (result.project) {
        setProjectState(result.project);
        setLastSavedAt(result.project.updatedAt);
        skipNextSave.current = true;
        setSaveStatus('saved');
      } else {
        skipNextSave.current = true;
        setSaveStatus('saved');
      }
      if (result.error) {
        setStorageError(result.error);
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }
    setSaveStatus('saving');
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void (async () => {
        try {
          await saveStoredProject(project);
          setLastSavedAt(Date.now());
          setSaveStatus('saved');
          setStorageError(undefined);
        } catch (error) {
          setSaveStatus('error');
          const message = error instanceof Error ? error.message : 'Autosave failed.';
          setStorageError(message);
        }
      })();
    }, 450);
    return () => window.clearTimeout(saveTimer.current);
  }, [project, loaded]);

  const updateProject = useCallback((updater: (current: ProjectData) => ProjectData) => {
    setProjectState((current) => {
      const next = updater(current);
      return { ...next, updatedAt: Date.now() };
    });
  }, []);

  const saveNow = useCallback(async () => {
    window.clearTimeout(saveTimer.current);
    setSaveStatus('saving');
    try {
      await saveStoredProject(project);
      setLastSavedAt(Date.now());
      setSaveStatus('saved');
      setStorageError(undefined);
    } catch (error) {
      setSaveStatus('error');
      setStorageError(error instanceof Error ? error.message : 'Save failed.');
    }
  }, [project]);

  const replaceProject = useCallback(async (nextProject: ProjectData) => {
    window.clearTimeout(saveTimer.current);
    skipNextSave.current = true;
    setProjectState(nextProject);
    setLoaded(true);
    setSaveStatus('saving');
    try {
      await saveStoredProject(nextProject);
      setLastSavedAt(Date.now());
      setSaveStatus('saved');
      setStorageError(undefined);
    } catch (error) {
      setSaveStatus('error');
      setStorageError(error instanceof Error ? error.message : 'The imported project could not be saved.');
    }
  }, []);

  const navigate = useCallback(
    (lab: LabId) => {
      updateProject((current) => ({
        ...current,
        openLab: lab,
        progress: {
          ...current.progress,
          visited: current.progress.visited.includes(lab)
            ? current.progress.visited
            : [...current.progress.visited, lab]
        }
      }));
    },
    [updateProject]
  );

  const setMode = useCallback(
    (mode: Mode) => {
      updateProject((current) => ({ ...current, mode }));
    },
    [updateProject]
  );

  const setUi = useCallback((partial: Partial<UiState>) => {
    setUiState((current) => ({ ...current, ...partial }));
  }, []);

  const setInspectorTab = useCallback((tab: InspectorTab) => {
    setUiState((current) => ({ ...current, inspectorTab: tab, inspectorOpen: true }));
  }, []);

  const toggleInspector = useCallback(() => {
    setUiState((current) => ({ ...current, inspectorOpen: !current.inspectorOpen }));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      toastCounter.current += 1;
      const id = `toast-${Date.now()}-${toastCounter.current}`;
      setToasts((current) => [...current.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((current) => current.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const markVisited = useCallback(
    (lab: LabId) => {
      updateProject((current) =>
        current.progress.visited.includes(lab)
          ? current
          : { ...current, progress: { ...current.progress, visited: [...current.progress.visited, lab] } }
      );
    },
    [updateProject]
  );

  const completeLab = useCallback(
    (lab: LabId) => {
      updateProject((current) => ({
        ...current,
        progress: {
          ...current.progress,
          visited: current.progress.visited.includes(lab)
            ? current.progress.visited
            : [...current.progress.visited, lab],
          completed: current.progress.completed.includes(lab)
            ? current.progress.completed
            : [...current.progress.completed, lab]
        }
      }));
    },
    [updateProject]
  );

  const reloadLab = useCallback(() => {
    setUiState((current) => ({ ...current, labReloadToken: current.labReloadToken + 1 }));
  }, []);

  const setPrediction = useCallback(
    (lab: LabId, answerIndex: number, correct: boolean) => {
      updateProject((current) => ({
        ...current,
        progress: {
          ...current.progress,
          predictions: {
            ...current.progress.predictions,
            [lab]: { answerIndex, correct, answeredAt: Date.now() }
          }
        }
      }));
    },
    [updateProject]
  );

  const value = useMemo<StoreValue>(
    () => ({
      project,
      loaded,
      saveStatus,
      lastSavedAt,
      storageError,
      toasts,
      ui,
      updateProject,
      replaceProject,
      navigate,
      setMode,
      setUi,
      setInspectorTab,
      toggleInspector,
      saveNow,
      toast,
      dismissToast,
      markVisited,
      completeLab,
      setPrediction,
      reloadLab
    }),
    [
      project,
      loaded,
      saveStatus,
      lastSavedAt,
      storageError,
      toasts,
      ui,
      updateProject,
      replaceProject,
      navigate,
      setMode,
      setUi,
      setInspectorTab,
      toggleInspector,
      saveNow,
      toast,
      dismissToast,
      markVisited,
      completeLab,
      setPrediction,
      reloadLab
    ]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore must be used inside StoreProvider');
  return value;
}
