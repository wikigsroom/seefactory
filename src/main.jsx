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

const sectionEntries = [
  ['overview', '总览', Activity],
  ['providers', '模型接入', Database],
  ['provider-models', '上游模型', Boxes],
  ['models', '平台模型', Database],
  ['components', '节点组件', Boxes],
  ['provider-jobs', '上游任务', Activity],
  ['users', '用户管理', Users],
  ['workflows', '工作流', Workflow],
  ['workflow-versions', '版本快照', Workflow],
  ['workflow-run-nodes', '节点运行', Activity],
  ['workflow-manifests', '导入导出', FileText],
  ['playground-sessions', '操练场会话', ClipboardList],
  ['playground-runs', '操练场运行', Activity],
  ['tasks', '任务调度', Activity],
  ['assets', '资产库', Image],
  ['workshop', '创意工坊', ClipboardList],
  ['workflow-purchases', '付费购买', ReceiptText],
  ['workshop-reports', '工坊举报', Flag],
  ['workshop-comments', '工坊评论', MessageCircle],
  ['workshop-ratings', '工坊评分', Star],
  ['workshop-favorites', '工坊收藏', Heart],
  ['moderation', '审核记录', ShieldCheck],
  ['orders', '充值订单', CreditCard],
  ['payment-refunds', '退款记录', ReceiptText],
  ['billing', '账单流水', WalletCards],
  ['withdraw-orders', '提现订单', HandCoins],
  ['coupons', '优惠券', Ticket],
  ['invite-rewards', '邀请奖励', BadgeCent],
  ['wallet-holds', '余额冻结', WalletCards],
  ['platform-revenue', '平台收入', ReceiptText],
  ['settings', '平台设置', SlidersHorizontal],
  ['audit-logs', '审计日志', FileText]
];

const sectionMap = new Map(sectionEntries.map((entry) => [entry[0], entry]));

const navGroups = [
  { key: 'overview', label: '总览', Icon: Activity, sections: ['overview'] },
  { key: 'model', label: '模型', Icon: Database, sections: ['providers', 'provider-models', 'models', 'components', 'provider-jobs'] },
  { key: 'user', label: '用户', Icon: Users, sections: ['users'] },
  { key: 'production', label: '生产', Icon: Workflow, sections: ['workflows', 'workflow-versions', 'workflow-run-nodes', 'workflow-manifests', 'playground-sessions', 'playground-runs', 'tasks', 'assets'] },
  { key: 'workshop', label: '工坊', Icon: ClipboardList, sections: ['workshop', 'workflow-purchases', 'workshop-reports', 'workshop-comments', 'workshop-ratings', 'workshop-favorites', 'moderation'] },
  { key: 'finance-system', label: '财务系统', Icon: WalletCards, sections: ['orders', 'payment-refunds', 'billing', 'withdraw-orders', 'coupons', 'invite-rewards', 'wallet-holds', 'platform-revenue', 'settings', 'audit-logs'] }
];

