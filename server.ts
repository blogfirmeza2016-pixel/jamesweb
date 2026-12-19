import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import http from 'http';
import os from 'os';

const PORT = Number(process.env.PORT || 3000);
const OLLAMA_HOST = (process.env.OLLAMA_HOST || '127.0.0.1').trim();
const OLLAMA_PORT = Number(process.env.OLLAMA_PORT || 11434);
const DEFAULT_MODEL_ENV = (process.env.JAMES_MODEL || 'james').trim();
const ENV_USERNAME = (process.env.JAMES_USERNAME || '').trim();
const ENV_PASSWORD = (process.env.JAMES_PASSWORD || '').trim();

const SESSION_MS = 7 * 24 * 3600 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const MAX_AUDIT_ENTRIES = 500;
const MAX_MESSAGE_LEN = 8000;

const DATA_DIR = path.resolve(process.cwd(), '.james-data');
fs.mkdirSync(DATA_DIR, { recursive: true });

function dataPath(filename: string): string {
  const safeName = path.basename(filename);
  const resolved = path.resolve(DATA_DIR, safeName);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Caminho de arquivo inválido.');
  }
  return resolved;
}

function readJsonFile<T>(filename: string, fallback: T): T {
  const file = dataPath(filename);
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filename: string, data: unknown): void {
  const file = dataPath(filename);
  const tmp = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

// ---------- Interfaces internas ----------
interface StoredConfig {
  username?: string;
  salt: string;
  hash: string;
  updatedAt: string;
}

interface StoredSettings {
  defaultModel: string;
  temperature: number;
  numCtx: number;
  keepAlive: string;
  systemPrompt: string;
  injectPermissionsContext: boolean;
  maxHistory: number;
}

interface StoredPermission {
  id: string;
  name: string;
  category: string;
  description: string;
  scope: string;
  risk: 'low' | 'medium' | 'high';
  level: 'blocked' | 'confirm' | 'allowed';
  updatedAt: string;
}

interface StoredAutomation {
  id: string;
  name: string;
  description: string;
  category: string;
  trigger: 'manual' | 'daily' | 'startup';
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

interface StoredMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  attachmentName?: string;
  fail?: boolean;
  interrupted?: boolean;
}

interface StoredConversation {
  id: string;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  messages: StoredMessage[];
}

interface StoredAuditEvent {
  id: string;
  timestamp: string;
  category: 'auth' | 'chat' | 'permission' | 'automation' | 'system' | 'settings';
  level: 'info' | 'warning' | 'error';
  action: string;
  detail: string;
  ip?: string;
}

// ---------- Dados iniciais ----------
const NOW_ISO = () => new Date().toISOString();

const DEFAULT_SETTINGS: StoredSettings = {
  defaultModel: DEFAULT_MODEL_ENV,
  temperature: 0.7,
  numCtx: 4096,
  keepAlive: '5m',
  systemPrompt:
    'Você é James Web, um assistente pessoal local em português do Brasil que roda no servidor do usuário (Vostro). Seja claro, objetivo, técnico quando necessário e respeite estritamente as permissões concedidas antes de sugerir qualquer alteração no PC.',
  injectPermissionsContext: true,
  maxHistory: 16,
};

function defaultPermissions(): StoredPermission[] {
  const ts = NOW_ISO();
  return [
    {
      id: 'fs_read',
      name: 'Leitura de arquivos',
      category: 'Sistema de arquivos',
      description: 'Permite consultar pastas, documentos e logs dentro do escopo autorizado.',
      scope: 'C:\\Users\\Documentos',
      risk: 'low',
      level: 'allowed',
      updatedAt: ts,
    },
    {
      id: 'fs_write',
      name: 'Escrita e edição de arquivos',
      category: 'Sistema de arquivos',
      description: 'Permite criar, editar, mover ou organizar arquivos locais.',
      scope: 'C:\\Users\\JamesWorkspace',
      risk: 'high',
      level: 'confirm',
      updatedAt: ts,
    },
    {
      id: 'sys_telemetry',
      name: 'Diagnóstico e telemetria do PC',
      category: 'Sistema operacional',
      description: 'Leitura de CPU, memória RAM, uptime, interfaces de rede e saúde do Ollama.',
      scope: 'Somente leitura',
      risk: 'low',
      level: 'allowed',
      updatedAt: ts,
    },
    {
      id: 'shell_exec',
      name: 'Execução de comandos',
      category: 'Sistema operacional',
      description: 'Execução de scripts e utilitários aprovados pelo usuário no servidor local.',
      scope: 'Scripts allowlist',
      risk: 'high',
      level: 'blocked',
      updatedAt: ts,
    },
    {
      id: 'app_control',
      name: 'Controle de aplicativos',
      category: 'Automação local',
      description: 'Abrir, fechar ou gerenciar serviços e aplicativos do desktop.',
      scope: 'Apps cadastrados',
      risk: 'medium',
      level: 'confirm',
      updatedAt: ts,
    },
    {
      id: 'network_access',
      name: 'Acesso à rede e APIs',
      category: 'Conectividade',
      description: 'Comunicação com serviços na rede local (LAN) e APIs externas liberadas.',
      scope: 'Rede local 192.168.*',
      risk: 'medium',
      level: 'confirm',
      updatedAt: ts,
    },
    {
      id: 'browser_web',
      name: 'Navegador e pesquisa web',
      category: 'Conectividade',
      description: 'Consultar páginas web, documentação e resumir links solicitados.',
      scope: 'Somente sob pedido',
      risk: 'medium',
      level: 'confirm',
      updatedAt: ts,
    },
    {
      id: 'clipboard',
      name: 'Área de transferência',
      category: 'Automação local',
      description: 'Ler ou enviar textos rápidos para a área de transferência do PC.',
      scope: 'Texto simples',
      risk: 'low',
      level: 'blocked',
      updatedAt: ts,
    },
    {
      id: 'scheduled_tasks',
      name: 'Rotinas agendadas',
      category: 'Automação local',
      description: 'Permitir que automações ativas sejam executadas conforme agenda configurada.',
      scope: 'Horários definidos',
      risk: 'medium',
      level: 'confirm',
      updatedAt: ts,
    },
  ];
}

function defaultAutomations(): StoredAutomation[] {
  const ts = NOW_ISO();
  return [
    {
      id: 'auto_sys_summary',
      name: 'Resumo de saúde do servidor',
      description: 'Coleta hostname, sistema operacional, uso de CPU, RAM e tempo de atividade do host atual.',
      category: 'Diagnóstico',
      trigger: 'manual',
      schedule: 'Sob demanda',
      permissionId: 'sys_telemetry',
      actionType: 'system_summary',
      commandPreview: 'internal:telemetry.summary',
      enabled: true,
      lastRunAt: null,
      lastStatus: null,
      lastOutput: null,
      runCount: 0,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'auto_memory_check',
      name: 'Verificação de memória RAM',
      description: 'Inspeciona consumo de memória física e alerta caso ultrapasse 85% de uso.',
      category: 'Desempenho',
      trigger: 'daily',
      schedule: '08:00',
      permissionId: 'sys_telemetry',
      actionType: 'memory_check',
      commandPreview: 'internal:telemetry.memory',
      enabled: true,
      lastRunAt: null,
      lastStatus: null,
      lastOutput: null,
      runCount: 0,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'auto_ollama_probe',
      name: 'Sondagem do serviço Ollama',
      description: 'Testa conectividade local em 127.0.0.1:11434 e lista modelos carregados em memória.',
      category: 'IA Local',
      trigger: 'startup',
      schedule: 'Ao iniciar',
      permissionId: 'sys_telemetry',
      actionType: 'ollama_probe',
      commandPreview: 'internal:ollama.probe',
      enabled: true,
      lastRunAt: null,
      lastStatus: null,
      lastOutput: null,
      runCount: 0,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'auto_network_check',
      name: 'Mapa de interfaces de rede',
      description: 'Lista endereços IPv4 ativos para confirmar o IP de acesso ao James Web na rede local.',
      category: 'Rede',
      trigger: 'manual',
      schedule: 'Sob demanda',
      permissionId: 'sys_telemetry',
      actionType: 'network_check',
      commandPreview: 'internal:telemetry.network',
      enabled: true,
      lastRunAt: null,
      lastStatus: null,
      lastOutput: null,
      runCount: 0,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'auto_backup_preview',
      name: 'Backup da pasta de projetos',
      description: 'Rotina preparada para o conector local sincronizar arquivos de trabalho em diretório seguro.',
      category: 'Arquivos',
      trigger: 'daily',
      schedule: '23:00',
      permissionId: 'fs_write',
      actionType: 'command_preview',
      commandPreview: 'robocopy D:\\Projetos D:\\Backups\\Projetos /MIR /R:2 /W:5',
      enabled: false,
      lastRunAt: null,
      lastStatus: null,
      lastOutput: null,
      runCount: 0,
      createdAt: ts,
      updatedAt: ts,
    },
  ];
}

// ---------- Auditoria ----------
function logAudit(
  category: StoredAuditEvent['category'],
  level: StoredAuditEvent['level'],
  action: string,
  detail: string,
  ip?: string
): void {
  const events = readJsonFile<StoredAuditEvent[]>('audit.json', []);
  events.unshift({
    id: crypto.randomUUID(),
    timestamp: NOW_ISO(),
    category,
    level,
    action,
    detail: detail.slice(0, 500),
    ip,
  });
  if (events.length > MAX_AUDIT_ENTRIES) {
    events.length = MAX_AUDIT_ENTRIES;
  }
  writeJsonFile('audit.json', events);
}

// ---------- Senha & Autenticação ----------
const envPasswordHash = (() => {
  if (!ENV_PASSWORD) return null;
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(ENV_PASSWORD, salt, 64);
  return { salt, hash };
})();

function isPasswordConfigured(): boolean {
  if (envPasswordHash) return true;
  const cfg = readJsonFile<StoredConfig | null>('config.json', null);
  return Boolean(cfg && cfg.salt && cfg.hash);
}

function getConfiguredUsername(): string {
  if (ENV_USERNAME) return ENV_USERNAME;
  const cfg = readJsonFile<StoredConfig | null>('config.json', null);
  return cfg?.username?.trim() || 'admin';
}

function hashPassword(pw: string, username?: string): StoredConfig {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return {
    username: username?.trim() || getConfiguredUsername(),
    salt: salt.toString('hex'),
    hash: hash.toString('hex'),
    updatedAt: NOW_ISO(),
  };
}

function verifyUsername(input: string): boolean {
  const expected = Buffer.from(getConfiguredUsername().toLowerCase(), 'utf8');
  const provided = Buffer.from(String(input || '').trim().toLowerCase(), 'utf8');
  if (expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(expected, provided);
}

function verifyPassword(pw: string): boolean {
  if (typeof pw !== 'string' || !pw || pw.length > 200) return false;
  if (envPasswordHash) {
    const calc = crypto.scryptSync(pw, envPasswordHash.salt, 64);
    return crypto.timingSafeEqual(calc, envPasswordHash.hash);
  }
  const cfg = readJsonFile<StoredConfig | null>('config.json', null);
  if (!cfg || !cfg.salt || !cfg.hash) return false;
  const saltBuf = Buffer.from(cfg.salt, 'hex');
  const hashBuf = Buffer.from(cfg.hash, 'hex');
  const calc = crypto.scryptSync(pw, saltBuf, 64);
  if (calc.length !== hashBuf.length) return false;
  return crypto.timingSafeEqual(calc, hashBuf);
}

// Sessões e limite de tentativas
interface SessionData {
  exp: number;
  createdAt: number;
  ip: string;
}
const sessions = new Map<string, SessionData>();
const attempts = new Map<string, { n: number; until: number }>();
let chatBusy = false;

setInterval(() => {
  const now = Date.now();
  for (const [token, data] of sessions) {
    if (data.exp < now) sessions.delete(token);
  }
  for (const [ip, a] of attempts) {
    if (a.until && a.until < now) attempts.delete(ip);
  }
}, 3600 * 1000).unref();

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'local';
}

function parseBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (/^[a-f0-9]{64}$/.test(token)) return token;
  }
  return null;
}

