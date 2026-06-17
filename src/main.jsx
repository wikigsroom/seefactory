import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity,
  BadgeCent,
  Boxes,
  ClipboardList,
  CreditCard,
  Database,
  FileText,
  Flag,
  HandCoins,
  Heart,
  Image,
  LogOut,
  MessageCircle,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  ReceiptText,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Sun,
  Ticket,
  Users,
  WalletCards,
  Workflow,
  X
} from 'lucide-react';
import './styles.css';

const API_BASE = `http://${window.location.hostname || '192.168.31.26'}:18280`;

const sections = [
  ['workflow-purchases', 'Workflow purchases', ReceiptText],
  ['workshop-reports', 'Workshop reports', Flag],
  ['workshop-comments', 'Workshop comments', MessageCircle],
  ['workshop-ratings', 'Workshop ratings', Star],
  ['workshop-favorites', 'Workshop favorites', Heart],
  ['withdraw-orders', 'Withdraw', HandCoins],
  ['coupons', 'Coupons', Ticket],
  ['invite-rewards', 'Invite rewards', BadgeCent],
  ['wallet-holds', 'Wallet holds', WalletCards],
  ['platform-revenue', 'Platform revenue', ReceiptText],
  ['overview', '总览', Activity],
  ['users', '用户', Users],
  ['providers', '模型接入', Database],
  ['provider-models', '上游模型', Boxes],
  ['models', '平台模型', Database],
  ['components', '节点组件', Boxes],
  ['workflows', '工作流', Workflow],
  ['workflow-versions', 'Workflow versions', Workflow],
  ['workflow-run-nodes', 'Run nodes', Activity],
  ['workflow-manifests', 'Workflow manifests', FileText],
  ['playground-sessions', '操练场会话', ClipboardList],
  ['playground-runs', '操练场运行', Activity],
  ['workshop', '创意工坊', ClipboardList],
  ['orders', '充值订单', CreditCard],
  ['payment-refunds', 'Payment refunds', ReceiptText],
  ['billing', '账单流水', WalletCards],
  ['tasks', '任务', Activity],
  ['assets', '资产', Image],
  ['moderation', '审核', ShieldCheck],
  ['settings', '平台设置', SlidersHorizontal],
  ['audit-logs', '审计日志', FileText]
];

const extraSections = [
  ['provider-jobs', '上游任务', Activity]
];

const sectionOrder = [
  'overview',
  'providers',
  'provider-models',
  'models',
  'components',
  'provider-jobs',
  'users',
  'workflows',
  'workflow-versions',
  'workflow-run-nodes',
  'workflow-manifests',
  'playground-sessions',
  'playground-runs',
  'workshop',
  'workflow-purchases',
  'workshop-reports',
  'workshop-comments',
  'workshop-ratings',
  'workshop-favorites',
  'orders',
  'payment-refunds',
  'billing',
  'withdraw-orders',
  'coupons',
  'invite-rewards',
  'wallet-holds',
  'platform-revenue',
  'tasks',
  'assets',
  'moderation',
  'settings',
  'audit-logs'
];

const allSections = [...sections, ...extraSections];
const orderedSections = [
  ...sectionOrder.map((key) => allSections.find(([sectionKey]) => sectionKey === key)).filter(Boolean),
  ...allSections.filter(([key]) => !sectionOrder.includes(key))
];

const modelAccessSteps = [
  {
    title: '接入 Provider',
    body: '配置兼容 QuantumNous/new-api 的 Endpoint、API Key、权重、优先级和健康状态。',
    action: '新增 Provider',
    section: 'providers',
    drawerType: 'createProvider',
    Icon: Database
  },
  {
    title: '同步上游模型',
    body: '从 Provider 拉取原始模型清单，确认可用状态，并绑定到平台模型能力。',
    action: '查看上游模型',
    section: 'provider-models',
    Icon: Boxes
  },
  {
    title: '配置平台模型',
    body: '维护文生文、图生文、文生图、文生视频、图生视频的价格、状态和调度 Provider。',
    action: '新增平台模型',
    section: 'models',
    drawerType: 'createModel',
    Icon: Database
  },
  {
    title: '开放节点组件',
    body: '把平台模型能力封装为无代码 workflow 画布可拖拽的基础节点。',
    action: '管理节点组件',
    section: 'components',
    Icon: Workflow
  }
];

const defaultPage = { items: [], page: 1, pageSize: 20, total: 0, totalPages: 1, q: '', status: 'all', role: 'all' };

