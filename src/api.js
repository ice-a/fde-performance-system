const API_ROOT = '/api'

async function request(path, options = {}) {
  const response = await fetch(`${API_ROOT}${path}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  })

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error(`服务器响应异常（${response.status}）`)
  }

  if (!response.ok || payload?.error) {
    throw new Error(payload?.error || `请求失败（${response.status}）`)
  }
  return payload?.data
}

const query = (params = {}) => {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, value)
  })
  const suffix = search.toString()
  return suffix ? `?${suffix}` : ''
}

export const api = {
  health: () => request('/health'),
  config: () => request('/config'),
  employees: (params) => request(`/employees${query(params)}`),
  updateEmployee: (id, body) => request(`/employees/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  employeePerformance: (id, params) => request(`/employees/${id}/performance${query(params)}`),
  employeeJson: (id) => api.download(`/employees/${id}/export.json`),
  projects: (params) => request(`/projects${query(params)}`),
  projectOptions: () => request('/project-options'),
  project: (id) => request(`/projects/${id}`),
  createProject: (body) => request('/projects', { method: 'POST', body: JSON.stringify(body) }),
  updateProject: (id, body) => request(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteProject: (id) => request(`/projects/${id}`, { method: 'DELETE' }),
  projectJson: (id) => api.download(`/projects/${id}/export.json`),
  summaryJson: (id) => api.download(`/projects/${id}/summary.json`),
  updateStatus: (id, status) => request(`/projects/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }) }),
  results: (projectId) => request(`/projects/${projectId}/results`),
  projectAnalysis: (projectId) => request(`/projects/${projectId}/analysis`),
  updateResult: (id, body) => request(`/results/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  tasks: (projectId) => request(`/projects/${projectId}/tasks`),
  createTask: (projectId, body) => request(`/projects/${projectId}/tasks`, { method: 'POST', body: JSON.stringify(body) }),
  updateTask: (id, body) => request(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteTask: (id) => request(`/tasks/${id}`, { method: 'DELETE' }),
  weekly: (projectId) => request(`/projects/${projectId}/weekly`),
  createWeekly: (projectId, body) => request(`/projects/${projectId}/weekly`, { method: 'POST', body: JSON.stringify(body) }),
  updateWeekly: (id, body) => request(`/weekly/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteWeekly: (id) => request(`/weekly/${id}`, { method: 'DELETE' }),
  updateWeeklyBatch: (body) => request('/weekly/batch', { method: 'PUT', body: JSON.stringify(body) }),
  importWeeklyPreview: (body) => request('/imports/weekly/preview', { method: 'POST', body: JSON.stringify(body) }),
  importWeeklyCommit: (body) => request('/imports/weekly/commit', { method: 'POST', body: JSON.stringify(body) }),
  downloadJsonTemplate: (projectId) => api.download(`/imports/weekly/template.json${query({ project_id: projectId })}`),
  monthlyArchives: () => request('/months'),
  monthlyArchive: (year, month) => request(`/months/${year}/${month}`),
  storageStatus: () => request('/storage/status'),
  validateStorage: () => request('/storage/validate'),
  backupStorage: () => request('/storage/backup', { method: 'POST' }),
  globalWeekly: (params) => request(`/weekly${query(params)}`),
  scoringRules: (params) => request(`/scoring-rules${query(params)}`),
  industryTemplates: () => request('/industry-templates'),
  monthlyReport: (params) => request(`/reports/monthly${query(params)}`),
  annualReport: (params) => request(`/reports/annual${query(params)}`),
  trendReport: (params) => request(`/reports/trend${query(params)}`),
  async download(path, filename) {
    const response = await fetch(`${API_ROOT}${path}`)
    if (!response.ok) {
      let message = `下载失败（${response.status}）`
      try {
        const payload = await response.json()
        message = payload?.error || message
      } catch {
        // 下载端点失败时保留状态码提示
      }
      throw new Error(message)
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename || response.headers.get('Content-Disposition')?.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i)?.[1] || 'download.json'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }
}

export default api