function parseCookieToken(req: Request): string | null {
  const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}

function extractToken(req: Request): { token: string; source: 'bearer' | 'cookie' } | null {
  const bearer = parseBearerToken(req);
  if (bearer) return { token: bearer, source: 'bearer' };
  const cookie = parseCookieToken(req);
  if (cookie) return { token: cookie, source: 'cookie' };
  return null;
}

function isAuthenticated(req: Request): boolean {
  const found = extractToken(req);
  if (!found) return false;
  const session = sessions.get(found.token);
  if (!session || session.exp < Date.now()) {
    sessions.delete(found.token);
    return false;
  }
  return true;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  return req.secure || (typeof proto === 'string' && proto.includes('https'));
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAge = Math.floor(SESSION_MS / 1000);
  if (isHttpsRequest(req)) {
    res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${maxAge}`);
  } else {
    res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`);
  }
}

function clearSessionCookie(req: Request, res: Response): void {
  if (isHttpsRequest(req)) {
    res.setHeader('Set-Cookie', 'sid=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0');
  } else {
    res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  }
}

function isBlocked(ip: string): boolean {
  const a = attempts.get(ip);
  if (!a) return false;
  if (a.until && a.until > Date.now()) return true;
  if (a.until && a.until <= Date.now()) {
    attempts.delete(ip);
  }
  return false;
}

