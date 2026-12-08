const TOKEN_KEY = 'dentflow_token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token)
  } else {
    localStorage.removeItem(TOKEN_KEY)
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getToken()
  const headers = new Headers(options.headers || {})

  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const res = await fetch(path, { ...options, headers })

  if (res.status === 401) {
    setToken(null)
    if (!path.includes('/api/auth/login')) {
      window.location.reload()
    }
  }

  if (!res.ok) {
    let detail = `請求失敗 (${res.status})`
    try {
      const errData = await res.json()
      if (errData?.detail) {
        detail = typeof errData.detail === 'string' ? errData.detail : JSON.stringify(errData.detail)
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(detail)
  }

  return res.json() as Promise<T>
}

export function getWebSocketUrl(): string {
  const token = getToken() || ''
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`
}
