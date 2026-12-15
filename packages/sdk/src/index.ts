export * from './protocol.js';
import type { HostInfo, Workspace, Directory, DirectoryMatchResult, SessionInfo, SessionPreview, RuntimeSnapshot, RuntimeDelta, HostEvent, Interaction, PluginPanel, TranscriptMessage, OpenSessionInput, SubmitInput, Receipt, Device, Scope, FilePage, FileContent, ResolvedFileInfo, WorkspaceDiff, AuthProvider, ResourceCatalog, ResourceDocument, ResourceVersion, ConfigurationInfo, ConfigurationSaveInput, ApiKeyInfo, AuthMethodsInfo, AuthSecurityInfo, TotpSetupInfo, HostNetworkConfig, HostNetworkStatus } from './protocol.js';

/** Apply a HostEvent onto an existing RuntimeSnapshot without dropping unpatched fields. */
export function applyRuntimeEvent(snapshot: RuntimeSnapshot, event: HostEvent): RuntimeSnapshot {
  if (event.type === 'snapshot') return event.data as RuntimeSnapshot;
  if (event.type === 'state') {
    const patch = event.data as Partial<RuntimeSnapshot>;
    return { ...snapshot, ...patch, seq: event.seq };
  }
  if (event.type === 'delta') {
    const delta = event.data as RuntimeDelta;
    const next: RuntimeSnapshot = { ...snapshot, ...(delta.patch ?? {}), seq: event.seq };
    if (delta.messagesFrom !== undefined && delta.messagesReplace) {
      const messages = snapshot.messages.slice(0, delta.messagesFrom);
      messages.push(...delta.messagesReplace);
      next.messages = messages;
    }
    if (delta.treeFrom !== undefined && delta.treeAppend) {
      const tree = snapshot.tree.slice(0, delta.treeFrom);
      tree.push(...delta.treeAppend);
      next.tree = tree;
    }
    if (delta.leafId !== undefined) next.leafId = delta.leafId;
    return next;
  }
  if (event.type === 'interaction') {
    const item = event.data as Interaction;
    return { ...snapshot, interactions: [...snapshot.interactions.filter(i => i.id !== item.id), item] };
  }
  if (event.type === 'interaction_resolved') {
    const { id } = event.data as { id: string };
    return { ...snapshot, interactions: snapshot.interactions.filter(i => i.id !== id) };
  }
  if (event.type === 'plugins') {
    return { ...snapshot, panels: event.data as PluginPanel[] };
  }
  if (event.type === 'pi') {
    const data = event.data as { type?: string; message?: TranscriptMessage };
    if (data.type === 'agent_start') return { ...snapshot, streaming: true, status: 'running' };
    if (data.type === 'agent_settled') return { ...snapshot, streaming: false, status: 'idle' };
    if (data.message && ['message_start', 'message_update', 'message_end'].includes(String(data.type))) {
      const item = data.message;
      const messages = [...snapshot.messages];
      const index = messages.findIndex(m => m.role === item.role && m.timestamp === item.timestamp && m.toolCallId === item.toolCallId);
      if (index < 0) messages.push(item);
      else messages[index] = item;
      return { ...snapshot, messages };
    }
  }
  return snapshot;
}