function recordFailure(ip: string): void {
  const a = attempts.get(ip) || { n: 0, until: 0 };
  a.n += 1;
  if (a.n >= MAX_FAILED_ATTEMPTS) {
    a.until = Date.now() + LOCK_MS;
    a.n = 0;
  }
  attempts.set(ip, a);
}

function verifyCsrfForCookieMutation(req: Request): boolean {
  const found = extractToken(req);
  if (!found || found.source === 'bearer') return true;
  if (req.headers['x-requested-with'] === 'JamesWeb') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host) as string | undefined;
  if (typeof origin === 'string' && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!isAuthenticated(req)) {
    res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
    return;
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !verifyCsrfForCookieMutation(req)) {
    res.status(403).json({ error: 'Origem da requisição não verificada.' });
    return;
  }
  next();
}

// ---------- Amostra real de CPU ----------
let lastCpuTimes = snapshotCpu();
function snapshotCpu(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
  }
  return { idle, total };
}

function measureCpuPercent(): number {
  const now = snapshotCpu();
  const totalDiff = now.total - lastCpuTimes.total;
  const idleDiff = now.idle - lastCpuTimes.idle;
  lastCpuTimes = now;
  if (totalDiff <= 0) return 0;
  return Math.max(0, Math.min(100, Number((((totalDiff - idleDiff) / totalDiff) * 100).toFixed(1))));
}

function getTelemetry() {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = totalBytes - freeBytes;
  const cpus = os.cpus();
  const load = os.loadavg();
  const netIfs = os.networkInterfaces();
  const interfaces: Array<{ name: string; address: string; netmask: string }> = [];
  for (const [name, list] of Object.entries(netIfs)) {
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal) {
        interfaces.push({ name, address: item.address, netmask: item.netmask });
      }
    }
  }
  return {
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    release: os.release(),
    nodeVersion: process.version,
    uptimeSeconds: Math.floor(os.uptime()),
    cpuModel: cpus[0]?.model?.trim() || 'Desconhecido',
    cpuCores: cpus.length,
    cpuUsagePercent: measureCpuPercent(),
    loadAvg: [
      Number(load[0].toFixed(2)),
      Number(load[1].toFixed(2)),
      Number(load[2].toFixed(2)),
    ] as [number, number, number],
    memory: {
      totalBytes,
      usedBytes,
      freeBytes,
      percent: totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0,
    },
    interfaces,
    chatBusy,
    activeSessions: sessions.size,
    timestamp: NOW_ISO(),
  };
}

// ---------- Cliente HTTP seguro para Ollama local ----------
function ollamaGetJson(apiPath: string, timeoutMs = 2500): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: OLLAMA_HOST, port: OLLAMA_PORT, path: apiPath, method: 'GET', timeout: timeoutMs },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          try {
            const raw = Buffer.concat(chunks).toString('utf8');
            if ((res.statusCode || 500) >= 400) {
              reject(new Error(`Ollama HTTP ${res.statusCode}`));
              return;
            }
            resolve(JSON.parse(raw) as Record<string, unknown>);
          } catch {
            reject(new Error('Resposta inválida do Ollama'));
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Tempo limite ao conectar ao Ollama'));
    });
    req.on('error', reject);
    req.end();
  });
}

