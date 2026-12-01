export const CUSTOM_AGENTS_STORAGE_KEY = 'ctso_cms_custom_agents';
export const CUSTOM_AGENTS_UPDATED_EVENT = 'cms_custom_agents_updated';
export const DEFAULT_CUSTOM_AGENTS = ['Agent 1', 'Agent 2', 'Agent 3', 'Agent 4'];

export const getStoredAgents = (): string[] => {
  try {
    const saved = localStorage.getItem(CUSTOM_AGENTS_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter((item) => item.length > 0);
      }
    }
  } catch {
    // Ignore malformed localStorage and fall back to default agent list
  }
  return [...DEFAULT_CUSTOM_AGENTS];
};

export const saveStoredAgents = (agents: string[]): void => {
  try {
    localStorage.setItem(CUSTOM_AGENTS_STORAGE_KEY, JSON.stringify(agents));
    window.dispatchEvent(new Event(CUSTOM_AGENTS_UPDATED_EVENT));
  } catch {
    // Ignore storage quota / private mode errors
  }
};