const resourceConfig = {
  'workflow-purchases': {
    title: 'Workflow purchases',
    description: 'Paid workflow purchase records with 15% platform commission and creator income.',
    statusOptions: ['paid', 'refunded', 'cancelled'],
    columns: ['id', 'workshop_item_id', 'workflow_id', 'buyer_user_id', 'creator_user_id', 'amount_cents', 'platform_fee_cents', 'creator_income_cents', 'status', 'created_at']
  },
  'workshop-reports': {
    title: 'Workshop reports',
    description: 'User reports for workshop items. Admin can accept reports and hide or remove items.',
    statusOptions: ['pending', 'accepted', 'rejected'],
    columns: ['id', 'workshop_item_id', 'reporter_user_id', 'reason', 'status', 'admin_note', 'created_at']
  },
  'workshop-comments': {
    title: 'Workshop comments',
    description: 'Visible, hidden, and removed workshop comments.',
    statusOptions: ['visible', 'hidden', 'removed'],
    columns: ['id', 'workshop_item_id', 'user_id', 'content', 'status', 'created_at']
  },
  'workshop-ratings': {
    title: 'Workshop ratings',
    description: 'Workshop scoring records used by rating sort.',
    columns: ['id', 'workshop_item_id', 'user_id', 'rating', 'updated_at']
  },
  'workshop-favorites': {
    title: 'Workshop favorites',
    description: 'Workshop favorite relationships.',
    columns: ['id', 'workshop_item_id', 'user_id', 'created_at']
  },
  'withdraw-orders': {
    title: 'Withdraw orders',
    description: 'Creator balance withdrawals. Paid confirms the frozen balance; rejected releases it.',
    statusOptions: ['pending', 'approved', 'paid', 'rejected', 'cancelled'],
    columns: ['id', 'user_id', 'amount_cents', 'fee_cents', 'arrival_cents', 'channel', 'account_name', 'account_no_masked', 'status', 'created_at']
  },
  coupons: {
    title: 'Coupons',
    description: 'Balance coupons that users can redeem into platform credit.',
    statusOptions: ['active', 'disabled', 'expired'],
    columns: ['id', 'code', 'title', 'amount_cents', 'max_redemptions', 'redeemed_count', 'status', 'expires_at', 'created_at']
  },
  'invite-rewards': {
    title: 'Invite rewards',
    description: 'Invitation rewards granted after the invitee completes a real recharge.',
    statusOptions: ['pending', 'granted', 'cancelled'],
    columns: ['id', 'inviter_user_id', 'invitee_user_id', 'reward_cents', 'status', 'created_at']
  },
  'wallet-holds': {
    title: 'Wallet holds',
    description: 'Frozen balance records for workflow runs, playground runs, purchases, and withdrawals.',
    statusOptions: ['active', 'captured', 'partially_captured', 'released'],
    columns: ['id', 'user_id', 'amount_cents', 'captured_cents', 'reason', 'ref_type', 'ref_id', 'status', 'created_at']
  },
  'platform-revenue': {
    title: 'Platform revenue',
    description: 'Platform-side income ledger such as workflow purchase commission.',
    columns: ['id', 'amount_cents', 'reason', 'ref_type', 'ref_id', 'created_at']
  },
  'provider-jobs': {
    title: 'Provider jobs',
    description: 'Track provider-side async video jobs, upstream status, polling URL, and linked assets.',
    statusOptions: ['queued', 'running', 'waiting_callback', 'succeeded', 'failed', 'cancelled'],
    columns: ['id', 'user_id', 'provider_key', 'model_key', 'upstream_job_id', 'mode', 'status', 'asset_id', 'error_message', 'updated_at']
  },
  users: {
    title: '用户管理',
    description: '参照 new-api 的用户管理逻辑：支持搜索、分页、新建、编辑、启禁用和额度调整。',
    statusOptions: ['active', 'disabled'],
    roleOptions: ['creator', 'admin'],
    columns: ['id', 'email', 'display_name', 'role', 'status', 'balance_cents', 'created_at', 'updated_at']
  },
  providers: {
    title: '模型接入 / Provider 配置',
    description: '在这里配置兼容 QuantumNous/new-api 的上游接口、Endpoint、API Key、权重、优先级和健康状态。',
    statusOptions: ['testing', 'enabled', 'disabled', 'failed'],
    columns: ['id', 'provider_key', 'name', 'endpoint_base_url', 'status', 'weight', 'priority', 'last_response_ms', 'failure_reason', 'updated_at']
  },
  'provider-models': {
    title: '上游模型清单',
    description: '记录 Provider 同步得到的原始模型，并在这里映射到 seeFactory 平台模型能力。',
    statusOptions: ['available', 'mapped', 'disabled'],
    columns: ['id', 'provider_key', 'upstream_model_name', 'status', 'mapped_model_key', 'mapped_capability_status', 'mapped_price_cents', 'synced_at']
  },
  models: {
    title: '平台模型能力',
    description: '管理用户可调度的模型能力、节点类型、价格和状态。未接入真实 Provider 的模型不应设为 online。',
    statusOptions: ['online', 'testing', 'offline'],
    columns: ['id', 'model_key', 'name', 'modality', 'provider', 'price_cents', 'latency_ms', 'status']
  },
  components: {
    title: '节点组件库',
    description: '管理无代码 workflow 画布可拖拽的组件定义，组件应绑定到平台模型能力。',
    columns: ['id', 'component_key', 'label', 'category', 'model_key', 'description', 'created_at']
  },
  workflows: {
    title: '工作流',
    description: '全站用户创建的 workflow 草稿与已发布链条。',
    statusOptions: ['draft', 'published', 'archived'],
    columns: ['id', 'user_id', 'title', 'visibility', 'latest_version', 'status', 'updated_at']
  },
  'workflow-versions': {
    title: 'Workflow versions',
    description: 'Immutable published workflow snapshots used by workshop runs.',
    statusOptions: ['published', 'archived'],
    columns: ['id', 'workflow_id', 'user_id', 'version', 'title', 'license_mode', 'price_cents', 'status', 'created_at']
  },
  'workflow-run-nodes': {
    title: 'Workflow run nodes',
    description: 'Node-level runtime state for locating failed workflow steps.',
    statusOptions: ['queued', 'running', 'succeeded', 'failed', 'cancelled'],
    columns: ['id', 'task_id', 'workflow_id', 'workflow_version_id', 'node_id', 'component_key', 'status', 'error_message', 'finished_at']
  },
  'workflow-manifests': {
    title: 'Workflow manifests',
    description: 'Import and export records for single-file workflow manifests.',
    statusOptions: ['import', 'export'],
    columns: ['id', 'workflow_id', 'workflow_version_id', 'user_id', 'direction', 'created_at']
  },
  'playground-sessions': {
    title: '操练场会话',
    description: '查看用户在 Dashboard/Mobile 操练场中保存的多端会话、模式和累计消耗。',
    statusOptions: ['active', 'archived', 'deleted'],
    columns: ['id', 'user_id', 'title', 'session_type', 'last_mode', 'last_capability_key', 'total_cost_cents', 'status', 'updated_at']
  },
  'playground-runs': {
    title: '操练场运行',
    description: '追踪操练场每一次模型调度，包含模式、模型、Provider、预估费用、实扣费用和失败原因。',
    statusOptions: ['queued', 'running', 'succeeded', 'failed', 'cancelled', 'waiting_callback'],
    columns: ['id', 'session_id', 'message_id', 'user_id', 'mode', 'model_key', 'provider_key', 'status', 'estimated_cost_cents', 'actual_cost_cents', 'error_message', 'created_at']
  },
  workshop: {
    title: '创意工坊',
    description: '已发布到工坊的 workflow 项目。',
    statusOptions: ['open', 'closed'],
    columns: ['id', 'workflow_id', 'workflow_version_id', 'user_id', 'title', 'license_mode', 'run_count', 'updated_at']
  },
  orders: {
    title: '充值订单',
    description: '微信、支付宝和手动登记订单需要支付回调或管理员确认真实收款后才入账。',
    statusOptions: ['pending', 'paid', 'failed', 'cancelled'],
    columns: ['id', 'user_id', 'amount_cents', 'status', 'channel', 'purpose', 'ref_type', 'ref_id', 'external_no', 'created_at', 'updated_at']
  },
  'payment-refunds': {
    title: 'Payment refunds',
    description: 'Original-channel refunds for paid WeChat and Alipay recharge orders.',
    statusOptions: ['succeeded', 'failed', 'cancelled'],
    columns: ['id', 'payment_order_id', 'user_id', 'amount_cents', 'channel', 'status', 'admin_note', 'created_at']
  },
  billing: {
    title: '账单流水',
    description: '余额变动的审计流水。',
    columns: ['id', 'user_id', 'amount_cents', 'reason', 'ref_type', 'ref_id', 'created_at']
  },
  tasks: {
    title: '任务调度',
    description: '真实 workflow 运行产生的任务记录。',
    statusOptions: ['queued', 'running', 'succeeded', 'failed', 'cancelled'],
    columns: ['id', 'user_id', 'workflow_id', 'workflow_version_id', 'workshop_item_id', 'status', 'cost_cents', 'error_message', 'created_at']
  },
  assets: {
    title: '资产库',
    description: '用户真实上传或任务生成的文件资产。',
    statusOptions: ['image', 'video', 'file', 'poster', 'banner'],
    columns: ['id', 'user_id', 'asset_type', 'title', 'url', 'created_at']
  },
  moderation: {
    title: '审核记录',
    description: '面向工坊和资产的审核队列。',
    statusOptions: ['pending', 'approved', 'rejected'],
    columns: ['id', 'target_type', 'target_id', 'status', 'reason', 'created_at']
  },
  settings: {
    title: '平台设置',
    description: '运行时平台设置，值以 JSON 形式保存。',
    columns: ['setting_key', 'setting_value', 'updated_at']
  },
  'audit-logs': {
    title: '审计日志',
    description: '管理员操作与系统关键动作记录。',
    columns: ['id', 'actor_id', 'action', 'detail_json', 'created_at']
  }
};

