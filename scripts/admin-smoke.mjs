import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const adminBase = process.env.ADMIN_BASE_URL || 'http://192.168.31.26:18284';
const apiBase = process.env.API_BASE_URL || 'http://192.168.31.26:18280';
const email = process.env.ADMIN_EMAIL || 'admin@seefactory.local';
const password = process.env.ADMIN_PASSWORD || 'Admin123!';
const skipRemote = process.env.SKIP_REMOTE === '1';

const sections = [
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
  'tasks',
  'assets',
  'workshop',
  'workflow-purchases',
  'workshop-reports',
  'workshop-comments',
  'workshop-ratings',
  'workshop-favorites',
  'moderation',
  'orders',
  'payment-refunds',
  'billing',
  'withdraw-orders',
  'coupons',
  'invite-rewards',
  'wallet-holds',
  'platform-revenue',
  'settings',
  'audit-logs'
];

const requiredUi = [
  '总览',
  '模型',
  '用户',
  '生产',
  '工坊',
  '财务系统',
  '模型接入',
  '新增供应方',
  '新增模型',
  '新增优惠券',
  '批量刷新',
  '保存映射',
  '保存审核',
  '保存处理',
  '操作'
];

const bannedVisibleText = [
  'Create coupon',
  'Edit coupon',
  'Workshop report',
  'Save mapping',
  'Save coupon',
  'Save review',
  'Cancel</button>',
  'Review</button>',
  'Edit</button>',
  'Refund</button>',
  'Poll batch',
  'Payment refunds',
  'Workflow versions',
  'Workflow manifests',
  'Provider jobs',
  'Withdraw orders',
  'Platform revenue',
  'Model key<input',
  'Schema JSON<textarea',
  'Status<select'
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function getText(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}: ${text.slice(0, 200)}`);
  return text;
}

async function getJson(url, options = {}) {
  const text = await getText(url, options);
  return text ? JSON.parse(text) : null;
}

function readLocal(relativePath) {
  return readFileSync(join(process.cwd(), relativePath), 'utf8');
}

function checkSource() {
  const source = readLocal('src/main.jsx');
  const groupMatch = source.match(/const navGroups = \[([\s\S]*?)\n\];/);
  assert(groupMatch, '未找到 navGroups 配置');
  const groupCount = [...groupMatch[1].matchAll(/key:\s*'/g)].length;
  assert(groupCount <= 6, `左侧主模块超过 6 个，当前 ${groupCount} 个`);
  for (const text of requiredUi) {
    assert(source.includes(text), `源码缺少必要中文文案：${text}`);
  }
  for (const text of bannedVisibleText) {
    assert(!source.includes(text), `源码仍包含英文可见文案：${text}`);
  }
  for (const section of sections) {
    assert(source.includes(`'${section}'`), `源码缺少页面入口：${section}`);
  }
}

function checkDist() {
  if (!existsSync('dist/index.html')) return;
  const html = readLocal('dist/index.html');
  const asset = html.match(/src="([^"]+\.js)"/)?.[1];
  assert(asset, '构建产物缺少 JS 入口');
  const bundle = readLocal(asset.replace(/^\//, 'dist/'));
  for (const text of requiredUi) {
    assert(bundle.includes(text), `构建产物缺少中文文案：${text}`);
  }
  for (const text of bannedVisibleText) {
    assert(!bundle.includes(text), `构建产物仍包含英文可见文案：${text}`);
  }
}

async function checkRemoteBundle() {
  const html = await getText(adminBase);
  const asset = html.match(/src="([^"]+\.js)"/)?.[1];
  assert(asset, '远端 Admin 缺少 JS 入口');
  const bundle = await getText(`${adminBase}${asset}`);
  for (const text of requiredUi) {
    assert(bundle.includes(text), `远端 Admin 缺少中文文案：${text}`);
  }
  for (const text of bannedVisibleText) {
    assert(!bundle.includes(text), `远端 Admin 仍包含英文可见文案：${text}`);
  }
  return asset;
}

async function checkApi() {
  const login = await getJson(`${apiBase}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  assert(login?.token, '登录未返回 token');
  const headers = { authorization: `Bearer ${login.token}` };
  const me = await getJson(`${apiBase}/api/users/me`, { headers });
  assert(me?.role === 'admin', '当前账号不是管理员');
  const totals = {};
  for (const section of sections) {
    const result = await getJson(`${apiBase}/api/admin/${section}?page=1&pageSize=1`, { headers });
    assert(Array.isArray(result.items), `${section} 未返回分页列表`);
    assert(Number.isFinite(Number(result.total)), `${section} 未返回 total`);
    totals[section] = Number(result.total);
  }
  return totals;
}

async function main() {
  checkSource();
  checkDist();
  const remoteAsset = skipRemote ? '跳过远端检查' : await checkRemoteBundle();
  const totals = skipRemote ? {} : await checkApi();
  console.log(JSON.stringify({
    ok: true,
    adminBase,
    apiBase,
    remoteAsset,
    checkedSections: sections.length,
    leftNavMax: 6,
    totals
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
