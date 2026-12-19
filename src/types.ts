export type NavSection = 'chat' | 'system' | 'permissions' | 'automations' | 'activity';

export type PermissionLevel = 'blocked' | 'confirm' | 'allowed';
export type RiskLevel = 'low' | 'medium' | 'high';
export type AutomationTrigger = 'manual' | 'daily' | 'startup';
export type AuditCategory = 'auth' | 'chat' | 'permission' | 'automation' | 'system' | 'settings';
export type AuditLevel = 'info' | 'warning' | 'error';

export interface AuthStatus {
  configured: boolean;
  envOverride: boolean;
  authenticated: boolean;
  activeSessions: number;
  username?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  attachmentName?: string;
  wait?: boolean;
  fail?: boolean;
  interrupted?: boolean;
}

export interface ConversationSummary {
  id: string;
  title: string;
  model: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Conversation extends ConversationSummary {
  messages: ChatMessage[];
}

export interface JamesSettings {
  defaultModel: string;
  temperature: number;
  numCtx: number;
  keepAlive: string;
  systemPrompt: string;
  injectPermissionsContext: boolean;
  maxHistory: number;
}

export interface PermissionRule {
  id: string;
  name: string;
  category: string;
  description: string;
  scope: string;
  risk: RiskLevel;
  level: PermissionLevel;
  updatedAt: string;
}

export interface AutomationItem {
  id: string;
  name: string;
  description: string;
  category: string;
  trigger: AutomationTrigger;
  schedule: string;
  permissionId: string;
  actionType: 'system_summary' | 'memory_check' | 'ollama_probe' | 'network_check' | 'command_preview';
  commandPreview: string;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: 'ok' | 'blocked' | 'error' | null;
  lastOutput: string | null;
  runCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  category: AuditCategory;
  level: AuditLevel;
  action: string;
  detail: string;
  ip?: string;
}

export interface OllamaModelInfo {
  name: string;
  size: number;
  modifiedAt: string;
  family: string;
  parameterSize: string;
  quantization: string;
}

export interface OllamaRunningModel {
  name: string;
  size: number;
  sizeVram: number;
  expiresAt: string;
}

export interface OllamaStatus {
  online: boolean;
  host: string;
  port: number;
  defaultModel: string;
  models: OllamaModelInfo[];
  running: OllamaRunningModel[];
  error?: string;
  checkedAt: string;
}

export interface SystemTelemetry {
  hostname: string;
  platform: string;
  arch: string;
  release: string;
  nodeVersion: string;
  uptimeSeconds: number;
  cpuModel: string;
  cpuCores: number;
  cpuUsagePercent: number;
  loadAvg: [number, number, number];
  memory: {
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    percent: number;
  };
  interfaces: Array<{
    name: string;
    address: string;
    netmask: string;
  }>;
  chatBusy: boolean;
  activeSessions: number;
  timestamp: string;
}

export interface AutomationRunResult {
  ok: boolean;
  needsConfirmation?: boolean;
  permissionName?: string;
  permissionLevel?: PermissionLevel;
  output?: string;
  error?: string;
  automation?: AutomationItem;
}