function money(cents = 0) {
  return `¥${(Number(cents) / 100).toFixed(2)}`;
}

function compact(value) {
  if (value == null) return '';
  if (typeof value === 'object') return JSON.stringify(value).slice(0, 160);
  return String(value);
}

function formatValue(key, value) {
  if (key.endsWith('_cents')) return money(value);
  if (key.includes('_json') || typeof value === 'object') return compact(value);
  return compact(value);
}

const nodeTypeDefaults = {
  text_to_text: { capabilityKey: 'text.dialogue', modality: 'text', inputModalities: ['text'], outputModalities: ['text'] },
  image_to_text: { capabilityKey: 'vision.describe', modality: 'text', inputModalities: ['image', 'text'], outputModalities: ['text'] },
  text_to_image: { capabilityKey: 'image.generate', modality: 'image', inputModalities: ['text'], outputModalities: ['image'] },
  text_to_video: { capabilityKey: 'video.generate', modality: 'video', inputModalities: ['text'], outputModalities: ['video'] },
  image_to_video: { capabilityKey: 'video.image.animate', modality: 'video', inputModalities: ['image', 'text'], outputModalities: ['video'] }
};

function parseJsonish(value, fallback = {}) {
  if (!value) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function inferProviderNodeType(row) {
  const raw = parseJsonish(row.raw || row.raw_json, {});
  const text = [
    row.upstream_model_name,
    raw.id,
    raw.name,
    raw.model,
    raw.type,
    raw.modality,
    raw.capability,
    JSON.stringify(raw.capabilities || raw.modalities || raw.output_modalities || '')
  ].filter(Boolean).join(' ').toLowerCase();
  const hasVideo = /video|wan|kling|sora|veo|seedance|hailuo|runway|luma/.test(text);
  const hasImage = /image|img|vision|vl|multimodal|flux|sdxl|stable|dall|midjourney|mj/.test(text);
  if (hasVideo && hasImage) return 'image_to_video';
  if (hasVideo) return 'text_to_video';
  if (/vision|vl|multimodal|image[-_ ]?to[-_ ]?text|describe/.test(text)) return 'image_to_text';
  if (hasImage) return 'text_to_image';
  return 'text_to_text';
}

function providerSchemaFor(row, nodeType, existing = {}) {
  const defaults = nodeTypeDefaults[nodeType] || nodeTypeDefaults.text_to_text;
  return {
    protocol: 'QuantumNous/new-api-compatible',
    upstreamModelName: row.upstream_model_name,
    capabilityKey: defaults.capabilityKey,
    inputModalities: defaults.inputModalities,
    outputModalities: defaults.outputModalities,
    ...existing,
    nodeType
  };
}

function providerModelInitial(row) {
  const mappedSchema = parseJsonish(row.mapped_schema || row.mapped_schema_json, {});
  const nodeType = mappedSchema.nodeType || inferProviderNodeType(row);
  const defaults = nodeTypeDefaults[nodeType] || nodeTypeDefaults.text_to_text;
  const schema = providerSchemaFor(row, nodeType, mappedSchema);
  return {
    status: row.status === 'disabled' ? 'disabled' : 'mapped',
    modelKey: row.mapped_model_key || `${row.provider_key}.${row.upstream_model_name}`.replace(/[^a-z0-9._-]/gi, '-').slice(0, 120),
    name: row.mapped_name || row.upstream_model_name || '',
    modality: row.mapped_modality || defaults.modality,
    nodeType,
    capabilityKey: schema.capabilityKey || defaults.capabilityKey,
    priceCents: row.mapped_price_cents ?? 0,
    latencyMs: row.mapped_latency_ms ?? 1000,
    schema: JSON.stringify(schema, null, 2)
  };
}

function paramsFor(pageState) {
  const params = new URLSearchParams();
  params.set('page', pageState.page);
  params.set('pageSize', pageState.pageSize);
  if (pageState.q) params.set('q', pageState.q);
  if (pageState.status && pageState.status !== 'all') params.set('status', pageState.status);
  if (pageState.role && pageState.role !== 'all') params.set('role', pageState.role);
  return params.toString();
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem('sf-admin-token') || '');
  const [theme, setTheme] = useState(() => localStorage.getItem('sf-theme') || 'light');
  const [active, setActive] = useState('overview');
  const [loginForm, setLoginForm] = useState({ email: 'admin@seefactory.local', password: '' });
  const [message, setMessage] = useState('');
  const [overview, setOverview] = useState(null);
  const [pages, setPages] = useState({});
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(false);
  const [drawer, setDrawer] = useState(null);

  const pageState = pages[active] || defaultPage;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('sf-theme', theme);
  }, [theme]);

  async function api(path, options = {}) {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {})
      }
    });
    const text = await response.text();
    const body = text ? JSON.parse(text) : null;
    if (!response.ok) throw new Error(body?.message || text || `HTTP ${response.status}`);
    return body;
  }

  async function load(section = active, nextState = null) {
    if (!token) return;
    setLoading(true);
    setMessage('');
    try {
      const me = await api('/api/users/me');
      setUser(me);
      if (me.role !== 'admin') {
        setMessage('当前账号没有管理员权限');
        return;
      }
      const summary = await api('/api/admin/overview');
      setOverview(summary);
      if (section !== 'overview') {
        const state = { ...defaultPage, ...(pages[section] || {}), ...(nextState || {}) };
        const result = await api(`/api/admin/${section}?${paramsFor(state)}`);
        setPages((current) => ({ ...current, [section]: { ...state, ...result } }));
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(active);
  }, [active, token]);

  async function login(event) {
    event.preventDefault();
    setMessage('');
    try {
      const response = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(loginForm)
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || '登录失败');
      localStorage.setItem('sf-admin-token', body.token);
      setToken(body.token);
      setUser(body.user);
    } catch (error) {
      setMessage(error.message);
    }
  }

  function logout() {
    localStorage.removeItem('sf-admin-token');
    setToken('');
    setUser(null);
  }

  async function refreshWith(patch = {}) {
    const next = { ...defaultPage, ...pageState, ...patch };
    await load(active, next);
  }

  async function createUser(payload) {
    await api('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('用户已创建');
    await refreshWith({ page: 1 });
  }

  async function updateUser(row, payload) {
    await api(`/api/admin/users/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('用户已更新');
    await refreshWith();
  }

  async function adjustBalance(row, payload) {
    await api(`/api/admin/users/${row.id}/balance`, { method: 'POST', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('余额已调整');
    await refreshWith();
  }

  async function confirmOrder(row) {
    await api(`/api/admin/payments/${row.id}/confirm`, { method: 'POST' });
    setMessage(`订单 #${row.id} 已确认入账`);
    await refreshWith();
  }

  async function refundOrder(row) {
    const amount = Number(window.prompt('Refund amount in cents', String(row.amount_cents || '')) || 0);
    if (!amount) return;
    await api(`/api/admin/payments/${row.id}/refund`, {
      method: 'POST',
      body: JSON.stringify({ amountCents: amount, adminNote: 'Admin original-channel refund' })
    });
    setMessage(`Order #${row.id} refunded ${amount} cents`);
    await refreshWith();
  }

  async function updateModel(row, payload) {
    await api(`/api/admin/models/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('模型配置已更新');
    await refreshWith();
  }

  async function createModel(payload) {
    await api('/api/admin/models', { method: 'POST', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('模型已创建');
    await refreshWith({ page: 1 });
  }

  async function createComponent(payload) {
    await api('/api/admin/components', { method: 'POST', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('组件已创建');
    await refreshWith({ page: 1 });
  }

  async function updateComponent(row, payload) {
    await api(`/api/admin/components/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('组件已更新');
    await refreshWith();
  }

  async function createProvider(payload) {
    await api('/api/admin/providers', { method: 'POST', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('Provider 已创建');
    await refreshWith({ page: 1 });
  }

  async function updateProvider(row, payload) {
    await api(`/api/admin/providers/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('Provider 已更新');
    await refreshWith();
  }

  async function testProvider(row) {
    const result = await api(`/api/admin/providers/${row.id}/test`, { method: 'POST' });
    setMessage(`Provider #${row.id} test OK, ${result.modelCount || 0} models, ${result.responseMs || 0}ms`);
    await refreshWith();
  }

  async function syncProvider(row) {
    const result = await api(`/api/admin/providers/${row.id}/sync-models`, { method: 'POST' });
    setMessage(`Provider #${row.id} synced ${result.syncedCount || 0} models`);
    await refreshWith();
  }

  async function updateWithdraw(row, payload) {
    await api(`/api/admin/withdraw-orders/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage(`Withdraw #${row.id} updated`);
    await refreshWith();
  }

  async function createCoupon(payload) {
    await api('/api/admin/coupons', { method: 'POST', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('Coupon created');
    await refreshWith({ page: 1 });
  }

  async function updateCoupon(row, payload) {
    await api(`/api/admin/coupons/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage(`Coupon #${row.id} updated`);
    await refreshWith();
  }

  async function reviewWorkshopReport(row, payload) {
    await api(`/api/admin/workshop-reports/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage(`Report #${row.id} reviewed`);
    await refreshWith();
  }

  async function refreshProviderJob(row) {
    const result = await api(`/api/admin/provider-jobs/${row.id}/refresh`, { method: 'POST' });
    setMessage(`Provider job #${row.id} refreshed: ${result.status || row.status}`);
    await refreshWith();
  }

  async function pollProviderJobs() {
    const result = await api('/api/admin/provider-jobs/poll', { method: 'POST' });
    setMessage(`Provider jobs polled: ${result.refreshed || 0} refreshed, ${result.failed || 0} failed`);
    await refreshWith();
  }

  async function updateProviderModel(row, payload) {
    await api(`/api/admin/provider-models/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    setDrawer(null);
    setMessage('Provider 原始模型已更新');
    await refreshWith();
  }

  async function updateSetting(row, value) {
    await api(`/api/admin/settings/${row.setting_key}`, { method: 'PATCH', body: JSON.stringify({ value }) });
    setDrawer(null);
    setMessage('平台设置已保存');
    await refreshWith();
  }

  const metrics = useMemo(() => {
    if (!overview) return [];
    return [
      ['用户', overview.users?.count || 0, money(overview.users?.balance || 0)],
      ['工作流', overview.workflows?.count || 0, '全站链条'],
      ['任务', overview.tasks?.count || 0, money(overview.tasks?.cost || 0)],
      ['收入', overview.orders?.count || 0, money(overview.orders?.amount || 0)],
      ['资产', overview.assets?.count || 0, '已登记文件']
    ];
  }, [overview]);

  if (!token) {
    return (
      <main className="auth-page">
        <form className="auth-card" onSubmit={login}>
          <img src="/brand/logo-icon.png" alt="seeFactory" />
          <h1>seeFactory Admin</h1>
          <p>面向运营与平台管理员的完整控制台。</p>
          <label>
            邮箱
            <input value={loginForm.email} onChange={(event) => setLoginForm({ ...loginForm, email: event.target.value })} />
          </label>
          <label>
            密码
            <input type="password" value={loginForm.password} onChange={(event) => setLoginForm({ ...loginForm, password: event.target.value })} />
          </label>
          <button className="primary">登录后台</button>
          {message && <div className="notice">{message}</div>}
        </form>
      </main>
    );
  }

  const config = resourceConfig[active];

  return (
    <main className="shell">
      <aside className="rail">
        <a className="brand" href="http://192.168.31.26:18281">
          <img src="/brand/logo-icon.png" alt="seeFactory" />
          <span>seeFactory</span>
        </a>
        <nav>
          {orderedSections.map(([key, label, Icon]) => (
            <button key={key} className={active === key ? 'active' : ''} onClick={() => setActive(key)}>
              <Icon size={17} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="foot">
          <button onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}主题</button>
          <button onClick={logout}><LogOut size={16} />退出</button>
        </div>
      </aside>

      <section className="content">
        <header className="topbar">
          <div>
            <p className="eyebrow">Admin console</p>
            <h1>{orderedSections.find(([key]) => key === active)?.[1]}</h1>
          </div>
          <div className="account-role">{user?.displayName}<span>{user?.role}</span></div>
        </header>

        {message && <div className="notice">{message}</div>}

        {active === 'overview' ? (
          <Overview metrics={metrics} overview={overview} setActive={setActive} setDrawer={setDrawer} />
        ) : (
          <ResourcePage
            section={active}
            config={config}
            pageState={pageState}
            loading={loading}
            refreshWith={refreshWith}
            setDrawer={setDrawer}
            confirmOrder={confirmOrder}
            refundOrder={refundOrder}
            testProvider={testProvider}
            syncProvider={syncProvider}
            refreshProviderJob={refreshProviderJob}
            pollProviderJobs={pollProviderJobs}
          />
        )}
      </section>

      {drawer?.type === 'createUser' && <UserDrawer title="新增用户" onClose={() => setDrawer(null)} onSubmit={createUser} />}
      {drawer?.type === 'editUser' && <UserDrawer title={`编辑用户 #${drawer.row.id}`} row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateUser(drawer.row, payload)} />}
      {drawer?.type === 'balance' && <BalanceDrawer row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => adjustBalance(drawer.row, payload)} />}
      {drawer?.type === 'createModel' && <ModelDrawer title="新增平台模型" onClose={() => setDrawer(null)} onSubmit={createModel} />}
      {drawer?.type === 'model' && <ModelDrawer title={`编辑模型 #${drawer.row.id}`} row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateModel(drawer.row, payload)} />}
      {drawer?.type === 'createComponent' && <ComponentDrawer title="新增组件" onClose={() => setDrawer(null)} onSubmit={createComponent} />}
      {drawer?.type === 'component' && <ComponentDrawer title={`编辑组件 #${drawer.row.id}`} row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateComponent(drawer.row, payload)} />}
      {drawer?.type === 'createProvider' && <ProviderDrawer title="新增 Provider" onClose={() => setDrawer(null)} onSubmit={createProvider} />}
      {drawer?.type === 'provider' && <ProviderDrawer title={`编辑 Provider #${drawer.row.id}`} row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateProvider(drawer.row, payload)} />}
      {drawer?.type === 'providerModel' && <ProviderModelDrawerV2 row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateProviderModel(drawer.row, payload)} />}
      {drawer?.type === 'withdraw' && <WithdrawDrawer row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateWithdraw(drawer.row, payload)} />}
      {drawer?.type === 'createCoupon' && <CouponDrawer title="Create coupon" onClose={() => setDrawer(null)} onSubmit={createCoupon} />}
      {drawer?.type === 'coupon' && <CouponDrawer title={`Edit coupon #${drawer.row.id}`} row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateCoupon(drawer.row, payload)} />}
      {drawer?.type === 'workshopReport' && <WorkshopReportDrawer row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => reviewWorkshopReport(drawer.row, payload)} />}
      {drawer?.type === 'setting' && <SettingDrawer row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(value) => updateSetting(drawer.row, value)} />}
    </main>
  );
}

function Overview({ metrics, overview, setActive, setDrawer }) {
  return (
    <section className="overview">
      <div className="metric-grid">
        {metrics.map(([label, value, hint]) => (
          <article className="metric" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <p>{hint}</p>
          </article>
        ))}
      </div>
      <section className="setup-board">
        <div className="setup-copy">
          <p className="eyebrow">Model access</p>
          <h2>模型接入配置</h2>
          <p>Admin 必须先完成 Provider 与平台模型映射，Dashboard、Mobile、Workflow 和操练场才能调度真实模型。</p>
        </div>
        <div className="setup-grid">
          {modelAccessSteps.map(({ title, body, action, section, drawerType, Icon }) => (
            <article className="setup-card" key={title}>
              <div className="setup-icon"><Icon size={20} /></div>
              <h3>{title}</h3>
              <p>{body}</p>
              <button
                type="button"
                className={drawerType ? 'primary' : ''}
                onClick={() => {
                  setActive(section);
                  if (drawerType) setDrawer({ type: drawerType });
                }}
              >
                {action}
              </button>
            </article>
          ))}
        </div>
      </section>
      <div className="grid two">
        <MiniList title="最近任务" rows={overview?.recentTasks || []} fields={['id', 'user_id', 'status', 'cost_cents', 'created_at']} onMore={() => setActive('tasks')} />
        <MiniList title="最近订单" rows={overview?.recentOrders || []} fields={['id', 'user_id', 'amount_cents', 'status', 'created_at']} onMore={() => setActive('orders')} />
      </div>
    </section>
  );
}

function ResourcePage({ section, config, pageState, loading, refreshWith, setDrawer, confirmOrder, refundOrder, testProvider, syncProvider, refreshProviderJob, pollProviderJobs }) {
  const columns = config.columns;
  const rows = pageState.items || [];

  return (
    <section className="resource">
      <div className="resource-head">
        <div>
          <h2>{config.title}</h2>
          <p>{config.description}</p>
        </div>
        <div className="resource-actions">
          {section === 'coupons' && <button className="primary" onClick={() => setDrawer({ type: 'createCoupon' })}><Plus size={15} /> Create coupon</button>}
          {section === 'provider-jobs' && <button className="primary" onClick={pollProviderJobs}><RefreshCw size={15} /> Poll batch</button>}
          {section === 'users' && <button className="primary" onClick={() => setDrawer({ type: 'createUser' })}><Plus size={15} /> 新增用户</button>}
          {section === 'providers' && <button className="primary" onClick={() => setDrawer({ type: 'createProvider' })}><Plus size={15} /> 新增 Provider</button>}
          {section === 'models' && <button className="primary" onClick={() => setDrawer({ type: 'createModel' })}><Plus size={15} /> 新增模型</button>}
          {section === 'components' && <button className="primary" onClick={() => setDrawer({ type: 'createComponent' })}><Plus size={15} /> 新增组件</button>}
          <button onClick={() => refreshWith()}><RefreshCw size={15} /> 刷新</button>
        </div>
      </div>

      <div className="toolbar">
        <label className="search-box">
          <Search size={16} />
          <input
            value={pageState.q || ''}
            placeholder="搜索 ID、名称、状态或关键词"
            onChange={(event) => refreshWith({ q: event.target.value, page: 1 })}
          />
        </label>
        {config.statusOptions && (
          <select value={pageState.status || 'all'} onChange={(event) => refreshWith({ status: event.target.value, page: 1 })}>
            <option value="all">全部状态</option>
            {config.statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
        )}
        {section === 'users' && (
          <select value={pageState.role || 'all'} onChange={(event) => refreshWith({ role: event.target.value, page: 1 })}>
            <option value="all">全部角色</option>
            {config.roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}
          </select>
        )}
        <select value={pageState.pageSize} onChange={(event) => refreshWith({ pageSize: Number(event.target.value), page: 1 })}>
          {[10, 20, 50, 100].map((size) => <option key={size} value={size}>{size} / 页</option>)}
        </select>
      </div>

      <div className="panel table-panel">
        {loading && <div className="loading-line">正在加载...</div>}
        {!rows.length ? (
          <div className="empty">暂无数据</div>
        ) : (
          <div className="table">
            <div className="tr head" style={{ '--cols': columns.length + 1 }}>
              {columns.map((key) => <span key={key}>{key}</span>)}
              <span>action</span>
            </div>
            {rows.map((row) => (
              <div className="tr" key={row.id || row.setting_key} style={{ '--cols': columns.length + 1 }}>
                {columns.map((key) => <span key={key} title={formatValue(key, row[key])}>{formatValue(key, row[key])}</span>)}
                <span className="row-actions">
                  <RowActions section={section} row={row} setDrawer={setDrawer} confirmOrder={confirmOrder} refundOrder={refundOrder} testProvider={testProvider} syncProvider={syncProvider} refreshProviderJob={refreshProviderJob} />
                </span>
              </div>
            ))}
          </div>
        )}
        <Pagination pageState={pageState} refreshWith={refreshWith} />
      </div>
    </section>
  );
}

function RowActions({ section, row, setDrawer, confirmOrder, refundOrder, testProvider, syncProvider, refreshProviderJob }) {
  if (section === 'providers') {
    return (
      <>
        <button onClick={() => testProvider(row)}><Activity size={14} /> 测试</button>
        <button onClick={() => syncProvider(row)}><RefreshCw size={14} /> 同步模型</button>
        <button onClick={() => setDrawer({ type: 'provider', row })}><Pencil size={14} /> 编辑</button>
      </>
    );
  }
  if (section === 'withdraw-orders') return <button onClick={() => setDrawer({ type: 'withdraw', row })}><Pencil size={14} /> Review</button>;
  if (section === 'coupons') return <button onClick={() => setDrawer({ type: 'coupon', row })}><Pencil size={14} /> Edit</button>;
  if (section === 'workshop-reports') return <button onClick={() => setDrawer({ type: 'workshopReport', row })}><ShieldCheck size={14} /> Review</button>;
  if (section === 'provider-jobs') {
    return ['queued', 'running', 'waiting_callback'].includes(row.status)
      ? <button onClick={() => refreshProviderJob(row)}><RefreshCw size={14} /> Refresh</button>
      : <em>{row.status}</em>;
  }
  if (section === 'users') {
    return (
      <>
        <button onClick={() => setDrawer({ type: 'editUser', row })}><Pencil size={14} /> 编辑</button>
        <button onClick={() => setDrawer({ type: 'balance', row })}><BadgeCent size={14} /> 调额</button>
      </>
    );
  }
  if (section === 'orders') {
    if (row.status === 'pending') return <button onClick={() => confirmOrder(row)}>确认入账</button>;
    if (row.status === 'paid' && ['wechat', 'alipay'].includes(row.channel)) return <button onClick={() => refundOrder(row)}><RefreshCw size={14} /> Refund</button>;
    return <em>{row.status}</em>;
  }
  if (section === 'providers') return <button onClick={() => setDrawer({ type: 'provider', row })}><Pencil size={14} /> 编辑</button>;
  if (section === 'provider-models') return <button onClick={() => setDrawer({ type: 'providerModel', row })}><Pencil size={14} /> 状态</button>;
  if (section === 'models') return <button onClick={() => setDrawer({ type: 'model', row })}><Pencil size={14} /> 编辑</button>;
  if (section === 'components') return <button onClick={() => setDrawer({ type: 'component', row })}><Pencil size={14} /> 编辑</button>;
  if (section === 'settings') return <button onClick={() => setDrawer({ type: 'setting', row })}><Pencil size={14} /> 编辑</button>;
  return <em>只读</em>;
}

function Pagination({ pageState, refreshWith }) {
  const start = pageState.total ? (pageState.page - 1) * pageState.pageSize + 1 : 0;
  const end = Math.min(pageState.page * pageState.pageSize, pageState.total);
  return (
    <div className="pagination">
      <span>{start}-{end} / {pageState.total}</span>
      <div>
        <button disabled={pageState.page <= 1} onClick={() => refreshWith({ page: 1 })}>首页</button>
        <button disabled={pageState.page <= 1} onClick={() => refreshWith({ page: pageState.page - 1 })}>上一页</button>
        <input
          type="number"
          min="1"
          max={pageState.totalPages}
          value={pageState.page}
          onChange={(event) => refreshWith({ page: Number(event.target.value || 1) })}
        />
        <span>/ {pageState.totalPages}</span>
        <button disabled={pageState.page >= pageState.totalPages} onClick={() => refreshWith({ page: pageState.page + 1 })}>下一页</button>
        <button disabled={pageState.page >= pageState.totalPages} onClick={() => refreshWith({ page: pageState.totalPages })}>末页</button>
      </div>
    </div>
  );
}

function MiniList({ title, rows, fields, onMore }) {
  return (
    <section className="panel mini-list">
      <div className="mini-head">
        <h2>{title}</h2>
        <button onClick={onMore}>查看全部</button>
      </div>
      {!rows.length ? <div className="empty compact">暂无数据</div> : rows.map((row) => (
        <div className="mini-row" key={row.id}>
          {fields.map((field) => <span key={field}>{formatValue(field, row[field])}</span>)}
        </div>
      ))}
    </section>
  );
}

function Drawer({ title, onClose, children, footer }) {
  return (
    <div className="drawer-layer">
      <button className="drawer-mask" onClick={onClose} aria-label="关闭" />
      <aside className="drawer">
        <header>
          <h2>{title}</h2>
          <button onClick={onClose}><X size={16} /></button>
        </header>
        <div className="drawer-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </aside>
    </div>
  );
}

function UserDrawer({ title, row, onClose, onSubmit }) {
  const [form, setForm] = useState({
    email: row?.email || '',
    password: '',
    displayName: row?.display_name || '',
    role: row?.role || 'creator',
    status: row?.status || 'active',
    balanceCents: 0
  });

  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" onClick={() => onSubmit(row ? {
        displayName: form.displayName,
        role: form.role,
        status: form.status,
        ...(form.password ? { password: form.password } : {})
      } : form)}>保存</button></>}
    >
      {!row && <label>邮箱<input value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>}
      <label>显示名称<input value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} /></label>
      <label>角色<select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
        {['creator', 'admin'].map((role) => <option key={role} value={role}>{role}</option>)}
      </select></label>
      <label>状态<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['active', 'disabled'].map((status) => <option key={status} value={status}>{status}</option>)}
      </select></label>
      <label>密码<input type="password" value={form.password} placeholder={row ? '留空则不修改' : '至少 8 位'} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
      {!row && <label>初始余额（分）<input type="number" value={form.balanceCents} onChange={(event) => setForm({ ...form, balanceCents: Number(event.target.value || 0) })} /></label>}
    </Drawer>
  );
}

