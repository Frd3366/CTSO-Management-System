import { apiClient } from '../api/client';

export const CUSTOM_AGENTS_STORAGE_KEY = 'ctso_cms_custom_agents';
export const CUSTOM_AGENTS_UPDATED_EVENT = 'cms_custom_agents_updated';
export const DEFAULT_CUSTOM_AGENTS: string[] = [];

export const cleanAgentList = (agents: unknown[]): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of agents) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
};

export const getStoredAgents = (): string[] => {
  try {
    const saved = localStorage.getItem(CUSTOM_AGENTS_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return cleanAgentList(parsed);
      }
    }
  } catch {
    // Ignore malformed localStorage and fall back to empty list
  }
  return [...DEFAULT_CUSTOM_AGENTS];
};

export const syncServerAgents = (agents: string[]): void => {
  try {
    const clean = cleanAgentList(agents);
    localStorage.setItem(CUSTOM_AGENTS_STORAGE_KEY, JSON.stringify(clean));
    window.dispatchEvent(new Event(CUSTOM_AGENTS_UPDATED_EVENT));
  } catch {
    // Ignore storage quota / private mode errors
  }
};

export const saveStoredAgents = (agents: string[]): void => {
  const clean = cleanAgentList(agents);
  syncServerAgents(clean);
  apiClient.isBackendAvailable().then((isUp) => {
    if (isUp) {
      apiClient
        .put('/custom-agents', { agents: clean })
        .catch((e) => console.warn('Failed to persist custom agents to backend', e));
    }
  });
};
