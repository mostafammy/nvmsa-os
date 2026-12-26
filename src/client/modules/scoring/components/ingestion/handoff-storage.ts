import type { IngestAnalyzeResponse, IngestCommitDecision } from '@shared/types';

const DRAFT_KEY = 'nvmsa:scoring:ingest:draft:v1';
const HANDOFF_KEY = 'nvmsa:scoring:ingest:handoff:v1';

export interface StoredIngestionDraft {
  analysis: IngestAnalyzeResponse;
  decisions: Record<string, IngestCommitDecision>;
  reason: string;
  savedAt: string;
}

interface StoredHandoffPayload {
  analysis: IngestAnalyzeResponse;
  savedAt: string;
}

function getSessionStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      return null;
    }
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isValidAnalysis(value: unknown): value is IngestAnalyzeResponse {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.source === 'string' &&
    Array.isArray(record.items) &&
    Boolean(record.summary && typeof record.summary === 'object')
  );
}

function isValidDraft(value: unknown): value is StoredIngestionDraft {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    isValidAnalysis(record.analysis) &&
    Boolean(record.decisions && typeof record.decisions === 'object' && !Array.isArray(record.decisions)) &&
    typeof record.reason === 'string' &&
    typeof record.savedAt === 'string'
  );
}

function saveDraft(draft: StoredIngestionDraft): boolean {
  const storage = getSessionStorage();
  if (!storage) return false;
  try {
    storage.setItem(DRAFT_KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

function loadDraft(): StoredIngestionDraft | null {
  const storage = getSessionStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidDraft(parsed)) {
      storage.removeItem(DRAFT_KEY);
      return null;
    }
    return parsed;
  } catch {
    try {
      storage.removeItem(DRAFT_KEY);
    } catch {
      // Ignore cleanup errors (private mode / blocked storage).
    }
    return null;
  }
}

function clearDraft(): void {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    storage.removeItem(DRAFT_KEY);
  } catch {
    // Ignore storage removal errors (private mode / blocked storage).
  }
}

function saveHandoff(analysis: IngestAnalyzeResponse): boolean {
  const storage = getSessionStorage();
  if (!storage) return false;
  const payload: StoredHandoffPayload = {
    analysis,
    savedAt: new Date().toISOString(),
  };
  try {
    storage.setItem(HANDOFF_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function consumeHandoff(): IngestAnalyzeResponse | null {
  const storage = getSessionStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    storage.removeItem(HANDOFF_KEY);
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    if (!isValidAnalysis(record.analysis)) return null;
    return record.analysis;
  } catch {
    try {
      storage.removeItem(HANDOFF_KEY);
    } catch {
      // Ignore cleanup errors.
    }
    return null;
  }
}

export const ingestionDraftStorage = {
  saveDraft,
  loadDraft,
  clearDraft,
  saveHandoff,
  consumeHandoff,
};