const modelAccessSteps = [
  {
    title: '接入供应方',
    body: '配置兼容 QuantumNous/new-api 的接口地址、接口密钥、权重、优先级和健康状态。',
    action: '新增供应方',
    section: 'providers',
    drawerType: 'createProvider',
    Icon: Database
  },
  {
    title: '同步上游模型',
    body: '从供应方拉取原始模型清单，确认可用状态，并绑定到平台模型能力。',
    action: '查看上游模型',
    section: 'provider-models',
    Icon: Boxes
  },
  {
    title: '配置平台模型',
    body: '维护文生文、图生文、文生图、文生视频、图生视频的价格、状态和调度供应方。',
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

const defaultPage = { items: [], page: 1, pageSize: 20, total: 0, totalPages: 1, q: '', status: 'all', role: 'all', sortBy: 'id', sortDir: 'desc' };

const adminBatchActionConfig = {
  users: [
    { type: 'status', status: 'active', label: '批量启用用户' },
    { type: 'status', status: 'disabled', label: '批量停用用户', tone: 'danger' }
  ],
  providers: [
    { type: 'status', status: 'enabled', label: '启用供应方' },
    { type: 'status', status: 'testing', label: '设为测试中' },
    { type: 'status', status: 'disabled', label: '禁用供应方', tone: 'danger' },
    { type: 'status', status: 'failed', label: '标记异常', tone: 'danger' }
  ],
  'provider-models': [
    { type: 'map', label: '映射为平台模型', tone: 'primary' },
    { type: 'status', status: 'available', label: '标记可用' },
    { type: 'status', status: 'mapped', label: '标记已映射' },
    { type: 'status', status: 'disabled', label: '禁用上游模型', tone: 'danger' },
    { type: 'delete', label: '删除上游记录', tone: 'danger' }
  ],
  models: [
    { type: 'status', status: 'online', label: '模型上线' },
    { type: 'status', status: 'testing', label: '设为测试中' },
    { type: 'status', status: 'offline', label: '模型下线', tone: 'danger' }
  ],
  components: [
    { type: 'delete', label: '删除组件', tone: 'danger' }
  ],
  workflows: [
    { type: 'status', status: 'published', label: '发布工作流' },
    { type: 'status', status: 'draft', label: '设为草稿' },
    { type: 'status', status: 'archived', label: '归档工作流', tone: 'danger' }
  ],
  'workflow-versions': [
    { type: 'status', status: 'published', label: '发布版本' },
    { type: 'status', status: 'archived', label: '归档版本', tone: 'danger' }
  ],
  'workflow-manifests': [
    { type: 'delete', label: '删除导入记录', tone: 'danger' }
  ],
  coupons: [
    { type: 'status', status: 'active', label: '启用优惠券' },
    { type: 'status', status: 'disabled', label: '停用优惠券', tone: 'danger' },
    { type: 'status', status: 'expired', label: '标记过期', tone: 'danger' }
  ],
  'workshop-comments': [
    { type: 'status', status: 'visible', label: '显示评论' },
    { type: 'status', status: 'hidden', label: '隐藏评论' },
    { type: 'status', status: 'removed', label: '移除评论', tone: 'danger' },
    { type: 'delete', label: '删除评论', tone: 'danger' }
  ],
  'workshop-ratings': [
    { type: 'delete', label: '删除评分', tone: 'danger' }
  ],
  'workshop-favorites': [
    { type: 'delete', label: '删除收藏记录', tone: 'danger' }
  ],
  'workshop-reports': [
    { type: 'status', status: 'accepted', label: '采纳举报' },
    { type: 'status', status: 'rejected', label: '驳回举报' },
    { type: 'status', status: 'pending', label: '退回待处理' },
    { type: 'delete', label: '删除举报记录', tone: 'danger' }
  ],
  'wallet-holds': [
    { type: 'status', status: 'captured', label: '设为已扣费' },
    { type: 'status', status: 'partially_captured', label: '设为部分扣费' },
    { type: 'status', status: 'released', label: '释放冻结', tone: 'danger' },
    { type: 'status', status: 'active', label: '恢复冻结' }
  ],
  'playground-sessions': [
    { type: 'status', status: 'active', label: '恢复会话' },
    { type: 'status', status: 'archived', label: '归档会话' },
    { type: 'status', status: 'deleted', label: '删除会话', tone: 'danger' }
  ],
  moderation: [
    { type: 'status', status: 'approved', label: '审核通过' },
    { type: 'status', status: 'rejected', label: '审核拒绝', tone: 'danger' },
    { type: 'status', status: 'pending', label: '退回待审' },
    { type: 'delete', label: '删除审核记录', tone: 'danger' }
  ],
  assets: [
    { type: 'delete', label: '删除资产记录', tone: 'danger' }
  ],
  'provider-jobs': [
    { type: 'delete', label: '删除已结束任务', tone: 'danger' }
  ]
};

const resourceConfig = {
  'workflow-purchases': {
    title: '付费购买',
    description: '工坊付费工作流购买记录，包含 15% 平台抽佣和创作者收入。',
    statusOptions: ['paid', 'refunded', 'cancelled'],
    columns: ['id', 'workshop_item_id', 'workflow_id', 'buyer_user_id', 'creator_user_id', 'amount_cents', 'platform_fee_cents', 'creator_income_cents', 'status', 'created_at']
  },
  'workshop-reports': {
    title: '工坊举报',
    description: '用户对创意工坊作品的举报。管理员可处理举报，并隐藏或下架作品。',
    statusOptions: ['pending', 'accepted', 'rejected'],
    columns: ['id', 'workshop_item_id', 'reporter_user_id', 'reason', 'status', 'admin_note', 'created_at']
  },
  'workshop-comments': {
    title: '工坊评论',
    description: '创意工坊评论列表，包含可见、隐藏和移除状态。',
    statusOptions: ['visible', 'hidden', 'removed'],
    columns: ['id', 'workshop_item_id', 'user_id', 'content', 'status', 'created_at']
  },
  'workshop-ratings': {
    title: '工坊评分',
    description: '创意工坊评分记录，用于评分排序和质量统计。',
    columns: ['id', 'workshop_item_id', 'user_id', 'rating', 'updated_at']
  },
  'workshop-favorites': {
    title: '工坊收藏',
    description: '用户收藏创意工坊作品的关系记录。',
    columns: ['id', 'workshop_item_id', 'user_id', 'created_at']
  },
  'withdraw-orders': {
    title: '提现订单',
    description: '创作者余额提现记录。打款成功扣减冻结余额，驳回会释放冻结金额。',
    statusOptions: ['pending', 'approved', 'paid', 'rejected', 'cancelled'],
    columns: ['id', 'user_id', 'amount_cents', 'fee_cents', 'arrival_cents', 'channel', 'account_name', 'account_no_masked', 'status', 'created_at']
  },
  coupons: {
    title: '优惠券',
    description: '用户可兑换到平台余额的优惠券。',
    statusOptions: ['active', 'disabled', 'expired'],
    columns: ['id', 'code', 'title', 'amount_cents', 'max_redemptions', 'redeemed_count', 'status', 'expires_at', 'created_at']
  },
  'invite-rewards': {
    title: '邀请奖励',
    description: '被邀请用户完成真实充值后发放的邀请奖励。',
    statusOptions: ['pending', 'granted', 'cancelled'],
    columns: ['id', 'inviter_user_id', 'invitee_user_id', 'reward_cents', 'status', 'created_at']
  },
  'wallet-holds': {
    title: '余额冻结',
    description: '工作流运行、操练场运行、购买和提现产生的冻结余额记录。',
    statusOptions: ['active', 'captured', 'partially_captured', 'released'],
    columns: ['id', 'user_id', 'amount_cents', 'captured_cents', 'reason', 'ref_type', 'ref_id', 'status', 'created_at']
  },
  'platform-revenue': {
    title: '平台收入',
    description: '平台侧收入流水，例如付费工作流抽佣。',
    columns: ['id', 'amount_cents', 'reason', 'ref_type', 'ref_id', 'created_at']
  },
  'provider-jobs': {
    title: '上游任务',
    description: '追踪供应方异步任务、上游状态、轮询地址和关联资产。',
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
    title: '模型接入 / 供应方配置',
    description: '在这里配置兼容 QuantumNous/new-api 的上游接口、接口地址、接口密钥、权重、优先级和健康状态。',
    statusOptions: ['testing', 'enabled', 'disabled', 'failed'],
    columns: ['id', 'provider_key', 'name', 'endpoint_base_url', 'status', 'weight', 'priority', 'last_response_ms', 'failure_reason', 'updated_at']
  },
  'provider-models': {
    title: '上游模型清单',
    description: '记录供应方同步得到的原始模型，并在这里映射到 seeFactory 平台模型能力。',
    statusOptions: ['available', 'mapped', 'disabled'],
    columns: ['id', 'provider_key', 'upstream_model_name', 'status', 'mapped_model_key', 'mapped_capability_status', 'mapped_price_cents', 'synced_at']
  },
  models: {
    title: '平台模型能力',
    description: '管理用户可调度的模型能力、节点类型、价格和状态。未接入真实供应方的模型不应设为在线。',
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
    title: '版本快照',
    description: '已发布工作流的不可变版本快照，用于工坊运行和历史追溯。',
    statusOptions: ['published', 'archived'],
    columns: ['id', 'workflow_id', 'user_id', 'version', 'title', 'license_mode', 'price_cents', 'status', 'created_at']
  },
  'workflow-run-nodes': {
    title: '节点运行',
    description: '工作流运行时的节点级状态，用于定位失败步骤和成本。',
    statusOptions: ['queued', 'running', 'succeeded', 'failed', 'cancelled'],
    columns: ['id', 'task_id', 'workflow_id', 'workflow_version_id', 'node_id', 'component_key', 'status', 'error_message', 'finished_at']
  },
  'workflow-manifests': {
    title: '导入导出',
    description: '单文件工作流清单的导入和导出记录。',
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
    description: '追踪操练场每一次模型调度，包含模式、模型、供应方、预估费用、实扣费用和失败原因。',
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
    title: '退款记录',
    description: '微信、支付宝充值订单的原渠道退款记录。',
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

const columnLabels = {
  id: '编号',
  user_id: '用户',
  actor_id: '操作者',
  provider_key: '供应方',
  name: '名称',
  endpoint_base_url: '接口地址',
  status: '状态',
  weight: '权重',
  priority: '优先级',
  last_response_ms: '响应耗时',
  failure_reason: '失败原因',
  updated_at: '更新时间',
  created_at: '创建时间',
  upstream_model_name: '上游模型',
  mapped_model_key: '平台模型',
  mapped_capability_status: '映射状态',
  mapped_price_cents: '映射价格',
  synced_at: '同步时间',
  model_key: '模型',
  modality: '模态',
  provider: '供应方',
  price_cents: '价格',
  latency_ms: '延迟',
  component_key: '组件',
  label: '标签',
  category: '类别',
  description: '描述',
  workflow_id: '工作流',
  workflow_version_id: '版本',
  version: '版本号',
  visibility: '可见性',
  latest_version: '最新版本',
  task_id: '任务',
  node_id: '节点',
  error_message: '错误信息',
  finished_at: '完成时间',
  title: '标题',
  summary: '摘要',
  license_mode: '发布模式',
  session_id: '会话',
  message_id: '消息',
  session_type: '会话类型',
  last_mode: '最近模式',
  last_capability_key: '最近能力',
  total_cost_cents: '累计消耗',
  mode: '模式',
  capability_key: '能力',
  estimated_cost_cents: '预估费用',
  actual_cost_cents: '实扣费用',
  workshop_item_id: '工坊作品',
  buyer_user_id: '购买用户',
  creator_user_id: '创作者',
  amount_cents: '金额',
  platform_fee_cents: '平台抽佣',
  creator_income_cents: '创作者收入',
  reporter_user_id: '举报用户',
  reason: '原因',
  admin_note: '管理员备注',
  content: '内容',
  rating: '评分',
  payment_order_id: '充值订单',
  channel: '渠道',
  purpose: '用途',
  ref_type: '关联类型',
  ref_id: '关联编号',
  external_no: '外部单号',
  cost_cents: '费用',
  asset_type: '资产类型',
  url: '地址',
  target_type: '目标类型',
  target_id: '目标编号',
  setting_key: '设置项',
  setting_value: '设置值',
  detail_json: '详情',
  action: '动作',
  fee_cents: '手续费',
  arrival_cents: '到账金额',
  account_name: '账户名',
  account_no_masked: '账号',
  code: '券码',
  max_redemptions: '最多兑换',
  redeemed_count: '已兑换',
  expires_at: '过期时间',
  inviter_user_id: '邀请人',
  invitee_user_id: '被邀请人',
  reward_cents: '奖励',
  captured_cents: '已扣金额',
  upstream_job_id: '上游任务号'
};

const enumLabels = {
  active: '启用',
  disabled: '停用',
  enabled: '启用',
  failed: '失败',
  testing: '测试中',
  available: '可用',
  mapped: '已映射',
  online: '在线',
  offline: '离线',
  draft: '草稿',
  published: '已发布',
  archived: '已归档',
  queued: '排队中',
  running: '运行中',
  waiting_callback: '等待回调',
  succeeded: '成功',
  cancelled: '已取消',
  pending: '待处理',
  paid: '已支付',
  refunded: '已退款',
  approved: '已批准',
  rejected: '已驳回',
  granted: '已发放',
  captured: '已扣款',
  partially_captured: '部分扣款',
  released: '已释放',
  visible: '可见',
  hidden: '已隐藏',
  removed: '已移除',
  accepted: '已接受',
  open: '公开',
  closed: '关闭',
  creator: '创作者',
  admin: '管理员',
  image: '图片',
  video: '视频',
  audio: '音频',
  text: '文本',
  utility: '工具',
  text_to_text: '文生文',
  image_to_text: '图生文',
  text_to_image: '文生图',
  text_to_video: '文生视频',
  image_to_video: '图生视频',
  input: '输入',
  output: '输出',
  multimodal: '多模态',
  import: '导入',
  export: '导出',
  wechat: '微信',
  alipay: '支付宝',
  manual: '手动',
  poster: '海报',
  banner: '横幅',
  file: '文件',
  none: '不处理'
};

function columnLabel(key) {
  return columnLabels[key] || key;
}

function enumLabel(value) {
  return enumLabels[value] || value;
}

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
  if (['status', 'role', 'modality', 'category', 'channel', 'asset_type', 'direction', 'visibility', 'license_mode', 'mode', 'session_type', 'target_type'].includes(key)) return enumLabel(value);
  return compact(value);
}

function messageOf(type, title, detail = '') {
  return { type, title, detail };
}

function fieldLabel(path) {
  const key = Array.isArray(path) ? path.join('.') : String(path || '');
  return {
    email: '邮箱',
    password: '密码',
    displayName: '显示名称',
    role: '角色',
    status: '状态',
    providerKey: '供应方标识',
    name: '名称',
    endpointBaseUrl: '接口地址',
    apiKey: '接口密钥',
    weight: '权重',
    priority: '优先级',
    modelKey: '模型标识',
    componentKey: '组件标识',
    amountCents: '金额',
    maxRedemptions: '最多兑换次数',
    expiresAt: '过期时间',
    value: '设置值'
  }[key] || columnLabel(key) || key || '参数';
}

function issueText(issue) {
  const name = fieldLabel(issue.path);
  if (issue.code === 'invalid_type') return `${name} 类型不正确或未填写`;
  if (issue.code === 'too_small') return `${name} 数值过小或长度不足`;
  if (issue.code === 'too_big') return `${name} 数值过大或长度超限`;
  if (issue.code === 'invalid_enum_value') return `${name} 不在允许范围内`;
  if (issue.code === 'invalid_string') return `${name} 格式不正确`;
  return `${name}：${issue.message || '参数不正确'}`;
}

function userError(error, fallback = '操作失败') {
  if (!error) return fallback;
  if (error.issues?.length) {
    return `${error.message || '参数校验失败'}：${error.issues.slice(0, 3).map(issueText).join('；')}`;
  }
  if (error.upstreamUrl) return `${error.message || fallback}（上游地址：${error.upstreamUrl}）`;
  if (error.status) return `${error.message || fallback}（HTTP ${error.status}）`;
  return error.message || fallback;
}

function jsonInputValue(value) {
  if (value === null || value === undefined || value === '') return '{}';
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  return JSON.stringify(value, null, 2);
}

const nodeTypeDefaults = {
  text_to_text: { capabilityKey: 'text.dialogue', modality: 'text', inputModalities: ['text'], outputModalities: ['text'] },
  image_to_text: { capabilityKey: 'vision.describe', modality: 'text', inputModalities: ['image', 'text'], outputModalities: ['text'] },
  text_to_image: { capabilityKey: 'image.generate', modality: 'image', inputModalities: ['text'], outputModalities: ['image'] },
  text_to_video: { capabilityKey: 'video.generate', modality: 'video', inputModalities: ['text'], outputModalities: ['video'] },
  image_to_video: { capabilityKey: 'video.image.animate', modality: 'video', inputModalities: ['image', 'text'], outputModalities: ['video'] }
};

const nodeTypeOptions = Object.keys(nodeTypeDefaults);
const modalityOptions = ['text', 'image', 'video', 'audio', 'utility'];
const modelStatusOptions = ['online', 'testing', 'offline'];
const componentCategoryOptions = ['input', 'text', 'multimodal', 'image', 'video', 'output'];
const componentPresetOptions = [
  ['auto', '按绑定模型自动匹配'],
  ['text_to_text', '文生文节点'],
  ['image_to_text', '图生文节点'],
  ['text_to_image', '文生图节点'],
  ['text_to_video', '文生视频节点'],
  ['image_to_video', '图生视频节点'],
  ['input_text', '文本输入节点'],
  ['input_asset', '图片资产输入节点'],
  ['asset_output', '资产输出节点']
];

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
    modelKey: row.mapped_model_key || `${row.provider_key}.${row.upstream_model_name}`.replace(/[^a-z0-9._-]/gi, '-').slice(0, 80),
    name: row.mapped_name || row.upstream_model_name || '',
    modality: row.mapped_modality || defaults.modality,
    nodeType,
    capabilityKey: schema.capabilityKey || defaults.capabilityKey,
    priceCents: row.mapped_price_cents ?? 0,
    latencyMs: row.mapped_latency_ms ?? 1000,
    schema: JSON.stringify(schema, null, 2)
  };
}

function modelSchema(row) {
  return parseJsonish(row?.schema || row?.schema_json, {});
}

function modelNodeType(row) {
  return modelSchema(row).nodeType || '';
}

function modelOptionLabel(row) {
  const nodeType = modelNodeType(row);
  const price = money(row.price_cents || 0);
  const status = row.status ? enumLabel(row.status) : '未知';
  return `${row.name || row.model_key} · ${row.model_key} · ${nodeType ? enumLabel(nodeType) : enumLabel(row.modality)} · ${price} · ${status}`;
}

function providerOptionLabel(row) {
  return `${row.name || row.provider_key} · ${row.provider_key} · ${enumLabel(row.status)}`;
}

function providerModelOptionLabel(row) {
  const mapped = row.mapped_model_key ? ` -> ${row.mapped_model_key}` : '';
  return `${row.upstream_model_name}${mapped} · ${enumLabel(row.status)}`;
}

function modalityForNodeType(nodeType) {
  return nodeTypeDefaults[nodeType]?.modality || 'text';
}

function componentCategoryForNodeType(nodeType) {
  return ({
    text_to_text: 'text',
    image_to_text: 'multimodal',
    text_to_image: 'image',
    text_to_video: 'video',
    image_to_video: 'video'
  })[nodeType] || 'image';
}

function defaultComponentKeyForModel(modelKey, nodeType) {
  if (!modelKey) return '';
  return `${componentCategoryForNodeType(nodeType)}.${modelKey}`.replace(/[^a-z0-9._-]/gi, '-').slice(0, 80);
}

function componentPresetFor(value) {
  const preset = value === 'auto' ? 'text_to_image' : value;
  if (preset === 'input_text') {
    return {
      category: 'input',
      description: '读取用户输入的文本内容，作为下游组件输入。',
      inputSchema: { prompt: { type: 'string', required: true } },
      outputSchema: { text: { type: 'string' } },
      uiSchema: { fields: [{ key: 'fallbackText', label: '默认文本', type: 'textarea', required: false }] }
    };
  }
  if (preset === 'input_asset') {
    return {
      category: 'input',
      description: '读取用户上传或登记的图片资产，作为下游组件输入。',
      inputSchema: { assetId: { type: 'number', required: true } },
      outputSchema: { asset: { type: 'asset_ref' } },
      uiSchema: { fields: [{ key: 'assetId', label: '资产 ID', type: 'number', required: false }] }
    };
  }
  if (preset === 'asset_output') {
    return {
      category: 'output',
      description: '把上游运行结果作为任务最终输出。',
      inputSchema: { value: { type: 'asset_ref|string', required: true } },
      outputSchema: { output: { type: 'asset_ref|string' } },
      uiSchema: { fields: [{ key: 'label', label: '输出名称', type: 'text', required: false }] }
    };
  }
  if (preset === 'text_to_text') {
    return {
      category: 'text',
      description: '基于文本输入生成脚本、提示词或对话回复。',
      inputSchema: { text: { type: 'string', required: true } },
      outputSchema: { text: { type: 'string' } },
      uiSchema: { fields: [{ key: 'instruction', label: '生成要求', type: 'textarea', required: false }] }
    };
  }
  if (preset === 'image_to_text') {
    return {
      category: 'multimodal',
      description: '读取图片资产并输出画面描述、角色分析或商品卖点。',
      inputSchema: { asset: { type: 'asset_ref', required: true }, text: { type: 'string', required: false } },
      outputSchema: { text: { type: 'string' } },
      uiSchema: { fields: [{ key: 'question', label: '分析问题', type: 'textarea', required: false }] }
    };
  }
  if (preset === 'text_to_video') {
    return {
      category: 'video',
      description: '根据文本提示生成视频任务和可追溯的视频资产。',
      inputSchema: { text: { type: 'string', required: true } },
      outputSchema: { asset: { type: 'asset_ref' } },
      uiSchema: { fields: [
        { key: 'duration', label: '时长秒数', type: 'number', required: false },
        { key: 'ratio', label: '画幅', type: 'select', options: ['9:16', '16:9', '1:1'], required: false }
      ] }
    };
  }
  if (preset === 'image_to_video') {
    return {
      category: 'video',
      description: '根据首帧图片和提示词生成视频任务和可追溯的视频资产。',
      inputSchema: { asset: { type: 'asset_ref', required: true }, text: { type: 'string', required: false } },
      outputSchema: { asset: { type: 'asset_ref' } },
      uiSchema: { fields: [
        { key: 'motion', label: '运动描述', type: 'textarea', required: false },
        { key: 'duration', label: '时长秒数', type: 'number', required: false }
      ] }
    };
  }
  return {
    category: 'image',
    description: '根据文本提示生成图片资产。',
    inputSchema: { text: { type: 'string', required: true } },
    outputSchema: { asset: { type: 'asset_ref' } },
    uiSchema: { fields: [
      { key: 'title', label: '图片标题', type: 'text', required: false },
      { key: 'ratio', label: '画幅', type: 'select', options: ['1:1', '3:4', '9:16', '16:9'], required: false }
    ] }
  };
}

function jsonPretty(value) {
  return JSON.stringify(value || {}, null, 2);
}

function MessageBanner({ message, onClose }) {
  if (!message) return null;
  const item = typeof message === 'string' ? messageOf('info', message) : message;
  return (
    <div className={`notice ${item.type || 'info'}`} role={item.type === 'error' ? 'alert' : 'status'}>
      <div>
        <strong>{item.title}</strong>
        {item.detail && <p>{item.detail}</p>}
      </div>
      {onClose && <button type="button" onClick={onClose}>关闭</button>}
    </div>
  );
}

function paramsFor(pageState) {
  const params = new URLSearchParams();
  params.set('page', pageState.page);
  params.set('pageSize', pageState.pageSize);
  if (pageState.q) params.set('q', pageState.q);
  if (pageState.status && pageState.status !== 'all') params.set('status', pageState.status);
  if (pageState.role && pageState.role !== 'all') params.set('role', pageState.role);
  if (pageState.sortBy) params.set('sortBy', pageState.sortBy);
  if (pageState.sortDir) params.set('sortDir', pageState.sortDir);
  return params.toString();
}

function defaultPageFor(section) {
  return { ...defaultPage, sortBy: resourceConfig[section]?.columns?.[0] || 'id' };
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
  const [actionBusy, setActionBusy] = useState('');
  const [drawer, setDrawer] = useState(null);
  const [adminOptions, setAdminOptions] = useState({ providers: [], models: [], providerModels: [] });

  const pageState = pages[active] || defaultPageFor(active);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('sf-theme', theme);
  }, [theme]);

  async function api(path, options = {}) {
    const url = `${API_BASE}${path}`;
    let response;
    try {
      response = await fetch(url, {
        ...options,
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(options.headers || {})
        }
      });
    } catch (networkError) {
      const error = new Error(`无法连接后端服务，请检查 API 是否可访问：${API_BASE}`);
      error.cause = networkError;
      throw error;
    }
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { message: text };
    }
    if (!response.ok) {
      const error = new Error(body?.message || text || `请求失败`);
      error.status = response.status;
      error.issues = body?.issues || null;
      error.upstreamUrl = body?.upstreamUrl || '';
      error.path = path;
      throw error;
    }
    return body;
  }

  function showInfo(title, detail = '') {
    setMessage(messageOf('info', title, detail));
  }

  function showSuccess(title, detail = '') {
    setMessage(messageOf('success', title, detail));
  }

  function showError(title, error, detail = '') {
    setMessage(messageOf('error', title, detail || userError(error, title)));
  }

  async function loadAdminOptions() {
    if (!token) return;
    const optionState = { ...defaultPage, page: 1, pageSize: 200, q: '', status: 'all', role: 'all' };
    try {
      const [providers, models, providerModels] = await Promise.all([
        api(`/api/admin/providers?${paramsFor(optionState)}`),
        api(`/api/admin/models?${paramsFor(optionState)}`),
        api(`/api/admin/provider-models?${paramsFor(optionState)}`)
      ]);
      setAdminOptions({
        providers: providers.items || [],
        models: models.items || [],
        providerModels: providerModels.items || []
      });
    } catch (error) {
      console.warn('Failed to load admin options', error);
    }
  }

  async function runAction(key, pendingTitle, action, successTitle, options = {}) {
    if (key && actionBusy) {
      showInfo('已有操作正在执行', '请等待当前操作完成后再继续。');
      return null;
    }
    if (key) setActionBusy(key);
    if (pendingTitle) showInfo(pendingTitle);
    try {
      const result = await action();
      if (options.closeDrawer) setDrawer(null);
      const nextTitle = typeof successTitle === 'function' ? successTitle(result) : successTitle;
      if (nextTitle) showSuccess(nextTitle);
      if (options.refresh !== false) await refreshWith(options.refreshPatch || {});
      if (options.refreshOptions) await loadAdminOptions();
      return result;
    } catch (error) {
      showError(options.errorTitle || '操作失败', error);
      if (options.throwOnError) throw error;
      return null;
    } finally {
      if (key) setActionBusy('');
    }
  }

  async function load(section = active, nextState = null, options = {}) {
    if (!token) return;
    setLoading(true);
    if (options.clearMessage !== false) setMessage('');
    try {
      const me = await api('/api/users/me');
      setUser(me);
      if (me.role !== 'admin') {
        showError('当前账号没有管理员权限');
        return;
      }
      const summary = await api('/api/admin/overview');
      setOverview(summary);
      await loadAdminOptions();
      if (section !== 'overview') {
        const state = { ...defaultPageFor(section), ...(pages[section] || {}), ...(nextState || {}) };
        const result = await api(`/api/admin/${section}?${paramsFor(state)}`);
        setPages((current) => ({ ...current, [section]: { ...state, ...result } }));
      }
    } catch (error) {
      showError('加载失败', error);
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
      const body = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(loginForm)
      });
      localStorage.setItem('sf-admin-token', body.token);
      setToken(body.token);
      setUser(body.user);
      showSuccess('登录成功');
    } catch (error) {
      showError('登录失败', error);
    }
  }

  function logout() {
    localStorage.removeItem('sf-admin-token');
    setToken('');
    setUser(null);
  }

  async function refreshWith(patch = {}) {
    const next = { ...defaultPageFor(active), ...pageState, ...patch };
    await load(active, next, { clearMessage: false });
  }

  async function createUser(payload) {
    return runAction('create-user', '正在创建用户...', () => api('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) }), '用户已创建', { closeDrawer: true, refreshPatch: { page: 1 }, errorTitle: '创建用户失败', throwOnError: true });
  }

  async function updateUser(row, payload) {
    return runAction(`update-user-${row.id}`, `正在更新用户 #${row.id}...`, () => api(`/api/admin/users/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) }), '用户已更新', { closeDrawer: true, errorTitle: '更新用户失败', throwOnError: true });
  }

  async function adjustBalance(row, payload) {
    return runAction(`balance-${row.id}`, `正在调整用户 #${row.id} 余额...`, () => api(`/api/admin/users/${row.id}/balance`, { method: 'POST', body: JSON.stringify(payload) }), '余额已调整', { closeDrawer: true, errorTitle: '调整余额失败', throwOnError: true });
  }

  async function confirmOrder(row) {
    return runAction(`confirm-order-${row.id}`, `正在确认订单 #${row.id}...`, () => api(`/api/admin/payments/${row.id}/confirm`, { method: 'POST' }), `订单 #${row.id} 已确认入账`, { errorTitle: '确认入账失败' });
  }

  async function refundOrder(row, payload) {
    const amount = Number(payload.amountCents || 0);
    return runAction(`refund-order-${row.id}`, `正在退款订单 #${row.id}...`, () => api(`/api/admin/payments/${row.id}/refund`, {
      method: 'POST',
      body: JSON.stringify({ amountCents: amount, adminNote: payload.adminNote || '管理员原渠道退款' })
    }), `订单 #${row.id} 已退款 ${amount} 分`, { closeDrawer: true, errorTitle: '退款失败', throwOnError: true });
  }

  async function updateModel(row, payload) {
    return runAction(`update-model-${row.id}`, `正在保存模型 #${row.id}...`, () => api(`/api/admin/models/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) }), '模型配置已更新', { closeDrawer: true, errorTitle: '保存模型失败', throwOnError: true, refreshOptions: true });
  }

  async function createModel(payload) {
    return runAction('create-model', '正在创建模型...', () => api('/api/admin/models', { method: 'POST', body: JSON.stringify(payload) }), '模型已创建', { closeDrawer: true, refreshPatch: { page: 1 }, errorTitle: '创建模型失败', throwOnError: true, refreshOptions: true });
  }

  async function createComponent(payload) {
    return runAction('create-component', '正在创建组件...', () => api('/api/admin/components', { method: 'POST', body: JSON.stringify(payload) }), '组件已创建', { closeDrawer: true, refreshPatch: { page: 1 }, errorTitle: '创建组件失败', throwOnError: true, refreshOptions: true });
  }

  async function updateComponent(row, payload) {
    return runAction(`update-component-${row.id}`, `正在保存组件 #${row.id}...`, () => api(`/api/admin/components/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) }), '组件已更新', { closeDrawer: true, errorTitle: '保存组件失败', throwOnError: true, refreshOptions: true });
  }

  async function createProvider(payload) {
    return runAction('create-provider', '正在创建供应方...', () => api('/api/admin/providers', { method: 'POST', body: JSON.stringify(payload) }), '供应方已创建', { closeDrawer: true, refreshPatch: { page: 1 }, errorTitle: '创建供应方失败', throwOnError: true, refreshOptions: true });
  }

  async function updateProvider(row, payload) {
    return runAction(`update-provider-${row.id}`, `正在保存供应方 #${row.id}...`, () => api(`/api/admin/providers/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) }), '供应方已更新', { closeDrawer: true, errorTitle: '保存供应方失败', throwOnError: true, refreshOptions: true });
  }

  async function testProvider(row) {
    return runAction(
      `provider-test-${row.id}`,
      `正在测试供应方 #${row.id}...`,
      () => api(`/api/admin/providers/${row.id}/test`, { method: 'POST' }),
      (result) => `供应方 #${row.id} 测试通过：${result.modelCount || 0} 个模型，${result.responseMs || 0}ms`,
      { errorTitle: `供应方 #${row.id} 测试失败` }
    );
  }

  async function syncProvider(row) {
    return runAction(
      `provider-sync-${row.id}`,
      `正在同步供应方 #${row.id} 的上游模型...`,
      () => api(`/api/admin/providers/${row.id}/sync-models`, { method: 'POST' }),
      (result) => `供应方 #${row.id} 已同步 ${result.syncedCount || 0} 个模型`,
      { errorTitle: `供应方 #${row.id} 同步失败` }
    );
  }

  async function updateWithdraw(row, payload) {
    return runAction(`withdraw-${row.id}`, `正在处理提现单 #${row.id}...`, () => api(`/api/admin/withdraw-orders/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) }), `提现单 #${row.id} 已更新`, { closeDrawer: true, errorTitle: '保存提现审核失败', throwOnError: true });
  }

  async function createCoupon(payload) {
    return runAction('create-coupon', '正在创建优惠券...', () => api('/api/admin/coupons', { method: 'POST', body: JSON.stringify(payload) }), '优惠券已创建', { closeDrawer: true, refreshPatch: { page: 1 }, errorTitle: '创建优惠券失败', throwOnError: true });
  }

  async function updateCoupon(row, payload) {
    return runAction(`update-coupon-${row.id}`, `正在保存优惠券 #${row.id}...`, () => api(`/api/admin/coupons/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) }), `优惠券 #${row.id} 已更新`, { closeDrawer: true, errorTitle: '保存优惠券失败', throwOnError: true });
  }

  async function reviewWorkshopReport(row, payload) {
    return runAction(`review-report-${row.id}`, `正在处理举报 #${row.id}...`, () => api(`/api/admin/workshop-reports/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) }), `举报 #${row.id} 已处理`, { closeDrawer: true, errorTitle: '处理举报失败', throwOnError: true });
  }

  async function refreshProviderJob(row) {
    return runAction(`provider-job-${row.id}`, `正在刷新上游任务 #${row.id}...`, () => api(`/api/admin/provider-jobs/${row.id}/refresh`, { method: 'POST' }), (result) => `上游任务 #${row.id} 已刷新：${enumLabel(result.status || row.status)}`, { errorTitle: '刷新上游任务失败' });
  }

  async function pollProviderJobs() {
    return runAction('poll-provider-jobs', '正在批量刷新上游任务...', () => api('/api/admin/provider-jobs/poll', { method: 'POST' }), (result) => `上游任务批量刷新完成：成功 ${result.refreshed || 0} 个，失败 ${result.failed || 0} 个`, { errorTitle: '批量刷新上游任务失败' });
  }

  async function updateProviderModel(row, payload) {
    return runAction(`update-provider-model-${row.id}`, `正在保存上游模型 #${row.id}...`, () => api(`/api/admin/provider-models/${row.id}`, { method: 'PATCH', body: JSON.stringify(payload) }), '上游模型已更新', { closeDrawer: true, errorTitle: '保存上游模型失败', throwOnError: true, refreshOptions: true });
  }

  async function batchStatus(section, status, ids) {
    return runAction(
      `batch-status-${section}`,
      `正在批量更新 ${ids.length} 条记录...`,
      () => api(`/api/admin/${section}/batch-status`, {
        method: 'POST',
        body: JSON.stringify({ ids, status })
      }),
      (result) => `批量更新完成：${result.updated || 0} / ${result.requested || ids.length} 条已设为 ${enumLabel(status)}`,
      { errorTitle: '批量更新失败', throwOnError: true, refreshOptions: true }
    );
  }

  async function batchMapProviderModels(ids) {
    return runAction(
      'batch-map-provider-models',
      `正在映射 ${ids.length} 个上游模型...`,
      () => api('/api/admin/provider-models/batch-map', {
        method: 'POST',
        body: JSON.stringify({ ids })
      }),
      (result) => `批量映射完成：${result.mapped || 0} / ${result.requested || ids.length} 个上游模型已导入平台模型`,
      { errorTitle: '批量映射失败', throwOnError: true, refreshOptions: true }
    );
  }

  async function batchDelete(section, ids) {
    return runAction(
      `batch-delete-${section}`,
      `正在批量删除 ${ids.length} 条记录...`,
      () => api(`/api/admin/${section}/batch-delete`, {
        method: 'POST',
        body: JSON.stringify({ ids })
      }),
      (result) => `批量删除完成：${result.deleted || 0} / ${result.requested || ids.length} 条`,
      { errorTitle: '批量删除失败', throwOnError: true, refreshOptions: true }
    );
  }

  async function updateSetting(row, value) {
    return runAction(`setting-${row.setting_key}`, `正在保存设置 ${row.setting_key}...`, () => api(`/api/admin/settings/${row.setting_key}`, { method: 'PATCH', body: JSON.stringify({ value }) }), '平台设置已保存', { closeDrawer: true, errorTitle: '保存平台设置失败', throwOnError: true });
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

  const currentGroup = navGroups.find((group) => group.sections.includes(active)) || navGroups[0];
  const currentSubSections = currentGroup.sections.map((key) => sectionMap.get(key)).filter(Boolean);
  const activeLabel = sectionMap.get(active)?.[1] || '总览';

  if (!token) {
    return (
      <main className="auth-page">
        <form className="auth-card" onSubmit={login}>
          <img src="/brand/logo-icon.png" alt="seeFactory" />
          <h1>seeFactory 管理后台</h1>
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
          {message && <MessageBanner message={message} onClose={() => setMessage('')} />}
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
        <nav aria-label="后台主模块">
          {navGroups.map(({ key, label, Icon, sections: groupSections }) => (
            <button key={key} className={currentGroup.key === key ? 'active' : ''} onClick={() => setActive(groupSections[0])}>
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
            <p className="eyebrow">管理后台</p>
            <h1>{active === 'overview' ? '运营总览' : activeLabel}</h1>
          </div>
          <div className="account-role">{user?.displayName}<span>{enumLabel(user?.role)}</span></div>
        </header>

        {message && <MessageBanner message={message} onClose={() => setMessage('')} />}

        {currentSubSections.length > 1 && (
          <div className="section-tabs" role="tablist" aria-label={`${currentGroup.label}二级页面`}>
            {currentSubSections.map(([key, label, Icon]) => (
              <button key={key} className={active === key ? 'active' : ''} onClick={() => setActive(key)}>
                <Icon size={15} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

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
            actionBusy={actionBusy}
            refreshProviderJob={refreshProviderJob}
            pollProviderJobs={pollProviderJobs}
            batchStatus={batchStatus}
            batchMapProviderModels={batchMapProviderModels}
            batchDelete={batchDelete}
          />
        )}
      </section>

      {drawer?.type === 'createUser' && <UserDrawer title="新增用户" onClose={() => setDrawer(null)} onSubmit={createUser} />}
      {drawer?.type === 'editUser' && <UserDrawer title={`编辑用户 #${drawer.row.id}`} row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateUser(drawer.row, payload)} />}
      {drawer?.type === 'balance' && <BalanceDrawer row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => adjustBalance(drawer.row, payload)} />}
      {drawer?.type === 'createModel' && <ModelDrawer title="新增平台模型" options={adminOptions} onClose={() => setDrawer(null)} onSubmit={createModel} />}
      {drawer?.type === 'model' && <ModelDrawer title={`编辑模型 #${drawer.row.id}`} row={drawer.row} options={adminOptions} onClose={() => setDrawer(null)} onSubmit={(payload) => updateModel(drawer.row, payload)} />}
      {drawer?.type === 'createComponent' && <ComponentDrawer title="新增组件" options={adminOptions} onClose={() => setDrawer(null)} onSubmit={createComponent} />}
      {drawer?.type === 'component' && <ComponentDrawer title={`编辑组件 #${drawer.row.id}`} row={drawer.row} options={adminOptions} onClose={() => setDrawer(null)} onSubmit={(payload) => updateComponent(drawer.row, payload)} />}
      {drawer?.type === 'createProvider' && <ProviderDrawer title="新增供应方" onClose={() => setDrawer(null)} onSubmit={createProvider} />}
      {drawer?.type === 'provider' && <ProviderDrawer title={`编辑供应方 #${drawer.row.id}`} row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateProvider(drawer.row, payload)} />}
      {drawer?.type === 'providerModel' && <ProviderModelDrawerV2 row={drawer.row} options={adminOptions} onClose={() => setDrawer(null)} onSubmit={(payload) => updateProviderModel(drawer.row, payload)} />}
      {drawer?.type === 'withdraw' && <WithdrawDrawer row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateWithdraw(drawer.row, payload)} />}
      {drawer?.type === 'refund' && <RefundDrawer row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => refundOrder(drawer.row, payload)} />}
      {drawer?.type === 'createCoupon' && <CouponDrawer title="新增优惠券" onClose={() => setDrawer(null)} onSubmit={createCoupon} />}
      {drawer?.type === 'coupon' && <CouponDrawer title={`编辑优惠券 #${drawer.row.id}`} row={drawer.row} onClose={() => setDrawer(null)} onSubmit={(payload) => updateCoupon(drawer.row, payload)} />}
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
          <p className="eyebrow">模型接入</p>
          <h2>模型接入配置</h2>
          <p>管理员必须先完成供应方、上游模型、平台模型和节点组件配置，用户控制台、移动端、工作流和操练场才能调度真实模型。</p>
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

function ResourcePage({ section, config, pageState, loading, refreshWith, setDrawer, confirmOrder, refundOrder, testProvider, syncProvider, actionBusy, refreshProviderJob, pollProviderJobs, batchStatus, batchMapProviderModels, batchDelete }) {
  const columns = config.columns;
  const rows = pageState.items || [];
  const busy = Boolean(actionBusy);
  const batchActions = adminBatchActionConfig[section] || [];
  const selectable = batchActions.length > 0;
  const rowIds = rows.map((row) => row.id).filter(Boolean);
  const [selectedIds, setSelectedIds] = useState([]);
  const allSelected = rowIds.length > 0 && rowIds.every((id) => selectedIds.includes(id));

  useEffect(() => {
    setSelectedIds([]);
  }, [section, pageState.page, pageState.pageSize, pageState.q, pageState.status, pageState.role, pageState.sortBy, pageState.sortDir]);

  function toggleRow(id) {
    setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  function togglePage() {
    setSelectedIds(allSelected ? [] : rowIds);
  }

  function sortBy(key) {
    const nextDir = pageState.sortBy === key && pageState.sortDir === 'desc' ? 'asc' : 'desc';
    refreshWith({ sortBy: key, sortDir: nextDir, page: 1 });
  }

  async function applyBatchAction(action) {
    if (!selectedIds.length) return;
    if (action.type === 'status') {
      await batchStatus(section, action.status, selectedIds);
    } else if (action.type === 'map') {
      await batchMapProviderModels(selectedIds);
    } else if (action.type === 'delete') {
      await batchDelete(section, selectedIds);
    }
    setSelectedIds([]);
  }

  return (
    <section className="resource">
      <div className="resource-head">
        <div>
          <h2>{config.title}</h2>
          <p>{config.description}</p>
        </div>
        <div className="resource-actions">
          {section === 'coupons' && <button className="primary" disabled={busy} onClick={() => setDrawer({ type: 'createCoupon' })}><Plus size={15} /> 新增优惠券</button>}
          {section === 'provider-jobs' && <button className="primary" disabled={busy} onClick={pollProviderJobs}><RefreshCw size={15} /> {actionBusy === 'poll-provider-jobs' ? '刷新中...' : '批量刷新'}</button>}
          {section === 'users' && <button className="primary" disabled={busy} onClick={() => setDrawer({ type: 'createUser' })}><Plus size={15} /> 新增用户</button>}
          {section === 'providers' && <button className="primary" disabled={busy} onClick={() => setDrawer({ type: 'createProvider' })}><Plus size={15} /> 新增供应方</button>}
          {section === 'models' && <button className="primary" disabled={busy} onClick={() => setDrawer({ type: 'createModel' })}><Plus size={15} /> 新增模型</button>}
          {section === 'components' && <button className="primary" disabled={busy} onClick={() => setDrawer({ type: 'createComponent' })}><Plus size={15} /> 新增组件</button>}
          <button disabled={loading || busy} onClick={() => refreshWith()}><RefreshCw size={15} /> {loading ? '刷新中...' : '刷新'}</button>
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
            {config.statusOptions.map((status) => <option key={status} value={status}>{enumLabel(status)}</option>)}
          </select>
        )}
        {section === 'users' && (
          <select value={pageState.role || 'all'} onChange={(event) => refreshWith({ role: event.target.value, page: 1 })}>
            <option value="all">全部角色</option>
            {config.roleOptions.map((role) => <option key={role} value={role}>{enumLabel(role)}</option>)}
          </select>
        )}
        <select value={pageState.pageSize} onChange={(event) => refreshWith({ pageSize: Number(event.target.value), page: 1 })}>
          {[10, 20, 50, 100].map((size) => <option key={size} value={size}>{size} / 页</option>)}
        </select>
      </div>

      <div className="panel table-panel">
        {loading && <div className="loading-line">正在加载...</div>}
        {selectable && (
          <div className="batch-bar">
            <span>已选 {selectedIds.length} / 当前页 {rowIds.length}</span>
            <div className="batch-actions">
              {batchActions.map((action) => {
                const className = action.tone === 'primary' ? 'soft-primary' : action.tone === 'danger' ? 'danger-action' : 'soft-action';
                return (
                  <button
                    key={`${action.type}-${action.status || action.label}`}
                    className={className}
                    disabled={busy || !selectedIds.length}
                    onClick={() => applyBatchAction(action)}
                  >
                    {action.label}
                  </button>
                );
              })}
            </div>
            <button disabled={!selectedIds.length} onClick={() => setSelectedIds([])}>清空选择</button>
          </div>
        )}
        {!rows.length ? (
          <div className="empty">暂无数据</div>
        ) : (
          <div className="table">
            <div className="tr head" style={{ '--cols': columns.length + 1 + (selectable ? 1 : 0) }}>
              {selectable && (
                <span className="check-cell">
                  <input type="checkbox" checked={allSelected} onChange={togglePage} aria-label="选择当前页" />
                </span>
              )}
              {columns.map((key) => (
                <span key={key}>
                  <button className={`sort-link ${pageState.sortBy === key ? 'active' : ''}`} onClick={() => sortBy(key)}>
                    {columnLabel(key)}
                    {pageState.sortBy === key && <small>{pageState.sortDir === 'asc' ? '↑' : '↓'}</small>}
                  </button>
                </span>
              ))}
              <span>操作</span>
            </div>
            {rows.map((row) => (
              <div className="tr" key={row.id || row.setting_key} style={{ '--cols': columns.length + 1 + (selectable ? 1 : 0) }}>
                {selectable && (
                  <span className="check-cell">
                    <input type="checkbox" checked={selectedIds.includes(row.id)} onChange={() => toggleRow(row.id)} aria-label={`选择 ${row.id}`} />
                  </span>
                )}
                {columns.map((key) => <span key={key} title={formatValue(key, row[key])}>{formatValue(key, row[key])}</span>)}
                <span className="row-actions">
                  <RowActions section={section} row={row} setDrawer={setDrawer} confirmOrder={confirmOrder} refundOrder={refundOrder} testProvider={testProvider} syncProvider={syncProvider} actionBusy={actionBusy} refreshProviderJob={refreshProviderJob} />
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

function RowActions({ section, row, setDrawer, confirmOrder, refundOrder, testProvider, syncProvider, actionBusy, refreshProviderJob }) {
  const busy = Boolean(actionBusy);
  if (section === 'providers') {
    const testing = actionBusy === `provider-test-${row.id}`;
    const syncing = actionBusy === `provider-sync-${row.id}`;
    return (
      <>
        <button disabled={busy} onClick={() => testProvider(row)}><Activity size={14} /> {testing ? '测试中...' : '测试'}</button>
        <button disabled={busy} onClick={() => syncProvider(row)}><RefreshCw size={14} /> {syncing ? '同步中...' : '同步模型'}</button>
        <button disabled={busy} onClick={() => setDrawer({ type: 'provider', row })}><Pencil size={14} /> 编辑</button>
      </>
    );
  }
  if (section === 'withdraw-orders') return <button disabled={busy} onClick={() => setDrawer({ type: 'withdraw', row })}><Pencil size={14} /> 审核</button>;
  if (section === 'coupons') return <button disabled={busy} onClick={() => setDrawer({ type: 'coupon', row })}><Pencil size={14} /> 编辑</button>;
  if (section === 'workshop-reports') return <button disabled={busy} onClick={() => setDrawer({ type: 'workshopReport', row })}><ShieldCheck size={14} /> 处理</button>;
  if (section === 'provider-jobs') {
    const refreshing = actionBusy === `provider-job-${row.id}`;
    return ['queued', 'running', 'waiting_callback'].includes(row.status)
      ? <button disabled={busy} onClick={() => refreshProviderJob(row)}><RefreshCw size={14} /> {refreshing ? '刷新中...' : '刷新'}</button>
      : <em>{enumLabel(row.status)}</em>;
  }
  if (section === 'users') {
    return (
      <>
        <button disabled={busy} onClick={() => setDrawer({ type: 'editUser', row })}><Pencil size={14} /> 编辑</button>
        <button disabled={busy} onClick={() => setDrawer({ type: 'balance', row })}><BadgeCent size={14} /> 调额</button>
      </>
    );
  }
  if (section === 'orders') {
    if (row.status === 'pending') return <button disabled={busy} onClick={() => confirmOrder(row)}>确认入账</button>;
    if (row.status === 'paid' && ['wechat', 'alipay'].includes(row.channel)) return <button disabled={busy} onClick={() => setDrawer({ type: 'refund', row })}><RefreshCw size={14} /> 退款</button>;
    return <em>{enumLabel(row.status)}</em>;
  }
  if (section === 'provider-models') return <button disabled={busy} onClick={() => setDrawer({ type: 'providerModel', row })}><Pencil size={14} /> 映射</button>;
  if (section === 'models') return <button disabled={busy} onClick={() => setDrawer({ type: 'model', row })}><Pencil size={14} /> 编辑</button>;
  if (section === 'components') return <button disabled={busy} onClick={() => setDrawer({ type: 'component', row })}><Pencil size={14} /> 编辑</button>;
  if (section === 'settings') return <button disabled={busy} onClick={() => setDrawer({ type: 'setting', row })}><Pencil size={14} /> 编辑</button>;
  return <em>查看</em>;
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

function DrawerError({ error }) {
  if (!error) return null;
  return <MessageBanner message={messageOf('error', '保存失败', error)} />;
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
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      await onSubmit(row ? {
        displayName: form.displayName,
        role: form.role,
        status: form.status,
        ...(form.password ? { password: form.password } : {})
      } : form);
    } catch (submitError) {
      setError(userError(submitError, '保存用户失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={save}>{saving ? '保存中...' : '保存'}</button></>}
    >
      {!row && <label>邮箱<input value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>}
      <label>显示名称<input value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} /></label>
      <label>角色<select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
        {['creator', 'admin'].map((role) => <option key={role} value={role}>{enumLabel(role)}</option>)}
      </select></label>
      <label>状态<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['active', 'disabled'].map((status) => <option key={status} value={status}>{enumLabel(status)}</option>)}
      </select></label>
      <label>密码<input type="password" value={form.password} placeholder={row ? '留空则不修改' : '至少 8 位'} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
      {!row && <label>初始余额（分）<input type="number" value={form.balanceCents} onChange={(event) => setForm({ ...form, balanceCents: Number(event.target.value || 0) })} /></label>}
      <DrawerError error={error} />
    </Drawer>
  );
}

function BalanceDrawer({ row, onClose, onSubmit }) {
  const [form, setForm] = useState({ mode: 'add', amountCents: 0, reason: 'admin_balance_adjust' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      await onSubmit(form);
    } catch (submitError) {
      setError(userError(submitError, '调整余额失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={`调整余额 #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={save}>{saving ? '处理中...' : '确认调整'}</button></>}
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
      <DrawerError error={error} />
    </Drawer>
  );
}

function ModelDrawer({ title, row, options = {}, onClose, onSubmit }) {
  const initialSchema = modelSchema(row);
  const initialNodeType = initialSchema.nodeType || (row?.modality === 'video' ? 'text_to_video' : row?.modality === 'text' ? 'text_to_text' : 'text_to_image');
  const initialDefaults = nodeTypeDefaults[initialNodeType] || nodeTypeDefaults.text_to_text;
  const [form, setForm] = useState({
    modelKey: row?.model_key || '',
    name: row?.name || '',
    nodeType: initialNodeType,
    modality: row?.modality || initialDefaults.modality,
    provider: row?.provider || '',
    status: row?.status || 'testing',
    priceCents: row?.price_cents || 0,
    latencyMs: row?.latency_ms || 1000,
    upstreamModelName: initialSchema.upstreamModelName || initialSchema.upstream_model_name || '',
    capabilityKey: initialSchema.capabilityKey || initialDefaults.capabilityKey,
    schema: jsonPretty({
      protocol: 'QuantumNous/new-api-compatible',
      ...initialSchema,
      nodeType: initialNodeType,
      capabilityKey: initialSchema.capabilityKey || initialDefaults.capabilityKey,
      inputModalities: initialSchema.inputModalities || initialDefaults.inputModalities,
      outputModalities: initialSchema.outputModalities || initialDefaults.outputModalities
    })
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const providers = options.providers || [];
  const providerModels = options.providerModels || [];
  const providerExists = providers.some((item) => item.provider_key === form.provider);
  const upstreamOptions = providerModels.filter((item) => !form.provider || item.provider_key === form.provider);
  const upstreamExists = upstreamOptions.some((item) => item.upstream_model_name === form.upstreamModelName);

  function updateSchema(next) {
    const currentSchema = parseJsonish(form.schema, {});
    setForm((current) => ({ ...current, schema: jsonPretty({ ...currentSchema, ...next }) }));
  }

  function setNodeType(nodeType) {
    const defaults = nodeTypeDefaults[nodeType] || nodeTypeDefaults.text_to_text;
    const currentSchema = parseJsonish(form.schema, {});
    setForm({
      ...form,
      nodeType,
      modality: defaults.modality,
      capabilityKey: currentSchema.capabilityKey === form.capabilityKey ? defaults.capabilityKey : (currentSchema.capabilityKey || defaults.capabilityKey),
      schema: jsonPretty({
        ...currentSchema,
        nodeType,
        capabilityKey: currentSchema.capabilityKey === form.capabilityKey ? defaults.capabilityKey : (currentSchema.capabilityKey || defaults.capabilityKey),
        inputModalities: defaults.inputModalities,
        outputModalities: defaults.outputModalities
      })
    });
  }

  function setProvider(provider) {
    const nextUpstream = provider === form.provider ? form.upstreamModelName : '';
    const currentSchema = parseJsonish(form.schema, {});
    if (!nextUpstream) {
      delete currentSchema.upstreamModelName;
      delete currentSchema.upstream_model_name;
    }
    setForm({ ...form, provider, upstreamModelName: nextUpstream, schema: jsonPretty(currentSchema) });
  }

  function setUpstreamModel(upstreamModelName) {
    const selected = upstreamOptions.find((item) => item.upstream_model_name === upstreamModelName);
    const currentSchema = parseJsonish(form.schema, {});
    const nextForm = {
      ...form,
      upstreamModelName,
      name: form.name || upstreamModelName,
      schema: jsonPretty({ ...currentSchema, upstreamModelName })
    };
    if (!row && selected && !form.modelKey) {
      nextForm.modelKey = `${form.provider}.${upstreamModelName}`.replace(/[^a-z0-9._-]/gi, '-').slice(0, 80);
    }
    setForm(nextForm);
  }

  async function submit() {
    if (saving) return;
    setError('');
    try {
      const provider = form.provider.trim();
      const name = form.name.trim();
      if (!provider) throw new Error('请选择供应方');
      if (!name) throw new Error('请填写模型名称');
      if (!row && !form.modelKey.trim()) throw new Error('请填写模型标识');
      const defaults = nodeTypeDefaults[form.nodeType] || nodeTypeDefaults.text_to_text;
      const schema = {
        protocol: 'QuantumNous/new-api-compatible',
        ...JSON.parse(form.schema || '{}'),
        nodeType: form.nodeType,
        capabilityKey: form.capabilityKey || defaults.capabilityKey,
        inputModalities: defaults.inputModalities,
        outputModalities: defaults.outputModalities
      };
      if (form.upstreamModelName) {
        schema.upstreamModelName = form.upstreamModelName;
      } else {
        delete schema.upstreamModelName;
        delete schema.upstream_model_name;
      }
      const payload = {
        name,
        modality: form.modality,
        provider,
        status: form.status,
        priceCents: Number(form.priceCents || 0),
        latencyMs: Number(form.latencyMs || 0),
        schema
      };
      if (!row) payload.modelKey = form.modelKey.trim();
      setSaving(true);
      await onSubmit(payload);
    } catch (submitError) {
      setError(submitError instanceof SyntaxError ? '结构配置 JSON 不是合法 JSON' : userError(submitError, '保存模型失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={submit}>{saving ? '保存中...' : '保存模型'}</button></>}
    >
      {row ? (
        <div className="subject-card">
          <strong>{row.model_key}</strong>
          <span>{row.provider} / {row.modality}</span>
        </div>
      ) : (
        <label>模型标识<input value={form.modelKey} placeholder="newapi-main.gpt-image" onChange={(event) => setForm({ ...form, modelKey: event.target.value })} /></label>
      )}
      <label>名称<input value={form.name} placeholder="模型展示名称" onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
      <label>供应方<select value={form.provider} onChange={(event) => setProvider(event.target.value)}>
        <option value="">选择供应方</option>
        {form.provider && !providerExists && <option value={form.provider}>{form.provider}</option>}
        {providers.map((provider) => <option key={provider.id || provider.provider_key} value={provider.provider_key}>{providerOptionLabel(provider)}</option>)}
      </select></label>
      <label>上游模型<select value={form.upstreamModelName} disabled={!form.provider} onChange={(event) => setUpstreamModel(event.target.value)}>
        <option value="">{form.provider ? '不绑定上游模型 / 手动能力' : '先选择供应方'}</option>
        {form.upstreamModelName && !upstreamExists && <option value={form.upstreamModelName}>{form.upstreamModelName}</option>}
        {upstreamOptions.map((item) => <option key={item.id || item.upstream_model_name} value={item.upstream_model_name}>{providerModelOptionLabel(item)}</option>)}
      </select></label>
      <label>基础节点类型<select value={form.nodeType} onChange={(event) => setNodeType(event.target.value)}>
        {nodeTypeOptions.map((item) => <option key={item} value={item}>{enumLabel(item)}</option>)}
      </select></label>
      <label>输出模态<select value={form.modality} onChange={(event) => setForm({ ...form, modality: event.target.value })}>
        {modalityOptions.map((item) => <option key={item} value={item}>{enumLabel(item)}</option>)}
      </select></label>
      <label>状态<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {modelStatusOptions.map((status) => <option key={status} value={status}>{enumLabel(status)}</option>)}
      </select></label>
      <label>能力标识<input value={form.capabilityKey} placeholder="image.generate" onChange={(event) => {
        const capabilityKey = event.target.value;
        setForm({ ...form, capabilityKey });
        updateSchema({ capabilityKey });
      }} /></label>
      <label>价格（分）<input type="number" value={form.priceCents} onChange={(event) => setForm({ ...form, priceCents: Number(event.target.value || 0) })} /></label>
      <label>延迟估计（ms）<input type="number" value={form.latencyMs} onChange={(event) => setForm({ ...form, latencyMs: Number(event.target.value || 0) })} /></label>
      <label>结构配置 JSON<textarea value={form.schema} onChange={(event) => setForm({ ...form, schema: event.target.value })} /></label>
      <p className="field-hint">常规情况下只需要选择供应方、上游模型和基础节点类型；高级 JSON 会随选择自动写入 nodeType、capabilityKey 和输入输出模态。</p>
      <DrawerError error={error} />
    </Drawer>
  );
}

function ComponentDrawer({ title, row, options = {}, onClose, onSubmit }) {
  const [form, setForm] = useState({
    componentKey: row?.component_key || '',
    label: row?.label || '',
    category: row?.category || 'image',
    description: row?.description || '',
    modelKey: row?.model_key || '',
    schemaPreset: 'auto',
    inputSchema: JSON.stringify(parseJsonish(row?.input_schema_json, {}), null, 2),
    outputSchema: JSON.stringify(parseJsonish(row?.output_schema_json, {}), null, 2),
    uiSchema: JSON.stringify(parseJsonish(row?.ui_schema_json, { fields: [] }), null, 2)
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const models = options.models || [];
  const selectedModel = models.find((item) => item.model_key === form.modelKey);
  const selectedNodeType = modelNodeType(selectedModel);
  const modelExists = models.some((item) => item.model_key === form.modelKey);

  function applyComponentPreset(value, baseForm = form) {
    const actualPreset = value === 'auto' ? (modelNodeType(models.find((item) => item.model_key === baseForm.modelKey)) || 'text_to_image') : value;
    const preset = componentPresetFor(actualPreset);
    setForm({
      ...baseForm,
      schemaPreset: value,
      category: preset.category,
      description: baseForm.description || preset.description,
      inputSchema: jsonPretty(preset.inputSchema),
      outputSchema: jsonPretty(preset.outputSchema),
      uiSchema: jsonPretty(preset.uiSchema)
    });
  }

  function selectModel(modelKey) {
    const model = models.find((item) => item.model_key === modelKey);
    const nodeType = modelNodeType(model);
    const preset = componentPresetFor(nodeType || 'text_to_image');
    const nextForm = {
      ...form,
      modelKey,
      schemaPreset: nodeType || 'auto',
      category: modelKey ? preset.category : form.category,
      description: form.description || (modelKey ? preset.description : ''),
      label: form.label || model?.name || '',
      componentKey: !row && !form.componentKey && modelKey ? defaultComponentKeyForModel(modelKey, nodeType || 'text_to_image') : form.componentKey
    };
    if (modelKey) {
      nextForm.inputSchema = jsonPretty(preset.inputSchema);
      nextForm.outputSchema = jsonPretty(preset.outputSchema);
      nextForm.uiSchema = jsonPretty(preset.uiSchema);
    }
    setForm(nextForm);
  }

  async function submit() {
    if (saving) return;
    setError('');
    try {
      if (!row && !form.componentKey.trim()) throw new Error('请填写组件标识');
      if (!form.label.trim()) throw new Error('请填写显示名称');
      if (!form.description.trim()) throw new Error('请填写组件描述，或先选择结构预设自动生成描述');
      const payload = {
        label: form.label.trim(),
        category: form.category,
        description: form.description.trim(),
        modelKey: form.modelKey || null,
        inputSchema: JSON.parse(form.inputSchema || '{}'),
        outputSchema: JSON.parse(form.outputSchema || '{}'),
        uiSchema: JSON.parse(form.uiSchema || '{}')
      };
      if (!row) payload.componentKey = form.componentKey.trim();
      setSaving(true);
      await onSubmit(payload);
    } catch (submitError) {
      setError(submitError instanceof SyntaxError ? '结构配置 JSON 不是合法 JSON' : userError(submitError, '保存组件失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={submit}>{saving ? '保存中...' : '保存组件'}</button></>}
    >
      {row && (
        <div className="subject-card">
          <strong>{row.component_key}</strong>
          <span>{row.model_key || '无绑定模型'}</span>
        </div>
      )}
      {!row && <label>组件标识<input value={form.componentKey} placeholder="image.poster.custom" onChange={(event) => setForm({ ...form, componentKey: event.target.value })} /></label>}
      <label>显示名称<input value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} /></label>
      <label>类别<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
        {componentCategoryOptions.map((item) => <option key={item} value={item}>{enumLabel(item)}</option>)}
      </select></label>
      <label>绑定模型<select value={form.modelKey} onChange={(event) => selectModel(event.target.value)}>
        <option value="">不绑定模型（输入 / 输出类组件）</option>
        {form.modelKey && !modelExists && <option value={form.modelKey}>{form.modelKey}</option>}
        {models.map((model) => <option key={model.id || model.model_key} value={model.model_key}>{modelOptionLabel(model)}</option>)}
      </select></label>
      {selectedModel && (
        <div className="linked-card">
          <span>已绑定平台模型</span>
          <strong>{selectedModel.name || selectedModel.model_key}</strong>
          <small>{selectedModel.provider} / {enumLabel(selectedNodeType || selectedModel.modality)} / {money(selectedModel.price_cents || 0)}</small>
        </div>
      )}
      <label>结构预设<select value={form.schemaPreset} onChange={(event) => applyComponentPreset(event.target.value)}>
        {componentPresetOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>描述<input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
      <label>输入结构 JSON<textarea value={form.inputSchema} onChange={(event) => setForm({ ...form, inputSchema: event.target.value })} /></label>
      <label>输出结构 JSON<textarea value={form.outputSchema} onChange={(event) => setForm({ ...form, outputSchema: event.target.value })} /></label>
      <label>界面结构 JSON<textarea value={form.uiSchema} onChange={(event) => setForm({ ...form, uiSchema: event.target.value })} /></label>
      <p className="field-hint">组件是用户 workflow 画布里的拖拽节点；绑定模型后会继承平台模型的基础节点类型，运行时由后端在服务器侧调度供应方。</p>
      <DrawerError error={error} />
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
    settings: jsonInputValue(row?.settings_json),
    modelMapping: jsonInputValue(row?.model_mapping_json)
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (saving) return;
    setError('');
    try {
      const providerKey = form.providerKey.trim();
      const name = form.name.trim();
      const endpointBaseUrl = form.endpointBaseUrl.trim();
      if (!row && !providerKey) throw new Error('请填写供应方标识');
      if (!name) throw new Error('请填写名称');
      if (!endpointBaseUrl) throw new Error('请填写接口地址');
      let settings;
      let modelMapping;
      try {
        settings = JSON.parse(form.settings || '{}');
        modelMapping = JSON.parse(form.modelMapping || '{}');
      } catch {
        throw new Error('高级设置 JSON 或模型映射 JSON 不是合法 JSON');
      }
      setSaving(true);
      await onSubmit({
        ...(row ? {} : { providerKey }),
        name,
        endpointBaseUrl,
        ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
        status: form.status,
        weight: Number(form.weight || 1),
        priority: Number(form.priority || 100),
        ...(form.failureReason.trim() ? { failureReason: form.failureReason.trim() } : {}),
        settings,
        modelMapping
      });
    } catch (submitError) {
      setError(userError(submitError, '保存供应方失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<><button type="button" onClick={onClose}>取消</button><button type="button" className="primary" disabled={saving} onClick={submit}>{saving ? '保存中...' : '保存供应方'}</button></>}
    >
      {row ? (
        <div className="subject-card">
          <strong>{row.provider_key}</strong>
          <span>{row.endpoint_base_url}</span>
        </div>
      ) : (
      <label>供应方标识<input value={form.providerKey} placeholder="newapi-main" onChange={(event) => setForm({ ...form, providerKey: event.target.value })} /></label>
      )}
      <label>名称<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
      <label>接口地址<input value={form.endpointBaseUrl} placeholder="https://api.example.com" onChange={(event) => setForm({ ...form, endpointBaseUrl: event.target.value })} /></label>
      <label>接口密钥<input type="password" value={form.apiKey} placeholder={row ? '留空则不修改' : '可选'} onChange={(event) => setForm({ ...form, apiKey: event.target.value })} /></label>
      <label>状态<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['testing', 'enabled', 'disabled', 'failed'].map((status) => <option key={status} value={status}>{enumLabel(status)}</option>)}
      </select></label>
      <label>权重<input type="number" value={form.weight} onChange={(event) => setForm({ ...form, weight: Number(event.target.value || 1) })} /></label>
      <label>优先级<input type="number" value={form.priority} onChange={(event) => setForm({ ...form, priority: Number(event.target.value || 100) })} /></label>
      <label>失败原因<input value={form.failureReason} onChange={(event) => setForm({ ...form, failureReason: event.target.value })} /></label>
      <label>高级设置 JSON<textarea value={form.settings} onChange={(event) => setForm({ ...form, settings: event.target.value })} /></label>
      <label>模型映射 JSON<textarea value={form.modelMapping} onChange={(event) => setForm({ ...form, modelMapping: event.target.value })} /></label>
      <DrawerError error={error} />
    </Drawer>
  );
}

function ProviderModelDrawer({ row, onClose, onSubmit }) {
  const [status, setStatus] = useState(row.status || 'available');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      await onSubmit({ status });
    } catch (submitError) {
      setError(userError(submitError, '保存上游模型失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={`上游模型 #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={save}>{saving ? '保存中...' : '保存状态'}</button></>}
    >
      <div className="subject-card">
        <strong>{row.upstream_model_name}</strong>
        <span>{row.provider_key}</span>
      </div>
      <label>状态<select value={status} onChange={(event) => setStatus(event.target.value)}>
        {['available', 'mapped', 'disabled'].map((item) => <option key={item} value={item}>{enumLabel(item)}</option>)}
      </select></label>
      <textarea className="json-editor" readOnly value={compact(row.raw_json)} />
      <DrawerError error={error} />
    </Drawer>
  );
}

function ProviderModelDrawerV2({ row, options = {}, onClose, onSubmit }) {
  const [form, setForm] = useState(() => providerModelInitial(row));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const models = options.models || [];
  const selectedMappedModel = models.find((item) => item.model_key === form.modelKey);

  function selectExistingModel(modelKey) {
    const selected = models.find((item) => item.model_key === modelKey);
    if (!selected) return;
    const schema = modelSchema(selected);
    const nodeType = schema.nodeType || form.nodeType;
    const defaults = nodeTypeDefaults[nodeType] || nodeTypeDefaults.text_to_text;
    setForm({
      ...form,
      modelKey: selected.model_key,
      name: selected.name || form.name,
      nodeType,
      modality: selected.modality || defaults.modality,
      capabilityKey: schema.capabilityKey || defaults.capabilityKey,
      priceCents: selected.price_cents ?? form.priceCents,
      latencyMs: selected.latency_ms ?? form.latencyMs,
      schema: jsonPretty(providerSchemaFor(row, nodeType, {
        ...schema,
        upstreamModelName: row.upstream_model_name
      }))
    });
  }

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

  async function submit() {
    if (saving) return;
    setError('');
    try {
      setSaving(true);
      await onSubmit({
        ...form,
        priceCents: Number(form.priceCents || 0),
        latencyMs: Number(form.latencyMs || 0),
        modality: form.modality,
        schema: JSON.parse(form.schema || '{}')
      });
    } catch (submitError) {
      setError(submitError instanceof SyntaxError ? '结构配置 JSON 不是合法 JSON' : userError(submitError, '保存映射失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={`映射上游模型 #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={submit}>{saving ? '保存中...' : '保存映射'}</button></>}
    >
      <div className="subject-card">
        <strong>{row.upstream_model_name}</strong>
        <span>{row.provider_key}</span>
      </div>
      <label>状态<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['available', 'mapped', 'disabled'].map((item) => <option key={item} value={item}>{enumLabel(item)}</option>)}
      </select></label>
      <label>复用平台模型<select value={selectedMappedModel?.model_key || ''} onChange={(event) => selectExistingModel(event.target.value)}>
        <option value="">新建或按下方模型标识写入</option>
        {models.map((model) => <option key={model.id || model.model_key} value={model.model_key}>{modelOptionLabel(model)}</option>)}
      </select></label>
      <label>模型标识<input value={form.modelKey} onChange={(event) => setForm({ ...form, modelKey: event.target.value })} /></label>
      <label>模型名称<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
      <label>节点类型<select value={form.nodeType} onChange={(event) => setNodeType(event.target.value)}>
        {nodeTypeOptions.map((value) => <option key={value} value={value}>{enumLabel(value)}</option>)}
      </select></label>
      <label>输出模态<select value={form.modality} onChange={(event) => setForm({ ...form, modality: event.target.value })}>
        {modalityOptions.map((item) => <option key={item} value={item}>{enumLabel(item)}</option>)}
      </select></label>
      <label>能力标识<input value={form.capabilityKey} onChange={(event) => setForm({ ...form, capabilityKey: event.target.value })} /></label>
      <label>价格（分）<input type="number" value={form.priceCents} onChange={(event) => setForm({ ...form, priceCents: event.target.value })} /></label>
      <label>延迟估计（ms）<input type="number" value={form.latencyMs} onChange={(event) => setForm({ ...form, latencyMs: event.target.value })} /></label>
      <label>结构配置 JSON<textarea value={form.schema} onChange={(event) => setForm({ ...form, schema: event.target.value })} /></label>
      <textarea className="json-editor" readOnly value={compact(row.raw_json)} />
      <DrawerError error={error} />
    </Drawer>
  );
}

function WithdrawDrawer({ row, onClose, onSubmit }) {
  const [form, setForm] = useState({ status: row.status === 'pending' ? 'approved' : row.status, rejectReason: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      await onSubmit(form);
    } catch (submitError) {
      setError(userError(submitError, '保存提现审核失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={`提现审核 #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={save}>{saving ? '保存中...' : '保存审核'}</button></>}
    >
      <div className="subject-card">
        <strong>{money(row.amount_cents)}</strong>
        <span>{row.channel} / {row.account_no_masked}</span>
      </div>
      <label>状态<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['approved', 'paid', 'rejected', 'cancelled'].map((item) => <option key={item} value={item}>{enumLabel(item)}</option>)}
      </select></label>
      <label>驳回原因<textarea value={form.rejectReason} onChange={(event) => setForm({ ...form, rejectReason: event.target.value })} /></label>
      <DrawerError error={error} />
    </Drawer>
  );
}

function RefundDrawer({ row, onClose, onSubmit }) {
  const [form, setForm] = useState({
    amountCents: row.amount_cents || 0,
    adminNote: '管理员原渠道退款'
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setError('');
    const amount = Number(form.amountCents || 0);
    if (!amount || amount <= 0) {
      setError('请输入大于 0 的退款金额');
      return;
    }
    if (amount > Number(row.amount_cents || 0)) {
      setError('退款金额不能超过订单金额');
      return;
    }
    setSaving(true);
    try {
      await onSubmit({ amountCents: amount, adminNote: form.adminNote });
    } catch (submitError) {
      setError(userError(submitError, '退款失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={`订单退款 #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={save}>{saving ? '退款中...' : '确认退款'}</button></>}
    >
      <div className="subject-card">
        <strong>{money(row.amount_cents)}</strong>
        <span>{enumLabel(row.channel)} / {enumLabel(row.status)}</span>
      </div>
      <label>退款金额（分）<input type="number" value={form.amountCents} onChange={(event) => setForm({ ...form, amountCents: Number(event.target.value || 0) })} /></label>
      <label>管理员备注<textarea value={form.adminNote} onChange={(event) => setForm({ ...form, adminNote: event.target.value })} /></label>
      <DrawerError error={error} />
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
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const payload = () => ({
    ...(row ? {} : { code: form.code.trim() }),
    title: form.title.trim(),
    amountCents: Number(form.amountCents || 0),
    maxRedemptions: Number(form.maxRedemptions || 1),
    status: form.status,
    ...(form.expiresAt ? { expiresAt: form.expiresAt } : {})
  });
  async function save() {
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      await onSubmit(payload());
    } catch (submitError) {
      setError(userError(submitError, '保存优惠券失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={save}>{saving ? '保存中...' : '保存优惠券'}</button></>}
    >
      {!row && <label>券码<input value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} /></label>}
      <label>标题<input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
      <label>金额（分）<input type="number" value={form.amountCents} onChange={(event) => setForm({ ...form, amountCents: event.target.value })} /></label>
      <label>最多兑换次数<input type="number" value={form.maxRedemptions} onChange={(event) => setForm({ ...form, maxRedemptions: event.target.value })} /></label>
      <label>状态<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['active', 'disabled', 'expired'].map((item) => <option key={item} value={item}>{enumLabel(item)}</option>)}
      </select></label>
      <label>过期时间<input value={form.expiresAt || ''} placeholder="2026-12-31 23:59:59" onChange={(event) => setForm({ ...form, expiresAt: event.target.value })} /></label>
      <DrawerError error={error} />
    </Drawer>
  );
}

function WorkshopReportDrawer({ row, onClose, onSubmit }) {
  const [form, setForm] = useState({ status: 'accepted', itemAction: 'hidden', adminNote: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      await onSubmit(form);
    } catch (submitError) {
      setError(userError(submitError, '处理举报失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={`工坊举报 #${row.id}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={save}>{saving ? '保存中...' : '保存处理'}</button></>}
    >
      <div className="subject-card">
        <strong>{row.reason}</strong>
        <span>作品 #{row.workshop_item_id} / 举报人 #{row.reporter_user_id}</span>
      </div>
      <label>处理结果<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
        {['accepted', 'rejected'].map((item) => <option key={item} value={item}>{enumLabel(item)}</option>)}
      </select></label>
      <label>作品处理<select value={form.itemAction} onChange={(event) => setForm({ ...form, itemAction: event.target.value })}>
        {['none', 'hidden', 'removed'].map((item) => <option key={item} value={item}>{enumLabel(item)}</option>)}
      </select></label>
      <label>管理员备注<textarea value={form.adminNote} onChange={(event) => setForm({ ...form, adminNote: event.target.value })} /></label>
      <DrawerError error={error} />
    </Drawer>
  );
}

function SettingDrawer({ row, onClose, onSubmit }) {
  const initial = row.setting_value ?? row.settingValue ?? row.setting ?? row.value;
  const [value, setValue] = useState(typeof initial === 'string' ? initial : JSON.stringify(initial, null, 2));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setError('');
    try {
      setSaving(true);
      await onSubmit(JSON.parse(value));
    } catch (submitError) {
      setError(submitError instanceof SyntaxError ? 'JSON 格式不正确' : userError(submitError, '保存设置失败'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title={`编辑设置 ${row.setting_key}`}
      onClose={onClose}
      footer={<><button onClick={onClose}>取消</button><button className="primary" disabled={saving} onClick={save}>{saving ? '保存中...' : '保存设置'}</button></>}
    >
      <textarea className="json-editor" value={value} onChange={(event) => setValue(event.target.value)} />
      <DrawerError error={error} />
    </Drawer>
  );
}

createRoot(document.getElementById('root')).render(<App />);
