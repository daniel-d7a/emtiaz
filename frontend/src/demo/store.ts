import { useSyncExternalStore } from 'react';
import type { Session, SessionUser } from '../../../shared/api';
import { createDemoSeed, type DemoRole, type DemoState } from './seed';

const LEGACY_DEMO_STORAGE_KEY = 'emtyaz:demo:state:v1';
export const DEMO_STORAGE_KEY = 'emtyaz:demo:state:v2';

type Listener = () => void;
const listeners = new Set<Listener>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeDemo(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage;
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return null;
}

function migrateLegacyDemoState(storage: Storage): DemoState | null {
  const legacyRaw = storage.getItem(LEGACY_DEMO_STORAGE_KEY);
  if (!legacyRaw) return null;
  let role: DemoRole = 'TEACHER';
  try {
    const parsed = JSON.parse(legacyRaw) as { activeRole?: DemoRole };
    if (
      parsed.activeRole === 'TEACHER' ||
      parsed.activeRole === 'STUDENT' ||
      parsed.activeRole === 'PARENT'
    ) {
      role = parsed.activeRole;
    }
  } catch {
    // Ignore malformed legacy state and reseed with default role.
  }
  const fresh = createDemoSeed(role);
  storage.removeItem(LEGACY_DEMO_STORAGE_KEY);
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(fresh));
  emitChange();
  return fresh;
}

export function isDemoMode(): boolean {
  const storage = getStorage();
  if (!storage) return false;
  if (storage.getItem(DEMO_STORAGE_KEY) !== null) return true;
  return migrateLegacyDemoState(storage) !== null;
}

export function loadDemoState(): DemoState | null {
  const storage = getStorage();
  if (!storage) return null;
  const raw = storage.getItem(DEMO_STORAGE_KEY);
  if (!raw) return migrateLegacyDemoState(storage);
  try {
    const parsed = JSON.parse(raw) as DemoState;
    if (parsed && parsed.version === 1) {
      return parsed;
    }
  } catch {
    // Corrupted state — reseed cleanly.
  }
  const fresh = createDemoSeed('TEACHER');
  saveDemoState(fresh);
  return fresh;
}

export function saveDemoState(state: DemoState): void {
  const storage = getStorage();
  if (!storage) return;
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  emitChange();
}

export function getDemoRole(): DemoRole | null {
  return loadDemoState()?.activeRole ?? null;
}

export function enterDemo(role: DemoRole = 'TEACHER'): DemoState {
  const existing = loadDemoState();
  if (existing) {
    if (existing.activeRole !== role) {
      const updated = { ...existing, activeRole: role };
      saveDemoState(updated);
      return updated;
    }
    emitChange();
    return existing;
  }
  const seeded = createDemoSeed(role);
  saveDemoState(seeded);
  return seeded;
}

export function switchDemoRole(role: DemoRole): DemoState {
  const current = loadDemoState();
  if (!current) {
    return enterDemo(role);
  }
  const next: DemoState = { ...current, activeRole: role };
  saveDemoState(next);
  return next;
}

export function resetDemo(): DemoState {
  const currentRole = getDemoRole() ?? 'TEACHER';
  const fresh = createDemoSeed(currentRole);
  saveDemoState(fresh);
  return fresh;
}

export function exitDemo(): void {
  const storage = getStorage();
  if (!storage) return;
  storage.removeItem(LEGACY_DEMO_STORAGE_KEY);
  storage.removeItem(DEMO_STORAGE_KEY);
  emitChange();
}

export function getDemoUser(state: DemoState): SessionUser {
  if (state.activeRole === 'TEACHER') {
    const t = state.teacher;
    return {
      id: t.id,
      name: t.name,
      email: t.email,
      role: 'TEACHER',
      subjectCategoryId: t.subjectCategoryId,
      emailVerified: t.emailVerified,
      phoneNumber: t.phoneNumber,
      landingSlug: t.landingSlug,
      mustChangePassword: false,
      country: t.country,
      courseFocus: t.courseFocus,
      onboardingCompletedAt: t.onboardingCompletedAt,
      image: null,
    };
  }
  if (state.activeRole === 'PARENT') {
    const p = state.parent;
    return {
      id: p.id,
      name: p.name,
      email: p.email,
      role: 'PARENT',
      emailVerified: p.emailVerified,
      phoneNumber: p.phoneNumber,
      mustChangePassword: false,
      country: p.country,
      onboardingCompletedAt: p.onboardingCompletedAt,
      image: null,
    };
  }
  const student =
    state.students.find((s) => s.id === state.activeStudentId) ?? state.students[0];
  return {
    id: student.id,
    name: student.name,
    email: student.email,
    role: 'STUDENT',
    emailVerified: true,
    phoneNumber: student.phoneNumber,
    gradeId: student.gradeId,
    mustChangePassword: false,
    country: 'OTHER',
    onboardingCompletedAt: state.teacher.onboardingCompletedAt,
    monitoringCode: student.monitoringCode,
    image: null,
  };
}

export function getDemoSession(explicitState?: DemoState | null): Session {
  const state = explicitState ?? loadDemoState();
  if (!state) return null;
  const user = getDemoUser(state);
  return {
    user,
    session: { id: 'demo-session', userId: user.id },
  };
}

function getSnapshot(): string {
  const storage = getStorage();
  if (!storage) return '';
  const raw = storage.getItem(DEMO_STORAGE_KEY);
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw) as { activeRole?: string };
    return `1:${parsed.activeRole ?? ''}`;
  } catch {
    return '1:';
  }
}

export function useDemoStatus(): { active: boolean; role: DemoRole | null } {
  const snap = useSyncExternalStore(subscribeDemo, getSnapshot, () => '');
  if (!snap) return { active: false, role: null };
  const role = snap.split(':')[1] as DemoRole | undefined;
  return {
    active: true,
    role: role === 'TEACHER' || role === 'STUDENT' || role === 'PARENT' ? role : 'TEACHER',
  };
}