async function fetchOllamaStatus() {
  const settings = readJsonFile<StoredSettings>('settings.json', DEFAULT_SETTINGS);
  const checkedAt = NOW_ISO();
  try {
    const [tagsRes, psRes] = await Promise.all([
      ollamaGetJson('/api/tags', 2500),
      ollamaGetJson('/api/ps', 2500).catch(() => ({ models: [] })),
    ]);

    const rawModels = Array.isArray(tagsRes.models) ? tagsRes.models : [];
    const models = rawModels.map((m) => {
      const obj = m as Record<string, unknown>;
      const details = (obj.details || {}) as Record<string, unknown>;
      return {
        name: String(obj.name || ''),
        size: Number(obj.size || 0),
        modifiedAt: String(obj.modified_at || ''),
        family: String(details.family || '—'),
        parameterSize: String(details.parameter_size || '—'),
        quantization: String(details.quantization_level || '—'),
      };
    });

    const rawRunning = Array.isArray(psRes.models) ? psRes.models : [];
    const running = rawRunning.map((m) => {
      const obj = m as Record<string, unknown>;
      return {
        name: String(obj.name || ''),
        size: Number(obj.size || 0),
        sizeVram: Number(obj.size_vram || 0),
        expiresAt: String(obj.expires_at || ''),
      };
    });

    return {
      online: true,
      host: OLLAMA_HOST,
      port: OLLAMA_PORT,
      defaultModel: settings.defaultModel || DEFAULT_MODEL_ENV,
      models,
      running,
      checkedAt,
    };
  } catch {
    return {
      online: false,
      host: OLLAMA_HOST,
      port: OLLAMA_PORT,
      defaultModel: settings.defaultModel || DEFAULT_MODEL_ENV,
      models: [],
      running: [],
      error: `Não foi possível falar com o Ollama em ${OLLAMA_HOST}:${OLLAMA_PORT}. Verifique se ele está aberto no Vostro.`,
      checkedAt,
    };
  }
}

