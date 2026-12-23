async function request(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: options.body instanceof FormData
      ? options.headers
      : { 'Content-Type': 'application/json', ...options.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(body.detail || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

export const api = {
  me: () => request('/api/auth/me'),
  login: (username, password) => request('/api/auth/login', {
    method: 'POST', body: JSON.stringify({ username, password }),
  }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  scores: () => request('/api/scores'),
  upload: (form) => request('/api/scores', { method: 'POST', body: form }),
  update: (id, values) => request(`/api/scores/${id}`, {
    method: 'PATCH', body: JSON.stringify(values),
  }),
  remove: (id) => request(`/api/scores/${id}`, { method: 'DELETE' }),
  annotations: (id) => request(`/api/scores/${id}/annotations`),
  saveAnnotations: (id, page, strokes) => request(`/api/scores/${id}/annotations/${page}`, {
    method: 'PUT', body: JSON.stringify({ strokes }),
  }),
};
