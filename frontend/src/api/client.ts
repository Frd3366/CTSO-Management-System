// API Client for CTSO Management System
export const API_BASE = (import.meta.env.BASE_URL || '/').replace(/\/$/, '') + '/api';

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  try {
    const token = localStorage.getItem('ctso_cms_token');
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  } catch {
    // Ignore localStorage access restrictions
  }
  return headers;
}

let _healthCache: { ok: boolean; checkedAt: number } | null = null;
const HEALTH_CACHE_TTL_MS = 15000;
const HEALTH_FAIL_CACHE_TTL_MS = 3000;

export const apiClient = {
  async isBackendAvailable(force = false): Promise<boolean> {
    if (!force && _healthCache) {
      const ttl = _healthCache.ok ? HEALTH_CACHE_TTL_MS : HEALTH_FAIL_CACHE_TTL_MS;
      if (Date.now() - _healthCache.checkedAt < ttl) {
        return _healthCache.ok;
      }
    }
    try {
      const res = await fetch(`${API_BASE}/health?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache'
        },
        signal: AbortSignal.timeout(6000)
      });
      if (!res.ok) {
        _healthCache = { ok: false, checkedAt: Date.now() };
        return false;
      }
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        _healthCache = { ok: false, checkedAt: Date.now() };
        return false;
      }
      const json = await res.json();
      const ok = Boolean(json);
      _healthCache = { ok, checkedAt: Date.now() };
      return ok;
    } catch {
      _healthCache = { ok: false, checkedAt: Date.now() };
      return false;
    }
  },

  async get<T>(endpoint: string, fallback: T): Promise<T> {
    try {
      const sep = endpoint.includes('?') ? '&' : '?';
      const url = `${API_BASE}${endpoint}${sep}_t=${Date.now()}`;
      const res = await fetch(url, {
        cache: 'no-store',
        headers: {
          ...getAuthHeaders(),
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache'
        }
      });
      if (!res.ok) return fallback;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return fallback;
      return await res.json();
    } catch {
      return fallback;
    }
  },

  async getWithEtag<T>(
    endpoint: string,
    etag: string | null,
    fallback: T
  ): Promise<{ status: number; etag: string | null; data: T | null }> {
    try {
      const headers: Record<string, string> = {
        ...getAuthHeaders(),
        'Cache-Control': 'no-cache'
      };
      if (etag) {
        headers['If-None-Match'] = etag;
      }
      const res = await fetch(`${API_BASE}${endpoint}`, {
        cache: 'no-store',
        headers
      });
      if (res.status === 304) {
        return { status: 304, etag: res.headers.get('etag') || etag, data: null };
      }
      if (!res.ok) {
        return { status: res.status, etag: null, data: fallback };
      }
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return { status: res.status, etag: null, data: fallback };
      }
      return {
        status: res.status,
        etag: res.headers.get('etag'),
        data: await res.json()
      };
    } catch {
      return { status: 0, etag: null, data: fallback };
    }
  },

  async post<T = any>(endpoint: string, data: any): Promise<{ success: boolean; status?: number; data?: T; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(data)
      });
      const text = await res.text();
      let json: any = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        return { success: false, status: res.status, error: 'Backend tidak merespons JSON valid. Pastikan server backend berjalan.' };
      }
      if (!res.ok) return { success: false, status: res.status, error: json.detail || 'Request failed' };
      return { success: true, status: res.status, data: json };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  },

  async put<T = any>(endpoint: string, data: any): Promise<{ success: boolean; data?: T; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(data)
      });
      const text = await res.text();
      let json: any = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        return { success: false, error: 'Backend tidak merespons JSON valid.' };
      }
      if (!res.ok) return { success: false, error: json.detail || 'Request failed' };
      return { success: true, data: json };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  },

  async delete(endpoint: string): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      if (!res.ok) return { success: false, error: 'Delete failed' };
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  }
};