function formatBytes(bytes: number): string {
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(bytes / (1024 ** 2)).toFixed(0)} MB`;
}

function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  parts.push(`${h}h`);
  parts.push(`${m}m`);
  return parts.join(' ');
}

// ---------- App Express ----------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.use('/api', express.json({ limit: '256kb' }));

// Inicializar arquivos base caso não existam
if (!fs.existsSync(dataPath('permissions.json'))) {
  writeJsonFile('permissions.json', defaultPermissions());
}
if (!fs.existsSync(dataPath('automations.json'))) {
  writeJsonFile('automations.json', defaultAutomations());
}
if (!fs.existsSync(dataPath('settings.json'))) {
  writeJsonFile('settings.json', DEFAULT_SETTINGS);
}

// ---------- Rotas de Autenticação ----------
app.get('/api/auth/status', (req, res) => {
  res.json({
    configured: isPasswordConfigured(),
    envOverride: Boolean(envPasswordHash),
    authenticated: isAuthenticated(req),
    activeSessions: isAuthenticated(req) ? sessions.size : 0,
    username: isAuthenticated(req) ? getConfiguredUsername() : undefined,
  });
});

app.post('/api/auth/setup', (req, res) => {
  if (envPasswordHash) {
    res.status(409).json({ error: 'A senha já está definida via variável de ambiente JAMES_PASSWORD.' });
    return;
  }
  if (isPasswordConfigured()) {
    res.status(409).json({ error: 'Acesso já configurado anteriormente.' });
    return;
  }
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const confirm = typeof req.body?.confirm === 'string' ? req.body.confirm : '';
  if (username.length < 2 || username.length > 40) {
    res.status(400).json({ error: 'Informe um usuário (2 a 40 caracteres).' });
    return;
  }
  if (password.length < 10) {
    res.status(400).json({ error: 'A senha precisa ter pelo menos 10 caracteres.' });
    return;
  }
  if (password.length > 200) {
    res.status(400).json({ error: 'Senha longa demais.' });
    return;
  }
  if (password !== confirm) {
    res.status(400).json({ error: 'As senhas não conferem.' });
    return;
  }
  const cfg = hashPassword(password, username);
  writeJsonFile('config.json', cfg);

  const ip = getClientIp(req);
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { exp: Date.now() + SESSION_MS, createdAt: Date.now(), ip });
  setSessionCookie(req, res, token);
  logAudit('auth', 'info', 'Acesso inicial configurado', `Usuário: ${username}`, ip);
  res.status(201).json({ ok: true, token });
});

app.post('/api/login', async (req, res) => {
  const ip = getClientIp(req);
  if (isBlocked(ip)) {
    logAudit('auth', 'warning', 'Login bloqueado', 'Muitas tentativas falhas a partir deste IP.', ip);
    res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos.' });
    return;
  }
  if (!isPasswordConfigured()) {
    res.status(400).json({ error: 'Configure o usuário e a senha primeiro.' });
    return;
  }
  const username = typeof req.body?.username === 'string' ? req.body.username : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const userOk = username.length <= 64 && verifyUsername(username);
  const passOk = password.length > 0 && password.length < 200 && verifyPassword(password);
  if (userOk && passOk) {
    attempts.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { exp: Date.now() + SESSION_MS, createdAt: Date.now(), ip });
    setSessionCookie(req, res, token);
    logAudit('auth', 'info', 'Login realizado', `Usuário: ${getConfiguredUsername()}`, ip);
    res.json({ ok: true, token });
    return;
  }
  recordFailure(ip);
  logAudit('auth', 'warning', 'Falha de login', 'Usuário ou senha incorretos.', ip);
  await new Promise((r) => setTimeout(r, 600));
  res.status(401).json({ error: 'Usuário ou senha incorretos.' });
});

app.post('/api/logout', (req, res) => {
  const found = extractToken(req);
  if (found) sessions.delete(found.token);
  clearSessionCookie(req, res);
  if (found) {
    logAudit('auth', 'info', 'Logout realizado', 'Sessão encerrada pelo usuário.', getClientIp(req));
  }
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  const ok = isAuthenticated(req);
  res.status(ok ? 200 : 401).json({ ok });
});

app.post('/api/auth/change-password', requireAuth, (req, res) => {
  if (envPasswordHash) {
    res.status(400).json({
      error: 'A senha é gerenciada pela variável de ambiente JAMES_PASSWORD. Atualize-a nas configurações do servidor.',
    });
    return;
  }
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

  if (!verifyPassword(currentPassword)) {
    logAudit('auth', 'warning', 'Troca de senha negada', 'Senha atual incorreta.', getClientIp(req));
    res.status(401).json({ error: 'A senha atual está incorreta.' });
    return;
  }
  if (newPassword.length < 10) {
    res.status(400).json({ error: 'A nova senha precisa ter pelo menos 10 caracteres.' });
    return;
  }
  if (newPassword !== confirmPassword) {
    res.status(400).json({ error: 'A confirmação da nova senha não confere.' });
    return;
  }
  writeJsonFile('config.json', hashPassword(newPassword));
  // Encerra outras sessões mantendo apenas a sessão atual
  const current = extractToken(req);
  for (const token of sessions.keys()) {
    if (!current || token !== current.token) sessions.delete(token);
  }
  logAudit('auth', 'info', 'Senha alterada', 'Credencial atualizada e demais sessões encerradas.', getClientIp(req));
  res.json({ ok: true });
});

// ---------- Sistema & Ollama ----------
app.get('/api/system/telemetry', requireAuth, (_req, res) => {
  res.json(getTelemetry());
});

app.get('/api/ollama/status', requireAuth, async (_req, res) => {
  res.json(await fetchOllamaStatus());
});

// ---------- Configurações ----------
app.get('/api/settings', requireAuth, (_req, res) => {
  const settings = readJsonFile<StoredSettings>('settings.json', DEFAULT_SETTINGS);
  res.json({ ...DEFAULT_SETTINGS, ...settings });
});

app.put('/api/settings', requireAuth, (req, res) => {
  const current = readJsonFile<StoredSettings>('settings.json', DEFAULT_SETTINGS);
  const body = req.body || {};
  const next: StoredSettings = {
    defaultModel:
      typeof body.defaultModel === 'string' && body.defaultModel.trim()
        ? body.defaultModel.trim().slice(0, 80)
        : current.defaultModel,
    temperature:
      typeof body.temperature === 'number' && Number.isFinite(body.temperature)
        ? Math.max(0, Math.min(2, Number(body.temperature.toFixed(2))))
        : current.temperature,
    numCtx:
      typeof body.numCtx === 'number' && Number.isFinite(body.numCtx)
        ? Math.max(512, Math.min(32768, Math.round(body.numCtx)))
        : current.numCtx,
    keepAlive:
      typeof body.keepAlive === 'string' && /^[0-9]+[smh]$|^0$|^-1$/.test(body.keepAlive.trim())
        ? body.keepAlive.trim()
        : current.keepAlive,
    systemPrompt:
      typeof body.systemPrompt === 'string'
        ? body.systemPrompt.slice(0, 3000)
        : current.systemPrompt,
    injectPermissionsContext:
      typeof body.injectPermissionsContext === 'boolean'
        ? body.injectPermissionsContext
        : current.injectPermissionsContext,
    maxHistory:
      typeof body.maxHistory === 'number' && Number.isFinite(body.maxHistory)
        ? Math.max(4, Math.min(50, Math.round(body.maxHistory)))
        : current.maxHistory,
  };
  writeJsonFile('settings.json', next);
  logAudit('settings', 'info', 'Configurações atualizadas', `Modelo padrão: ${next.defaultModel} · Temperatura: ${next.temperature}`, getClientIp(req));
  res.json(next);
});

// ---------- Permissões ----------
app.get('/api/permissions', requireAuth, (_req, res) => {
  res.json(readJsonFile<StoredPermission[]>('permissions.json', defaultPermissions()));
});

app.put('/api/permissions/:id', requireAuth, (req, res) => {
  const perms = readJsonFile<StoredPermission[]>('permissions.json', defaultPermissions());
  const idx = perms.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Permissão não encontrada.' });
    return;
  }
  const level = req.body?.level;
  const scope = req.body?.scope;
  if (level !== undefined && !['blocked', 'confirm', 'allowed'].includes(level)) {
    res.status(400).json({ error: 'Nível de permissão inválido.' });
    return;
  }
  const updated: StoredPermission = {
    ...perms[idx],
    level: level ?? perms[idx].level,
    scope: typeof scope === 'string' ? scope.trim().slice(0, 120) : perms[idx].scope,
    updatedAt: NOW_ISO(),
  };
  perms[idx] = updated;
  writeJsonFile('permissions.json', perms);

  const labelMap = { blocked: 'Bloqueado', confirm: 'Pedir confirmação', allowed: 'Permitido' };
  logAudit(
    'permission',
    updated.risk === 'high' && updated.level === 'allowed' ? 'warning' : 'info',
    `Permissão alterada: ${updated.name}`,
    `Novo nível: ${labelMap[updated.level]} · Escopo: ${updated.scope}`,
    getClientIp(req)
  );
  res.json(updated);
});

app.post('/api/permissions/lock-all', requireAuth, (req, res) => {
  const perms = readJsonFile<StoredPermission[]>('permissions.json', defaultPermissions());
  const ts = NOW_ISO();
  const next = perms.map((p) =>
    p.id === 'sys_telemetry' ? { ...p, updatedAt: ts } : { ...p, level: 'blocked' as const, updatedAt: ts }
  );
  writeJsonFile('permissions.json', next);
  logAudit('permission', 'warning', 'Bloqueio de segurança ativado', 'Todas as permissões de escrita, comandos e rede foram bloqueadas.', getClientIp(req));
  res.json(next);
});

// ---------- Automações ----------
app.get('/api/automations', requireAuth, (_req, res) => {
  res.json(readJsonFile<StoredAutomation[]>('automations.json', defaultAutomations()));
});

app.post('/api/automations', requireAuth, (req, res) => {
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  if (!name) {
    res.status(400).json({ error: 'Informe um nome para a automação.' });
    return;
  }
  const trigger = ['manual', 'daily', 'startup'].includes(body.trigger) ? body.trigger : 'manual';
  const validActions = ['system_summary', 'memory_check', 'ollama_probe', 'network_check', 'command_preview'];
  const actionType = validActions.includes(body.actionType) ? body.actionType : 'command_preview';
  const list = readJsonFile<StoredAutomation[]>('automations.json', defaultAutomations());
  const ts = NOW_ISO();
  const item: StoredAutomation = {
    id: `auto_${crypto.randomBytes(6).toString('hex')}`,
    name,
    description: typeof body.description === 'string' ? body.description.trim().slice(0, 300) : '',
    category: typeof body.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 40) : 'Geral',
    trigger,
    schedule: typeof body.schedule === 'string' && body.schedule.trim() ? body.schedule.trim().slice(0, 40) : 'Sob demanda',
    permissionId: typeof body.permissionId === 'string' && body.permissionId.trim() ? body.permissionId.trim() : 'sys_telemetry',
    actionType,
    commandPreview: typeof body.commandPreview === 'string' ? body.commandPreview.trim().slice(0, 240) : 'internal:custom',
    enabled: body.enabled !== false,
    lastRunAt: null,
    lastStatus: null,
    lastOutput: null,
    runCount: 0,
    createdAt: ts,
    updatedAt: ts,
  };
  list.unshift(item);
  writeJsonFile('automations.json', list);
  logAudit('automation', 'info', `Automação criada: ${item.name}`, `Gatilho: ${item.trigger} · Permissão: ${item.permissionId}`, getClientIp(req));
  res.status(201).json(item);
});

app.put('/api/automations/:id', requireAuth, (req, res) => {
  const list = readJsonFile<StoredAutomation[]>('automations.json', defaultAutomations());
  const idx = list.findIndex((a) => a.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Automação não encontrada.' });
    return;
  }
  const current = list[idx];
  const body = req.body || {};
  const trigger = ['manual', 'daily', 'startup'].includes(body.trigger) ? body.trigger : current.trigger;
  const updated: StoredAutomation = {
    ...current,
    name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : current.name,
    description: typeof body.description === 'string' ? body.description.trim().slice(0, 300) : current.description,
    category: typeof body.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 40) : current.category,
    trigger,
    schedule: typeof body.schedule === 'string' && body.schedule.trim() ? body.schedule.trim().slice(0, 40) : current.schedule,
    permissionId: typeof body.permissionId === 'string' && body.permissionId.trim() ? body.permissionId.trim() : current.permissionId,
    commandPreview: typeof body.commandPreview === 'string' ? body.commandPreview.trim().slice(0, 240) : current.commandPreview,
    enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
    updatedAt: NOW_ISO(),
  };
  list[idx] = updated;
  writeJsonFile('automations.json', list);
  logAudit('automation', 'info', `Automação atualizada: ${updated.name}`, `Status: ${updated.enabled ? 'Ativa' : 'Pausada'}`, getClientIp(req));
  res.json(updated);
});

app.delete('/api/automations/:id', requireAuth, (req, res) => {
  const list = readJsonFile<StoredAutomation[]>('automations.json', defaultAutomations());
  const idx = list.findIndex((a) => a.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Automação não encontrada.' });
    return;
  }
  const [removed] = list.splice(idx, 1);
  writeJsonFile('automations.json', list);
  logAudit('automation', 'info', `Automação removida: ${removed.name}`, 'Excluída da biblioteca.', getClientIp(req));
  res.json({ ok: true });
});

app.post('/api/automations/:id/run', requireAuth, async (req, res) => {
  const list = readJsonFile<StoredAutomation[]>('automations.json', defaultAutomations());
  const idx = list.findIndex((a) => a.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Automação não encontrada.' });
    return;
  }
  const item = list[idx];
  const perms = readJsonFile<StoredPermission[]>('permissions.json', defaultPermissions());
  const perm = perms.find((p) => p.id === item.permissionId);

  if (perm && perm.level === 'blocked') {
    item.lastRunAt = NOW_ISO();
    item.lastStatus = 'blocked';
    item.lastOutput = `Execução bloqueada pela permissão "${perm.name}".`;
    list[idx] = item;
    writeJsonFile('automations.json', list);
    logAudit('automation', 'warning', `Automação bloqueada: ${item.name}`, `Permissão "${perm.name}" está em modo Bloqueado.`, getClientIp(req));
    res.status(403).json({
      ok: false,
      error: item.lastOutput,
      automation: item,
    });
    return;
  }

  if (perm && perm.level === 'confirm' && req.body?.confirmed !== true) {
    res.json({
      ok: false,
      needsConfirmation: true,
      permissionName: perm.name,
      permissionLevel: perm.level,
    });
    return;
  }

  let output = '';
  const status: 'ok' | 'error' = 'ok';
  if (item.actionType === 'system_summary') {
    const t = getTelemetry();
    output = [
      `Host: ${t.hostname} (${t.platform} ${t.arch})`,
      `CPU: ${t.cpuUsagePercent}% · ${t.cpuCores} núcleos (${t.cpuModel})`,
      `Memória: ${formatBytes(t.memory.usedBytes)} / ${formatBytes(t.memory.totalBytes)} (${t.memory.percent}%)`,
      `Uptime: ${formatUptime(t.uptimeSeconds)} · Node ${t.nodeVersion}`,
    ].join('\n');
  } else if (item.actionType === 'memory_check') {
    const t = getTelemetry();
    const alert = t.memory.percent >= 85 ? 'ATENÇÃO: uso acima de 85%.' : 'Consumo dentro da faixa normal.';
    output = `RAM usada: ${formatBytes(t.memory.usedBytes)} (${t.memory.percent}%)\nRAM livre: ${formatBytes(t.memory.freeBytes)}\nStatus: ${alert}`;
  } else if (item.actionType === 'ollama_probe') {
    const o = await fetchOllamaStatus();
    if (o.online) {
      output = `Ollama online em ${o.host}:${o.port}\nModelos instalados: ${o.models.length}\nCarregados agora: ${o.running.length ? o.running.map((r) => r.name).join(', ') : 'nenhum'}`;
    } else {
      output = `Ollama offline em ${o.host}:${o.port}\nDetalhe: ${o.error}`;
    }
  } else if (item.actionType === 'network_check') {
    const t = getTelemetry();
    if (t.interfaces.length === 0) {
      output = 'Nenhuma interface IPv4 externa detectada.';
    } else {
      output = t.interfaces.map((i) => `${i.name}: http://${i.address}:${PORT} (máscara ${i.netmask})`).join('\n');
    }
  } else {
    output = `Pré-visualização validada (sem execução direta no sistema):\n${item.commandPreview}\nConecte o agente local no Vostro para disparar comandos externos autorizados.`;
  }

  item.lastRunAt = NOW_ISO();
  item.lastStatus = status;
  item.lastOutput = output;
  item.runCount += 1;
  list[idx] = item;
  writeJsonFile('automations.json', list);

  logAudit('automation', 'info', `Automação executada: ${item.name}`, output.split('\n')[0], getClientIp(req));
  res.json({ ok: true, output, automation: item });
});