export class WorkbenchError extends Error {
  constructor(public code: string, message: string, public details?: unknown) { super(message); this.name = 'WorkbenchError'; }
}
export interface ClientOptions { baseUrl?: string; token?: string; fetch?: typeof fetch }
function requestId(){return globalThis.crypto.randomUUID?.() ?? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');}
export function createWorkbenchClient(options: ClientOptions = {}) { return new WorkbenchClient(options); }
export class WorkbenchClient {
  readonly baseUrl: string;
  private token?: string;
  private fetcher: typeof fetch;
  private snapshotCache = new Map<string, RuntimeSnapshot>();
  constructor(options: ClientOptions = {}) { this.baseUrl = (options.baseUrl ?? '').replace(/\/$/, ''); this.token = options.token; this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis); }
  private rememberSnapshot(snapshot: RuntimeSnapshot) {
    if (this.snapshotCache.size > 16 && !this.snapshotCache.has(snapshot.id)) {
      const oldest = this.snapshotCache.keys().next().value;
      if (oldest) this.snapshotCache.delete(oldest);
    }
    this.snapshotCache.set(snapshot.id, snapshot);
    return snapshot;
  }
  async request<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
    const response = await this.fetcher(this.baseUrl + '/api/v1' + path, { method, credentials: 'include', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(this.token ? { authorization: 'Bearer ' + this.token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new WorkbenchError(data.error?.code ?? 'HTTP_ERROR', data.error?.message ?? 'HTTP ' + response.status, data.error?.details);
    return data as T;
  }
  async connect(credential: string, name = 'Browser') { const result = await this.request<{device: Device; token: string}>('/connect', { credential, name }); this.token = result.token; return result; }
  async connectWithPassword(password: string, totp?: string, name = 'Browser') { const result = await this.request<{device: Device; token: string}>('/connect', { password, ...(totp ? { totp } : {}), name }); this.token = result.token; return result; }
  async authMethods() { return this.request<AuthMethodsInfo>('/auth/methods'); }
  async logout() { await this.request('/logout', {}); this.token = undefined; }
  host = {
    describe: () => this.request<HostInfo>('/host'),
    network: () => this.request<HostNetworkStatus>('/host/network'),
    saveNetwork: (config: Partial<HostNetworkConfig>) => this.request<HostNetworkStatus>('/host/network', config),
    preferences: () => this.request<{recent: Workspace[]; settings: Record<string, unknown>}>('/preferences'),
    savePreferences: (settings: Record<string, unknown>) => this.request('/preferences', { settings }),
  };
  workspaces = {
    browse: (path?: string) => this.request<Directory>('/directories' + (path ? '?path=' + encodeURIComponent(path) : '')),
    match: (name: string, entries: string[], hintPath?: string) => this.request<DirectoryMatchResult>('/directories/match', {name, entries, hintPath}),
    open: (path: string) => this.request<Workspace>('/workspaces', {path}),
    recent: () => this.request<Workspace[]>('/workspaces'),
  };
  sessions = {
    rename: (ref: string, name: string, modified?: string) => this.request<SessionInfo>('/sessions/' + encodeURIComponent(ref), {name, modified}),
    list: (workspaceId?: string, query = '') => this.request<SessionInfo[]>('/sessions?workspaceId=' + encodeURIComponent(workspaceId ?? '') + '&q=' + encodeURIComponent(query)),
    preview: (ref: string) => this.request<SessionPreview>('/sessions/' + encodeURIComponent(ref)),
    open: async (input: OpenSessionInput) => this.rememberSnapshot(await this.request<RuntimeSnapshot>('/runtimes', input)),
    snapshot: async (id: string) => this.rememberSnapshot(await this.request<RuntimeSnapshot>('/runtimes/' + id)),
    cached: (id: string) => this.snapshotCache.get(id),
    release: async (id: string) => { const res = await this.request('/runtimes/' + id, undefined, 'DELETE'); this.snapshotCache.delete(id); return res; },
    exportHtmlUrl: (id: string) => this.baseUrl + '/api/v1/runtimes/' + encodeURIComponent(id) + '/export',
    newSession: (id: string) => this.sessions.command(id, 'newSession'),
    clone: (id: string) => this.sessions.command(id, 'clone'),
    label: (id: string, entryId: string, label?: string) => this.sessions.command(id, 'label', {entryId, label}),
    command: (runtimeId: string, action: string, args: Record<string, unknown> = {}, commandId: string = requestId()) => this.request<Receipt>('/runtimes/' + runtimeId + '/commands', {action, args, requestId:commandId}),
  };
  execution = { submit: ({runtimeId, requestId, ...args}: SubmitInput) => this.sessions.command(runtimeId, 'prompt', args, requestId), abort: (id: string) => this.sessions.command(id, 'abort'), clearQueue: (id: string) => this.sessions.command(id, 'clearQueue'), bash: (id: string, command: string, excludeFromContext = false) => this.sessions.command(id, 'bash', {command, excludeFromContext}), abortBash: (id: string) => this.sessions.command(id, 'abortBash'), abortRetry: (id: string) => this.sessions.command(id, 'abortRetry'), setModel: (id: string, model: string) => this.sessions.command(id, 'model', {model}), cycleModel: (id: string, direction: 'forward' | 'backward' = 'forward') => this.sessions.command(id, 'cycleModel', {direction}), setThinking: (id: string, thinking: string) => this.sessions.command(id, 'thinking', {thinking}), cycleThinking: (id: string) => this.sessions.command(id, 'cycleThinking'), setTools: (id: string, tools: string[]) => this.sessions.command(id, 'setTools', {tools}) };
  interactions = {
    respond: (runtimeId: string, id: string, value?: string | boolean) => this.request('/runtimes/' + runtimeId + '/interactions/' + id, {value}),
    sendKey: (runtimeId: string, id: string, key: string) => this.request('/runtimes/' + runtimeId + '/interactions/' + id, {key}),
  };
  devices = {
    list: () => this.request<Device[]>('/devices'),
    pair: (scopes: Scope[], name?: string) => this.request<{code: string; expiresAt: number}>('/devices/pairing', {scopes, name}),
    revoke: (id: string) => this.request('/devices/' + id, undefined, 'DELETE'),
    security: () => this.request<AuthSecurityInfo>('/auth/security'),
    setPassword: (newPassword: string, currentPassword?: string) => this.request<AuthSecurityInfo>('/auth/password', {newPassword, ...(currentPassword !== undefined ? {currentPassword} : {})}),
    setupTotp: () => this.request<TotpSetupInfo>('/auth/totp/setup', {}),
    verifyTotp: (code: string) => this.request<AuthSecurityInfo>('/auth/totp/verify', {code}),
    disableTotp: () => this.request<AuthSecurityInfo>('/auth/totp/disable', {}),
    createKey: (name: string, scopes: Scope[]) => this.request<ApiKeyInfo & { key: string }>('/auth/keys', {name, scopes}),
    revokeKey: (id: string) => this.request('/auth/keys/' + encodeURIComponent(id), undefined, 'DELETE'),
  };
  files = { list: (workspaceId: string, path = '') => this.request<FilePage>('/files?workspaceId=' + workspaceId + '&path=' + encodeURIComponent(path)), read: (workspaceId: string, path: string) => this.request<FileContent>('/file?workspaceId=' + workspaceId + '&path=' + encodeURIComponent(path)), diff: (workspaceId: string, path?: string) => this.request<WorkspaceDiff>('/diff?workspaceId=' + encodeURIComponent(workspaceId) + (path ? '&path=' + encodeURIComponent(path) : '')), resolve: (workspaceId: string, paths: string[]) => this.request<ResolvedFileInfo[]>('/files/resolve', { workspaceId, paths }) };
  resources = {
    list: (workspaceId: string, runtimeId?: string) => this.request<ResourceCatalog>('/resources?workspaceId=' + encodeURIComponent(workspaceId) + (runtimeId ? '&runtimeId=' + encodeURIComponent(runtimeId) : '')),
    read: (workspaceId: string, id: string) => this.request<ResourceDocument>('/resources/' + encodeURIComponent(id) + '?workspaceId=' + encodeURIComponent(workspaceId)),
    save: (workspaceId: string, id: string, content: string, revision: string) => this.request<ResourceDocument>('/resources/' + encodeURIComponent(id), {workspaceId, content, revision}),
    createSkill: (workspaceId: string, sourceId: string, name: string) => this.request<ResourceDocument>('/resources/skills', {workspaceId, sourceId, name}),
    setEnabled: (workspaceId: string, id: string, enabled: boolean) => this.request<ResourceCatalog>('/resources/' + encodeURIComponent(id) + '/enabled', {workspaceId, enabled}),
    versions: (workspaceId: string, id: string) => this.request<ResourceVersion[]>('/resources/' + encodeURIComponent(id) + '/versions?workspaceId=' + encodeURIComponent(workspaceId)),
    restore: (workspaceId: string, id: string, versionId: string, revision: string) => this.request<ResourceDocument>('/resources/' + encodeURIComponent(id) + '/restore', {workspaceId, versionId, revision}),
  };
  configuration = {
    describe: (workspaceId: string) => this.request<ConfigurationInfo>('/configuration?workspaceId=' + encodeURIComponent(workspaceId)),
    saveDefaults: (workspaceId: string, defaults: ConfigurationSaveInput) => this.request<ConfigurationInfo>('/configuration', {workspaceId, ...defaults}),
    setKey: (workspaceId: string, provider: string, key: string) => this.request<ConfigurationInfo>('/configuration/key', {workspaceId, provider, key}),
    setExtensionEnabled: (workspaceId: string, path: string, enabled: boolean) => this.request<ConfigurationInfo>('/configuration/extensions', {workspaceId, path, enabled}),
  };
  auth = { list: (id: string) => this.request<AuthProvider[]>('/runtimes/' + id + '/auth'), setKey: (id: string, provider: string, key: string) => this.sessions.command(id, 'apiKey', {provider, key}), login: (id: string, provider: string) => this.sessions.command(id, 'login', {provider}), logout: (id: string, provider: string) => this.sessions.command(id, 'logout', {provider}) };
  subscribe(runtimeId: string, listener: (event: HostEvent) => void, onConnection?: (connected: boolean) => void, initialCursor?: string) {
    let stopped = false; let socket: WebSocket | undefined; let timer: ReturnType<typeof setTimeout> | undefined; let cursor = initialCursor ?? ''; let attempts = 0; let connecting = false;
    const connect = async () => {
      if (stopped || connecting) return;
      connecting = true;
      try {
        const {ticket} = await this.request<{ticket: string}>('/events/ticket', {});
        if (stopped) return;
        const base = this.baseUrl || globalThis.location?.origin;
        if (!base) throw new WorkbenchError('BASE_URL_REQUIRED', 'Set baseUrl outside a browser');
        const url = new URL(base + '/api/v1/events'); url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'; url.searchParams.set('runtimeId', runtimeId); url.searchParams.set('ticket', ticket); if (cursor) url.searchParams.set('cursor', cursor);
        socket = new WebSocket(url);
        socket.onopen = () => { connecting = false; if(stopped){socket?.close();return;} attempts = 0; onConnection?.(true); };
        socket.onmessage = (message) => {
          if(stopped)return;
          const event = JSON.parse(String(message.data)) as HostEvent;
          cursor = event.streamId + ':' + event.seq;
          const cached = this.snapshotCache.get(runtimeId);
          if (event.type === 'snapshot') this.rememberSnapshot(event.data as RuntimeSnapshot);
          else if (cached) this.snapshotCache.set(runtimeId, applyRuntimeEvent(cached, event));
          listener(event);
        };
        socket.onclose = retry;
        socket.onerror = () => socket?.close();
      } catch { retry(); }
      finally { connecting = false; }
    };
    const retry = () => {
      connecting = false;
      if (stopped) return;
      onConnection?.(false);
      clearTimeout(timer);
      timer = setTimeout(() => { void connect(); }, Math.min(800 * 2 ** attempts++, 12000));
    };
    const nudge = () => {
      if (stopped) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) {
        clearTimeout(timer);
        attempts = 0;
        void connect();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', nudge);
      document?.addEventListener('visibilitychange', nudge);
    }
    void connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', nudge);
        document?.removeEventListener('visibilitychange', nudge);
      }
      socket?.close();
    };
  }
}