function BalanceDrawer({ row, onClose, onSubmit }) {
  const [form, setForm] = useState({ mode: 'add', amountCents: 0, reason: 'admin_balance_adjust' });
  return (
    <Drawer
      title={`调整余额 #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" onClick={() => onSubmit(form)}>确认调整</button></>}
    >
      <div className="subject-card">
        <strong>{row.email}</strong>
        <span>当前余额 {money(row.balance_cents)}</span>
      </div>
      <label>方式<select value={form.mode} onChange={(event) => setForm({ ...form, mode: event.target.value })}>
        <option value="add">增加</option>
        <option value="subtract">扣减</option>
        <option value="override">覆盖为</option>
      </select></label>
      <label>金额（分）<input type="number" value={form.amountCents} onChange={(event) => setForm({ ...form, amountCents: Number(event.target.value || 0) })} /></label>
      <label>原因<input value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></label>
    </Drawer>
  );
}

function ModelDrawer({ title, row, onClose, onSubmit }) {
  const [form, setForm] = useState({
    modelKey: row?.model_key || '',
    name: row?.name || '',
    modality: row?.modality || 'image',
    provider: row?.provider || '',
    status: row?.status || 'testing',
    priceCents: row?.price_cents || 0,
    latencyMs: row?.latency_ms || 1000,
    schema: JSON.stringify(parseJsonish(row?.schema_json, {
      protocol: 'QuantumNous/new-api-compatible',
      nodeType: 'text_to_image',
      capabilityKey: 'image.generate'
    }), null, 2)
  });
  const [error, setError] = useState('');

  function submit() {
    setError('');
    try {
      const payload = {
        name: form.name.trim(),
        modality: form.modality,
        provider: form.provider.trim(),
        status: form.status,
        priceCents: Number(form.priceCents || 0),
        latencyMs: Number(form.latencyMs || 0),
        schema: JSON.parse(form.schema || '{}')
      };
      if (!row) payload.modelKey = form.modelKey.trim();
      onSubmit(payload);
    } catch {
      setError('Schema JSON 不是合法 JSON');
    }
  }

  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" onClick={submit}>保存模型</button></>}
    >
      {row ? (
        <div className="subject-card">
          <strong>{row.model_key}</strong>
          <span>{row.provider} / {row.modality}</span>
        </div>
      ) : (
        <label>Model key<input value={form.modelKey} placeholder="newapi-main.gpt-image" onChange={(event) => setForm({ ...form, modelKey: event.target.value })} /></label>
      )}
      <label>名称<input value={form.name} placeholder="模型展示名称" onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
      <label>Provider<input value={form.provider} placeholder="例如 newapi-main" onChange={(event) => setForm({ ...form, provider: event.target.value })} /></label>
      <label>模态<select value={form.modality} onChange={(event) => setForm({ ...form, modality: event.target.value })}>
        {['text', 'image', 'video', 'audio', 'utility'].map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <label>状态<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['online', 'testing', 'offline'].map((status) => <option key={status} value={status}>{status}</option>)}
      </select></label>
      <label>价格（分）<input type="number" value={form.priceCents} onChange={(event) => setForm({ ...form, priceCents: Number(event.target.value || 0) })} /></label>
      <label>延迟估计（ms）<input type="number" value={form.latencyMs} onChange={(event) => setForm({ ...form, latencyMs: Number(event.target.value || 0) })} /></label>
      <label>Schema JSON<textarea value={form.schema} onChange={(event) => setForm({ ...form, schema: event.target.value })} /></label>
      {error && <div className="notice">{error}</div>}
    </Drawer>
  );
}

function ComponentDrawer({ title, row, onClose, onSubmit }) {
  const [form, setForm] = useState({
    componentKey: row?.component_key || '',
    label: row?.label || '',
    category: row?.category || 'image',
    description: row?.description || '',
    modelKey: row?.model_key || '',
    inputSchema: JSON.stringify(parseJsonish(row?.input_schema_json, {}), null, 2),
    outputSchema: JSON.stringify(parseJsonish(row?.output_schema_json, {}), null, 2),
    uiSchema: JSON.stringify(parseJsonish(row?.ui_schema_json, { fields: [] }), null, 2)
  });
  const [error, setError] = useState('');

  function submit() {
    setError('');
    try {
      const payload = {
        label: form.label,
        category: form.category,
        description: form.description,
        modelKey: form.modelKey || null,
        inputSchema: JSON.parse(form.inputSchema || '{}'),
        outputSchema: JSON.parse(form.outputSchema || '{}'),
        uiSchema: JSON.parse(form.uiSchema || '{}')
      };
      if (!row) payload.componentKey = form.componentKey;
      onSubmit(payload);
    } catch {
      setError('Schema JSON 不是合法 JSON');
    }
  }

  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" onClick={submit}>保存组件</button></>}
    >
      {row && (
        <div className="subject-card">
          <strong>{row.component_key}</strong>
          <span>{row.model_key || '无绑定模型'}</span>
        </div>
      )}
      {!row && <label>Component key<input value={form.componentKey} placeholder="image.poster.custom" onChange={(event) => setForm({ ...form, componentKey: event.target.value })} /></label>}
      <label>Label<input value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} /></label>
      <label>Category<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
        {['input', 'text', 'multimodal', 'image', 'video', 'output'].map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <label>Model key<input value={form.modelKey} placeholder="绑定 model_capabilities.model_key，可为空" onChange={(event) => setForm({ ...form, modelKey: event.target.value })} /></label>
      <label>Description<input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
      <label>Input schema JSON<textarea value={form.inputSchema} onChange={(event) => setForm({ ...form, inputSchema: event.target.value })} /></label>
      <label>Output schema JSON<textarea value={form.outputSchema} onChange={(event) => setForm({ ...form, outputSchema: event.target.value })} /></label>
      <label>UI schema JSON<textarea value={form.uiSchema} onChange={(event) => setForm({ ...form, uiSchema: event.target.value })} /></label>
      {error && <div className="notice">{error}</div>}
    </Drawer>
  );
}

function ProviderDrawer({ title, row, onClose, onSubmit }) {
  const [form, setForm] = useState({
    providerKey: row?.provider_key || '',
    name: row?.name || '',
    endpointBaseUrl: row?.endpoint_base_url || '',
    apiKey: '',
    status: row?.status || 'testing',
    weight: row?.weight || 1,
    priority: row?.priority || 100,
    failureReason: row?.failure_reason || '',
    settings: row?.settings_json ? JSON.stringify(row.settings_json, null, 2) : '{}',
    modelMapping: row?.model_mapping_json ? JSON.stringify(row.model_mapping_json, null, 2) : '{}'
  });
  const [error, setError] = useState('');

  function submit() {
    setError('');
    try {
      const settings = JSON.parse(form.settings || '{}');
      const modelMapping = JSON.parse(form.modelMapping || '{}');
      onSubmit({
        ...(row ? {} : { providerKey: form.providerKey.trim() }),
        name: form.name.trim(),
        endpointBaseUrl: form.endpointBaseUrl.trim(),
        ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
        status: form.status,
        weight: Number(form.weight || 1),
        priority: Number(form.priority || 100),
        ...(form.failureReason.trim() ? { failureReason: form.failureReason.trim() } : {}),
        settings,
        modelMapping
      });
    } catch {
      setError('settings 或 modelMapping 不是合法 JSON');
    }
  }

  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" onClick={submit}>保存 Provider</button></>}
    >
      {row ? (
        <div className="subject-card">
          <strong>{row.provider_key}</strong>
          <span>{row.endpoint_base_url}</span>
        </div>
      ) : (
        <label>Provider Key<input value={form.providerKey} placeholder="newapi-main" onChange={(event) => setForm({ ...form, providerKey: event.target.value })} /></label>
      )}
      <label>名称<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
      <label>Endpoint<input value={form.endpointBaseUrl} placeholder="https://api.example.com" onChange={(event) => setForm({ ...form, endpointBaseUrl: event.target.value })} /></label>
      <label>API Key<input type="password" value={form.apiKey} placeholder={row ? '留空则不修改' : '可选'} onChange={(event) => setForm({ ...form, apiKey: event.target.value })} /></label>
      <label>状态<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['testing', 'enabled', 'disabled', 'failed'].map((status) => <option key={status} value={status}>{status}</option>)}
      </select></label>
      <label>权重<input type="number" value={form.weight} onChange={(event) => setForm({ ...form, weight: Number(event.target.value || 1) })} /></label>
      <label>优先级<input type="number" value={form.priority} onChange={(event) => setForm({ ...form, priority: Number(event.target.value || 100) })} /></label>
      <label>失败原因<input value={form.failureReason} onChange={(event) => setForm({ ...form, failureReason: event.target.value })} /></label>
      <label>Settings JSON<textarea value={form.settings} onChange={(event) => setForm({ ...form, settings: event.target.value })} /></label>
      <label>模型映射 JSON<textarea value={form.modelMapping} onChange={(event) => setForm({ ...form, modelMapping: event.target.value })} /></label>
      {error && <div className="notice">{error}</div>}
    </Drawer>
  );
}

function ProviderModelDrawer({ row, onClose, onSubmit }) {
  const [status, setStatus] = useState(row.status || 'available');
  return (
    <Drawer
      title={`Provider 模型 #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" onClick={() => onSubmit({ status })}>保存状态</button></>}
    >
      <div className="subject-card">
        <strong>{row.upstream_model_name}</strong>
        <span>{row.provider_key}</span>
      </div>
      <label>状态<select value={status} onChange={(event) => setStatus(event.target.value)}>
        {['available', 'mapped', 'disabled'].map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <textarea className="json-editor" readOnly value={compact(row.raw_json)} />
    </Drawer>
  );
}

function ProviderModelDrawerV2({ row, onClose, onSubmit }) {
  const [form, setForm] = useState(() => providerModelInitial(row));
  const [error, setError] = useState('');

  function setNodeType(nodeType) {
    const currentSchema = parseJsonish(form.schema, {});
    const nextSchema = providerSchemaFor(row, nodeType, currentSchema);
    const defaults = nodeTypeDefaults[nodeType] || nodeTypeDefaults.text_to_text;
    setForm({
      ...form,
      nodeType,
      modality: defaults.modality,
      capabilityKey: nextSchema.capabilityKey || defaults.capabilityKey,
      schema: JSON.stringify(nextSchema, null, 2)
    });
  }

  function submit() {
    setError('');
    try {
      onSubmit({
        ...form,
        priceCents: Number(form.priceCents || 0),
        latencyMs: Number(form.latencyMs || 0),
        modality: form.modality,
        schema: JSON.parse(form.schema || '{}')
      });
    } catch {
      setError('Schema JSON is invalid');
    }
  }

  return (
    <Drawer
      title={`Map provider model #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" onClick={submit}>Save mapping</button></>}
    >
      <div className="subject-card">
        <strong>{row.upstream_model_name}</strong>
        <span>{row.provider_key}</span>
      </div>
      <label>Status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['available', 'mapped', 'disabled'].map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <label>Model key<input value={form.modelKey} onChange={(event) => setForm({ ...form, modelKey: event.target.value })} /></label>
      <label>Name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
      <label>Node type<select value={form.nodeType} onChange={(event) => setNodeType(event.target.value)}>
        {['text_to_text', 'image_to_text', 'text_to_image', 'text_to_video', 'image_to_video'].map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <label>Modality<select value={form.modality} onChange={(event) => setForm({ ...form, modality: event.target.value })}>
        {['text', 'image', 'video', 'audio', 'utility'].map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <label>Capability key<input value={form.capabilityKey} onChange={(event) => setForm({ ...form, capabilityKey: event.target.value })} /></label>
      <label>Price cents<input type="number" value={form.priceCents} onChange={(event) => setForm({ ...form, priceCents: event.target.value })} /></label>
      <label>Latency ms<input type="number" value={form.latencyMs} onChange={(event) => setForm({ ...form, latencyMs: event.target.value })} /></label>
      <label>Schema JSON<textarea value={form.schema} onChange={(event) => setForm({ ...form, schema: event.target.value })} /></label>
      <textarea className="json-editor" readOnly value={compact(row.raw_json)} />
      {error && <div className="notice">{error}</div>}
    </Drawer>
  );
}

function WithdrawDrawer({ row, onClose, onSubmit }) {
  const [form, setForm] = useState({ status: row.status === 'pending' ? 'approved' : row.status, rejectReason: '' });
  return (
    <Drawer
      title={`Withdraw #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" onClick={() => onSubmit(form)}>Save</button></>}
    >
      <div className="subject-card">
        <strong>{money(row.amount_cents)}</strong>
        <span>{row.channel} / {row.account_no_masked}</span>
      </div>
      <label>Status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['approved', 'paid', 'rejected', 'cancelled'].map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <label>Reject reason<textarea value={form.rejectReason} onChange={(event) => setForm({ ...form, rejectReason: event.target.value })} /></label>
    </Drawer>
  );
}

function CouponDrawer({ title, row, onClose, onSubmit }) {
  const [form, setForm] = useState({
    code: row?.code || '',
    title: row?.title || '',
    amountCents: row?.amount_cents || 100,
    maxRedemptions: row?.max_redemptions || 1,
    status: row?.status || 'active',
    expiresAt: row?.expires_at || ''
  });
  const payload = () => ({
    ...(row ? {} : { code: form.code.trim() }),
    title: form.title.trim(),
    amountCents: Number(form.amountCents || 0),
    maxRedemptions: Number(form.maxRedemptions || 1),
    status: form.status,
    expiresAt: form.expiresAt || null
  });
  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" onClick={() => onSubmit(payload())}>Save coupon</button></>}
    >
      {!row && <label>Code<input value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} /></label>}
      <label>Title<input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
      <label>Amount cents<input type="number" value={form.amountCents} onChange={(event) => setForm({ ...form, amountCents: event.target.value })} /></label>
      <label>Max redemptions<input type="number" value={form.maxRedemptions} onChange={(event) => setForm({ ...form, maxRedemptions: event.target.value })} /></label>
      <label>Status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['active', 'disabled', 'expired'].map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <label>Expires at<input value={form.expiresAt || ''} placeholder="2026-12-31 23:59:59" onChange={(event) => setForm({ ...form, expiresAt: event.target.value })} /></label>
    </Drawer>
  );
}

function WorkshopReportDrawer({ row, onClose, onSubmit }) {
  const [form, setForm] = useState({ status: 'accepted', itemAction: 'hidden', adminNote: '' });
  return (
    <Drawer
      title={`Workshop report #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" onClick={() => onSubmit(form)}>Save review</button></>}
    >
      <div className="subject-card">
        <strong>{row.reason}</strong>
        <span>item #{row.workshop_item_id} / reporter #{row.reporter_user_id}</span>
      </div>
      <label>Status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['accepted', 'rejected'].map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <label>Item action<select value={form.itemAction} onChange={(event) => setForm({ ...form, itemAction: event.target.value })}>
        {['none', 'hidden', 'removed'].map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <label>Admin note<textarea value={form.adminNote} onChange={(event) => setForm({ ...form, adminNote: event.target.value })} /></label>
    </Drawer>
  );
}

function SettingDrawer({ row, onClose, onSubmit }) {
  const initial = row.setting_value ?? row.settingValue ?? row.setting ?? row.value;
  const [value, setValue] = useState(typeof initial === 'string' ? initial : JSON.stringify(initial, null, 2));
  const [error, setError] = useState('');

  function save() {
    try {
      onSubmit(JSON.parse(value));
    } catch {
      setError('JSON 格式不正确');
    }
  }

  return (
    <Drawer
      title={`编辑设置 ${row.setting_key}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" onClick={save}>保存设置</button></>}
    >
      <textarea className="json-editor" value={value} onChange={(event) => setValue(event.target.value)} />
      {error && <div className="notice">{error}</div>}
    </Drawer>
  );
}

createRoot(document.getElementById('root')).render(<App />);