// ---------- Conversas ----------
app.get('/api/conversations', requireAuth, (_req, res) => {
  const list = readJsonFile<StoredConversation[]>('conversations.json', []);
  const summaries = list
    .map((c) => ({
      id: c.id,
      title: c.title,
      model: c.model,
      messageCount: c.messages.length,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json(summaries);
});

app.get('/api/conversations/:id', requireAuth, (req, res) => {
  const list = readJsonFile<StoredConversation[]>('conversations.json', []);
  const conv = list.find((c) => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversa não encontrada.' });
    return;
  }
  res.json({ ...conv, messageCount: conv.messages.length });
});

app.post('/api/conversations', requireAuth, (req, res) => {
  const settings = readJsonFile<StoredSettings>('settings.json', DEFAULT_SETTINGS);
  const ts = NOW_ISO();
  const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim().slice(0, 80) : 'Nova conversa';
  const model = typeof req.body?.model === 'string' && req.body.model.trim() ? req.body.model.trim().slice(0, 80) : settings.defaultModel;
  const conv: StoredConversation = {
    id: crypto.randomUUID(),
    title,
    model,
    createdAt: ts,
    updatedAt: ts,
    messages: [],
  };
  const list = readJsonFile<StoredConversation[]>('conversations.json', []);
  list.unshift(conv);
  writeJsonFile('conversations.json', list);
  res.status(201).json({ ...conv, messageCount: 0 });
});

app.patch('/api/conversations/:id', requireAuth, (req, res) => {
  const list = readJsonFile<StoredConversation[]>('conversations.json', []);
  const idx = list.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Conversa não encontrada.' });
    return;
  }
  if (typeof req.body?.title === 'string' && req.body.title.trim()) {
    list[idx].title = req.body.title.trim().slice(0, 80);
  }
  if (typeof req.body?.model === 'string' && req.body.model.trim()) {
    list[idx].model = req.body.model.trim().slice(0, 80);
  }
  list[idx].updatedAt = NOW_ISO();
  writeJsonFile('conversations.json', list);
  res.json({ ...list[idx], messageCount: list[idx].messages.length });
});

app.delete('/api/conversations/:id', requireAuth, (req, res) => {
  const list = readJsonFile<StoredConversation[]>('conversations.json', []);
  const idx = list.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Conversa não encontrada.' });
    return;
  }
  const [removed] = list.splice(idx, 1);
  writeJsonFile('conversations.json', list);
  logAudit('chat', 'info', 'Conversa excluída', removed.title, getClientIp(req));
  res.json({ ok: true });
});

// ---------- Chat Streaming com Ollama ----------
app.post('/api/chat', requireAuth, (req, res) => {
  if (chatBusy) {
    res.status(429).json({ error: 'O James está respondendo outra pergunta. Tente em instantes.' });
    return;
  }

  const settings = { ...DEFAULT_SETTINGS, ...readJsonFile<StoredSettings>('settings.json', DEFAULT_SETTINGS) };
  const body = req.body || {};
  const model =
    typeof body.model === 'string' && body.model.trim()
      ? body.model.trim().slice(0, 80)
      : settings.defaultModel;
  const conversationId = typeof body.conversationId === 'string' ? body.conversationId.trim() : '';
  const attachmentName = typeof body.attachmentName === 'string' ? body.attachmentName.trim().slice(0, 120) : undefined;

  const incomingMessages = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m: unknown) => {
      if (!m || typeof m !== 'object') return false;
      const obj = m as Record<string, unknown>;
      return (obj.role === 'user' || obj.role === 'assistant') && typeof obj.content === 'string';
    })
    .map((m: { role: 'user' | 'assistant'; content: string }) => ({
      role: m.role,
      content: m.content.slice(0, MAX_MESSAGE_LEN),
    }))
    .slice(-settings.maxHistory);

  if (!incomingMessages.length || incomingMessages[incomingMessages.length - 1].role !== 'user') {
    res.status(400).json({ error: 'Mensagem vazia.' });
    return;
  }

  // Montar system prompt com contexto real de permissões (se habilitado)
  const systemParts: string[] = [];
  if (settings.systemPrompt.trim()) {
    systemParts.push(settings.systemPrompt.trim());
  }
  if (settings.injectPermissionsContext) {
    const perms = readJsonFile<StoredPermission[]>('permissions.json', defaultPermissions());
    const allowed = perms.filter((p) => p.level === 'allowed').map((p) => p.name);
    const confirm = perms.filter((p) => p.level === 'confirm').map((p) => p.name);
    const blocked = perms.filter((p) => p.level === 'blocked').map((p) => p.name);
    systemParts.push(
      `Estado atual das permissões no servidor:\n- Permitido: ${allowed.join(', ') || 'nenhuma'}\n- Pedir confirmação: ${confirm.join(', ') || 'nenhuma'}\n- Bloqueado: ${blocked.join(', ') || 'nenhuma'}`
    );
  }

  const ollamaMessages = [
    ...(systemParts.length ? [{ role: 'system', content: systemParts.join('\n\n') }] : []),
    ...incomingMessages,
  ];

  const userLastContent = incomingMessages[incomingMessages.length - 1].content;
  let savedConv: StoredConversation | null = null;
  if (conversationId) {
    const convs = readJsonFile<StoredConversation[]>('conversations.json', []);
    const conv = convs.find((c) => c.id === conversationId);
    if (conv) {
      if (conv.messages.length === 0) {
        conv.title = userLastContent.replace(/\s+/g, ' ').slice(0, 56) || 'Nova conversa';
      }
      conv.model = model;
      conv.messages.push({
        id: crypto.randomUUID(),
        role: 'user',
        content: userLastContent,
        createdAt: NOW_ISO(),
        attachmentName,
      });
      conv.updatedAt = NOW_ISO();
      writeJsonFile('conversations.json', convs);
      savedConv = conv;
    }
  }

  const saveAssistantReply = (content: string, flags?: { fail?: boolean; interrupted?: boolean }) => {
    if (!savedConv) return;
    const convs = readJsonFile<StoredConversation[]>('conversations.json', []);
    const conv = convs.find((c) => c.id === savedConv!.id);
    if (!conv) return;
    conv.messages.push({
      id: crypto.randomUUID(),
      role: 'assistant',
      content,
      createdAt: NOW_ISO(),
      fail: flags?.fail,
      interrupted: flags?.interrupted,
    });
    conv.updatedAt = NOW_ISO();
    writeJsonFile('conversations.json', convs);
  };

  chatBusy = true;
  let mine = true;
  let accumulated = '';
  let lineBuf = '';
  let finished = false;
  const release = () => {
    if (mine) {
      mine = false;
      chatBusy = false;
    }
  };

  const payload = JSON.stringify({
    model,
    messages: ollamaMessages,
    stream: true,
    keep_alive: settings.keepAlive,
    options: {
      temperature: settings.temperature,
      num_ctx: settings.numCtx,
    },
  });

  const up = http.request(
    {
      host: OLLAMA_HOST,
      port: OLLAMA_PORT,
      path: '/api/chat',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      },
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 200, {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
      });

      upstreamRes.on('data', (chunk: Buffer) => {
        res.write(chunk);
        lineBuf += chunk.toString('utf8');
        const lines = lineBuf.split('\n');
        lineBuf = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const parsed = JSON.parse(line) as { message?: { content?: string } };
            if (parsed.message?.content) {
              accumulated += parsed.message.content;
            }
          } catch {
            // Ignora linha parcial
          }
        }
      });

      upstreamRes.on('end', () => {
        finished = true;
        if (accumulated) {
          saveAssistantReply(accumulated);
        }
        release();
        res.end();
      });
    }
  );

  up.on('error', () => {
    finished = true;
    release();
    const errMsg = `Não consegui falar com o Ollama em ${OLLAMA_HOST}:${OLLAMA_PORT}. Ele está aberto no Vostro?`;
    logAudit('chat', 'error', 'Ollama inacessível', errMsg, getClientIp(req));
    saveAssistantReply(errMsg, { fail: true });
    if (!res.headersSent) {
      res.status(502).json({ error: errMsg });
    } else {
      res.end();
    }
  });

  res.on('close', () => {
    if (!finished) {
      up.destroy();
      if (accumulated) {
        saveAssistantReply(`${accumulated} [interrompido]`, { interrupted: true });
      }
      release();
    }
  });

  up.write(payload);
  up.end();
});

// ---------- Auditoria ----------
app.get('/api/audit', requireAuth, (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  let events = readJsonFile<StoredAuditEvent[]>('audit.json', []);
  if (category && category !== 'all') {
    events = events.filter((e) => e.category === category);
  }
  if (q) {
    events = events.filter(
      (e) =>
        e.action.toLowerCase().includes(q) ||
        e.detail.toLowerCase().includes(q) ||
        (e.ip || '').toLowerCase().includes(q)
    );
  }
  res.json(events);
});

app.delete('/api/audit', requireAuth, (req, res) => {
  writeJsonFile('audit.json', []);
  logAudit('system', 'info', 'Histórico limpo', 'O log de atividade foi reiniciado pelo usuário.', getClientIp(req));
  res.json({ ok: true });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Rota não encontrada.' });
});

// ---------- Vite / Static ----------
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`James Web em http://0.0.0.0:${PORT}`);
    console.log(`Ollama alvo: http://${OLLAMA_HOST}:${OLLAMA_PORT} (modelo: ${DEFAULT_MODEL_ENV})`);
  });
}

startServer().catch((err) => {
  console.error('Erro ao iniciar James Web:', err);
  process.exit(1);
});
