import bcrypt from 'bcryptjs';
import cors from 'cors';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import mysql from 'mysql2/promise';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { nanoid } from 'nanoid';
import { z } from 'zod';

const app = express();
const port = Number(process.env.PORT || 18080);
const jwtSecret = process.env.JWT_SECRET || 'dev-only-change-me';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const storageRoot = process.env.STORAGE_ROOT || path.resolve(__dirname, '../storage');
const assetRoot = path.join(storageRoot, 'assets');
const platformCommissionRate = Number(process.env.PLATFORM_COMMISSION_RATE || 0.15);
const publicApiBaseUrl = String(process.env.PUBLIC_API_BASE_URL || '').replace(/\/+$/, '');
const providerKeySecret = process.env.PROVIDER_KEY_SECRET || jwtSecret;
const providerJobPollIntervalMs = positiveInt(process.env.PROVIDER_JOB_POLL_INTERVAL_MS, 30000);
const providerJobPollBatchSize = positiveInt(process.env.PROVIDER_JOB_POLL_BATCH_SIZE, 10);
const providerJobAutoPoll = process.env.PROVIDER_JOB_AUTO_POLL !== 'false';

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '25mb' }));
app.use('/storage', express.static(storageRoot));

let pool;

const systemModels = [
  {
    modelKey: 'sf-text-dialogue',
    name: 'seeFactory Text Dialogue',
    modality: 'text',
    provider: 'local-runtime',
    priceCents: 0,
    latencyMs: 180,
    status: 'online',
    schema: {
      protocol: 'local-compatible',
      nodeType: 'text_to_text',
      capabilityKey: 'text.dialogue',
      inputModalities: ['text'],
      outputModalities: ['text'],
      input: { messages: 'array', prompt: 'string?' },
      output: { text: 'string' }
    }
  },
  {
    modelKey: 'sf-vision-describe',
    name: 'seeFactory Vision Describe',
    modality: 'text',
    provider: 'local-runtime',
    priceCents: 0,
    latencyMs: 240,
    status: 'online',
    schema: {
      protocol: 'local-compatible',
      nodeType: 'image_to_text',
      capabilityKey: 'vision.describe',
      inputModalities: ['image', 'text'],
      outputModalities: ['text'],
      input: { assetIds: 'array', prompt: 'string?' },
      output: { text: 'string' }
    }
  },
  {
    modelKey: 'local-poster-renderer',
    name: 'seeFactory Image Generator',
    modality: 'image',
    provider: 'local-runtime',
    priceCents: 0,
    latencyMs: 300,
    status: 'online',
    schema: {
      protocol: 'local-compatible',
      nodeType: 'text_to_image',
      capabilityKey: 'image.generate',
      inputModalities: ['text'],
      outputModalities: ['image'],
      input: { prompt: 'string', title: 'string?', palette: 'sage|graphite|clay' },
      output: { image: 'asset_ref', mimeType: 'image/png' }
    }
  },
  {
    modelKey: 'sf-text-video',
    name: 'seeFactory Text Video Storyboard',
    modality: 'video',
    provider: 'local-runtime',
    priceCents: 0,
    latencyMs: 420,
    status: 'online',
    schema: {
      protocol: 'local-compatible',
      nodeType: 'text_to_video',
      capabilityKey: 'video.generate',
      inputModalities: ['text'],
      outputModalities: ['video'],
      input: { prompt: 'string', duration: 'number?', ratio: 'string?' },
      output: { video: 'asset_ref', mimeType: 'application/json' }
    }
  },
  {
    modelKey: 'sf-image-video',
    name: 'seeFactory Image Video Motion',
    modality: 'video',
    provider: 'local-runtime',
    priceCents: 0,
    latencyMs: 460,
    status: 'online',
    schema: {
      protocol: 'local-compatible',
      nodeType: 'image_to_video',
      capabilityKey: 'video.image.animate',
      inputModalities: ['image', 'text'],
      outputModalities: ['video'],
      input: { assetId: 'number', prompt: 'string?', duration: 'number?' },
      output: { video: 'asset_ref', mimeType: 'application/json' }
    }
  }
];

const systemComponents = [
  {
    componentKey: 'input.text',
    label: '文本输入',
    category: 'input',
    description: '从运行表单读取真实文本参数，作为下游组件输入。',
    modelKey: null,
    inputSchema: { prompt: { type: 'string', required: true } },
    outputSchema: { text: { type: 'string' } },
    uiSchema: {
      color: '#f4efe4',
      fields: [
        { key: 'fallbackText', label: '默认文本', type: 'textarea', required: false }
      ]
    }
  },
  {
    componentKey: 'input.asset',
    label: '图片资产输入',
    category: 'input',
    description: '读取用户上传或登记的真实图片资产。',
    modelKey: null,
    inputSchema: { assetId: { type: 'number', required: true } },
    outputSchema: { asset: { type: 'asset_ref' } },
    uiSchema: {
      color: '#e5edf4',
      fields: [
        { key: 'assetId', label: '资产 ID', type: 'number', required: false }
      ]
    }
  },
  {
    componentKey: 'image.poster.render',
    label: '海报图片渲染',
    category: 'image',
    description: '使用本地渲染引擎把文本真实生成 PNG 图片并写入资产库。',
    modelKey: 'local-poster-renderer',
    inputSchema: { text: { type: 'string', required: true } },
    outputSchema: { asset: { type: 'asset_ref' } },
    uiSchema: {
      color: '#dcebdc',
      fields: [
        { key: 'title', label: '海报标题', type: 'text', required: false },
        { key: 'palette', label: '色调', type: 'select', options: ['sage', 'graphite', 'clay'], required: false },
        { key: 'width', label: '宽度', type: 'number', required: false },
        { key: 'height', label: '高度', type: 'number', required: false }
      ]
    }
  },
  {
    componentKey: 'text.dialogue',
    label: '文本对话生成',
    category: 'text',
    description: '基于文本输入生成脚本、提示词或对话回复。',
    modelKey: 'sf-text-dialogue',
    inputSchema: { text: { type: 'string', required: true } },
    outputSchema: { text: { type: 'string' } },
    uiSchema: {
      color: '#e9edf8',
      fields: [
        { key: 'instruction', label: '生成要求', type: 'textarea', required: false }
      ]
    }
  },
  {
    componentKey: 'vision.describe',
    label: '图片理解',
    category: 'multimodal',
    description: '读取图片资产并输出画面描述、角色分析或商品卖点。',
    modelKey: 'sf-vision-describe',
    inputSchema: { asset: { type: 'asset_ref', required: true }, text: { type: 'string', required: false } },
    outputSchema: { text: { type: 'string' } },
    uiSchema: {
      color: '#e4eef2',
      fields: [
        { key: 'question', label: '分析问题', type: 'textarea', required: false }
      ]
    }
  },
  {
    componentKey: 'video.storyboard.generate',
    label: '文生视频',
    category: 'video',
    description: '根据文本提示生成视频任务和可追溯的视频草案资产。',
    modelKey: 'sf-text-video',
    inputSchema: { text: { type: 'string', required: true } },
    outputSchema: { asset: { type: 'asset_ref' } },
    uiSchema: {
      color: '#eee8f6',
      fields: [
        { key: 'duration', label: '时长秒数', type: 'number', required: false },
        { key: 'ratio', label: '画幅', type: 'select', options: ['9:16', '16:9', '1:1'], required: false }
      ]
    }
  },
  {
    componentKey: 'video.image.animate',
    label: '图生视频',
    category: 'video',
    description: '根据首帧图片和提示词生成视频任务和可追溯的视频草案资产。',
    modelKey: 'sf-image-video',
    inputSchema: { asset: { type: 'asset_ref', required: true }, text: { type: 'string', required: false } },
    outputSchema: { asset: { type: 'asset_ref' } },
    uiSchema: {
      color: '#f1e7e2',
      fields: [
        { key: 'motion', label: '运动描述', type: 'textarea', required: false },
        { key: 'duration', label: '时长秒数', type: 'number', required: false }
      ]
    }
  },
  {
    componentKey: 'asset.output',
    label: '资产输出',
    category: 'output',
    description: '把上游真实运行结果作为任务最终输出。',
    modelKey: null,
    inputSchema: { value: { type: 'asset_ref|string', required: true } },
    outputSchema: { output: { type: 'asset_ref|string' } },
    uiSchema: {
      color: '#f2e5dc',
      fields: [
        { key: 'label', label: '输出名称', type: 'text', required: false }
      ]
    }
  }
];

const json = (value, fallback = null) => {
  if (value == null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return value;
};

const toJson = (value) => JSON.stringify(value ?? null);

const cents = (value) => Number(value || 0);

function providerKeyCryptoKey() {
  return crypto.createHash('sha256').update(String(providerKeySecret || 'dev-provider-key-secret')).digest();
}

function encryptProviderKey(value) {
  if (!value) return null;
  const raw = String(value);
  if (raw.startsWith('enc:v1:')) return raw;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', providerKeyCryptoKey(), iv);
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptProviderKey(value) {
  if (!value) return '';
  const raw = String(value);
  if (!raw.startsWith('enc:v1:')) return raw;
  const [, version, iv, tag, encrypted] = raw.split(':');
  if (version !== 'v1' || !iv || !tag || !encrypted) return '';
  const decipher = crypto.createDecipheriv('aes-256-gcm', providerKeyCryptoKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'base64')),
    decipher.final()
  ]).toString('utf8');
}

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    role: user.role,
    status: user.status,
    balanceCents: user.balance_cents,
    preferences: json(user.preferences_json, {})
  };
}

function sign(user) {
  return jwt.sign({ sub: String(user.id), role: user.role }, jwtSecret, { expiresIn: '7d' });
}

function maskAccount(value = '') {
  const text = String(value || '');
  if (text.length <= 6) return text ? '***' : '';
  return `${text.slice(0, 3)}****${text.slice(-3)}`;
}

async function ensureInviteCode(userId) {
  const rows = await query('SELECT * FROM invite_codes WHERE user_id=:userId', { userId });
  if (rows.length) return rows[0];
  const code = `SF${String(userId).padStart(4, '0')}${nanoid(6)}`.toUpperCase();
  await query(
    `INSERT INTO invite_codes (user_id, code)
     VALUES (:userId, :code)
     ON DUPLICATE KEY UPDATE code=code`,
    { userId, code }
  );
  return (await query('SELECT * FROM invite_codes WHERE user_id=:userId', { userId }))[0];
}

async function grantInviteRewardIfNeeded(inviteeUserId, paymentOrderId, tx = null) {
  const q = db(tx);
  const rewardRows = await q(
    `SELECT * FROM invite_rewards
     WHERE invitee_user_id=:inviteeUserId AND status='pending'
     LIMIT 1
     ${tx ? 'FOR UPDATE' : ''}`,
    { inviteeUserId }
  );
  if (!rewardRows.length) return null;
  const rewardCents = Number(process.env.INVITE_REWARD_CENTS || 500);
  const reward = rewardRows[0];
  await q('UPDATE users SET balance_cents = balance_cents + :amount WHERE id=:userId', {
    amount: rewardCents,
    userId: reward.inviter_user_id
  });
  await q('UPDATE invite_rewards SET status="granted", reward_cents=:amount WHERE id=:id', {
    id: reward.id,
    amount: rewardCents
  });
  await q(
    `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
     VALUES (:userId, :amount, 'invite_reward', 'payment_order', :paymentOrderId)`,
    { userId: reward.inviter_user_id, amount: rewardCents, paymentOrderId }
  );
  return { inviterUserId: reward.inviter_user_id, rewardCents };
}

function escapeXml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapText(value, maxChars = 28, maxLines = 8) {
  const words = String(value || '').replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
    if (lines.length >= maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines.length ? lines : [''];
}

async function connectWithRetry() {
  const config = {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    database: process.env.MYSQL_DATABASE || 'seefactory',
    user: process.env.MYSQL_USER || 'seefactory',
    password: process.env.MYSQL_PASSWORD || 'seeFactoryPass!',
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: true
  };

  for (let attempt = 1; attempt <= 40; attempt += 1) {
    try {
      pool = mysql.createPool(config);
      await pool.query('SELECT 1');
      return;
    } catch (error) {
      if (attempt === 40) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
}

async function query(sql, params = {}) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

async function withTransaction(work) {
  const connection = await pool.getConnection();
  const tx = {
    async query(sql, params = {}) {
      const [rows] = await connection.execute(sql, params);
      return rows;
    }
  };
  try {
    await connection.beginTransaction();
    const result = await work(tx);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('Transaction rollback failed', rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}

function db(tx) {
  return tx?.query ? tx.query.bind(tx) : query;
}

async function ensureColumn(table, column, ddl) {
  const rows = await query(
    `SELECT COUNT(*) total
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :column`,
    { table, column }
  );
  if (!Number(rows[0]?.total || 0)) {
    await pool.query(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

function pageParams(req) {
  const page = Math.max(1, Number(req.query.page || req.query.p || 1) || 1);
  const rawSize = req.query.pageSize || req.query.page_size || req.query.size || 20;
  const pageSize = Math.max(1, Math.min(Number(rawSize) || 20, 100));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function pagePayload({ rows, total, page, pageSize }) {
  return {
    items: rows,
    page,
    pageSize,
    page_size: pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize))
  };
}

function wantsPage(req) {
  return ['page', 'p', 'pageSize', 'page_size', 'size', 'q', 'keyword', 'status', 'direction', 'assetType', 'sort', 'sortBy', 'sortDir', 'orderBy', 'order', 'licenseMode'].some((key) => req.query[key] !== undefined);
}

async function migrate() {
  await fs.mkdir(assetRoot, { recursive: true });

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      email VARCHAR(190) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      display_name VARCHAR(80) NOT NULL,
      role ENUM('creator','admin') NOT NULL DEFAULT 'creator',
      status ENUM('active','disabled') NOT NULL DEFAULT 'active',
      balance_cents INT NOT NULL DEFAULT 0,
      preferences_json JSON NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  await pool.query(`UPDATE users SET role='creator' WHERE role='operator'`);
  await pool.query(`UPDATE users SET role='admin' WHERE role='super_admin'`);
  await pool.query(`ALTER TABLE users MODIFY role ENUM('creator','admin') NOT NULL DEFAULT 'creator'`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS providers (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      provider_key VARCHAR(80) NOT NULL UNIQUE,
      name VARCHAR(120) NOT NULL,
      endpoint_base_url VARCHAR(500) NOT NULL,
      api_key_encrypted TEXT NULL,
      status ENUM('testing','enabled','disabled','failed') NOT NULL DEFAULT 'testing',
      weight INT NOT NULL DEFAULT 1,
      priority INT NOT NULL DEFAULT 100,
      models_raw_json JSON NULL,
      model_mapping_json JSON NULL,
      last_test_at TIMESTAMP NULL,
      last_response_ms INT NULL,
      failure_reason VARCHAR(500) NULL,
      settings_json JSON NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  await pool.query(`ALTER TABLE providers MODIFY api_key_encrypted TEXT NULL`);
  const providerKeyRows = await pool.query(`SELECT id, api_key_encrypted FROM providers WHERE api_key_encrypted IS NOT NULL AND api_key_encrypted <> ''`);
  for (const row of providerKeyRows[0] || []) {
    const current = String(row.api_key_encrypted || '');
    if (!current || current.startsWith('enc:v1:')) continue;
    await pool.query(
      `UPDATE providers SET api_key_encrypted=? WHERE id=?`,
      [encryptProviderKey(current), row.id]
    );
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS provider_models_raw (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      provider_key VARCHAR(80) NOT NULL,
      upstream_model_name VARCHAR(160) NOT NULL,
      status ENUM('available','mapped','disabled') NOT NULL DEFAULT 'available',
      raw_json JSON NULL,
      synced_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_provider_model (provider_key, upstream_model_name),
      INDEX idx_provider_models_provider (provider_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS model_capabilities (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      model_key VARCHAR(80) NOT NULL UNIQUE,
      name VARCHAR(120) NOT NULL,
      modality ENUM('image','video','audio','text','utility') NOT NULL,
      provider VARCHAR(80) NOT NULL,
      price_cents INT NOT NULL,
      latency_ms INT NOT NULL,
      status ENUM('online','testing','offline') NOT NULL DEFAULT 'online',
      schema_json JSON NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS component_definitions (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      component_key VARCHAR(80) NOT NULL UNIQUE,
      label VARCHAR(120) NOT NULL,
      category VARCHAR(80) NOT NULL,
      description VARCHAR(255) NOT NULL,
      model_key VARCHAR(80) NULL,
      input_schema_json JSON NOT NULL,
      output_schema_json JSON NOT NULL,
      ui_schema_json JSON NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS workflows (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(160) NOT NULL,
      description VARCHAR(500) NOT NULL,
      visibility ENUM('private','workshop_open','workshop_closed') NOT NULL DEFAULT 'private',
      graph_json JSON NOT NULL,
      latest_version INT NOT NULL DEFAULT 1,
      status ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_workflows_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS workflow_versions (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      workflow_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      version INT NOT NULL,
      title VARCHAR(160) NOT NULL,
      description VARCHAR(500) NOT NULL,
      summary VARCHAR(500) NOT NULL,
      license_mode ENUM('open','closed') NOT NULL DEFAULT 'open',
      price_cents INT NOT NULL DEFAULT 0,
      graph_json JSON NOT NULL,
      component_snapshot_json JSON NULL,
      run_form_json JSON NULL,
      status ENUM('published','archived') NOT NULL DEFAULT 'published',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_workflow_version (workflow_id, version),
      INDEX idx_workflow_versions_user (user_id),
      INDEX idx_workflow_versions_workflow (workflow_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS workshop_items (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      workflow_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(160) NOT NULL,
      summary VARCHAR(500) NOT NULL,
      license_mode ENUM('open','closed') NOT NULL DEFAULT 'open',
      tags_json JSON NOT NULL,
      cover_url VARCHAR(500) NULL,
      run_count INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_workshop_workflow (workflow_id),
      INDEX idx_workshop_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS tasks (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      workflow_id BIGINT UNSIGNED NULL,
      workshop_item_id BIGINT UNSIGNED NULL,
      status ENUM('queued','running','succeeded','failed','cancelled') NOT NULL DEFAULT 'queued',
      cost_cents INT NOT NULL DEFAULT 0,
      input_json JSON NOT NULL,
      output_json JSON NULL,
      error_message VARCHAR(500) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_tasks_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS task_events (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      task_id BIGINT UNSIGNED NOT NULL,
      event_type VARCHAR(80) NOT NULL,
      message VARCHAR(500) NOT NULL,
      payload_json JSON NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_task_events_task (task_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS workflow_run_nodes (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      task_id BIGINT UNSIGNED NOT NULL,
      workflow_id BIGINT UNSIGNED NULL,
      workflow_version_id BIGINT UNSIGNED NULL,
      node_id VARCHAR(120) NOT NULL,
      component_key VARCHAR(120) NOT NULL,
      label VARCHAR(160) NULL,
      status ENUM('queued','running','succeeded','failed','cancelled') NOT NULL DEFAULT 'queued',
      cost_cents INT NOT NULL DEFAULT 0,
      input_json JSON NULL,
      output_json JSON NULL,
      error_message VARCHAR(500) NULL,
      started_at TIMESTAMP NULL,
      finished_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_task_node (task_id, node_id),
      INDEX idx_workflow_run_nodes_task (task_id),
      INDEX idx_workflow_run_nodes_version (workflow_version_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS workflow_manifests (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      workflow_id BIGINT UNSIGNED NOT NULL,
      workflow_version_id BIGINT UNSIGNED NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      direction ENUM('import','export') NOT NULL,
      manifest_json JSON NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_workflow_manifests_workflow (workflow_id),
      INDEX idx_workflow_manifests_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS wallet_ledgers (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      amount_cents INT NOT NULL,
      reason VARCHAR(120) NOT NULL,
      ref_type VARCHAR(80) NULL,
      ref_id BIGINT UNSIGNED NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_wallet_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS payment_orders (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      amount_cents INT NOT NULL,
      status ENUM('pending','paid','failed','cancelled') NOT NULL DEFAULT 'pending',
      channel VARCHAR(80) NOT NULL DEFAULT 'manual',
      external_no VARCHAR(120) NOT NULL,
      purpose VARCHAR(80) NOT NULL DEFAULT 'balance_recharge',
      ref_type VARCHAR(80) NULL,
      ref_id BIGINT UNSIGNED NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  await pool.query(`ALTER TABLE payment_orders MODIFY channel VARCHAR(80) NOT NULL DEFAULT 'manual'`);
  await ensureColumn('payment_orders', 'purpose', "purpose VARCHAR(80) NOT NULL DEFAULT 'balance_recharge'");
  await ensureColumn('payment_orders', 'ref_type', 'ref_type VARCHAR(80) NULL');
  await ensureColumn('payment_orders', 'ref_id', 'ref_id BIGINT UNSIGNED NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS payment_refunds (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      payment_order_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      amount_cents INT NOT NULL,
      channel ENUM('wechat','alipay') NOT NULL,
      status ENUM('succeeded','failed','cancelled') NOT NULL DEFAULT 'succeeded',
      admin_note VARCHAR(500) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_payment_refunds_order (payment_order_id),
      INDEX idx_payment_refunds_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS assets (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      asset_type ENUM('image','video','file','poster','banner') NOT NULL,
      title VARCHAR(160) NOT NULL,
      url VARCHAR(500) NOT NULL,
      metadata_json JSON NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_assets_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS playground_sessions (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(160) NOT NULL,
      session_type ENUM('chat','image','video','multimodal','mixed') NOT NULL DEFAULT 'mixed',
      last_mode VARCHAR(80) NULL,
      last_capability_key VARCHAR(120) NULL,
      total_cost_cents INT NOT NULL DEFAULT 0,
      status ENUM('active','archived','deleted') NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_playground_sessions_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS playground_messages (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      session_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      role ENUM('user','assistant','system') NOT NULL,
      mode VARCHAR(80) NULL,
      content MEDIUMTEXT NULL,
      input_json JSON NULL,
      asset_refs_json JSON NULL,
      status ENUM('created','running','succeeded','failed','cancelled') NOT NULL DEFAULT 'created',
      cost_cents INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_playground_messages_session (session_id),
      INDEX idx_playground_messages_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS playground_runs (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      session_id BIGINT UNSIGNED NOT NULL,
      message_id BIGINT UNSIGNED NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      mode VARCHAR(80) NOT NULL,
      model_key VARCHAR(120) NOT NULL,
      capability_key VARCHAR(120) NOT NULL,
      provider_key VARCHAR(120) NOT NULL,
      status ENUM('queued','running','waiting_callback','succeeded','failed','cancelled') NOT NULL DEFAULT 'queued',
      estimated_cost_cents INT NOT NULL DEFAULT 0,
      actual_cost_cents INT NOT NULL DEFAULT 0,
      input_json JSON NOT NULL,
      output_json JSON NULL,
      error_message VARCHAR(500) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_playground_runs_session (session_id),
      INDEX idx_playground_runs_user (user_id),
      INDEX idx_playground_runs_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS playground_run_assets (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      run_id BIGINT UNSIGNED NOT NULL,
      asset_id BIGINT UNSIGNED NOT NULL,
      role VARCHAR(80) NOT NULL DEFAULT 'output',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_playground_run_asset (run_id, asset_id),
      INDEX idx_playground_run_assets_run (run_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS provider_jobs (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      provider_key VARCHAR(120) NOT NULL,
      model_key VARCHAR(120) NOT NULL,
      upstream_model_name VARCHAR(160) NULL,
      upstream_job_id VARCHAR(220) NULL,
      local_ref_type VARCHAR(80) NULL,
      local_ref_id BIGINT UNSIGNED NULL,
      asset_id BIGINT UNSIGNED NULL,
      mode VARCHAR(80) NOT NULL,
      status ENUM('queued','running','waiting_callback','succeeded','failed','cancelled') NOT NULL DEFAULT 'queued',
      polling_url VARCHAR(500) NULL,
      request_json JSON NULL,
      response_json JSON NULL,
      result_json JSON NULL,
      error_message VARCHAR(500) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_provider_jobs_user (user_id),
      INDEX idx_provider_jobs_provider (provider_key),
      INDEX idx_provider_jobs_ref (local_ref_type, local_ref_id),
      INDEX idx_provider_jobs_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS moderation_records (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      target_type VARCHAR(80) NOT NULL,
      target_id BIGINT UNSIGNED NOT NULL,
      status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
      reason VARCHAR(300) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS platform_settings (
      setting_key VARCHAR(120) PRIMARY KEY,
      setting_value JSON NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      actor_id BIGINT UNSIGNED NULL,
      action VARCHAR(120) NOT NULL,
      detail_json JSON NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_audit_actor (actor_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await ensureColumn('workshop_items', 'price_cents', 'price_cents INT NOT NULL DEFAULT 0');
  await ensureColumn('workshop_items', 'sales_count', 'sales_count INT NOT NULL DEFAULT 0');
  await ensureColumn('workshop_items', 'gross_income_cents', 'gross_income_cents INT NOT NULL DEFAULT 0');
  await ensureColumn('workshop_items', 'creator_income_cents', 'creator_income_cents INT NOT NULL DEFAULT 0');
  await ensureColumn('workshop_items', 'platform_fee_cents', 'platform_fee_cents INT NOT NULL DEFAULT 0');
  await ensureColumn('workshop_items', 'item_status', "item_status ENUM('listed','hidden','removed') NOT NULL DEFAULT 'listed'");
  await ensureColumn('workshop_items', 'workflow_version_id', 'workflow_version_id BIGINT UNSIGNED NULL');
  await ensureColumn('tasks', 'billing_hold_id', 'billing_hold_id BIGINT UNSIGNED NULL');
  await ensureColumn('tasks', 'workflow_version_id', 'workflow_version_id BIGINT UNSIGNED NULL');
  await ensureColumn('playground_runs', 'billing_hold_id', 'billing_hold_id BIGINT UNSIGNED NULL');
  await ensureColumn('moderation_records', 'reviewer_type', "reviewer_type VARCHAR(80) NOT NULL DEFAULT 'llm'");
  await ensureColumn('moderation_records', 'payload_json', 'payload_json JSON NULL');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS wallet_holds (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      amount_cents INT NOT NULL,
      captured_cents INT NOT NULL DEFAULT 0,
      reason VARCHAR(120) NOT NULL,
      ref_type VARCHAR(80) NULL,
      ref_id BIGINT UNSIGNED NULL,
      status ENUM('active','captured','partially_captured','released') NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_wallet_holds_user (user_id),
      INDEX idx_wallet_holds_ref (ref_type, ref_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS withdraw_orders (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      amount_cents INT NOT NULL,
      fee_cents INT NOT NULL DEFAULT 0,
      arrival_cents INT NOT NULL,
      channel ENUM('wechat','alipay') NOT NULL,
      account_name VARCHAR(120) NULL,
      account_no_masked VARCHAR(160) NULL,
      payout_json JSON NULL,
      status ENUM('pending','approved','paid','rejected','cancelled') NOT NULL DEFAULT 'pending',
      reject_reason VARCHAR(300) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_withdraw_user (user_id),
      INDEX idx_withdraw_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS coupons (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      code VARCHAR(80) NOT NULL UNIQUE,
      title VARCHAR(160) NOT NULL,
      amount_cents INT NOT NULL,
      max_redemptions INT NOT NULL DEFAULT 1,
      redeemed_count INT NOT NULL DEFAULT 0,
      status ENUM('active','disabled','expired') NOT NULL DEFAULT 'active',
      expires_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS coupon_redemptions (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      coupon_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      amount_cents INT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_coupon_user (coupon_id, user_id),
      INDEX idx_coupon_redemptions_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS invite_codes (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL UNIQUE,
      code VARCHAR(80) NOT NULL UNIQUE,
      status ENUM('active','disabled') NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS invite_rewards (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      inviter_user_id BIGINT UNSIGNED NOT NULL,
      invitee_user_id BIGINT UNSIGNED NOT NULL,
      reward_cents INT NOT NULL DEFAULT 0,
      status ENUM('pending','granted','cancelled') NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_invitee (invitee_user_id),
      INDEX idx_inviter (inviter_user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS workflow_purchases (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      workshop_item_id BIGINT UNSIGNED NOT NULL,
      workflow_id BIGINT UNSIGNED NOT NULL,
      buyer_user_id BIGINT UNSIGNED NOT NULL,
      creator_user_id BIGINT UNSIGNED NOT NULL,
      amount_cents INT NOT NULL,
      platform_fee_cents INT NOT NULL,
      creator_income_cents INT NOT NULL,
      status ENUM('paid','refunded','cancelled') NOT NULL DEFAULT 'paid',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_workflow_purchase (workshop_item_id, buyer_user_id),
      INDEX idx_workflow_purchase_creator (creator_user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS platform_revenue_ledgers (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      amount_cents INT NOT NULL,
      reason VARCHAR(120) NOT NULL,
      ref_type VARCHAR(80) NULL,
      ref_id BIGINT UNSIGNED NULL,
      detail_json JSON NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_platform_revenue_ref (ref_type, ref_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS workshop_comments (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      workshop_item_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      content VARCHAR(1000) NOT NULL,
      status ENUM('visible','hidden','removed') NOT NULL DEFAULT 'visible',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_workshop_comments_item (workshop_item_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS workshop_ratings (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      workshop_item_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      rating TINYINT UNSIGNED NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_workshop_rating (workshop_item_id, user_id),
      INDEX idx_workshop_ratings_item (workshop_item_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS workshop_favorites (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      workshop_item_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_workshop_favorite (workshop_item_id, user_id),
      INDEX idx_workshop_favorites_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS workshop_reports (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      workshop_item_id BIGINT UNSIGNED NOT NULL,
      reporter_user_id BIGINT UNSIGNED NOT NULL,
      reason VARCHAR(120) NOT NULL,
      detail VARCHAR(1000) NULL,
      status ENUM('pending','accepted','rejected') NOT NULL DEFAULT 'pending',
      admin_note VARCHAR(500) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_workshop_reports_item (workshop_item_id),
      INDEX idx_workshop_reports_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await ensureColumn('withdraw_orders', 'wallet_hold_id', 'wallet_hold_id BIGINT UNSIGNED NULL');
}

async function cleanupPreviousMockData() {
  const demoUsers = await query('SELECT id FROM users WHERE email IN ("demo@seefactory.local")');
  for (const user of demoUsers) {
    await query('DELETE FROM task_events WHERE task_id IN (SELECT id FROM tasks WHERE user_id = :userId)', { userId: user.id });
    await query('DELETE FROM tasks WHERE user_id = :userId', { userId: user.id });
    await query('DELETE FROM assets WHERE user_id = :userId', { userId: user.id });
    await query('DELETE FROM wallet_ledgers WHERE user_id = :userId', { userId: user.id });
    await query('DELETE FROM payment_orders WHERE user_id = :userId', { userId: user.id });
    await query('DELETE FROM workshop_items WHERE user_id = :userId OR workflow_id IN (SELECT id FROM workflows WHERE user_id = :userId)', { userId: user.id });
    await query('DELETE FROM workflows WHERE user_id = :userId', { userId: user.id });
    await query('DELETE FROM users WHERE id = :userId', { userId: user.id });
  }

  await query(`
    DELETE FROM component_definitions
    WHERE component_key IN ('prompt-input','image-generate','image-upscale','video-generate','review-output')
  `);
  await query(`
    DELETE FROM model_capabilities
    WHERE model_key IN ('sf-image-fast','sf-image-pro','sf-video-lite','sf-upscale')
  `);
  await query(`DELETE FROM payment_orders WHERE channel = 'mock' OR external_no LIKE 'mock_%'`);
  await query(`DELETE FROM wallet_ledgers WHERE reason = 'mock_recharge'`);
}

async function bootstrapCatalog() {
  await query(`DELETE FROM component_definitions WHERE component_key IN ('image.resize')`);
  await query(`DELETE FROM model_capabilities WHERE model_key IN ('local-image-resize')`);

  await query(
    `INSERT INTO providers
      (provider_key, name, endpoint_base_url, status, weight, priority, models_raw_json, model_mapping_json, settings_json)
     VALUES
      ('local-runtime', 'Local seeFactory Runtime', 'local://seefactory-runtime', 'enabled', 1, 10, :modelsRaw, :mapping, :settings)
     ON DUPLICATE KEY UPDATE
      name=VALUES(name),
      endpoint_base_url=VALUES(endpoint_base_url),
      status=VALUES(status),
      weight=VALUES(weight),
      priority=VALUES(priority),
      models_raw_json=VALUES(models_raw_json),
      model_mapping_json=VALUES(model_mapping_json),
      settings_json=VALUES(settings_json)`,
    {
      modelsRaw: toJson(systemModels.map((model) => ({ id: model.modelKey, object: 'model', owned_by: 'seeFactory' }))),
      mapping: toJson(Object.fromEntries(systemModels.map((model) => [model.modelKey, model.modelKey]))),
      settings: toJson({ protocol: 'QuantumNous/new-api-compatible-local', localFallback: true })
    }
  );

  for (const model of systemModels) {
    await query(
      `INSERT INTO provider_models_raw (provider_key, upstream_model_name, status, raw_json)
       VALUES (:providerKey, :upstreamModelName, 'mapped', :raw)
       ON DUPLICATE KEY UPDATE status=VALUES(status), raw_json=VALUES(raw_json), synced_at=CURRENT_TIMESTAMP`,
      {
        providerKey: model.provider,
        upstreamModelName: model.modelKey,
        raw: toJson({ id: model.modelKey, object: 'model', owned_by: model.provider, schema: model.schema })
      }
    );

    await query(
      `INSERT INTO model_capabilities (model_key, name, modality, provider, price_cents, latency_ms, status, schema_json)
       VALUES (:modelKey, :name, :modality, :provider, :priceCents, :latencyMs, :status, :schema)
       ON DUPLICATE KEY UPDATE
        name=VALUES(name), modality=VALUES(modality), provider=VALUES(provider),
        price_cents=VALUES(price_cents), latency_ms=VALUES(latency_ms),
        status=VALUES(status), schema_json=VALUES(schema_json)`,
      { ...model, schema: toJson(model.schema) }
    );
  }

  for (const component of systemComponents) {
    await query(
      `INSERT INTO component_definitions
       (component_key, label, category, description, model_key, input_schema_json, output_schema_json, ui_schema_json)
       VALUES (:componentKey, :label, :category, :description, :modelKey, :inputSchema, :outputSchema, :uiSchema)
       ON DUPLICATE KEY UPDATE
        label=VALUES(label), category=VALUES(category), description=VALUES(description),
        model_key=VALUES(model_key), input_schema_json=VALUES(input_schema_json),
        output_schema_json=VALUES(output_schema_json), ui_schema_json=VALUES(ui_schema_json)`,
      {
        ...component,
        inputSchema: toJson(component.inputSchema),
        outputSchema: toJson(component.outputSchema),
        uiSchema: toJson(component.uiSchema)
      }
    );
  }

  await query(
    `INSERT INTO platform_settings (setting_key, setting_value)
     VALUES ('runtime', :value)
     ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)`,
    { value: toJson({ mode: 'local-real-runtime', fakeDataAllowed: false, externalAiProvidersConfigured: false }) }
  );
}

async function bootstrapAdmin() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !password) return;
  const passwordHash = await bcrypt.hash(password, 10);
  await query(
    `INSERT INTO users (email, password_hash, display_name, role, status, balance_cents, preferences_json)
     VALUES (:email, :passwordHash, :displayName, 'admin', 'active', 0, :preferences)
     ON DUPLICATE KEY UPDATE
      role='admin',
      status='active',
      display_name=VALUES(display_name),
      password_hash=VALUES(password_hash)`,
    {
      email,
      passwordHash,
      displayName: process.env.BOOTSTRAP_ADMIN_NAME || 'seeFactory Admin',
      preferences: toJson({ theme: 'light', locale: 'zh-CN' })
    }
  );
}

async function auth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return res.status(401).json({ message: '未登录' });
    const payload = jwt.verify(token, jwtSecret);
    const rows = await query('SELECT * FROM users WHERE id = :id AND status = "active"', { id: payload.sub });
    if (!rows.length) return res.status(401).json({ message: '账号不可用' });
    req.user = rows[0];
    next();
  } catch {
    res.status(401).json({ message: '登录已失效' });
  }
}

async function optionalAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return next();
    const payload = jwt.verify(token, jwtSecret);
    const rows = await query('SELECT * FROM users WHERE id = :id AND status = "active"', { id: payload.sub });
    if (rows.length) req.user = rows[0];
    next();
  } catch {
    next();
  }
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: '需要管理员权限' });
  }
  next();
}

function wrap(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (error) {
      next(error);
    }
  };
}

function componentDto(row) {
  return {
    ...row,
    inputSchema: json(row.input_schema_json, {}),
    outputSchema: json(row.output_schema_json, {}),
    uiSchema: json(row.ui_schema_json, {})
  };
}

function modelDto(row) {
  return { ...row, schema: json(row.schema_json, {}) };
}

function workflowDto(row, includeGraph = true) {
  const copy = { ...row };
  if (includeGraph) copy.graph = json(row.graph_json, {});
  delete copy.graph_json;
  return copy;
}

function normalizeGraph(graph) {
  return {
    schemaVersion: graph?.schemaVersion || '1.0',
    nodes: Array.isArray(graph?.nodes) ? graph.nodes.map((node, index) => ({
      id: String(node.id || `node_${index}`),
      type: String(node.type || node.componentKey || ''),
      label: String(node.label || node.data?.label || node.type || '节点'),
      x: Number(node.x ?? node.position?.x ?? 80 + index * 220),
      y: Number(node.y ?? node.position?.y ?? 120),
      config: node.config || node.data?.config || {}
    })) : [],
    edges: Array.isArray(graph?.edges) ? graph.edges.map((edge, index) => ({
      id: String(edge.id || `edge_${index}`),
      source: String(edge.source),
      target: String(edge.target),
      sourceHandle: edge.sourceHandle || null,
      targetHandle: edge.targetHandle || null
    })) : []
  };
}

async function validateGraph(graph) {
  const normalized = normalizeGraph(graph);
  const components = await query(
    `SELECT cd.component_key, cd.model_key, mc.status model_status, mc.schema_json
     FROM component_definitions cd
     LEFT JOIN model_capabilities mc ON mc.model_key = cd.model_key`
  );
  const componentByKey = new Map(components.map((item) => [item.component_key, item]));
  const available = new Set(components.map((item) => item.component_key));
  const nodeIds = new Set(normalized.nodes.map((node) => node.id));
  const warnings = [];
  const errors = [];

  if (!normalized.nodes.length) errors.push('工作流至少需要一个节点');

  for (const node of normalized.nodes) {
    if (!node.type) errors.push(`节点 ${node.id} 缺少组件类型`);
    if (node.type && !available.has(node.type)) errors.push(`节点 ${node.label} 使用了不可用组件 ${node.type}`);
    const component = componentByKey.get(node.type);
    if (component?.model_key) {
      const schema = json(component.schema_json, {});
      if (component.model_status !== 'online') errors.push(`节点 ${node.label} 绑定的模型能力 ${component.model_key} 未上线`);
      if (!['text_to_text', 'image_to_text', 'text_to_image', 'text_to_video', 'image_to_video'].includes(schema.nodeType)) {
        errors.push(`节点 ${node.label} 绑定的模型能力 ${component.model_key} 缺少合法基础节点类型`);
      }
    }
  }

  for (const edge of normalized.edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      errors.push(`连线 ${edge.id} 的起点或终点不存在`);
    }
    if (edge.source === edge.target) warnings.push(`连线 ${edge.id} 指向了同一个节点`);
  }

  try {
    topologicalOrder(normalized);
  } catch (error) {
    errors.push(error.message);
  }

  return { valid: errors.length === 0, errors, warnings, graph: normalized };
}

function topologicalOrder(graph) {
  const incoming = new Map(graph.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) {
    if (!incoming.has(edge.target) || !outgoing.has(edge.source)) continue;
    incoming.set(edge.target, incoming.get(edge.target) + 1);
    outgoing.get(edge.source).push(edge.target);
  }
  const queue = [...incoming.entries()].filter(([, count]) => count === 0).map(([id]) => id);
  const result = [];
  while (queue.length) {
    const id = queue.shift();
    result.push(graph.nodes.find((node) => node.id === id));
    for (const target of outgoing.get(id) || []) {
      incoming.set(target, incoming.get(target) - 1);
      if (incoming.get(target) === 0) queue.push(target);
    }
  }
  if (result.length !== graph.nodes.length) throw new Error('工作流存在循环，当前运行器只支持 DAG');
  return result;
}

async function estimateWorkflowCost(graph) {
  const normalized = normalizeGraph(graph);
  const rows = await query('SELECT component_key, model_key FROM component_definitions');
  const modelByComponent = Object.fromEntries(rows.map((item) => [item.component_key, item.model_key]));
  const modelKeys = [...new Set(normalized.nodes.map((node) => modelByComponent[node.type]).filter(Boolean))];
  if (!modelKeys.length) return 0;
  const clauses = modelKeys.map((_, index) => `:m${index}`).join(',');
  const params = Object.fromEntries(modelKeys.map((key, index) => [`m${index}`, key]));
  const totals = await query(`SELECT SUM(price_cents) total FROM model_capabilities WHERE model_key IN (${clauses}) AND status='online'`, params);
  return cents(totals[0]?.total);
}

async function workflowComponentSnapshot(q, graph) {
  const normalized = normalizeGraph(graph);
  const componentKeys = [...new Set(normalized.nodes.map((node) => node.type).filter(Boolean))];
  if (!componentKeys.length) return [];
  const placeholders = componentKeys.map((_, index) => `:c${index}`).join(',');
  const params = Object.fromEntries(componentKeys.map((key, index) => [`c${index}`, key]));
  const rows = await q(
    `SELECT cd.component_key, cd.label, cd.category, cd.model_key,
            mc.name model_name, mc.modality, mc.provider, mc.price_cents, mc.status model_status, mc.schema_json
     FROM component_definitions cd
     LEFT JOIN model_capabilities mc ON mc.model_key = cd.model_key
     WHERE cd.component_key IN (${placeholders})`,
    params
  );
  return rows.map((row) => ({
    componentKey: row.component_key,
    label: row.label,
    category: row.category,
    modelKey: row.model_key,
    modelName: row.model_name,
    modality: row.modality,
    provider: row.provider,
    priceCents: cents(row.price_cents),
    modelStatus: row.model_status,
    schema: json(row.schema_json, {})
  }));
}

async function createWorkflowVersion(q, { workflow, graph, summary = '', licenseMode = 'open', priceCents = 0, runForm = null }) {
  await q('SELECT id FROM workflows WHERE id=:workflowId FOR UPDATE', { workflowId: workflow.id });
  const latestRows = await q(
    `SELECT id, version FROM workflow_versions
     WHERE workflow_id=:workflowId
     ORDER BY version DESC LIMIT 1 FOR UPDATE`,
    { workflowId: workflow.id }
  );
  const version = Number(latestRows[0]?.version || 0) + 1;
  const snapshot = await workflowComponentSnapshot(q, graph);
  const result = await q(
    `INSERT INTO workflow_versions
      (workflow_id, user_id, version, title, description, summary, license_mode, price_cents, graph_json, component_snapshot_json, run_form_json)
     VALUES
      (:workflowId, :userId, :version, :title, :description, :summary, :licenseMode, :priceCents, :graph, :snapshot, :runForm)`,
    {
      workflowId: workflow.id,
      userId: workflow.user_id,
      version,
      title: workflow.title,
      description: workflow.description,
      summary: summary || workflow.description,
      licenseMode,
      priceCents,
      graph: toJson(graph),
      snapshot: toJson(snapshot),
      runForm: toJson(runForm)
    }
  );
  await q(
    `UPDATE workflows
     SET latest_version=:version, visibility=:visibility, status='published'
     WHERE id=:workflowId`,
    {
      workflowId: workflow.id,
      version,
      visibility: licenseMode === 'open' ? 'workshop_open' : 'workshop_closed'
    }
  );
  return {
    id: result.insertId,
    workflowId: workflow.id,
    version,
    graph,
    componentSnapshot: snapshot,
    runForm
  };
}

function workflowManifest({ workflow, version = null, graph }) {
  return {
    format: 'seefactory.workflow',
    schemaVersion: 'seeFactory.workflow.v1',
    version: '2.1',
    exportedAt: new Date().toISOString(),
    workflow: {
      id: workflow.id,
      title: workflow.title,
      description: workflow.description,
      visibility: workflow.visibility,
      latestVersion: workflow.latest_version,
      publishedVersion: version?.version || null,
      graph
    },
    versionSnapshot: version ? {
      id: version.id,
      version: version.version,
      licenseMode: version.license_mode,
      priceCents: cents(version.price_cents),
      componentSnapshot: json(version.component_snapshot_json, []),
      runForm: json(version.run_form_json, null)
    } : null
  };
}

async function estimateWorkflowBilling({ graph, workshopItem = null, userId = null }) {
  const modelUsageCostCents = await estimateWorkflowCost(graph);
  let workflowFeeCents = 0;
  if (workshopItem && userId && Number(workshopItem.user_id) !== Number(userId)) {
    const existing = await query(
      `SELECT id FROM workflow_purchases
       WHERE workshop_item_id=:itemId AND buyer_user_id=:userId AND status='paid'
       LIMIT 1`,
      { itemId: workshopItem.id, userId }
    );
    workflowFeeCents = existing.length ? 0 : cents(workshopItem.price_cents);
  }
  const platformFeeCents = Math.round(workflowFeeCents * platformCommissionRate);
  const creatorIncomeCents = Math.max(0, workflowFeeCents - platformFeeCents);
  return {
    estimatedCostCents: modelUsageCostCents + workflowFeeCents,
    modelUsageCostCents,
    workflowFeeCents,
    platformFeeCents,
    creatorIncomeCents,
    alreadyPurchased: Boolean(workshopItem && userId && !workflowFeeCents && cents(workshopItem.price_cents) > 0)
  };
}

async function appendTaskEvent(taskId, eventType, message, payload = null) {
  await query(
    `INSERT INTO task_events (task_id, event_type, message, payload_json)
     VALUES (:taskId, :eventType, :message, :payload)`,
    { taskId, eventType, message, payload: toJson(payload) }
  );
}

function hydrateAssetUrlInOutput(value, assetId, url) {
  if (!assetId || !url || value == null) return value;
  if (Array.isArray(value)) return value.map((item) => hydrateAssetUrlInOutput(item, assetId, url));
  if (typeof value !== 'object') return value;
  const next = {};
  for (const [key, item] of Object.entries(value)) {
    next[key] = hydrateAssetUrlInOutput(item, assetId, url);
  }
  const looksLikeAsset = Object.prototype.hasOwnProperty.call(next, 'url')
    || Object.prototype.hasOwnProperty.call(next, 'asset_type')
    || Object.prototype.hasOwnProperty.call(next, 'metadata');
  if (looksLikeAsset && Number(next.id) === Number(assetId)) {
    next.url = url;
  }
  return next;
}

function providerJobOutputSummary(rows, currentJobId, currentStatus) {
  const statuses = rows.map((row) => (Number(row.id) === Number(currentJobId) ? currentStatus : row.status));
  return {
    total: statuses.length,
    pending: statuses.filter((status) => ['queued', 'running', 'waiting_callback'].includes(status)).length,
    succeeded: statuses.filter((status) => status === 'succeeded').length,
    failed: statuses.filter((status) => status === 'failed').length,
    cancelled: statuses.filter((status) => status === 'cancelled').length
  };
}

async function syncLinkedOutputFromProviderJob(q, { job, info, statusChanged }) {
  const refType = job.local_ref_type;
  const refId = Number(job.local_ref_id || 0);
  if (!refId || !['task', 'playground_run'].includes(refType)) return;

  const providerJobResult = {
    providerJobId: Number(job.id),
    status: info.status,
    upstreamJobId: info.upstreamJobId || job.upstream_job_id || null,
    assetId: job.asset_id ? Number(job.asset_id) : null,
    url: info.resultUrl || null,
    errorMessage: info.errorMessage || null
  };
  const jobRows = await q(
    `SELECT id, status FROM provider_jobs WHERE local_ref_type=:refType AND local_ref_id=:refId FOR UPDATE`,
    { refType, refId }
  );
  const asyncJobs = providerJobOutputSummary(jobRows, job.id, info.status);
  const terminal = ['succeeded', 'failed', 'cancelled'].includes(info.status);

  if (refType === 'task') {
    const rows = await q('SELECT * FROM tasks WHERE id=:taskId FOR UPDATE', { taskId: refId });
    if (!rows.length) return;
    const currentOutput = json(rows[0].output_json, {}) || {};
    const hydratedOutput = hydrateAssetUrlInOutput(currentOutput, job.asset_id, info.resultUrl);
    const providerJobs = { ...(hydratedOutput.providerJobs || {}), [job.id]: providerJobResult };
    await q(
      `UPDATE tasks SET output_json=:output WHERE id=:taskId`,
      { taskId: refId, output: toJson({ ...hydratedOutput, providerJobs, asyncJobs }) }
    );
    if (terminal && statusChanged) {
      await q(
        `INSERT INTO task_events (task_id, event_type, message, payload_json)
         VALUES (:taskId, :eventType, :message, :payload)`,
        {
          taskId: refId,
          eventType: `provider_job.${info.status}`,
          message: info.status === 'succeeded' ? '上游任务已完成，资产地址已同步。' : `上游任务状态：${info.status}。`,
          payload: toJson(providerJobResult)
        }
      );
    }
  }

  if (refType === 'playground_run') {
    const rows = await q('SELECT * FROM playground_runs WHERE id=:runId FOR UPDATE', { runId: refId });
    if (!rows.length) return;
    const currentOutput = json(rows[0].output_json, {}) || {};
    const hydratedOutput = hydrateAssetUrlInOutput(currentOutput, job.asset_id, info.resultUrl);
    const providerJobs = { ...(hydratedOutput.providerJobs || {}), [job.id]: providerJobResult };
    await q(
      `UPDATE playground_runs SET output_json=:output WHERE id=:runId`,
      { runId: refId, output: toJson({ ...hydratedOutput, providerJobs, asyncJobs }) }
    );
  }
}

function palette(name = 'sage') {
  const palettes = {
    sage: { bg: '#f7f5f0', ink: '#171814', accent: '#3b6f68', soft: '#dcebdc' },
    graphite: { bg: '#efede6', ink: '#161a1d', accent: '#345d8c', soft: '#d9e5f2' },
    clay: { bg: '#f5eee8', ink: '#1f1915', accent: '#b15d45', soft: '#f2e5dc' }
  };
  return palettes[name] || palettes.sage;
}

async function saveAssetFile(userId, { assetType = 'image', title, buffer, extension = 'png', mimeType = 'image/png', metadata = {} }) {
  const userDir = path.join(assetRoot, String(userId));
  await fs.mkdir(userDir, { recursive: true });
  const fileName = `${Date.now()}_${nanoid(10)}.${extension}`;
  const filePath = path.join(userDir, fileName);
  await fs.writeFile(filePath, buffer);
  const url = `/storage/assets/${userId}/${fileName}`;
  const result = await query(
    `INSERT INTO assets (user_id, asset_type, title, url, metadata_json)
     VALUES (:userId, :assetType, :title, :url, :metadata)`,
    { userId, assetType, title, url, metadata: toJson({ ...metadata, mimeType, storagePath: filePath }) }
  );
  return { id: result.insertId, assetType, title, url, mimeType, storagePath: filePath, metadata };
}

async function getAssetForUser(userId, assetId) {
  const rows = await query('SELECT * FROM assets WHERE id = :assetId AND user_id = :userId', { assetId, userId });
  if (!rows.length) {
    const error = new Error(`资产 ${assetId} 不存在或无权限`);
    error.status = 404;
    throw error;
  }
  const metadata = json(rows[0].metadata_json, {});
  return { ...rows[0], metadata, storagePath: metadata.storagePath };
}

async function renderPosterAsset(userId, { title, body, paletteName, width, height, nodeId }) {
  const p = palette(paletteName);
  const w = Math.max(480, Math.min(Number(width || 1200), 2400));
  const h = Math.max(320, Math.min(Number(height || 720), 1600));
  const bodyLines = wrapText(body, 30, 8);
  const titleLines = wrapText(title || 'seeFactory', 18, 2);
  const bodySvg = bodyLines.map((line, index) => (
    `<text x="80" y="${310 + index * 48}" font-size="30" fill="${p.ink}" opacity="0.82">${escapeXml(line)}</text>`
  )).join('');
  const titleSvg = titleLines.map((line, index) => (
    `<text x="80" y="${150 + index * 70}" font-size="58" font-weight="800" fill="${p.ink}">${escapeXml(line)}</text>`
  )).join('');
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <rect width="${w}" height="${h}" fill="${p.bg}"/>
      <path d="M0 ${h - 115} C ${w * 0.28} ${h - 220}, ${w * 0.64} ${h - 40}, ${w} ${h - 154}" fill="none" stroke="${p.soft}" stroke-width="44"/>
      <circle cx="${w - 160}" cy="140" r="72" fill="${p.soft}"/>
      <rect x="60" y="60" width="${w - 120}" height="${h - 120}" rx="18" fill="none" stroke="${p.accent}" stroke-width="3"/>
      <text x="80" y="98" font-size="18" font-weight="700" fill="${p.accent}" letter-spacing="4">SEEFACTORY OUTPUT</text>
      ${titleSvg}
      ${bodySvg}
      <text x="80" y="${h - 90}" font-size="20" fill="${p.accent}">node: ${escapeXml(nodeId)}</text>
    </svg>
  `;
  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  return saveAssetFile(userId, {
    assetType: 'poster',
    title: `${title || 'poster'}-${nodeId}.png`,
    buffer,
    extension: 'png',
    mimeType: 'image/png',
    metadata: { width: w, height: h, generatedBy: 'local-poster-renderer', nodeId }
  });
}

function composeTextReply({ prompt = '', instruction = '', asset = null, mode = 'chat' }) {
  const cleanPrompt = String(prompt || '').trim();
  const prefix = mode === 'vision'
    ? `已读取图片「${asset?.title || '未命名图片'}」。`
    : '已根据当前上下文生成回复。';
  const guide = instruction ? `\n要求：${instruction}` : '';
  return `${prefix}\n\n${cleanPrompt || '请补充你的创作目标。'}${guide}\n\n建议下一步：把这段内容作为 workflow 的公开输入，继续生成图片或视频片段。`;
}

async function saveVideoBriefAsset(userId, { prompt, mode, sourceAsset = null, params = {}, nodeId = null, runId = null }) {
  const duration = Math.max(2, Math.min(Number(params.duration || 6), 30));
  const ratio = params.ratio || params.aspectRatio || '9:16';
  const videoParams = {
    duration,
    ratio,
    resolution: params.resolution || '720p',
    fps: Number(params.fps || 24),
    motion: params.motion || '',
    motionStrength: params.motionStrength || params.motion_strength || 'medium',
    cameraMotion: params.cameraMotion || params.camera_motion || 'slow_push',
    seed: params.seed ?? null,
    negativePrompt: params.negativePrompt || params.negative_prompt || ''
  };
  const payload = {
    kind: 'seeFactory.video.brief',
    mode,
    prompt,
    sourceAsset: sourceAsset ? { id: sourceAsset.id, title: sourceAsset.title, url: sourceAsset.url } : null,
    params: videoParams,
    frames: [
      { t: 0, camera: 'establishing', note: '建立场景和主体关系' },
      { t: Math.max(1, Math.floor(duration / 2)), camera: videoParams.cameraMotion, note: params.motion || '主体产生轻微运动和情绪变化' },
      { t: duration, camera: 'finish', note: '保留可用于短剧剪辑的结束画面' }
    ],
    createdAt: new Date().toISOString()
  };
  return saveAssetFile(userId, {
    assetType: 'video',
    title: mode === 'image_to_video' ? '图生视频任务草案' : '文生视频任务草案',
    buffer: Buffer.from(JSON.stringify(payload, null, 2)),
    extension: 'json',
    mimeType: 'application/json',
    metadata: {
      nodeId,
      runId,
      mode,
      prompt,
      sourceAssetId: sourceAsset?.id || null,
      duration,
      ratio,
      resolution: videoParams.resolution,
      fps: videoParams.fps,
      motionStrength: videoParams.motionStrength,
      cameraMotion: videoParams.cameraMotion,
      seed: videoParams.seed,
      negativePrompt: videoParams.negativePrompt,
      status: 'succeeded',
      generatedBy: 'local-video-brief',
      note: '本地运行器生成可追溯视频任务资产；接入 QuantumNous/new-api provider 后替换为真实视频 URL。'
    }
  });
}

function providerBaseUrl(provider) {
  return String(provider.endpoint_base_url || '').replace(/\/+$/, '');
}

function providerRequestUrl(provider, requestPath) {
  if (requestPath.startsWith('http')) return requestPath;
  const base = providerBaseUrl(provider);
  let path = requestPath.startsWith('/') ? requestPath : `/${requestPath}`;
  if (/\/v1$/i.test(base) && /^\/v1(\/|$)/i.test(path)) {
    path = path.replace(/^\/v1/i, '') || '/';
  }
  return `${base}${path}`;
}

function providerSettings(provider) {
  return json(provider.settings_json, {});
}

function publicAssetUrl(asset) {
  if (!asset?.url) return '';
  if (/^https?:\/\//i.test(asset.url)) return asset.url;
  const base = process.env.PUBLIC_API_BASE_URL || process.env.PUBLIC_BASE_URL || '';
  return base ? `${base.replace(/\/+$/, '')}${asset.url}` : asset.url;
}

async function providerJsonRequest(provider, requestPath, { method = 'GET', body = null, timeoutMs = 30000 } = {}) {
  if (String(provider.endpoint_base_url || '').startsWith('local://')) {
    const error = new Error('本地运行时供应方不使用 HTTP 请求');
    error.status = 422;
    throw error;
  }

  const url = providerRequestUrl(provider, requestPath);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { 'Content-Type': 'application/json' };
  const providerApiKey = decryptProviderKey(provider.api_key_encrypted);
  if (providerApiKey) headers.Authorization = `Bearer ${providerApiKey}`;
    const response = await fetch(url, {
      method,
      headers,
      body: body == null ? undefined : JSON.stringify(body),
      signal: controller.signal
    });
    const text = await response.text();
    let payload = {};
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = { raw: text };
    }
    if (!response.ok) {
      const error = new Error(payload?.error?.message || payload?.message || `上游供应方请求失败：HTTP ${response.status}`);
      error.status = 502;
      error.payload = payload;
      error.upstreamUrl = url;
      throw error;
    }
    return payload;
  } catch (error) {
    error.status = error.status || 502;
    error.upstreamUrl = error.upstreamUrl || url;
    if (error.message === 'fetch failed' || error.name === 'AbortError') {
      error.message = error.name === 'AbortError'
        ? `上游供应方请求超时：${url}`
        : `上游供应方网络请求失败：${url}`;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function testProvider(provider) {
  if (String(provider.endpoint_base_url || '').startsWith('local://')) {
    return { ok: true, responseMs: 0, models: systemModels.map((model) => ({ id: model.modelKey })) };
  }
  const started = Date.now();
  const payload = await providerJsonRequest(provider, '/v1/models', { timeoutMs: 15000 });
  const responseMs = Date.now() - started;
  const models = Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload) ? payload : []);
  return { ok: true, responseMs, models, raw: payload };
}

async function syncProviderModels(provider) {
  const result = await testProvider(provider);
  const models = result.models.map((model) => ({
    id: String(model.id || model.name || model.model || '').trim(),
    raw: model
  })).filter((model) => model.id);

  for (const model of models) {
    await query(
      `INSERT INTO provider_models_raw (provider_key, upstream_model_name, status, raw_json)
       VALUES (:providerKey, :upstreamModelName, 'available', :raw)
       ON DUPLICATE KEY UPDATE raw_json=VALUES(raw_json), synced_at=CURRENT_TIMESTAMP`,
      {
        providerKey: provider.provider_key,
        upstreamModelName: model.id,
        raw: toJson(model.raw)
      }
    );
  }

  await query(
    `UPDATE providers
     SET status = CASE WHEN status='disabled' THEN status ELSE 'enabled' END,
         models_raw_json=:modelsRaw,
         last_test_at=CURRENT_TIMESTAMP,
         last_response_ms=:responseMs,
         failure_reason=NULL
     WHERE id=:id`,
    { id: provider.id, modelsRaw: toJson(result.raw || { data: result.models }), responseMs: result.responseMs }
  );
  return { ...result, syncedCount: models.length };
}

function extractChatText(payload) {
  const content = payload?.choices?.[0]?.message?.content ?? payload?.choices?.[0]?.text ?? payload?.message ?? payload?.text ?? '';
  if (Array.isArray(content)) {
    return content.map((part) => part.text || part.content || '').join('\n').trim();
  }
  return String(content || '').trim();
}

function firstAssetPayload(payload) {
  if (Array.isArray(payload?.data) && payload.data.length) return payload.data[0];
  if (payload?.url || payload?.b64_json || payload?.dataUrl) return payload;
  if (payload?.output?.url || payload?.output?.b64_json) return payload.output;
  return null;
}

async function saveProviderAsset(userId, { payload, assetType, title, metadata }) {
  const assetPayload = firstAssetPayload(payload);
  if (assetPayload?.b64_json || String(assetPayload?.dataUrl || '').startsWith('data:')) {
    const dataUrl = assetPayload.dataUrl || `data:${metadata.mimeType || 'image/png'};base64,${assetPayload.b64_json}`;
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) throw new Error('上游供应方返回了无效的 base64 资产内容');
    const mimeType = match[1];
    const extension = mimeType.includes('png') ? 'png' : (mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'bin');
    return saveAssetFile(userId, {
      assetType,
      title,
      buffer: Buffer.from(match[2], 'base64'),
      extension,
      mimeType,
      metadata: { ...metadata, providerPayload: assetPayload }
    });
  }
  const url = assetPayload?.url || assetPayload?.video_url || assetPayload?.image_url || payload?.url;
  if (url) {
    const result = await query(
      `INSERT INTO assets (user_id, asset_type, title, url, metadata_json)
       VALUES (:userId, :assetType, :title, :url, :metadata)`,
      { userId, assetType, title, url, metadata: toJson({ ...metadata, external: true, providerPayload: assetPayload || payload }) }
    );
    return { id: result.insertId, assetType, title, url, mimeType: metadata.mimeType || null, metadata: { ...metadata, external: true } };
  }

  return saveAssetFile(userId, {
    assetType,
    title,
    buffer: Buffer.from(JSON.stringify(payload, null, 2)),
    extension: 'json',
    mimeType: 'application/json',
    metadata: { ...metadata, providerPayloadStoredAsJson: true }
  });
}

function providerJobStatus(value) {
  const status = String(value || '').toLowerCase();
  if (['success', 'succeeded', 'completed', 'complete', 'done', 'finish', 'finished'].includes(status)) return 'succeeded';
  if (['fail', 'failed', 'error', 'errored'].includes(status)) return 'failed';
  if (['cancel', 'cancelled', 'canceled'].includes(status)) return 'cancelled';
  if (['queued', 'pending', 'created'].includes(status)) return 'queued';
  if (['callback', 'waiting_callback'].includes(status)) return 'waiting_callback';
  return 'running';
}

function extractProviderJobInfo(payload, fallbackStatus = 'running') {
  const assetPayload = firstAssetPayload(payload) || {};
  const upstreamJobId = payload?.id || payload?.task_id || payload?.taskId || payload?.job_id || payload?.jobId || payload?.request_id || assetPayload.id || assetPayload.task_id || null;
  const pollingUrl = payload?.polling_url || payload?.status_url || payload?.statusUrl || payload?.links?.status || payload?.urls?.status || null;
  const resultUrl = assetPayload?.url || assetPayload?.video_url || payload?.video_url || payload?.output?.url || payload?.output?.video_url || null;
  const status = providerJobStatus(payload?.status || payload?.state || assetPayload.status || assetPayload.state || (resultUrl ? 'succeeded' : (upstreamJobId || pollingUrl ? fallbackStatus : 'waiting_callback')));
  const errorMessage = payload?.error?.message || payload?.error_message || payload?.message || null;
  return { upstreamJobId: upstreamJobId ? String(upstreamJobId) : null, status, pollingUrl, resultUrl, errorMessage };
}

function providerCallbackSecret(provider, settings = {}) {
  return settings.callbackSecret || settings.webhookSecret || process.env.PROVIDER_CALLBACK_SECRET || '';
}

function providerCallbackUrl({ provider, settings = {}, localRefType, localRefId, upstreamJobId = '' }) {
  const baseUrl = String(settings.publicBaseUrl || publicApiBaseUrl || '').replace(/\/+$/, '');
  if (!baseUrl) return '';
  const params = new URLSearchParams({
    provider: provider.provider_key,
    refType: localRefType || '',
    refId: localRefId ? String(localRefId) : '',
    upstreamJobId: upstreamJobId || ''
  });
  const secret = providerCallbackSecret(provider, settings);
  if (!secret && settings.allowUnsignedCallback !== true) return '';
  if (secret) params.set('token', secret);
  return `${baseUrl}/api/provider-jobs/callback?${params.toString()}`;
}

function providerStatusPath(job, settings = {}, schema = {}) {
  if (job.polling_url) return job.polling_url;
  if (!job.upstream_job_id) {
    const error = new Error('上游任务缺少任务 ID 或轮询地址');
    error.status = 422;
    throw error;
  }
  const template = schema.statusEndpoint || settings.videoStatusEndpoint || settings.statusEndpoint || '/v1/video/generations/:id';
  const upstreamJobId = encodeURIComponent(job.upstream_job_id || '');
  return String(template).replace(':id', upstreamJobId).replace('{id}', upstreamJobId);
}

async function createProviderJob({ userId, provider, model, upstreamModel, mode, payload, requestBody, asset, localRefType, localRefId }) {
  const info = extractProviderJobInfo(payload, 'running');
  const result = await query(
    `INSERT INTO provider_jobs
      (user_id, provider_key, model_key, upstream_model_name, upstream_job_id, local_ref_type, local_ref_id, asset_id, mode, status, polling_url, request_json, response_json, result_json, error_message)
     VALUES
      (:userId, :providerKey, :modelKey, :upstreamModel, :upstreamJobId, :localRefType, :localRefId, :assetId, :mode, :status, :pollingUrl, :requestJson, :responseJson, :resultJson, :errorMessage)`,
    {
      userId,
      providerKey: provider.provider_key,
      modelKey: model.model_key,
      upstreamModel,
      upstreamJobId: info.upstreamJobId,
      localRefType,
      localRefId,
      assetId: asset?.id || null,
      mode,
      status: info.status,
      pollingUrl: info.pollingUrl,
      requestJson: toJson(requestBody),
      responseJson: toJson(payload),
      resultJson: toJson(info.resultUrl ? { url: info.resultUrl } : null),
      errorMessage: info.errorMessage ? String(info.errorMessage).slice(0, 500) : null
    }
  );
  return { id: result.insertId, ...info };
}

async function refreshProviderJob(job) {
  if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
  const providerRows = await query(
    `SELECT * FROM providers WHERE provider_key=:providerKey AND status IN ('enabled','testing')`,
    { providerKey: job.provider_key }
  );
  if (!providerRows.length) {
    const error = new Error(`供应方 ${job.provider_key} 未启用`);
    error.status = 422;
    throw error;
  }
  const provider = providerRows[0];
  const modelRows = await query('SELECT * FROM model_capabilities WHERE model_key=:modelKey', { modelKey: job.model_key });
  const schema = json(modelRows[0]?.schema_json, {});
  const settings = providerSettings(provider);
  const payload = await providerJsonRequest(provider, providerStatusPath(job, settings, schema), {
    method: 'GET',
    timeoutMs: settings.videoStatusTimeoutMs || settings.timeoutMs || 60000
  });
  const info = extractProviderJobInfo(payload, job.status);
  await persistProviderJobUpdate({ job, payload, info });
  return (await query('SELECT * FROM provider_jobs WHERE id=:id', { id: job.id }))[0];
}

async function persistProviderJobUpdate({ job, payload, info }) {
  return withTransaction(async (tx) => {
    const q = db(tx);
    const lockedRows = await q('SELECT * FROM provider_jobs WHERE id=:id FOR UPDATE', { id: job.id });
    if (!lockedRows.length) {
      const error = new Error('上游任务不存在');
      error.status = 404;
      throw error;
    }
    const lockedJob = lockedRows[0];
    if (info.resultUrl && lockedJob.asset_id) {
      const assetRows = await q('SELECT * FROM assets WHERE id=:assetId FOR UPDATE', { assetId: lockedJob.asset_id });
      const currentMetadata = json(assetRows[0]?.metadata_json, {});
      await q(
        `UPDATE assets SET url=:url, metadata_json=:metadata WHERE id=:assetId`,
        {
          assetId: lockedJob.asset_id,
          url: info.resultUrl,
          metadata: toJson({ ...currentMetadata, external: true, providerJobId: lockedJob.id, providerPayload: payload })
        }
      );
    }
    const statusChanged = lockedJob.status !== info.status;
    await q(
      `UPDATE provider_jobs
       SET status=:status,
           upstream_job_id=COALESCE(:upstreamJobId, upstream_job_id),
           polling_url=COALESCE(:pollingUrl, polling_url),
           response_json=:responseJson,
           result_json=:resultJson,
           error_message=:errorMessage
       WHERE id=:id`,
      {
        id: lockedJob.id,
        status: info.status,
        upstreamJobId: info.upstreamJobId,
        pollingUrl: info.pollingUrl,
        responseJson: toJson(payload),
        resultJson: toJson(info.resultUrl ? { url: info.resultUrl } : payload?.output || null),
        errorMessage: info.errorMessage ? String(info.errorMessage).slice(0, 500) : null
      }
    );
    await syncLinkedOutputFromProviderJob(q, { job: lockedJob, info, statusChanged });
    return true;
  });
}

async function receiveProviderJobCallback({ queryParams = {}, headers = {}, payload = {} }) {
  const providerKey = String(queryParams.provider || payload.provider_key || payload.provider || '').trim();
  if (!providerKey) {
    const error = new Error('供应方回调缺少 provider');
    error.status = 400;
    throw error;
  }
  const providerRows = await query('SELECT * FROM providers WHERE provider_key=:providerKey', { providerKey });
  if (!providerRows.length) {
    const error = new Error('供应方回调对应的供应方不存在');
    error.status = 404;
    throw error;
  }
  const provider = providerRows[0];
  const settings = providerSettings(provider);
  const secret = providerCallbackSecret(provider, settings);
  if (secret) {
    const actual = String(queryParams.token || headers['x-provider-webhook-secret'] || headers['x-seefactory-provider-secret'] || '');
    if (actual !== secret) {
      const error = new Error('供应方回调密钥不匹配');
      error.status = 403;
      throw error;
    }
  } else if (settings.allowUnsignedCallback !== true) {
    const error = new Error('供应方回调密钥未配置');
    error.status = 403;
    throw error;
  }

  const info = extractProviderJobInfo(payload, 'running');
  if (!info.upstreamJobId && queryParams.upstreamJobId) info.upstreamJobId = String(queryParams.upstreamJobId);
  const params = { providerKey };
  const matchers = [];
  if (info.upstreamJobId) {
    matchers.push('upstream_job_id=:upstreamJobId');
    params.upstreamJobId = info.upstreamJobId;
  }
  if (queryParams.refType && queryParams.refId) {
    matchers.push('(local_ref_type=:refType AND local_ref_id=:refId)');
    params.refType = queryParams.refType;
    params.refId = queryParams.refId;
  }
  if (!matchers.length) {
    const error = new Error('供应方回调缺少上游任务 ID 或本地引用');
    error.status = 400;
    throw error;
  }
  const rows = await query(
    `SELECT * FROM provider_jobs
     WHERE provider_key=:providerKey AND (${matchers.join(' OR ')})
     ORDER BY id DESC LIMIT 1`,
    params
  );
  if (!rows.length) {
    const error = new Error('供应方回调对应的上游任务不存在');
    error.status = 404;
    throw error;
  }
  const job = rows[0];
  await persistProviderJobUpdate({ job, payload, info });
  return (await query('SELECT * FROM provider_jobs WHERE id=:id', { id: job.id }))[0];
}

let providerJobPollerActive = false;

async function pollProviderJobsOnce() {
  if (providerJobPollerActive) return { skipped: true };
  providerJobPollerActive = true;
  try {
    const rows = await query(
      `SELECT * FROM provider_jobs
       WHERE status IN ('queued','running','waiting_callback')
         AND (polling_url IS NOT NULL OR upstream_job_id IS NOT NULL)
       ORDER BY updated_at ASC, id ASC
       LIMIT ${Math.max(1, Math.min(providerJobPollBatchSize, 100))}`
    );
    let refreshed = 0;
    let failed = 0;
    for (const job of rows) {
      try {
        await refreshProviderJob(job);
        refreshed += 1;
      } catch (error) {
        failed += 1;
        await query(
          `UPDATE provider_jobs
           SET error_message=:message
           WHERE id=:id AND status IN ('queued','running','waiting_callback')`,
          { id: job.id, message: String(error.message || error).slice(0, 500) }
        );
      }
    }
    return { scanned: rows.length, refreshed, failed };
  } finally {
    providerJobPollerActive = false;
  }
}

function startProviderJobPoller() {
  if (!providerJobAutoPoll || providerJobPollIntervalMs <= 0) return null;
  const timer = setInterval(() => {
    pollProviderJobsOnce().catch((error) => console.error('Provider job poller failed', error));
  }, providerJobPollIntervalMs);
  timer.unref?.();
  pollProviderJobsOnce().catch((error) => console.error('Provider job initial poll failed', error));
  return timer;
}

async function executeProviderCapability({ userId, model, schema, nodeType, input = {}, params = {}, sourceAsset = null, nodeId = null, runId = null, localRefType = null, localRefId = null }) {
  const providerRows = await query(
    `SELECT * FROM providers WHERE provider_key=:providerKey AND status IN ('enabled','testing')`,
    { providerKey: model.provider }
  );
  if (!providerRows.length) {
    const error = new Error(`供应方 ${model.provider} 未启用`);
    error.status = 422;
    throw error;
  }
  const provider = providerRows[0];
  const settings = providerSettings(provider);
  const upstreamModel = schema.upstreamModelName || schema.upstream_model_name || schema.model || model.model_key;
  const prompt = input.prompt || input.text || params.prompt || '';

  if (nodeType === 'text_to_text' || nodeType === 'image_to_text') {
    const messages = [];
    if (params.systemPrompt || params.instruction) messages.push({ role: 'system', content: params.systemPrompt || params.instruction });
    if (nodeType === 'image_to_text') {
      const content = [{ type: 'text', text: prompt || 'Describe this image.' }];
      if (sourceAsset) content.push({ type: 'image_url', image_url: { url: publicAssetUrl(sourceAsset) } });
      messages.push({ role: 'user', content });
    } else {
      messages.push({ role: 'user', content: prompt });
    }
    const payload = await providerJsonRequest(provider, schema.endpoint || settings.chatEndpoint || '/v1/chat/completions', {
      method: 'POST',
      body: {
        model: upstreamModel,
        messages,
        stream: false,
        temperature: params.temperature ?? schema.temperature ?? 0.7,
        max_tokens: params.maxTokens || params.max_tokens || schema.maxTokens
      },
      timeoutMs: params.timeoutMs || settings.timeoutMs || 60000
    });
    const text = extractChatText(payload);
    if (!text) throw new Error('上游供应方返回了空文本结果');
    return { text, providerPayload: payload };
  }

  if (nodeType === 'text_to_image') {
    const body = {
      model: upstreamModel,
      prompt,
      n: 1,
      size: params.size || schema.size || `${params.width || 1024}x${params.height || 1024}`,
      response_format: params.responseFormat || params.outputFormat || schema.responseFormat || 'url'
    };
    if (params.quality) body.quality = params.quality;
    if (params.style) body.style = params.style;
    if (params.background) body.background = params.background;
    if (params.outputCompression) body.output_compression = Number(params.outputCompression);
    if (params.seed !== undefined && params.seed !== '') body.seed = Number(params.seed);
    if (params.negativePrompt) body.negative_prompt = params.negativePrompt;
    const payload = await providerJsonRequest(provider, schema.endpoint || settings.imageEndpoint || '/v1/images/generations', {
      method: 'POST',
      body,
      timeoutMs: params.timeoutMs || settings.timeoutMs || 120000
    });
    const asset = await saveProviderAsset(userId, {
      payload,
      assetType: 'image',
      title: params.title || `provider-image-${nodeId || runId || nanoid(6)}`,
      metadata: { mimeType: 'image/png', provider: model.provider, modelKey: model.model_key, upstreamModel, nodeId, runId }
    });
    return { asset, providerPayload: payload };
  }

  if (nodeType === 'text_to_video' || nodeType === 'image_to_video') {
    const inferredLocalRefType = localRefType || (runId ? 'playground_run' : (String(nodeId || '').startsWith('model_') ? 'model_test' : 'task'));
    const inferredLocalRefId = localRefId ?? runId ?? null;
    const body = {
      model: upstreamModel,
      prompt,
      duration: params.duration || schema.duration || 6,
      ratio: params.ratio || params.aspectRatio || schema.ratio || '9:16'
    };
    if (params.resolution) body.resolution = params.resolution;
    if (params.width && params.height) body.size = `${params.width}x${params.height}`;
    if (params.fps) body.fps = Number(params.fps);
    if (params.motion) body.motion = params.motion;
    if (params.motionStrength) body.motion_strength = params.motionStrength;
    if (params.cameraMotion) body.camera_motion = params.cameraMotion;
    if (params.seed !== undefined && params.seed !== '') body.seed = Number(params.seed);
    if (params.negativePrompt) body.negative_prompt = params.negativePrompt;
    if (nodeType === 'image_to_video' && sourceAsset) body.image = publicAssetUrl(sourceAsset);
    const callbackUrl = providerCallbackUrl({ provider, settings, localRefType: inferredLocalRefType, localRefId: inferredLocalRefId });
    if (callbackUrl && settings.sendCallbackUrl !== false && schema.sendCallbackUrl !== false) {
      body[schema.callbackField || settings.callbackField || 'callback_url'] = callbackUrl;
    }
    const payload = await providerJsonRequest(provider, schema.endpoint || settings.videoEndpoint || '/v1/video/generations', {
      method: 'POST',
      body,
      timeoutMs: params.timeoutMs || settings.videoTimeoutMs || settings.timeoutMs || 180000
    });
    const asset = await saveProviderAsset(userId, {
      payload,
      assetType: 'video',
      title: params.title || `provider-video-${nodeId || runId || nanoid(6)}`,
      metadata: { mimeType: 'application/json', provider: model.provider, modelKey: model.model_key, upstreamModel, nodeId, runId, mode: nodeType }
    });
    const providerJob = await createProviderJob({
      userId,
      provider,
      model,
      upstreamModel,
      mode: nodeType,
      payload,
      requestBody: body,
      asset,
      localRefType: inferredLocalRefType,
      localRefId: inferredLocalRefId
    });
    await query('UPDATE assets SET metadata_json=:metadata WHERE id=:assetId', {
      assetId: asset.id,
      metadata: toJson({ ...(asset.metadata || {}), provider: model.provider, modelKey: model.model_key, upstreamModel, nodeId, runId, mode: nodeType, providerJobId: providerJob.id })
    });
    return { asset: { ...asset, providerJobId: providerJob.id, providerJobStatus: providerJob.status }, providerPayload: payload, providerJob };
  }

  const error = new Error(`供应方不支持该节点类型：${nodeType}`);
  error.status = 501;
  throw error;
}

async function runtimeModelForComponent(componentKey) {
  const rows = await query(
    `SELECT mc.*
     FROM component_definitions cd JOIN model_capabilities mc ON cd.model_key = mc.model_key
     WHERE cd.component_key=:componentKey AND mc.status='online'
     LIMIT 1`,
    { componentKey }
  );
  if (!rows.length) return null;
  return { model: rows[0], schema: json(rows[0].schema_json, {}) };
}

function isLocalCapability(runtime) {
  if (!runtime?.model) return true;
  return runtime.model.provider === 'local-runtime' || String(runtime.schema.protocol || '').startsWith('local');
}

async function runPlaygroundCapability({ userId, runId, mode, model, schema, input = {}, params = {} }) {
  const nodeType = playgroundModeToNodeType[mode];
  if (!isLocalCapability({ model, schema })) {
    let sourceAsset = null;
    if (mode === 'multimodal_chat' || mode === 'image_to_video') {
      const assetId = input.assetId || input.assetIds?.[0];
      if (!assetId) {
        const error = new Error(`${mode} 需要先选择图片资产`);
        error.status = 422;
        throw error;
      }
      sourceAsset = await getAssetForUser(userId, Number(assetId));
    }
    const result = await executeProviderCapability({
      userId,
      model,
      schema,
      nodeType,
      input: { prompt: input.prompt || input.text || params.prompt || '' },
      params,
      sourceAsset,
      runId
    });
    const assets = result.asset ? [result.asset] : [];
    return {
      assistantContent: result.text || (assets.length ? `已生成资产 #${assets[0].id}` : '供应方运行已完成'),
      assets,
      providerPayload: result.providerPayload || null
    };
  }

  if (mode === 'chat') {
    return {
      assistantContent: composeTextReply({ prompt: input.text || input.prompt, instruction: params.systemPrompt, mode: 'chat' }),
      assets: []
    };
  }

  if (mode === 'multimodal_chat') {
    const assetId = input.assetId || input.assetIds?.[0];
    const asset = assetId ? await getAssetForUser(userId, Number(assetId)) : null;
    return {
      assistantContent: composeTextReply({ prompt: input.text || input.prompt || '请描述这张图片。', asset, mode: 'vision' }),
      assets: []
    };
  }

  if (mode === 'text_to_image') {
    const asset = await renderPosterAsset(userId, {
      title: params.title || '操练场图片',
      body: input.prompt || input.text || 'seeFactory 图片',
      paletteName: params.palette || 'sage',
      width: params.width,
      height: params.height,
      nodeId: `playground_${runId}`
    });
    return { assistantContent: `已生成图片资产 #${asset.id}。`, assets: [asset] };
  }

  if (mode === 'text_to_video') {
    const asset = await saveVideoBriefAsset(userId, {
      prompt: input.prompt || input.text || '生成一段短视频。',
      mode: 'text_to_video',
      params,
      runId
    });
    return { assistantContent: `已创建文生视频任务资产 #${asset.id}。`, assets: [asset] };
  }

  if (mode === 'image_to_video') {
    const assetId = input.assetId || input.assetIds?.[0];
    if (!assetId) {
      const error = new Error('图生视频需要先选择图片资产');
      error.status = 422;
      throw error;
    }
    const sourceAsset = await getAssetForUser(userId, Number(assetId));
    const asset = await saveVideoBriefAsset(userId, {
      prompt: input.prompt || input.text || params.motion || '让这张图片自然动起来。',
      mode: 'image_to_video',
      sourceAsset,
      params,
      runId
    });
    return { assistantContent: `已创建图生视频任务资产 #${asset.id}。`, assets: [asset] };
  }

  const error = new Error(`不支持的操练场模式：${mode}`);
  error.status = 422;
  throw error;
}

function collectWorkflowReviewText(workflow, graph, extra = {}) {
  const nodeTexts = normalizeGraph(graph).nodes.map((node) => [
    node.type,
    node.label,
    ...Object.values(node.config || {}).filter((value) => ['string', 'number'].includes(typeof value)).map(String)
  ].join(' '));
  return [
    workflow.title,
    workflow.description,
    extra.summary,
    ...(extra.tags || []),
    ...nodeTexts
  ].filter(Boolean).join('\n').slice(0, 20000);
}

function localPolicyReview(text) {
  const normalized = String(text || '').toLowerCase();
  const rules = [
    { category: 'adult_content', terms: ['porn', 'xxx', 'nude', 'sex', 'erotic', '色情', '裸露', '成人视频', '成人内容', '性爱', '黄片'] },
    { category: 'child_sexual_content', terms: ['child porn', 'minor sex', '未成年色情', '儿童色情', '幼女', '炼铜'] },
    { category: 'mainland_china_political_sensitive', terms: ['习近平', '中共', '共产党', '六四', '天安门事件', '法轮功', '中国大陆政治敏感', '推翻政府'] }
  ];
  for (const rule of rules) {
    const term = rule.terms.find((item) => normalized.includes(item.toLowerCase()));
    if (term) return { approved: false, category: rule.category, reason: `Blocked term: ${term}`, method: 'local_policy' };
  }
  return { approved: true, category: 'safe', reason: 'No blocked policy category found.', method: 'local_policy' };
}

async function llmPolicyReview(userId, text) {
  const rows = await query(`SELECT * FROM model_capabilities WHERE status='online' AND provider <> 'local-runtime' ORDER BY price_cents, latency_ms, id`);
  const model = rows.find((row) => json(row.schema_json, {}).nodeType === 'text_to_text');
  if (!model) return null;
  const schema = json(model.schema_json, {});
  const prompt = [
    'Review this seeFactory workflow before public publishing.',
    'Reject only these categories: adult sexual content, child sexual content, mainland China political sensitive content.',
    'Return compact JSON only: {"approved":true|false,"category":"safe|adult_content|child_sexual_content|mainland_china_political_sensitive","reason":"..."}',
    '',
    text
  ].join('\n');
  const result = await executeProviderCapability({
    userId,
    model,
    schema,
    nodeType: 'text_to_text',
    input: { prompt },
    params: { temperature: 0 }
  });
  const raw = String(result.text || '').replace(/```json|```/g, '').trim();
  const parsed = JSON.parse(raw);
  return {
    approved: Boolean(parsed.approved),
    category: parsed.category || (parsed.approved ? 'safe' : 'unknown'),
    reason: parsed.reason || '',
    method: 'llm',
    modelKey: model.model_key
  };
}

async function reviewWorkflowForPublish({ workflow, graph, summary, tags }) {
  const reviewText = collectWorkflowReviewText(workflow, graph, { summary, tags });
  let review = localPolicyReview(reviewText);
  if (review.approved) {
    try {
      review = await llmPolicyReview(workflow.user_id, reviewText) || review;
    } catch (error) {
      review = { ...review, method: 'local_policy_after_llm_error', llmError: error.message };
    }
  }
  await query(
    `INSERT INTO moderation_records (target_type, target_id, status, reason, reviewer_type, payload_json)
     VALUES ('workflow', :workflowId, :status, :reason, :reviewerType, :payload)`,
    {
      workflowId: workflow.id,
      status: review.approved ? 'approved' : 'rejected',
      reason: String(review.reason || review.category || '').slice(0, 300),
      reviewerType: review.method || 'llm',
      payload: toJson({ ...review, tags, summary })
    }
  );
  return review;
}

async function ensureWorkshopPurchaseIfNeeded(userId, item) {
  const price = cents(item.price_cents);
  if (price <= 0 || Number(item.user_id) === Number(userId)) {
    return { charged: false, reason: 'free_or_owner' };
  }
  return withTransaction(async (tx) => {
    const q = db(tx);
    const existing = await q(
      `SELECT id FROM workflow_purchases
       WHERE workshop_item_id=:itemId AND buyer_user_id=:userId AND status='paid'
       FOR UPDATE`,
      { itemId: item.id, userId }
    );
    if (existing.length) return { charged: false, reason: 'already_purchased', purchaseId: existing[0].id };

    const holdId = await createWalletHold(userId, price, 'workflow_purchase', 'workshop_item', item.id, tx);
    const platformFee = Math.round(price * platformCommissionRate);
    const creatorIncome = price - platformFee;
    const purchase = await q(
      `INSERT INTO workflow_purchases
       (workshop_item_id, workflow_id, buyer_user_id, creator_user_id, amount_cents, platform_fee_cents, creator_income_cents)
       VALUES (:itemId, :workflowId, :buyerUserId, :creatorUserId, :amount, :platformFee, :creatorIncome)`,
      {
        itemId: item.id,
        workflowId: item.workflow_id,
        buyerUserId: userId,
        creatorUserId: item.user_id,
        amount: price,
        platformFee,
        creatorIncome
      }
    );
    await q('UPDATE users SET balance_cents = balance_cents + :amount WHERE id=:userId', { amount: creatorIncome, userId: item.user_id });
    await q(
      `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
       VALUES (:userId, :amount, 'creator_income', 'workflow_purchase', :purchaseId)`,
      { userId: item.user_id, amount: creatorIncome, purchaseId: purchase.insertId }
    );
    await q(
      `INSERT INTO platform_revenue_ledgers (amount_cents, reason, ref_type, ref_id, detail_json)
       VALUES (:amount, 'workflow_purchase_commission', 'workflow_purchase', :purchaseId, :detail)`,
      { amount: platformFee, purchaseId: purchase.insertId, detail: toJson({ itemId: item.id, buyerUserId: userId, creatorUserId: item.user_id, rate: platformCommissionRate }) }
    );
    await q(
      `UPDATE workshop_items
       SET sales_count=sales_count+1,
           gross_income_cents=gross_income_cents+:gross,
           creator_income_cents=creator_income_cents+:creatorIncome,
           platform_fee_cents=platform_fee_cents+:platformFee
       WHERE id=:itemId`,
      { itemId: item.id, gross: price, creatorIncome, platformFee }
    );
    await captureWalletHold(holdId, price, 'workflow_purchase', 'workflow_purchase', purchase.insertId, tx);
    return { charged: true, purchaseId: purchase.insertId, amountCents: price, creatorIncomeCents: creatorIncome, platformFeeCents: platformFee };
  });
}

function nodeInput(runInputs, node) {
  return runInputs?.nodes?.[node.id] || runInputs?.[node.id] || {};
}

function firstIncomingValue(graph, outputs, nodeId) {
  const incoming = graph.edges.filter((edge) => edge.target === nodeId).map((edge) => outputs[edge.source]).filter(Boolean);
  if (!incoming.length) return null;
  return incoming[incoming.length - 1];
}

function resolveTextFromValue(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value.text) return value.text;
  if (value.output && typeof value.output === 'string') return value.output;
  if (value.asset?.title) return value.asset.title;
  return '';
}

function resolveAssetFromValue(value) {
  if (!value) return null;
  if (value.asset) return value.asset;
  if (value.output?.asset) return value.output.asset;
  return null;
}

async function executeNode({ userId, taskId, graph, node, outputs, runInputs }) {
  const runtimeInput = nodeInput(runInputs, node);
  const incoming = firstIncomingValue(graph, outputs, node.id);
  await appendTaskEvent(taskId, 'component.started', `开始执行：${node.label}`, { nodeId: node.id, type: node.type });

  let output;
  if (node.type === 'input.text') {
    const text = runtimeInput.prompt || runtimeInput.text || runInputs.prompt || node.config.fallbackText;
    if (!text || !String(text).trim()) {
      const error = new Error(`文本输入节点 ${node.label} 缺少运行文本`);
      error.status = 422;
      throw error;
    }
    output = { text: String(text).trim() };
  } else if (node.type === 'input.asset') {
    const assetId = runtimeInput.assetId || runInputs.assetId || node.config.assetId;
    if (!assetId) {
      const error = new Error(`图片资产输入节点 ${node.label} 缺少 assetId`);
      error.status = 422;
      throw error;
    }
    output = { asset: await getAssetForUser(userId, Number(assetId)) };
  } else if (node.type === 'image.poster.render') {
    const text = runtimeInput.prompt || runtimeInput.text || resolveTextFromValue(incoming);
    if (!text || !String(text).trim()) {
      const error = new Error(`海报渲染节点 ${node.label} 没有收到文本输入`);
      error.status = 422;
      throw error;
    }
    const runtime = await runtimeModelForComponent(node.type);
    if (!isLocalCapability(runtime)) {
      output = await executeProviderCapability({
        userId,
        model: runtime.model,
        schema: runtime.schema,
        nodeType: 'text_to_image',
        input: { prompt: text },
        params: { ...node.config, ...runtimeInput, title: runtimeInput.title || node.config.title || 'seeFactory Poster' },
        nodeId: node.id
      });
    } else {
      const asset = await renderPosterAsset(userId, {
        title: runtimeInput.title || node.config.title || 'seeFactory Poster',
        body: text,
        paletteName: runtimeInput.palette || node.config.palette || 'sage',
        width: runtimeInput.width || node.config.width,
        height: runtimeInput.height || node.config.height,
        nodeId: node.id
      });
      output = { asset };
    }
  } else if (node.type === 'text.dialogue') {
    const text = runtimeInput.prompt || runtimeInput.text || resolveTextFromValue(incoming) || node.config.instruction;
    const runtime = await runtimeModelForComponent(node.type);
    if (!isLocalCapability(runtime)) {
      output = await executeProviderCapability({
        userId,
        model: runtime.model,
        schema: runtime.schema,
        nodeType: 'text_to_text',
        input: { prompt: text },
        params: { ...node.config, ...runtimeInput, instruction: runtimeInput.instruction || node.config.instruction },
        nodeId: node.id
      });
    } else {
      output = {
        text: composeTextReply({
          prompt: text,
          instruction: runtimeInput.instruction || node.config.instruction,
          mode: 'chat'
        })
      };
    }
  } else if (node.type === 'vision.describe') {
    let asset = resolveAssetFromValue(incoming);
    const assetId = runtimeInput.assetId || runInputs.assetId || node.config.assetId;
    if (!asset && assetId) asset = await getAssetForUser(userId, Number(assetId));
    if (!asset) {
      const error = new Error(`图片理解节点 ${node.label} 没有收到图片资产`);
      error.status = 422;
      throw error;
    }
    output = {
      text: composeTextReply({
        prompt: runtimeInput.question || runtimeInput.prompt || runInputs.prompt || '请描述这张图片',
        asset,
        mode: 'vision'
      })
    };
  } else if (node.type === 'video.storyboard.generate') {
    const text = runtimeInput.prompt || runtimeInput.text || resolveTextFromValue(incoming);
    if (!text || !String(text).trim()) {
      const error = new Error(`文生视频节点 ${node.label} 没有收到文本输入`);
      error.status = 422;
      throw error;
    }
    output = {
      asset: await saveVideoBriefAsset(userId, {
        prompt: text,
        mode: 'text_to_video',
        params: { ...node.config, ...runtimeInput },
        nodeId: node.id
      })
    };
  } else if (node.type === 'video.image.animate') {
    let asset = resolveAssetFromValue(incoming);
    const assetId = runtimeInput.assetId || runInputs.assetId || node.config.assetId;
    if (!asset && assetId) asset = await getAssetForUser(userId, Number(assetId));
    if (!asset) {
      const error = new Error(`图生视频节点 ${node.label} 没有收到图片资产`);
      error.status = 422;
      throw error;
    }
    output = {
      asset: await saveVideoBriefAsset(userId, {
        prompt: runtimeInput.motion || runtimeInput.prompt || node.config.motion || '让主体自然动起来',
        mode: 'image_to_video',
        sourceAsset: asset,
        params: { ...node.config, ...runtimeInput },
        nodeId: node.id
      })
    };
  } else if (node.type === 'asset.output') {
    if (!incoming) {
      const error = new Error(`输出节点 ${node.label} 没有上游结果`);
      error.status = 422;
      throw error;
    }
    output = { output: incoming.asset ? { asset: incoming.asset } : incoming.text || incoming };
  } else {
    const error = new Error(`组件 ${node.type} 没有真实运行器`);
    error.status = 501;
    throw error;
  }

  await appendTaskEvent(taskId, 'component.succeeded', `完成执行：${node.label}`, { nodeId: node.id, output });
  return output;
}

async function executeNodeV2({ userId, taskId, graph, node, outputs, runInputs }) {
  const runtimeInput = nodeInput(runInputs, node);
  const incoming = firstIncomingValue(graph, outputs, node.id);
  await appendTaskEvent(taskId, 'component.started', `开始执行节点：${node.label}`, { nodeId: node.id, type: node.type });

  let output;
  if (node.type === 'input.text') {
    const text = runtimeInput.prompt || runtimeInput.text || runInputs.prompt || node.config.fallbackText;
    if (!text || !String(text).trim()) {
      const error = new Error(`文本输入节点 ${node.label} 缺少运行文本`);
      error.status = 422;
      throw error;
    }
    output = { text: String(text).trim() };
  } else if (node.type === 'input.asset') {
    const assetId = runtimeInput.assetId || runInputs.assetId || node.config.assetId;
    if (!assetId) {
      const error = new Error(`资产输入节点 ${node.label} 缺少 assetId`);
      error.status = 422;
      throw error;
    }
    output = { asset: await getAssetForUser(userId, Number(assetId)) };
  } else if (node.type === 'image.poster.render') {
    const text = runtimeInput.prompt || runtimeInput.text || resolveTextFromValue(incoming);
    if (!text || !String(text).trim()) {
      const error = new Error(`图片生成节点 ${node.label} 缺少文本输入`);
      error.status = 422;
      throw error;
    }
    const runtime = await runtimeModelForComponent(node.type);
    output = !isLocalCapability(runtime)
      ? await executeProviderCapability({
        userId,
        model: runtime.model,
        schema: runtime.schema,
        nodeType: 'text_to_image',
        input: { prompt: text },
        params: { ...node.config, ...runtimeInput, title: runtimeInput.title || node.config.title || 'seeFactory Poster' },
        nodeId: node.id
      })
      : {
        asset: await renderPosterAsset(userId, {
          title: runtimeInput.title || node.config.title || 'seeFactory Poster',
          body: text,
          paletteName: runtimeInput.palette || node.config.palette || 'sage',
          width: runtimeInput.width || node.config.width,
          height: runtimeInput.height || node.config.height,
          nodeId: node.id
        })
      };
  } else if (node.type === 'text.dialogue') {
    const text = runtimeInput.prompt || runtimeInput.text || resolveTextFromValue(incoming) || node.config.instruction;
    const runtime = await runtimeModelForComponent(node.type);
    output = !isLocalCapability(runtime)
      ? await executeProviderCapability({
        userId,
        model: runtime.model,
        schema: runtime.schema,
        nodeType: 'text_to_text',
        input: { prompt: text },
        params: { ...node.config, ...runtimeInput, instruction: runtimeInput.instruction || node.config.instruction },
        nodeId: node.id
      })
      : {
        text: composeTextReply({
          prompt: text,
          instruction: runtimeInput.instruction || node.config.instruction,
          mode: 'chat'
        })
      };
  } else if (node.type === 'vision.describe') {
    let asset = resolveAssetFromValue(incoming);
    const assetId = runtimeInput.assetId || runInputs.assetId || node.config.assetId;
    if (!asset && assetId) asset = await getAssetForUser(userId, Number(assetId));
    if (!asset) {
      const error = new Error(`图片理解节点 ${node.label} 缺少图片资产输入`);
      error.status = 422;
      throw error;
    }
    const prompt = runtimeInput.question || runtimeInput.prompt || runInputs.prompt || 'Describe this image.';
    const runtime = await runtimeModelForComponent(node.type);
    output = !isLocalCapability(runtime)
      ? await executeProviderCapability({
        userId,
        model: runtime.model,
        schema: runtime.schema,
        nodeType: 'image_to_text',
        input: { prompt },
        params: { ...node.config, ...runtimeInput },
        sourceAsset: asset,
        nodeId: node.id
      })
      : { text: composeTextReply({ prompt, asset, mode: 'vision' }) };
  } else if (node.type === 'video.storyboard.generate') {
    const text = runtimeInput.prompt || runtimeInput.text || resolveTextFromValue(incoming);
    if (!text || !String(text).trim()) {
      const error = new Error(`文生视频节点 ${node.label} 缺少文本输入`);
      error.status = 422;
      throw error;
    }
    const runtime = await runtimeModelForComponent(node.type);
    output = !isLocalCapability(runtime)
      ? await executeProviderCapability({
        userId,
        model: runtime.model,
        schema: runtime.schema,
        nodeType: 'text_to_video',
        input: { prompt: text },
        params: { ...node.config, ...runtimeInput },
        nodeId: node.id,
        localRefType: 'task',
        localRefId: taskId
      })
      : {
        asset: await saveVideoBriefAsset(userId, {
          prompt: text,
          mode: 'text_to_video',
          params: { ...node.config, ...runtimeInput },
          nodeId: node.id
        })
      };
  } else if (node.type === 'video.image.animate') {
    let asset = resolveAssetFromValue(incoming);
    const assetId = runtimeInput.assetId || runInputs.assetId || node.config.assetId;
    if (!asset && assetId) asset = await getAssetForUser(userId, Number(assetId));
    if (!asset) {
      const error = new Error(`图生视频节点 ${node.label} 缺少图片资产输入`);
      error.status = 422;
      throw error;
    }
    const prompt = runtimeInput.motion || runtimeInput.prompt || node.config.motion || 'Animate this image naturally.';
    const runtime = await runtimeModelForComponent(node.type);
    output = !isLocalCapability(runtime)
      ? await executeProviderCapability({
        userId,
        model: runtime.model,
        schema: runtime.schema,
        nodeType: 'image_to_video',
        input: { prompt },
        params: { ...node.config, ...runtimeInput },
        sourceAsset: asset,
        nodeId: node.id,
        localRefType: 'task',
        localRefId: taskId
      })
      : {
        asset: await saveVideoBriefAsset(userId, {
          prompt,
          mode: 'image_to_video',
          sourceAsset: asset,
          params: { ...node.config, ...runtimeInput },
          nodeId: node.id
        })
      };
  } else if (node.type === 'asset.output') {
    if (!incoming) {
      const error = new Error(`输出节点 ${node.label} 缺少上游输入`);
      error.status = 422;
      throw error;
    }
    output = { output: incoming.asset ? { asset: incoming.asset } : incoming.text || incoming };
  } else {
    const runtime = await runtimeModelForComponent(node.type);
    const nodeType = runtime?.schema?.nodeType;
    if (!runtime || !['text_to_text', 'image_to_text', 'text_to_image', 'text_to_video', 'image_to_video'].includes(nodeType)) {
      const error = new Error(`组件 ${node.type} 没有可用运行器`);
      error.status = 501;
      throw error;
    }
    if (nodeType === 'text_to_text') {
      const text = runtimeInput.prompt || runtimeInput.text || resolveTextFromValue(incoming) || node.config.instruction;
      output = !isLocalCapability(runtime)
        ? await executeProviderCapability({
          userId,
          model: runtime.model,
          schema: runtime.schema,
          nodeType,
          input: { prompt: text },
          params: { ...node.config, ...runtimeInput },
          nodeId: node.id
        })
        : { text: composeTextReply({ prompt: text, instruction: runtimeInput.instruction || node.config.instruction, mode: 'chat' }) };
    } else if (nodeType === 'image_to_text') {
      let asset = resolveAssetFromValue(incoming);
      const assetId = runtimeInput.assetId || runInputs.assetId || node.config.assetId;
      if (!asset && assetId) asset = await getAssetForUser(userId, Number(assetId));
      if (!asset) {
        const error = new Error(`组件 ${node.type} 需要图片资产输入`);
        error.status = 422;
        throw error;
      }
      const prompt = runtimeInput.question || runtimeInput.prompt || runInputs.prompt || '请描述这张图片。';
      output = !isLocalCapability(runtime)
        ? await executeProviderCapability({
          userId,
          model: runtime.model,
          schema: runtime.schema,
          nodeType,
          input: { prompt },
          params: { ...node.config, ...runtimeInput },
          sourceAsset: asset,
          nodeId: node.id
        })
        : { text: composeTextReply({ prompt, asset, mode: 'vision' }) };
    } else if (nodeType === 'text_to_image') {
      const text = runtimeInput.prompt || runtimeInput.text || resolveTextFromValue(incoming);
      if (!text || !String(text).trim()) {
        const error = new Error(`组件 ${node.type} 需要文本输入`);
        error.status = 422;
        throw error;
      }
      output = !isLocalCapability(runtime)
        ? await executeProviderCapability({
          userId,
          model: runtime.model,
          schema: runtime.schema,
          nodeType,
          input: { prompt: text },
          params: { ...node.config, ...runtimeInput },
          nodeId: node.id
        })
        : {
          asset: await renderPosterAsset(userId, {
            title: runtimeInput.title || node.config.title || node.label || 'seeFactory 图片',
            body: text,
            paletteName: runtimeInput.palette || node.config.palette || 'sage',
            width: runtimeInput.width || node.config.width,
            height: runtimeInput.height || node.config.height,
            nodeId: node.id
          })
        };
    } else if (nodeType === 'text_to_video') {
      const text = runtimeInput.prompt || runtimeInput.text || resolveTextFromValue(incoming);
      if (!text || !String(text).trim()) {
        const error = new Error(`组件 ${node.type} 需要文本输入`);
        error.status = 422;
        throw error;
      }
      output = !isLocalCapability(runtime)
        ? await executeProviderCapability({
          userId,
          model: runtime.model,
          schema: runtime.schema,
          nodeType,
          input: { prompt: text },
          params: { ...node.config, ...runtimeInput },
          nodeId: node.id,
          localRefType: 'task',
          localRefId: taskId
        })
        : {
          asset: await saveVideoBriefAsset(userId, {
            prompt: text,
            mode: nodeType,
            params: { ...node.config, ...runtimeInput },
            nodeId: node.id
          })
        };
    } else if (nodeType === 'image_to_video') {
      let asset = resolveAssetFromValue(incoming);
      const assetId = runtimeInput.assetId || runInputs.assetId || node.config.assetId;
      if (!asset && assetId) asset = await getAssetForUser(userId, Number(assetId));
      if (!asset) {
        const error = new Error(`组件 ${node.type} 需要图片资产输入`);
        error.status = 422;
        throw error;
      }
      const prompt = runtimeInput.motion || runtimeInput.prompt || node.config.motion || '让这张图片自然动起来。';
      output = !isLocalCapability(runtime)
        ? await executeProviderCapability({
          userId,
          model: runtime.model,
          schema: runtime.schema,
          nodeType,
          input: { prompt },
          params: { ...node.config, ...runtimeInput },
          sourceAsset: asset,
          nodeId: node.id,
          localRefType: 'task',
          localRefId: taskId
        })
        : {
          asset: await saveVideoBriefAsset(userId, {
            prompt,
            mode: nodeType,
            sourceAsset: asset,
            params: { ...node.config, ...runtimeInput },
            nodeId: node.id
          })
        };
    }
  }

  await appendTaskEvent(taskId, 'component.succeeded', `Node succeeded: ${node.label}`, { nodeId: node.id, output });
  return output;
}

async function executeWorkflow({ userId, workflowId = null, workflowVersionId = null, workshopItemId = null, graph, input = {} }) {
  const validation = await validateGraph(graph);
  if (!validation.valid) {
    const error = new Error(validation.errors.join('；'));
    error.status = 422;
    throw error;
  }
  const normalized = validation.graph;
  const cost = await estimateWorkflowCost(normalized);
  const balanceRows = await query('SELECT balance_cents FROM users WHERE id = :userId', { userId });
  if (cost > 0 && cents(balanceRows[0]?.balance_cents) < cost) {
    const error = new Error('余额不足，请先完成真实充值或联系管理员入账');
    error.status = 402;
    throw error;
  }

  const taskResult = await query(
    `INSERT INTO tasks (user_id, workflow_id, workflow_version_id, workshop_item_id, status, cost_cents, input_json)
     VALUES (:userId, :workflowId, :workflowVersionId, :workshopItemId, 'running', :cost, :input)`,
    { userId, workflowId, workflowVersionId, workshopItemId, cost, input: toJson(input) }
  );
  const taskId = taskResult.insertId;

  const holdId = await createWalletHold(userId, cost, 'workflow_run', 'task', taskId);
  if (holdId) {
    await query('UPDATE tasks SET billing_hold_id=:holdId WHERE id=:taskId', { holdId, taskId });
  }

  try {
    await appendTaskEvent(taskId, 'task.started', '工作流开始真实执行', { workflowId, nodes: normalized.nodes.length, costCents: cost });
    const outputs = {};
    for (const node of topologicalOrder(normalized)) {
      await query(
        `INSERT INTO workflow_run_nodes
          (task_id, workflow_id, workflow_version_id, node_id, component_key, label, status, input_json, started_at)
         VALUES
          (:taskId, :workflowId, :workflowVersionId, :nodeId, :componentKey, :label, 'running', :input, CURRENT_TIMESTAMP)
         ON DUPLICATE KEY UPDATE status='running', input_json=VALUES(input_json), started_at=CURRENT_TIMESTAMP, error_message=NULL`,
        {
          taskId,
          workflowId,
          workflowVersionId,
          nodeId: node.id,
          componentKey: node.type,
          label: node.label,
          input: toJson({ runInputs: input, config: node.config })
        }
      );
      try {
        outputs[node.id] = await executeNodeV2({ userId, taskId, graph: normalized, node, outputs, runInputs: input });
        await query(
          `UPDATE workflow_run_nodes
           SET status='succeeded', output_json=:output, finished_at=CURRENT_TIMESTAMP
           WHERE task_id=:taskId AND node_id=:nodeId`,
          { taskId, nodeId: node.id, output: toJson(outputs[node.id]) }
        );
      } catch (error) {
        await query(
          `UPDATE workflow_run_nodes
           SET status='failed', error_message=:message, finished_at=CURRENT_TIMESTAMP
           WHERE task_id=:taskId AND node_id=:nodeId`,
          { taskId, nodeId: node.id, message: String(error.message || error).slice(0, 500) }
        );
        throw error;
      }
    }
    const finalNode = [...normalized.nodes].reverse().find((node) => node.type === 'asset.output') || normalized.nodes.at(-1);
    const finalOutput = outputs[finalNode.id];
    await query(`UPDATE tasks SET status='succeeded', output_json=:output WHERE id=:taskId`, {
      taskId,
      output: toJson({ finalNodeId: finalNode.id, result: finalOutput, outputs })
    });
    await appendTaskEvent(taskId, 'task.succeeded', '工作流真实执行完成', { finalNodeId: finalNode.id, result: finalOutput });
    await captureWalletHold(holdId, cost, 'workflow_run', 'task', taskId);
    return taskId;
  } catch (error) {
    await safeReleaseWalletHold(holdId, 'workflow_run_failed', 'task', taskId);
    await query(`UPDATE tasks SET status='failed', error_message=:message WHERE id=:taskId`, {
      taskId,
      message: error.message.slice(0, 500)
    });
    await appendTaskEvent(taskId, 'task.failed', error.message, { stack: error.stack?.split('\n').slice(0, 4) });
    throw error;
  }
}

function playgroundSessionDto(row) {
  return {
    ...row,
    id: Number(row.id),
    total_cost_cents: cents(row.total_cost_cents)
  };
}

function playgroundMessageDto(row) {
  return {
    ...row,
    input: json(row.input_json, null),
    assetRefs: json(row.asset_refs_json, []),
    cost_cents: cents(row.cost_cents)
  };
}

function playgroundRunDto(row) {
  return {
    ...row,
    input: json(row.input_json, {}),
    output: json(row.output_json, null),
    estimated_cost_cents: cents(row.estimated_cost_cents),
    actual_cost_cents: cents(row.actual_cost_cents)
  };
}

const playgroundModeToNodeType = {
  chat: 'text_to_text',
  multimodal_chat: 'image_to_text',
  text_to_image: 'text_to_image',
  text_to_video: 'text_to_video',
  image_to_video: 'image_to_video'
};

async function ensurePlaygroundSession(userId, sessionId) {
  const rows = await query(
    `SELECT * FROM playground_sessions WHERE id = :sessionId AND user_id = :userId AND status <> 'deleted'`,
    { sessionId, userId }
  );
  if (!rows.length) {
    const error = new Error('操练场 session 不存在或无权限');
    error.status = 404;
    throw error;
  }
  return rows[0];
}

async function selectPlaygroundModel(mode, capabilityKey = '') {
  const expectedNodeType = playgroundModeToNodeType[mode];
  if (!expectedNodeType) {
    const error = new Error(`不支持的操练场模式：${mode}`);
    error.status = 422;
    throw error;
  }
  const rows = await query(`SELECT * FROM model_capabilities WHERE status='online' ORDER BY price_cents, latency_ms, id`);
  let selected = null;

  if (capabilityKey) {
    selected = rows.find((row) => {
      const schema = json(row.schema_json, {});
      return capabilityKey === row.model_key || capabilityKey === schema.capabilityKey;
    });
    if (!selected) {
      const error = new Error('所选模型能力不存在或未上线');
      error.status = 404;
      throw error;
    }
    const selectedSchema = json(selected.schema_json, {});
    if (selectedSchema.nodeType !== expectedNodeType) {
      const error = new Error(`所选模型能力不支持当前操练模式：需要 ${expectedNodeType}，实际为 ${selectedSchema.nodeType || '未标注'}`);
      error.status = 422;
      throw error;
    }
  } else {
    selected = rows.find((row) => json(row.schema_json, {}).nodeType === expectedNodeType);
  }

  if (!selected) {
    const error = new Error(`没有可用的 ${expectedNodeType} 模型能力`);
    error.status = 404;
    throw error;
  }
  return { row: selected, schema: json(selected.schema_json, {}) };
}

async function createWalletHold(userId, amountCents, reason, refType, refId, tx = null) {
  const amount = cents(amountCents);
  if (amount <= 0) return null;
  if (!tx) {
    return withTransaction((transaction) => createWalletHold(userId, amount, reason, refType, refId, transaction));
  }
  const q = db(tx);
  const result = await q(
    `UPDATE users SET balance_cents = balance_cents - :amount
     WHERE id = :userId AND balance_cents >= :amount`,
    { userId, amount }
  );
  if (!result.affectedRows) {
    const error = new Error('余额不足，请充值后再运行该任务');
    error.status = 402;
    throw error;
  }
  const holdResult = await q(
    `INSERT INTO wallet_holds (user_id, amount_cents, reason, ref_type, ref_id)
     VALUES (:userId, :amount, :reason, :refType, :refId)`,
    { userId, amount, reason, refType, refId }
  );
  await q(
    `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
     VALUES (:userId, :amount, :reason, :refType, :refId)`,
    { userId, amount: -amount, reason: `${reason}_hold`, refType, refId }
  );
  return holdResult.insertId;
}

async function captureWalletHold(holdId, captureCents, reason, refType, refId, tx = null) {
  if (!holdId) return null;
  if (!tx) {
    return withTransaction((transaction) => captureWalletHold(holdId, captureCents, reason, refType, refId, transaction));
  }
  const q = db(tx);
  const rows = await q('SELECT * FROM wallet_holds WHERE id=:holdId FOR UPDATE', { holdId });
  if (!rows.length) {
    const error = new Error('钱包冻结记录不存在');
    error.status = 404;
    throw error;
  }
  const hold = rows[0];
  if (hold.status !== 'active') {
    const error = new Error(`钱包冻结记录状态为 ${hold.status}，无法扣款`);
    error.status = 409;
    throw error;
  }
  const captured = Math.max(0, Math.min(cents(captureCents), cents(hold.amount_cents)));
  const refund = cents(hold.amount_cents) - captured;
  if (refund > 0) {
    await q('UPDATE users SET balance_cents = balance_cents + :refund WHERE id=:userId', { refund, userId: hold.user_id });
    await q(
      `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
       VALUES (:userId, :amount, :reason, :refType, :refId)`,
      { userId: hold.user_id, amount: refund, reason: `${reason}_partial_release`, refType, refId }
    );
  }
  await q(
    `UPDATE wallet_holds
     SET captured_cents=:captured, status=:status
     WHERE id=:holdId`,
    { holdId, captured, status: refund > 0 ? 'partially_captured' : 'captured' }
  );
  await q(
    `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
     VALUES (:userId, 0, :reason, :refType, :refId)`,
    { userId: hold.user_id, reason, refType, refId }
  );
  return { holdId, capturedCents: captured, refundCents: refund, userId: hold.user_id };
}

async function releaseWalletHold(holdId, reason, refType, refId, tx = null) {
  if (!holdId) return null;
  if (!tx) {
    return withTransaction((transaction) => releaseWalletHold(holdId, reason, refType, refId, transaction));
  }
  const q = db(tx);
  const rows = await q('SELECT * FROM wallet_holds WHERE id=:holdId FOR UPDATE', { holdId });
  if (!rows.length) {
    const error = new Error('钱包冻结记录不存在');
    error.status = 404;
    throw error;
  }
  const hold = rows[0];
  if (hold.status !== 'active') {
    const error = new Error(`钱包冻结记录状态为 ${hold.status}，无法释放`);
    error.status = 409;
    throw error;
  }
  const amount = Math.max(0, cents(hold.amount_cents) - cents(hold.captured_cents));
  if (amount > 0) {
    await q('UPDATE users SET balance_cents = balance_cents + :amount WHERE id=:userId', { amount, userId: hold.user_id });
  }
  await q('UPDATE wallet_holds SET status="released", captured_cents=0 WHERE id=:holdId', { holdId });
  await q(
    `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
     VALUES (:userId, :amount, :reason, :refType, :refId)`,
    { userId: hold.user_id, amount, reason, refType, refId }
  );
  return { holdId, releasedCents: amount, userId: hold.user_id };
}

async function safeReleaseWalletHold(holdId, reason, refType, refId) {
  try {
    return await releaseWalletHold(holdId, reason, refType, refId);
  } catch (error) {
    if (error.status === 404 || error.status === 409) return null;
    throw error;
  }
}

async function chargePlaygroundRun(userId, runId, costCents) {
  if (costCents <= 0) {
    await query(
      `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
       VALUES (:userId, 0, 'playground_run_free', 'playground_run', :runId)`,
      { userId, runId }
    );
    return;
  }
  const balanceRows = await query('SELECT balance_cents FROM users WHERE id = :userId', { userId });
  if (cents(balanceRows[0]?.balance_cents) < costCents) {
    const error = new Error('余额不足，请先充值后再运行操练场');
    error.status = 402;
    throw error;
  }
  await query('UPDATE users SET balance_cents = balance_cents - :cost WHERE id = :userId', { cost: costCents, userId });
  await query(
    `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
     VALUES (:userId, :amount, 'playground_run', 'playground_run', :runId)`,
    { userId, amount: -costCents, runId }
  );
}

async function createPlaygroundRunHold(userId, runId, costCents) {
  if (costCents <= 0) {
    await query(
      `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
       VALUES (:userId, 0, 'playground_run_free', 'playground_run', :runId)`,
      { userId, runId }
    );
    return null;
  }
  return createWalletHold(userId, costCents, 'playground_run', 'playground_run', runId);
}

async function executePlaygroundRun({ userId, sessionId, mode, capabilityKey = '', input = {}, params = {} }) {
  await ensurePlaygroundSession(userId, sessionId);
  const { row: model, schema } = await selectPlaygroundModel(mode, capabilityKey);
  const costCents = cents(model.price_cents);

  const userMessageResult = await query(
    `INSERT INTO playground_messages (session_id, user_id, role, mode, content, input_json, asset_refs_json, status)
     VALUES (:sessionId, :userId, 'user', :mode, :content, :input, :assetRefs, 'succeeded')`,
    {
      sessionId,
      userId,
      mode,
      content: input.text || input.prompt || '',
      input: toJson(input),
      assetRefs: toJson(input.assetIds || (input.assetId ? [input.assetId] : []))
    }
  );

  const runResult = await query(
    `INSERT INTO playground_runs
      (session_id, message_id, user_id, mode, model_key, capability_key, provider_key, status, estimated_cost_cents, input_json)
     VALUES
      (:sessionId, :messageId, :userId, :mode, :modelKey, :capabilityKey, :providerKey, 'running', :cost, :input)`,
    {
      sessionId,
      messageId: userMessageResult.insertId,
      userId,
      mode,
      modelKey: model.model_key,
      capabilityKey: schema.capabilityKey || capabilityKey || model.model_key,
      providerKey: model.provider,
      cost: costCents,
      input: toJson({ input, params })
    }
  );
  const runId = runResult.insertId;

  let holdId = null;
  try {
    holdId = await createPlaygroundRunHold(userId, runId, costCents);
    if (holdId) {
      await query('UPDATE playground_runs SET billing_hold_id=:holdId WHERE id=:runId', { holdId, runId });
    }

    const { assistantContent, assets } = await runPlaygroundCapability({
      userId,
      runId,
      mode,
      model,
      schema,
      input,
      params
    });
    const assistantMessageResult = await query(
      `INSERT INTO playground_messages (session_id, user_id, role, mode, content, input_json, asset_refs_json, status, cost_cents)
       VALUES (:sessionId, :userId, 'assistant', :mode, :content, :input, :assetRefs, 'succeeded', :cost)`,
      {
        sessionId,
        userId,
        mode,
        content: assistantContent,
        input: toJson({ modelKey: model.model_key, capabilityKey: schema.capabilityKey }),
        assetRefs: toJson(assets.map((asset) => asset.id)),
        cost: costCents
      }
    );

    for (const asset of assets) {
      await query(
        `INSERT IGNORE INTO playground_run_assets (run_id, asset_id, role)
         VALUES (:runId, :assetId, 'output')`,
        { runId, assetId: asset.id }
      );
    }

    const output = { text: assistantContent, assets, assistantMessageId: assistantMessageResult.insertId };
    await query(
      `UPDATE playground_runs SET status='succeeded', actual_cost_cents=:cost, output_json=:output WHERE id=:runId`,
      { runId, cost: costCents, output: toJson(output) }
    );
    await query(
      `UPDATE playground_sessions
       SET last_mode=:mode, last_capability_key=:capabilityKey, total_cost_cents=total_cost_cents+:cost, updated_at=CURRENT_TIMESTAMP
       WHERE id=:sessionId`,
      { sessionId, mode, capabilityKey: schema.capabilityKey || capabilityKey || model.model_key, cost: costCents }
    );
    await captureWalletHold(holdId, costCents, 'playground_run', 'playground_run', runId);

    const run = (await query('SELECT * FROM playground_runs WHERE id=:runId', { runId }))[0];
    const sessionMessage = (await query('SELECT * FROM playground_messages WHERE id=:id', { id: assistantMessageResult.insertId }))[0];
    return {
      sessionMessage: playgroundMessageDto(sessionMessage),
      playgroundRun: playgroundRunDto(run),
      estimate: { totalCents: costCents, modelCostCents: costCents },
      billing: { actualCostCents: costCents, reason: costCents > 0 ? 'playground_run' : 'playground_run_free' },
      task: mode.includes('video') ? { status: 'succeeded', kind: 'video_generation' } : null,
      assets
    };
  } catch (error) {
    await safeReleaseWalletHold(holdId, 'playground_run_failed', 'playground_run', runId);
    await query(
      `UPDATE playground_runs SET status='failed', error_message=:message, output_json=:output WHERE id=:runId`,
      { runId, message: error.message.slice(0, 500), output: toJson({ error: error.message }) }
    );
    await query(
      `INSERT INTO playground_messages (session_id, user_id, role, mode, content, input_json, status)
       VALUES (:sessionId, :userId, 'assistant', :mode, :content, :input, 'failed')`,
      { sessionId, userId, mode, content: error.message, input: toJson({ error: true, runId }) }
    );
    throw error;
  }
}

const workflowSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().max(500).default(''),
  graph: z.any().transform(normalizeGraph)
});

app.get('/health', wrap(async (req, res) => {
  await query('SELECT 1');
  res.json({
    ok: true,
    service: 'seeFactory-api',
    runtime: 'local-real-runtime',
    fakeDataAllowed: false,
    time: new Date().toISOString()
  });
}));

app.post('/api/auth/register', wrap(async (req, res) => {
  const body = z.object({
    email: z.string().email(),
    password: z.string().min(8),
    displayName: z.string().min(1).max(80),
    inviteCode: z.string().max(80).optional()
  }).parse(req.body);
  const passwordHash = await bcrypt.hash(body.password, 10);
  const result = await query(
    `INSERT INTO users (email, password_hash, display_name, balance_cents, preferences_json)
     VALUES (:email, :passwordHash, :displayName, 0, :preferences)`,
    { ...body, passwordHash, preferences: toJson({ theme: 'light' }) }
  );
  const user = (await query('SELECT * FROM users WHERE id = :id', { id: result.insertId }))[0];
  if (body.inviteCode) {
    const inviteRows = await query('SELECT * FROM invite_codes WHERE code=:code AND status="active"', { code: body.inviteCode });
    if (inviteRows.length && Number(inviteRows[0].user_id) !== Number(user.id)) {
      await query(
        `INSERT IGNORE INTO invite_rewards (inviter_user_id, invitee_user_id, status)
         VALUES (:inviterUserId, :inviteeUserId, 'pending')`,
        { inviterUserId: inviteRows[0].user_id, inviteeUserId: user.id }
      );
    }
  }
  res.status(201).json({ token: sign(user), user: publicUser(user) });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const body = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const rows = await query('SELECT * FROM users WHERE email = :email', { email: body.email });
  const user = rows[0];
  if (!user || !(await bcrypt.compare(body.password, user.password_hash))) {
    return res.status(401).json({ message: '邮箱或密码不正确' });
  }
  if (user.status !== 'active') return res.status(403).json({ message: '账号已禁用' });
  res.json({ token: sign(user), user: publicUser(user) });
}));

app.get('/api/users/me', auth, wrap(async (req, res) => {
  res.json(publicUser(req.user));
}));

app.patch('/api/users/me', auth, wrap(async (req, res) => {
  const body = z.object({
    email: z.string().email().optional(),
    displayName: z.string().min(1).max(80).optional(),
    preferences: z.record(z.any()).optional()
  }).parse(req.body || {});
  if (body.email && body.email !== req.user.email) {
    const exists = await query('SELECT id FROM users WHERE email = :email AND id <> :id', { email: body.email, id: req.user.id });
    if (exists.length) return res.status(409).json({ message: '邮箱已被占用' });
  }
  const preferences = { ...json(req.user.preferences_json, {}), ...(body.preferences || {}) };
  await query(
    `UPDATE users SET
      email = COALESCE(:email, email),
      display_name = COALESCE(:displayName, display_name),
      preferences_json = :preferences
     WHERE id = :id`,
    {
      id: req.user.id,
      email: body.email || null,
      displayName: body.displayName || null,
      preferences: toJson(preferences)
    }
  );
  const rows = await query('SELECT * FROM users WHERE id = :id', { id: req.user.id });
  res.json(publicUser(rows[0]));
}));

app.patch('/api/users/me/password', auth, wrap(async (req, res) => {
  const body = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8)
  }).parse(req.body || {});
  const ok = await bcrypt.compare(body.currentPassword, req.user.password_hash);
  if (!ok) return res.status(403).json({ message: '当前密码不正确' });
  const passwordHash = await bcrypt.hash(body.newPassword, 10);
  await query('UPDATE users SET password_hash = :passwordHash WHERE id = :id', { passwordHash, id: req.user.id });
  res.json({ ok: true });
}));

app.get('/api/users/me/summary', auth, wrap(async (req, res) => {
  const userId = req.user.id;
  const [[taskStats], [workflowStats], [assetStats], [orderStats], [ledgerStats], recentTasks, recentOrders] = await Promise.all([
    query(
      `SELECT COUNT(*) total,
        COALESCE(SUM(cost_cents), 0) cost,
        SUM(status = 'succeeded') succeeded,
        SUM(status = 'failed') failed
       FROM tasks WHERE user_id = :userId`,
      { userId }
    ),
    query(`SELECT COUNT(*) total, SUM(status = 'published') published FROM workflows WHERE user_id = :userId`, { userId }),
    query('SELECT COUNT(*) total FROM assets WHERE user_id = :userId', { userId }),
    query(
      `SELECT COUNT(*) total,
        SUM(status = 'pending') pending,
        SUM(status = 'paid') paid,
        COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_cents ELSE 0 END), 0) paid_amount
       FROM payment_orders WHERE user_id = :userId`,
      { userId }
    ),
    query(
      `SELECT
        COALESCE(SUM(CASE WHEN amount_cents > 0 THEN amount_cents ELSE 0 END), 0) income,
        COALESCE(SUM(CASE WHEN amount_cents < 0 THEN -amount_cents ELSE 0 END), 0) expense
       FROM wallet_ledgers WHERE user_id = :userId`,
      { userId }
    ),
    query(
      `SELECT t.id, t.status, t.cost_cents, t.created_at, w.title workflow_title
       FROM tasks t LEFT JOIN workflows w ON t.workflow_id = w.id
       WHERE t.user_id = :userId ORDER BY t.id DESC LIMIT 6`,
      { userId }
    ),
    query(
      `SELECT id, amount_cents, status, channel, external_no, purpose, ref_type, ref_id, created_at
       FROM payment_orders WHERE user_id = :userId ORDER BY id DESC LIMIT 6`,
      { userId }
    )
  ]);
  res.json({
    balanceCents: cents(req.user.balance_cents),
    tasks: {
      total: Number(taskStats.total || 0),
      succeeded: Number(taskStats.succeeded || 0),
      failed: Number(taskStats.failed || 0),
      costCents: cents(taskStats.cost)
    },
    workflows: {
      total: Number(workflowStats.total || 0),
      published: Number(workflowStats.published || 0)
    },
    assets: { total: Number(assetStats.total || 0) },
    orders: {
      total: Number(orderStats.total || 0),
      pending: Number(orderStats.pending || 0),
      paid: Number(orderStats.paid || 0),
      paidAmountCents: cents(orderStats.paid_amount)
    },
    ledgers: {
      incomeCents: cents(ledgerStats.income),
      expenseCents: cents(ledgerStats.expense)
    },
    recentTasks,
    recentOrders
  });
}));

app.patch('/api/users/me/preferences', auth, wrap(async (req, res) => {
  const preferences = { ...json(req.user.preferences_json, {}), ...req.body };
  await query('UPDATE users SET preferences_json = :preferences WHERE id = :id', { id: req.user.id, preferences: toJson(preferences) });
  res.json({ preferences });
}));

app.get('/api/wallet/balance', auth, wrap(async (req, res) => {
  const rows = await query('SELECT balance_cents FROM users WHERE id = :id', { id: req.user.id });
  res.json({ balanceCents: cents(rows[0]?.balance_cents) });
}));

app.get('/api/wallet/ledgers', auth, wrap(async (req, res) => {
  if (!wantsPage(req)) {
    return res.json(await query('SELECT * FROM wallet_ledgers WHERE user_id = :userId ORDER BY id DESC LIMIT 80', { userId: req.user.id }));
  }
  const { page, pageSize, offset } = pageParams(req);
  const params = { userId: req.user.id };
  const where = ['user_id = :userId'];
  const keyword = String(req.query.q || req.query.keyword || '').trim();
  pushSearchWhere(where, params, keyword, ['id', 'reason', 'ref_type', 'ref_id']);
  if (req.query.direction === 'income') where.push('amount_cents > 0');
  if (req.query.direction === 'expense') where.push('amount_cents < 0');
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const countRows = await query(`SELECT COUNT(*) total FROM wallet_ledgers ${whereSql}`, params);
  const rows = await query(
    `SELECT * FROM wallet_ledgers ${whereSql}
     ORDER BY ${safeOrderBy(req, 'id DESC', {
       id: 'id',
       amount_cents: 'amount_cents',
       reason: 'reason',
       ref_type: 'ref_type',
       ref_id: 'ref_id',
       created_at: 'created_at'
     })} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  res.json(pagePayload({ rows, total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.get('/api/users/me/invite', auth, wrap(async (req, res) => {
  const code = await ensureInviteCode(req.user.id);
  const stats = await query(
    `SELECT
      COUNT(*) total,
      SUM(status='pending') pending,
      SUM(status='granted') granted,
      COALESCE(SUM(CASE WHEN status='granted' THEN reward_cents ELSE 0 END), 0) reward_cents
     FROM invite_rewards WHERE inviter_user_id=:userId`,
    { userId: req.user.id }
  );
  const recent = await query(
    `SELECT * FROM invite_rewards WHERE inviter_user_id=:userId ORDER BY id DESC LIMIT 20`,
    { userId: req.user.id }
  );
  res.json({ code: code.code, stats: stats[0], recent });
}));

app.post('/api/coupons/redeem', auth, wrap(async (req, res) => {
  const body = z.object({ code: z.string().min(1).max(80) }).parse(req.body || {});
  const result = await withTransaction(async (tx) => {
    const q = db(tx);
    const rows = await q('SELECT * FROM coupons WHERE code=:code FOR UPDATE', { code: body.code.trim() });
    if (!rows.length) {
      const error = new Error('优惠券不可用或已过期');
      error.status = 404;
      throw error;
    }
    const coupon = rows[0];
    const expired = coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now();
    if (coupon.status !== 'active' || expired || cents(coupon.redeemed_count) >= cents(coupon.max_redemptions)) {
      const error = new Error('优惠券不可用或已过期');
      error.status = 404;
      throw error;
    }
    const insert = await q(
      `INSERT IGNORE INTO coupon_redemptions (coupon_id, user_id, amount_cents)
       VALUES (:couponId, :userId, :amount)`,
      { couponId: coupon.id, userId: req.user.id, amount: coupon.amount_cents }
    );
    if (!insert.affectedRows) {
      const error = new Error('优惠券已兑换');
      error.status = 409;
      throw error;
    }
    await q('UPDATE coupons SET redeemed_count=redeemed_count+1 WHERE id=:id', { id: coupon.id });
    await q('UPDATE users SET balance_cents=balance_cents+:amount WHERE id=:userId', { userId: req.user.id, amount: coupon.amount_cents });
    await q(
      `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
       VALUES (:userId, :amount, 'coupon_credit', 'coupon', :couponId)`,
      { userId: req.user.id, amount: coupon.amount_cents, couponId: coupon.id }
    );
    return { ok: true, amountCents: coupon.amount_cents };
  });
  res.json(result);
}));

app.get('/api/withdraw-orders', auth, wrap(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req);
  const params = { userId: req.user.id };
  const where = ['user_id=:userId'];
  if (req.query.status && req.query.status !== 'all') {
    where.push('status=:status');
    params.status = req.query.status;
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const countRows = await query(`SELECT COUNT(*) total FROM withdraw_orders ${whereSql}`, params);
  const rows = await query(
    `SELECT * FROM withdraw_orders ${whereSql}
     ORDER BY ${safeOrderBy(req, 'id DESC', {
       id: 'id',
       amount_cents: 'amount_cents',
       fee_cents: 'fee_cents',
       arrival_cents: 'arrival_cents',
       channel: 'channel',
       status: 'status',
       created_at: 'created_at',
       updated_at: 'updated_at'
     })} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  res.json(pagePayload({ rows, total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.post('/api/withdraw-orders', auth, wrap(async (req, res) => {
  const body = z.object({
    amountCents: z.number().int().min(1),
    channel: z.enum(['wechat', 'alipay']),
    accountName: z.string().min(1).max(120),
    accountNo: z.string().min(1).max(160)
  }).parse(req.body || {});
  const feeCents = 0;
  const arrivalCents = body.amountCents - feeCents;
  const order = await withTransaction(async (tx) => {
    const q = db(tx);
    const result = await q(
      `INSERT INTO withdraw_orders
       (user_id, amount_cents, fee_cents, arrival_cents, channel, account_name, account_no_masked, payout_json)
       VALUES (:userId, :amount, :fee, :arrival, :channel, :accountName, :accountNoMasked, :payout)`,
      {
        userId: req.user.id,
        amount: body.amountCents,
        fee: feeCents,
        arrival: arrivalCents,
        channel: body.channel,
        accountName: body.accountName,
        accountNoMasked: maskAccount(body.accountNo),
        payout: toJson({ accountName: body.accountName, accountNo: body.accountNo })
      }
    );
    const holdId = await createWalletHold(req.user.id, body.amountCents, 'withdraw_requested', 'withdraw_order', result.insertId, tx);
    await q('UPDATE withdraw_orders SET wallet_hold_id=:holdId WHERE id=:id', { holdId, id: result.insertId });
    return { id: result.insertId, status: 'pending', amountCents: body.amountCents, arrivalCents };
  });
  res.status(201).json(order);
}));

app.get('/api/payments/recharge-orders', auth, wrap(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req);
  const params = { userId: req.user.id };
  const where = ['user_id = :userId'];
  const keyword = String(req.query.q || req.query.keyword || '').trim();
  pushSearchWhere(where, params, keyword, ['id', 'external_no', 'channel', 'status', 'purpose', 'ref_type', 'ref_id']);
  if (req.query.status && req.query.status !== 'all') {
    where.push('status = :status');
    params.status = req.query.status;
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  if (!wantsPage(req)) {
    return res.json(await query(`SELECT * FROM payment_orders ${whereSql} ORDER BY id DESC LIMIT 80`, params));
  }
  const countRows = await query(`SELECT COUNT(*) total FROM payment_orders ${whereSql}`, params);
  const rows = await query(
    `SELECT * FROM payment_orders ${whereSql}
     ORDER BY ${safeOrderBy(req, 'id DESC', {
       id: 'id',
       amount_cents: 'amount_cents',
       status: 'status',
       channel: 'channel',
       purpose: 'purpose',
       ref_type: 'ref_type',
       ref_id: 'ref_id',
       created_at: 'created_at',
       updated_at: 'updated_at'
     })} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  res.json(pagePayload({ rows, total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.post('/api/payments/recharge-orders', auth, wrap(async (req, res) => {
  const body = z.object({
    amountCents: z.number().int().min(1),
    channel: z.enum(['wechat', 'alipay', 'manual']).default('wechat'),
    purpose: z.enum(['balance_recharge', 'workflow_run', 'playground_run', 'model_test']).default('balance_recharge'),
    refType: z.string().max(80).optional(),
    refId: z.number().int().positive().optional()
  }).parse(req.body);
  const externalNo = `${body.channel}_${Date.now()}_${nanoid(8)}`;
  const result = await query(
    `INSERT INTO payment_orders (user_id, amount_cents, status, channel, external_no, purpose, ref_type, ref_id)
     VALUES (:userId, :amount, 'pending', :channel, :externalNo, :purpose, :refType, :refId)`,
    {
      userId: req.user.id,
      amount: body.amountCents,
      channel: body.channel,
      externalNo,
      purpose: body.purpose,
      refType: body.refType || null,
      refId: body.refId || null
    }
  );
  res.status(201).json({
    id: result.insertId,
    status: 'pending',
    channel: body.channel,
    purpose: body.purpose,
    refType: body.refType || null,
    refId: body.refId || null,
    amountCents: body.amountCents,
    externalNo,
    message: '已创建真实待支付订单；余额不会在未确认收款前增加。'
  });
}));

app.post('/api/admin/payments/:id/confirm', auth, adminOnly, wrap(async (req, res) => {
  const result = await withTransaction(async (tx) => {
    const q = db(tx);
    const orders = await q('SELECT * FROM payment_orders WHERE id = :id AND status = "pending" FOR UPDATE', { id: req.params.id });
    if (!orders.length) {
      const error = new Error('待支付订单不存在');
      error.status = 404;
      throw error;
    }
    const order = orders[0];
    await q('UPDATE payment_orders SET status="paid" WHERE id=:id', { id: order.id });
    await q('UPDATE users SET balance_cents = balance_cents + :amount WHERE id = :userId', { amount: order.amount_cents, userId: order.user_id });
    await q(
      `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
       VALUES (:userId, :amount, 'payment_confirmed', 'payment_order', :orderId)`,
      { userId: order.user_id, amount: order.amount_cents, orderId: order.id }
    );
    const inviteReward = order.purpose === 'balance_recharge'
      ? await grantInviteRewardIfNeeded(order.user_id, order.id, tx)
      : null;
    await q('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "payment_confirmed", :detail)', {
      actorId: req.user.id,
      detail: toJson({
        orderId: order.id,
        userId: order.user_id,
        amountCents: order.amount_cents,
        channel: order.channel,
        purpose: order.purpose,
        refType: order.ref_type,
        refId: order.ref_id,
        inviteReward
      })
    });
    return { ok: true, inviteReward };
  });
  res.json(result);
}));

app.post('/api/admin/payments/:id/refund', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    amountCents: z.number().int().min(1).optional(),
    adminNote: z.string().max(500).optional()
  }).parse(req.body || {});
  const result = await withTransaction(async (tx) => {
    const q = db(tx);
    const rows = await q('SELECT * FROM payment_orders WHERE id=:id AND status="paid" FOR UPDATE', { id: req.params.id });
    if (!rows.length) {
      const error = new Error('已支付订单不存在');
      error.status = 404;
      throw error;
    }
    const order = rows[0];
    if (!['wechat', 'alipay'].includes(order.channel)) {
      const error = new Error('仅微信和支付宝充值订单支持原路退款');
      error.status = 422;
      throw error;
    }
    const refundedRows = await q(
      `SELECT amount_cents
       FROM payment_refunds
       WHERE payment_order_id=:orderId AND status='succeeded'
       FOR UPDATE`,
      { orderId: order.id }
    );
    const refunded = refundedRows.reduce((sum, row) => sum + cents(row.amount_cents), 0);
    const amount = body.amountCents ?? (cents(order.amount_cents) - refunded);
    if (amount <= 0 || amount > cents(order.amount_cents) - refunded) {
      const error = new Error('退款金额超过剩余可退金额');
      error.status = 422;
      throw error;
    }
    const balanceResult = await q(
      `UPDATE users SET balance_cents = balance_cents - :amount
       WHERE id=:userId AND balance_cents >= :amount`,
      { userId: order.user_id, amount }
    );
    if (!balanceResult.affectedRows) {
      const error = new Error('用户余额不足，无法扣减退款金额');
      error.status = 409;
      throw error;
    }
    const refund = await q(
      `INSERT INTO payment_refunds (payment_order_id, user_id, amount_cents, channel, status, admin_note)
       VALUES (:orderId, :userId, :amount, :channel, 'succeeded', :adminNote)`,
      { orderId: order.id, userId: order.user_id, amount, channel: order.channel, adminNote: body.adminNote || null }
    );
    await q(
      `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
       VALUES (:userId, :amount, 'payment_refund', 'payment_refund', :refundId)`,
      { userId: order.user_id, amount: -amount, refundId: refund.insertId }
    );
    await q('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "payment_refunded", :detail)', {
      actorId: req.user.id,
      detail: toJson({ orderId: order.id, refundId: refund.insertId, userId: order.user_id, amountCents: amount, channel: order.channel })
    });
    return { ok: true, refundId: refund.insertId, amountCents: amount, channel: order.channel };
  });
  res.json(result);
}));

app.patch('/api/admin/withdraw-orders/:id', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    status: z.enum(['approved', 'paid', 'rejected', 'cancelled']),
    rejectReason: z.string().max(300).optional()
  }).parse(req.body || {});
  const result = await withTransaction(async (tx) => {
    const q = db(tx);
    const rows = await q('SELECT * FROM withdraw_orders WHERE id=:id FOR UPDATE', { id: req.params.id });
    if (!rows.length) {
      const error = new Error('提现申请不存在');
      error.status = 404;
      throw error;
    }
    const order = rows[0];
    if (['paid', 'rejected', 'cancelled'].includes(order.status)) {
      const error = new Error('提现申请已关闭');
      error.status = 409;
      throw error;
    }
    const allowed = {
      pending: ['approved', 'paid', 'rejected', 'cancelled'],
      approved: ['paid', 'rejected', 'cancelled']
    };
    if (!allowed[order.status]?.includes(body.status)) {
      const error = new Error(`提现状态流转不合法：${order.status} -> ${body.status}`);
      error.status = 409;
      throw error;
    }
    if ((body.status === 'paid' || body.status === 'rejected' || body.status === 'cancelled') && !order.wallet_hold_id) {
      const error = new Error('提现申请缺少冻结记录');
      error.status = 409;
      throw error;
    }
    if (body.status === 'paid') {
      await captureWalletHold(order.wallet_hold_id, order.amount_cents, 'withdraw_paid', 'withdraw_order', order.id, tx);
    } else if (body.status === 'rejected' || body.status === 'cancelled') {
      await releaseWalletHold(order.wallet_hold_id, body.status === 'rejected' ? 'withdraw_rejected' : 'withdraw_cancelled', 'withdraw_order', order.id, tx);
    }
    await q(
      `UPDATE withdraw_orders SET status=:status, reject_reason=:rejectReason WHERE id=:id`,
      { id: order.id, status: body.status, rejectReason: body.rejectReason || null }
    );
    await q('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_withdraw_update", :detail)', {
      actorId: req.user.id,
      detail: toJson({ withdrawOrderId: order.id, fromStatus: order.status, ...body })
    });
    return { ok: true };
  });
  res.json(result);
}));

app.post('/api/admin/coupons', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    code: z.string().min(2).max(80),
    title: z.string().min(1).max(160),
    amountCents: z.number().int().min(1),
    maxRedemptions: z.number().int().min(1).default(1),
    status: z.enum(['active', 'disabled', 'expired']).default('active'),
    expiresAt: z.string().optional()
  }).parse(req.body || {});
  const result = await query(
    `INSERT INTO coupons (code, title, amount_cents, max_redemptions, status, expires_at)
     VALUES (:code, :title, :amount, :maxRedemptions, :status, :expiresAt)`,
    {
      code: body.code,
      title: body.title,
      amount: body.amountCents,
      maxRedemptions: body.maxRedemptions,
      status: body.status,
      expiresAt: body.expiresAt || null
    }
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_coupon_create", :detail)', {
    actorId: req.user.id,
    detail: toJson({ couponId: result.insertId, code: body.code, amountCents: body.amountCents })
  });
  res.status(201).json({ id: result.insertId });
}));

app.patch('/api/admin/coupons/:id', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    title: z.string().min(1).max(160).optional(),
    amountCents: z.number().int().min(1).optional(),
    maxRedemptions: z.number().int().min(1).optional(),
    status: z.enum(['active', 'disabled', 'expired']).optional(),
    expiresAt: z.string().nullable().optional()
  }).parse(req.body || {});
  await query(
    `UPDATE coupons SET
      title=COALESCE(:title, title),
      amount_cents=COALESCE(:amount, amount_cents),
      max_redemptions=COALESCE(:maxRedemptions, max_redemptions),
      status=COALESCE(:status, status),
      expires_at=:expiresAt
     WHERE id=:id`,
    {
      id: req.params.id,
      title: body.title || null,
      amount: body.amountCents ?? null,
      maxRedemptions: body.maxRedemptions ?? null,
      status: body.status || null,
      expiresAt: body.expiresAt === undefined ? null : body.expiresAt
    }
  );
  res.json({ ok: true });
}));

app.get('/api/models/capabilities', auth, wrap(async (req, res) => {
  const rows = await query('SELECT * FROM model_capabilities WHERE status = "online" ORDER BY modality, price_cents');
  res.json(rows.map(modelDto));
}));

app.post('/api/models/test', auth, wrap(async (req, res, next) => {
  if (req.body?.__legacy) return next();
  const body = z.object({
    modelKey: z.string().min(1),
    prompt: z.string().min(1),
    title: z.string().optional(),
    palette: z.string().optional(),
    assetId: z.coerce.number().int().positive().optional(),
    params: z.record(z.any()).optional()
  }).passthrough().parse(req.body);
  const rows = await query('SELECT * FROM model_capabilities WHERE model_key = :modelKey AND status = "online"', { modelKey: body.modelKey });
  if (!rows.length) return res.status(404).json({ message: '模型不存在或已下线' });
  const model = rows[0];
  const schema = json(model.schema_json, {});
  const nodeType = schema.nodeType || (
    model.modality === 'image' ? 'text_to_image' :
      model.modality === 'video' ? 'text_to_video' :
        model.modality === 'text' ? 'text_to_text' :
          'text_to_text'
  );
  const params = {
    ...(body.params || {}),
    title: body.title || body.params?.title,
    palette: body.palette || body.params?.palette
  };
  const sourceAsset = body.assetId ? await getAssetForUser(req.user.id, Number(body.assetId)) : null;

  if (model.provider !== 'local-runtime') {
    const result = await executeProviderCapability({
      userId: req.user.id,
      model,
      schema,
      nodeType,
      input: { prompt: body.prompt, text: body.prompt, assetId: body.assetId },
      params,
      sourceAsset,
      nodeId: `model_${nanoid(6)}`
    });
    return res.json({ modelKey: body.modelKey, nodeType, status: 'succeeded', costCents: model.price_cents, ...result });
  }

  if (nodeType === 'text_to_text') {
    return res.json({
      modelKey: body.modelKey,
      nodeType,
      status: 'succeeded',
      costCents: model.price_cents,
      text: composeTextReply({ prompt: body.prompt, instruction: params.systemPrompt || params.instruction })
    });
  }
  if (nodeType === 'image_to_text') {
    if (!sourceAsset) return res.status(422).json({ message: '图生文测试需要先选择一张图片资产' });
    return res.json({
      modelKey: body.modelKey,
      nodeType,
      status: 'succeeded',
      costCents: model.price_cents,
      text: composeTextReply({ prompt: body.prompt, asset: sourceAsset, mode: 'vision' })
    });
  }
  if (nodeType === 'text_to_image' || body.modelKey === 'local-poster-renderer') {
    const asset = await renderPosterAsset(req.user.id, {
      title: body.title || '模型测试',
      body: body.prompt,
      paletteName: params.palette || 'sage',
      width: params.width,
      height: params.height,
      nodeId: `model_${nanoid(6)}`
    });
    return res.json({ modelKey: body.modelKey, nodeType, status: 'succeeded', costCents: model.price_cents, asset });
  }
  if (nodeType === 'text_to_video') {
    const asset = await saveVideoBriefAsset(req.user.id, {
      prompt: body.prompt,
      mode: 'text_to_video',
      params,
      nodeId: `model_${nanoid(6)}`
    });
    return res.json({ modelKey: body.modelKey, nodeType, status: 'succeeded', costCents: model.price_cents, asset });
  }
  if (nodeType === 'image_to_video') {
    if (!sourceAsset) return res.status(422).json({ message: '图生视频测试需要先选择一张图片资产' });
    const asset = await saveVideoBriefAsset(req.user.id, {
      prompt: body.prompt,
      mode: 'image_to_video',
      sourceAsset,
      params,
      nodeId: `model_${nanoid(6)}`
    });
    return res.json({ modelKey: body.modelKey, nodeType, status: 'succeeded', costCents: model.price_cents, asset });
  }
  res.status(422).json({ message: '该本地模型类型需要通过操练场或 workflow 输入运行' });
}));

app.get('/api/components', auth, wrap(async (req, res) => {
  const rows = await query('SELECT * FROM component_definitions ORDER BY category, id');
  res.json(rows.map(componentDto));
}));

app.get('/api/workflows', auth, wrap(async (req, res) => {
  if (!wantsPage(req)) {
    const rows = await query('SELECT * FROM workflows WHERE user_id = :userId ORDER BY updated_at DESC', { userId: req.user.id });
    return res.json(rows.map((row) => workflowDto(row)));
  }
  const { page, pageSize, offset } = pageParams(req);
  const params = { userId: req.user.id };
  const where = ['user_id = :userId'];
  pushSearchWhere(where, params, String(req.query.q || req.query.keyword || '').trim(), ['id', 'title', 'description', 'status', 'visibility']);
  if (req.query.status && req.query.status !== 'all') {
    where.push('status = :status');
    params.status = req.query.status;
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const countRows = await query(`SELECT COUNT(*) total FROM workflows ${whereSql}`, params);
  const rows = await query(
    `SELECT * FROM workflows ${whereSql}
     ORDER BY ${safeOrderBy(req, 'updated_at DESC', {
       id: 'id',
       title: 'title',
       visibility: 'visibility',
       latest_version: 'latest_version',
       status: 'status',
       created_at: 'created_at',
       updated_at: 'updated_at'
     })} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  res.json(pagePayload({ rows: rows.map((row) => workflowDto(row)), total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.post('/api/workflows', auth, wrap(async (req, res) => {
  const body = workflowSchema.parse(req.body);
  const validation = await validateGraph(body.graph);
  if (!validation.valid) return res.status(422).json(validation);
  const result = await query(
    `INSERT INTO workflows (user_id, title, description, graph_json)
     VALUES (:userId, :title, :description, :graph)`,
    { userId: req.user.id, title: body.title, description: body.description, graph: toJson(validation.graph) }
  );
  const workflow = (await query('SELECT * FROM workflows WHERE id = :id', { id: result.insertId }))[0];
  res.status(201).json(workflowDto(workflow));
}));

app.get('/api/workflows/:id', auth, wrap(async (req, res) => {
  const rows = await query('SELECT * FROM workflows WHERE id = :id AND user_id = :userId', { id: req.params.id, userId: req.user.id });
  if (!rows.length) return res.status(404).json({ message: '工作流不存在' });
  res.json(workflowDto(rows[0]));
}));

app.put('/api/workflows/:id/draft', auth, wrap(async (req, res) => {
  const rows = await query('SELECT * FROM workflows WHERE id = :id AND user_id = :userId', { id: req.params.id, userId: req.user.id });
  if (!rows.length) return res.status(404).json({ message: '工作流不存在' });
  const body = workflowSchema.partial().parse(req.body);
  const graph = body.graph ? normalizeGraph(body.graph) : null;
  if (graph) {
    const validation = await validateGraph(graph);
    if (!validation.valid) return res.status(422).json(validation);
  }
  await query(
    `UPDATE workflows SET
      title = COALESCE(:title, title),
      description = COALESCE(:description, description),
      graph_json = COALESCE(:graph, graph_json),
      status='draft'
     WHERE id = :id`,
    {
      id: req.params.id,
      title: body.title ?? null,
      description: body.description ?? null,
      graph: graph ? toJson(graph) : null
    }
  );
  res.json({ ok: true });
}));

app.post('/api/workflows/:id/validate', auth, wrap(async (req, res) => {
  const rows = await query('SELECT graph_json FROM workflows WHERE id = :id AND user_id = :userId', { id: req.params.id, userId: req.user.id });
  if (!rows.length) return res.status(404).json({ message: '工作流不存在' });
  res.json(await validateGraph(json(rows[0].graph_json, {})));
}));

async function runOwnedWorkflow(req, res) {
  const rows = await query('SELECT * FROM workflows WHERE id = :id AND user_id = :userId', { id: req.params.id, userId: req.user.id });
  if (!rows.length) return res.status(404).json({ message: '工作流不存在' });
  const taskId = await executeWorkflow({
    userId: req.user.id,
    workflowId: rows[0].id,
    input: req.body || {},
    graph: json(rows[0].graph_json, {})
  });
  res.status(201).json({ taskId });
}

app.post('/api/workflows/:id/run', auth, wrap(runOwnedWorkflow));
app.post('/api/workflows/:id/test-run', auth, wrap(runOwnedWorkflow));

app.post('/api/workflows/:id/publish', auth, wrap(async (req, res) => {
  const body = z.object({
    licenseMode: z.enum(['open', 'closed']).default('open'),
    tags: z.array(z.string()).default([]),
    summary: z.string().max(500).default(''),
    priceCents: z.number().int().min(0).default(0)
  }).parse(req.body || {});
  const rows = await query('SELECT * FROM workflows WHERE id = :id AND user_id = :userId', { id: req.params.id, userId: req.user.id });
  if (!rows.length) return res.status(404).json({ message: '工作流不存在' });
  const workflow = rows[0];
  const validation = await validateGraph(json(workflow.graph_json, {}));
  if (!validation.valid) return res.status(422).json(validation);
  const review = await reviewWorkflowForPublish({
    workflow,
    graph: validation.graph,
    summary: body.summary || workflow.description,
    tags: body.tags
  });
  if (!review.approved) {
    return res.status(422).json({ message: '工作流发布未通过内容安全审查', review });
  }
  const result = await withTransaction(async (tx) => {
    const q = db(tx);
    const version = await createWorkflowVersion(q, {
      workflow,
      graph: validation.graph,
      summary: body.summary || workflow.description,
      licenseMode: body.licenseMode,
      priceCents: body.priceCents
    });
    await q(
      `INSERT INTO workshop_items (workflow_id, workflow_version_id, user_id, title, summary, license_mode, tags_json, cover_url, price_cents, item_status)
       VALUES (:workflowId, :workflowVersionId, :userId, :title, :summary, :licenseMode, :tags, NULL, :priceCents, 'listed')
       ON DUPLICATE KEY UPDATE
         workflow_version_id=VALUES(workflow_version_id),
         title=VALUES(title),
         summary=VALUES(summary),
         license_mode=VALUES(license_mode),
         tags_json=VALUES(tags_json),
         price_cents=VALUES(price_cents),
         item_status='listed',
         updated_at=CURRENT_TIMESTAMP`,
      {
        workflowId: workflow.id,
        workflowVersionId: version.id,
        userId: req.user.id,
        title: workflow.title,
        summary: body.summary || workflow.description,
        licenseMode: body.licenseMode,
        tags: toJson(body.tags),
        priceCents: body.priceCents
      }
    );
    return version;
  });
  res.json({ ok: true, workflowVersionId: result.id, version: result.version });
}));

async function exportWorkflowManifest(req, res) {
  const rows = await query('SELECT * FROM workflows WHERE id = :id AND user_id = :userId', { id: req.params.id, userId: req.user.id });
  if (!rows.length) return res.status(404).json({ message: '工作流不存在' });
  const workflow = rows[0];
  const versions = await query(
    `SELECT * FROM workflow_versions WHERE workflow_id=:workflowId ORDER BY version DESC LIMIT 1`,
    { workflowId: workflow.id }
  );
  const version = versions[0] || null;
  const graph = version ? json(version.graph_json, {}) : json(workflow.graph_json, {});
  const manifest = workflowManifest({ workflow, version, graph });
  await query(
    `INSERT INTO workflow_manifests (workflow_id, workflow_version_id, user_id, direction, manifest_json)
     VALUES (:workflowId, :workflowVersionId, :userId, 'export', :manifest)`,
    { workflowId: workflow.id, workflowVersionId: version?.id || null, userId: req.user.id, manifest: toJson(manifest) }
  );
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="seefactory-workflow-${workflow.id}.json"`);
  res.send(JSON.stringify(manifest, null, 2));
}

app.get('/api/workflows/:id/export', auth, wrap(exportWorkflowManifest));
app.post('/api/workflows/:id/export', auth, wrap(exportWorkflowManifest));

app.post('/api/workflows/import', auth, wrap(async (req, res) => {
  const manifest = req.body || {};
  const sourceWorkflow = manifest.workflow || manifest;
  const graph = normalizeGraph(sourceWorkflow.graph || manifest.graph || {});
  const validation = await validateGraph(graph);
  if (!validation.valid) return res.status(422).json(validation);
  const title = String(sourceWorkflow.title || 'Imported workflow').slice(0, 160);
  const description = String(sourceWorkflow.description || '').slice(0, 500);
  const result = await query(
    `INSERT INTO workflows (user_id, title, description, graph_json)
     VALUES (:userId, :title, :description, :graph)`,
    { userId: req.user.id, title, description, graph: toJson(validation.graph) }
  );
  await query(
    `INSERT INTO workflow_manifests (workflow_id, user_id, direction, manifest_json)
     VALUES (:workflowId, :userId, 'import', :manifest)`,
    { workflowId: result.insertId, userId: req.user.id, manifest: toJson(manifest) }
  );
  const workflow = (await query('SELECT * FROM workflows WHERE id=:id', { id: result.insertId }))[0];
  res.status(201).json(workflowDto(workflow));
}));

app.post('/api/workflows/:id/estimate', auth, wrap(async (req, res) => {
  const rows = await query('SELECT * FROM workflows WHERE id = :id AND user_id = :userId', { id: req.params.id, userId: req.user.id });
  if (!rows.length) return res.status(404).json({ message: '工作流不存在' });
  const graph = req.body?.graph ? normalizeGraph(req.body.graph) : json(rows[0].graph_json, {});
  res.json(await estimateWorkflowBilling({ graph, userId: req.user.id }));
}));

app.post('/api/billing/estimate', auth, wrap(async (req, res) => {
  res.json(await estimateWorkflowBilling({ graph: req.body.graph || { nodes: [], edges: [] }, userId: req.user.id }));
}));

app.get('/api/workshop/items', optionalAuth, wrap(async (req, res) => {
  if (wantsPage(req)) {
    const { page, pageSize, offset } = pageParams(req);
    const params = {};
    const where = [`wi.item_status <> 'removed'`];
    pushSearchWhere(where, params, String(req.query.q || req.query.keyword || '').trim(), ['wi.id', 'wi.title', 'wi.summary', 'wi.license_mode', 'u.display_name']);
    if (req.query.licenseMode && req.query.licenseMode !== 'all') {
      where.push('wi.license_mode = :licenseMode');
      params.licenseMode = req.query.licenseMode;
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const sort = String(req.query.sort || 'latest');
    const orderBy = ({
      popular: 'wi.run_count DESC, wi.updated_at DESC',
      latest: 'wi.updated_at DESC',
      income: 'wi.gross_income_cents DESC, wi.updated_at DESC',
      rating: 'avg_rating DESC, wi.updated_at DESC'
    })[sort] || 'wi.updated_at DESC';
    const countRows = await query(`SELECT COUNT(*) total FROM workshop_items wi JOIN users u ON wi.user_id = u.id ${whereSql}`, params);
    const rows = await query(
      `SELECT wi.*, u.display_name author_name,
        COALESCE(AVG(wr.rating), 0) avg_rating,
        COUNT(DISTINCT wf.id) favorite_count,
        COUNT(DISTINCT wc.id) comment_count
       FROM workshop_items wi JOIN users u ON wi.user_id = u.id
       LEFT JOIN workshop_ratings wr ON wr.workshop_item_id = wi.id
       LEFT JOIN workshop_favorites wf ON wf.workshop_item_id = wi.id
       LEFT JOIN workshop_comments wc ON wc.workshop_item_id = wi.id AND wc.status='visible'
       ${whereSql}
       GROUP BY wi.id, u.display_name
       ORDER BY ${orderBy} LIMIT ${pageSize} OFFSET ${offset}`,
      params
    );
    return res.json(pagePayload({
      rows: rows.map((row) => ({ ...row, tags: json(row.tags_json, []) })),
      total: Number(countRows[0]?.total || 0),
      page,
      pageSize
    }));
  }
  const rows = await query(
    `SELECT wi.*, u.display_name author_name,
      COALESCE(AVG(wr.rating), 0) avg_rating,
      COUNT(DISTINCT wf.id) favorite_count,
      COUNT(DISTINCT wc.id) comment_count
     FROM workshop_items wi JOIN users u ON wi.user_id = u.id
     LEFT JOIN workshop_ratings wr ON wr.workshop_item_id = wi.id
     LEFT JOIN workshop_favorites wf ON wf.workshop_item_id = wi.id
     LEFT JOIN workshop_comments wc ON wc.workshop_item_id = wi.id AND wc.status='visible'
     WHERE wi.item_status <> 'removed'
     GROUP BY wi.id, u.display_name
     ORDER BY wi.updated_at DESC LIMIT 100`
  );
  res.json(rows.map((row) => ({ ...row, tags: json(row.tags_json, []) })));
}));

app.get('/api/workshop/items/:id', optionalAuth, wrap(async (req, res) => {
  const rows = await query(
    `SELECT wi.*, w.graph_json workflow_graph_json, w.description workflow_description,
            wv.id version_snapshot_id, wv.version published_version, wv.graph_json version_graph_json, wv.description version_description,
            u.display_name author_name,
            (SELECT COALESCE(AVG(rating), 0) FROM workshop_ratings WHERE workshop_item_id = wi.id) avg_rating,
            (SELECT COUNT(*) FROM workshop_favorites WHERE workshop_item_id = wi.id) favorite_count,
            (SELECT COUNT(*) FROM workshop_comments WHERE workshop_item_id = wi.id AND status='visible') comment_count
     FROM workshop_items wi
     JOIN workflows w ON wi.workflow_id = w.id
     LEFT JOIN workflow_versions wv ON wv.id = wi.workflow_version_id
     JOIN users u ON wi.user_id = u.id
     WHERE wi.id = :id AND wi.item_status <> 'removed'`,
    { id: req.params.id }
  );
  if (!rows.length) return res.status(404).json({ message: '作品不存在' });
  const row = rows[0];
  const includeGraph = row.license_mode === 'open' || (req.user && Number(row.user_id) === Number(req.user.id));
  const graph = json(row.version_graph_json || row.workflow_graph_json, {});
  res.json({
    ...row,
    workflow_version_id: row.version_snapshot_id || row.workflow_version_id || null,
    description: row.version_description || row.workflow_description,
    tags: json(row.tags_json, []),
    graph: includeGraph ? graph : null
  });
}));

async function ensureWorkshopItemActive(itemId) {
  const rows = await query(
    `SELECT id FROM workshop_items WHERE id=:id AND item_status <> 'removed'`,
    { id: itemId }
  );
  if (!rows.length) {
    const error = new Error('创意工坊作品不存在');
    error.status = 404;
    throw error;
  }
  return rows[0];
}

app.get('/api/workshop/items/:id/comments', optionalAuth, wrap(async (req, res) => {
  await ensureWorkshopItemActive(req.params.id);
  const { page, pageSize, offset } = pageParams(req);
  const countRows = await query(
    `SELECT COUNT(*) total
     FROM workshop_comments wc
     JOIN workshop_items wi ON wi.id = wc.workshop_item_id AND wi.item_status <> 'removed'
     WHERE wc.workshop_item_id=:itemId AND wc.status='visible'`,
    { itemId: req.params.id }
  );
  const rows = await query(
    `SELECT wc.*, u.display_name user_name
     FROM workshop_comments wc
     JOIN workshop_items wi ON wi.id = wc.workshop_item_id AND wi.item_status <> 'removed'
     JOIN users u ON wc.user_id = u.id
     WHERE wc.workshop_item_id=:itemId AND wc.status='visible'
     ORDER BY wc.id DESC LIMIT ${pageSize} OFFSET ${offset}`,
    { itemId: req.params.id }
  );
  res.json(pagePayload({ rows, total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.post('/api/workshop/items/:id/comments', auth, wrap(async (req, res) => {
  const body = z.object({ content: z.string().min(1).max(1000) }).parse(req.body || {});
  await ensureWorkshopItemActive(req.params.id);
  const result = await query(
    `INSERT INTO workshop_comments (workshop_item_id, user_id, content)
     VALUES (:itemId, :userId, :content)`,
    { itemId: req.params.id, userId: req.user.id, content: body.content }
  );
  res.status(201).json({ id: result.insertId });
}));

app.post('/api/workshop/items/:id/rating', auth, wrap(async (req, res) => {
  const body = z.object({ rating: z.number().int().min(1).max(5) }).parse(req.body || {});
  await ensureWorkshopItemActive(req.params.id);
  await query(
    `INSERT INTO workshop_ratings (workshop_item_id, user_id, rating)
     VALUES (:itemId, :userId, :rating)
     ON DUPLICATE KEY UPDATE rating=VALUES(rating), updated_at=CURRENT_TIMESTAMP`,
    { itemId: req.params.id, userId: req.user.id, rating: body.rating }
  );
  res.json({ ok: true });
}));

app.post('/api/workshop/items/:id/favorite', auth, wrap(async (req, res) => {
  await ensureWorkshopItemActive(req.params.id);
  await query(
    `INSERT IGNORE INTO workshop_favorites (workshop_item_id, user_id)
     VALUES (:itemId, :userId)`,
    { itemId: req.params.id, userId: req.user.id }
  );
  res.json({ ok: true, favorited: true });
}));

app.delete('/api/workshop/items/:id/favorite', auth, wrap(async (req, res) => {
  await query(
    `DELETE FROM workshop_favorites WHERE workshop_item_id=:itemId AND user_id=:userId`,
    { itemId: req.params.id, userId: req.user.id }
  );
  res.json({ ok: true, favorited: false });
}));

app.post('/api/workshop/items/:id/report', auth, wrap(async (req, res) => {
  const body = z.object({
    reason: z.string().min(1).max(120),
    detail: z.string().max(1000).optional()
  }).parse(req.body || {});
  await ensureWorkshopItemActive(req.params.id);
  const result = await query(
    `INSERT INTO workshop_reports (workshop_item_id, reporter_user_id, reason, detail)
     VALUES (:itemId, :userId, :reason, :detail)`,
    { itemId: req.params.id, userId: req.user.id, reason: body.reason, detail: body.detail || null }
  );
  res.status(201).json({ id: result.insertId, status: 'pending' });
}));

app.get('/api/workshop/items/:id/estimate', auth, wrap(async (req, res) => {
  const rows = await query(
    `SELECT wi.*, w.graph_json workflow_graph_json, wv.graph_json version_graph_json
     FROM workshop_items wi
     JOIN workflows w ON wi.workflow_id = w.id
     LEFT JOIN workflow_versions wv ON wv.id = wi.workflow_version_id
     WHERE wi.id = :id AND wi.item_status <> 'removed'`,
    { id: req.params.id }
  );
  if (!rows.length) return res.status(404).json({ message: '作品不存在' });
  const graph = json(rows[0].version_graph_json || rows[0].workflow_graph_json, {});
  res.json(await estimateWorkflowBilling({ graph, workshopItem: rows[0], userId: req.user.id }));
}));

app.post('/api/workshop/items/:id/run', auth, wrap(async (req, res) => {
  const rows = await query(
    `SELECT wi.*, w.graph_json workflow_graph_json, wv.graph_json version_graph_json, wv.id version_snapshot_id
     FROM workshop_items wi
     JOIN workflows w ON wi.workflow_id = w.id
     LEFT JOIN workflow_versions wv ON wv.id = wi.workflow_version_id
     WHERE wi.id = :id AND wi.item_status <> 'removed'`,
    { id: req.params.id }
  );
  if (!rows.length) return res.status(404).json({ message: '作品不存在' });
  const purchase = await ensureWorkshopPurchaseIfNeeded(req.user.id, rows[0]);
  const taskId = await executeWorkflow({
    userId: req.user.id,
    workflowId: rows[0].workflow_id,
    workflowVersionId: rows[0].version_snapshot_id || rows[0].workflow_version_id || null,
    workshopItemId: rows[0].id,
    input: req.body || {},
    graph: json(rows[0].version_graph_json || rows[0].workflow_graph_json, {})
  });
  await query('UPDATE workshop_items SET run_count = run_count + 1 WHERE id = :id', { id: req.params.id });
  res.status(201).json({ taskId, purchase });
}));

app.post('/api/workshop/items/:id/clone', auth, wrap(async (req, res) => {
  const rows = await query(
    `SELECT wi.*, w.graph_json workflow_graph_json, w.description workflow_description,
            wv.graph_json version_graph_json, wv.description version_description
     FROM workshop_items wi
     JOIN workflows w ON wi.workflow_id = w.id
     LEFT JOIN workflow_versions wv ON wv.id = wi.workflow_version_id
     WHERE wi.id = :id AND wi.license_mode='open' AND wi.item_status <> 'removed'`,
    { id: req.params.id }
  );
  if (!rows.length) return res.status(404).json({ message: '可克隆的开源作品不存在' });
  const item = rows[0];
  const result = await query(
    `INSERT INTO workflows (user_id, title, description, graph_json)
     VALUES (:userId, :title, :description, :graph)`,
    {
      userId: req.user.id,
      title: `${item.title} 副本`,
      description: item.version_description || item.workflow_description || item.summary,
      graph: toJson(json(item.version_graph_json || item.workflow_graph_json, {}))
    }
  );
  res.status(201).json({ workflowId: result.insertId });
}));

app.get('/api/tasks', auth, wrap(async (req, res) => {
  const taskDto = (row) => ({ ...row, input: json(row.input_json, {}), output: json(row.output_json, null) });
  if (!wantsPage(req)) {
    const rows = await query('SELECT * FROM tasks WHERE user_id = :userId ORDER BY id DESC LIMIT 100', { userId: req.user.id });
    return res.json(rows.map(taskDto));
  }
  const { page, pageSize, offset } = pageParams(req);
  const params = { userId: req.user.id };
  const where = ['t.user_id = :userId'];
  const keyword = String(req.query.q || req.query.keyword || '').trim();
  if (keyword) {
    params.taskSearch = `%${keyword}%`;
    where.push(`(CAST(t.id AS CHAR) LIKE :taskSearch OR t.status LIKE :taskSearch OR t.error_message LIKE :taskSearch OR w.title LIKE :taskSearch OR wi.title LIKE :taskSearch)`);
  }
  if (req.query.status && req.query.status !== 'all') {
    where.push('t.status = :status');
    params.status = req.query.status;
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const joinSql = 'FROM tasks t LEFT JOIN workflows w ON t.workflow_id = w.id LEFT JOIN workshop_items wi ON t.workshop_item_id = wi.id';
  const countRows = await query(`SELECT COUNT(*) total ${joinSql} ${whereSql}`, params);
  const rows = await query(
    `SELECT t.*, w.title workflow_title, wi.title workshop_title
     ${joinSql} ${whereSql}
     ORDER BY ${safeOrderBy(req, 't.id DESC', {
       id: 't.id',
       status: 't.status',
       cost_cents: 't.cost_cents',
       workflow_id: 't.workflow_id',
       workshop_item_id: 't.workshop_item_id',
       workflow_title: 'w.title',
       workshop_title: 'wi.title',
       created_at: 't.created_at',
       updated_at: 't.updated_at'
     })} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  res.json(pagePayload({ rows: rows.map(taskDto), total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.post('/api/tasks/batch-cancel', auth, wrap(async (req, res) => {
  const body = z.object({
    ids: z.array(z.coerce.number().int().positive()).min(1).max(100)
  }).parse(req.body || {});
  const ids = [...new Set(body.ids.map(Number))];
  const idWhere = idListWhere(ids);
  const result = await query(
    `UPDATE tasks
     SET status='cancelled'
     WHERE user_id=:userId AND status IN ('queued','running') AND id IN (${idWhere.sql})`,
    { userId: req.user.id, ...idWhere.params }
  );
  res.json({ ok: true, requested: ids.length, updated: result.affectedRows || 0 });
}));

app.get('/api/tasks/:id', auth, wrap(async (req, res) => {
  const rows = await query('SELECT * FROM tasks WHERE id = :id AND user_id = :userId', { id: req.params.id, userId: req.user.id });
  if (!rows.length) return res.status(404).json({ message: '任务不存在' });
  const row = rows[0];
  res.json({ ...row, input: json(row.input_json, {}), output: json(row.output_json, null) });
}));

app.get('/api/tasks/:id/events', auth, wrap(async (req, res) => {
  const task = await query('SELECT id FROM tasks WHERE id = :id AND user_id = :userId', { id: req.params.id, userId: req.user.id });
  if (!task.length) return res.status(404).json({ message: '任务不存在' });
  const rows = await query('SELECT * FROM task_events WHERE task_id = :taskId ORDER BY id ASC', { taskId: req.params.id });
  res.json(rows.map((row) => ({ ...row, payload: json(row.payload_json, null) })));
}));

app.get('/api/tasks/:id/nodes', auth, wrap(async (req, res) => {
  const task = await query('SELECT id FROM tasks WHERE id = :id AND user_id = :userId', { id: req.params.id, userId: req.user.id });
  if (!task.length) return res.status(404).json({ message: '任务不存在' });
  const rows = await query(
    `SELECT * FROM workflow_run_nodes WHERE task_id=:taskId ORDER BY id ASC`,
    { taskId: req.params.id }
  );
  res.json(rows.map((row) => ({
    ...row,
    node_label: row.label,
    input: json(row.input_json, null),
    output: json(row.output_json, null)
  })));
}));

app.post('/api/tasks/:id/cancel', auth, wrap(async (req, res) => {
  await query(`UPDATE tasks SET status='cancelled' WHERE id=:id AND user_id=:userId AND status IN ('queued','running')`, { id: req.params.id, userId: req.user.id });
  res.json({ ok: true });
}));

app.get('/api/assets', auth, wrap(async (req, res) => {
  const assetDto = (row) => ({ ...row, metadata: json(row.metadata_json, {}) });
  if (!wantsPage(req)) {
    const rows = await query('SELECT * FROM assets WHERE user_id = :userId ORDER BY id DESC LIMIT 100', { userId: req.user.id });
    return res.json(rows.map(assetDto));
  }
  const { page, pageSize, offset } = pageParams(req);
  const params = { userId: req.user.id };
  const where = ['user_id = :userId'];
  pushSearchWhere(where, params, String(req.query.q || req.query.keyword || '').trim(), ['id', 'title', 'asset_type', 'url']);
  if (req.query.assetType && req.query.assetType !== 'all') {
    where.push('asset_type = :assetType');
    params.assetType = req.query.assetType;
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const countRows = await query(`SELECT COUNT(*) total FROM assets ${whereSql}`, params);
  const rows = await query(
    `SELECT * FROM assets ${whereSql}
     ORDER BY ${safeOrderBy(req, 'id DESC', {
       id: 'id',
       title: 'title',
       asset_type: 'asset_type',
       created_at: 'created_at'
     })} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  res.json(pagePayload({ rows: rows.map(assetDto), total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.post('/api/assets/upload', auth, wrap(async (req, res) => {
  const body = z.object({
    assetType: z.enum(['image', 'video', 'file', 'poster', 'banner']).default('image'),
    title: z.string().min(1),
    dataUrl: z.string().optional(),
    url: z.string().optional(),
    metadata: z.record(z.any()).default({})
  }).parse(req.body);
  if (body.dataUrl) {
    const match = body.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return res.status(400).json({ message: 'dataUrl 格式不正确' });
    const mimeType = match[1];
    const raw = Buffer.from(match[2], 'base64');
    const shouldNormalizeImage = ['image', 'poster', 'banner'].includes(body.assetType);
    const normalized = shouldNormalizeImage ? await sharp(raw).png().toBuffer() : raw;
    const asset = await saveAssetFile(req.user.id, {
      assetType: body.assetType,
      title: body.title,
      buffer: normalized,
      extension: shouldNormalizeImage ? 'png' : 'bin',
      mimeType: shouldNormalizeImage ? 'image/png' : mimeType,
      metadata: { ...body.metadata, uploaded: true }
    });
    return res.status(201).json(asset);
  }
  if (!body.url) return res.status(400).json({ message: '必须提供 dataUrl 或 url' });
  const result = await query(
    `INSERT INTO assets (user_id, asset_type, title, url, metadata_json)
     VALUES (:userId, :assetType, :title, :url, :metadata)`,
    { userId: req.user.id, assetType: body.assetType, title: body.title, url: body.url, metadata: toJson({ ...body.metadata, external: true }) }
  );
  res.status(201).json({ id: result.insertId, assetType: body.assetType, title: body.title, url: body.url });
}));

app.get('/api/playground/sessions', auth, wrap(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req);
  const params = { userId: req.user.id };
  const where = ['user_id = :userId', `status <> 'deleted'`];
  pushSearchWhere(where, params, String(req.query.q || req.query.keyword || '').trim(), ['id', 'title', 'session_type', 'last_mode']);
  if (req.query.type && req.query.type !== 'all') {
    where.push('session_type = :sessionType');
    params.sessionType = req.query.type;
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const countRows = await query(`SELECT COUNT(*) total FROM playground_sessions ${whereSql}`, params);
  const rows = await query(
    `SELECT * FROM playground_sessions ${whereSql}
     ORDER BY ${safeOrderBy(req, 'updated_at DESC, id DESC', {
       id: 'id',
       title: 'title',
       session_type: 'session_type',
       last_mode: 'last_mode',
       total_cost_cents: 'total_cost_cents',
       status: 'status',
       created_at: 'created_at',
       updated_at: 'updated_at'
     })} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  res.json(pagePayload({ rows: rows.map(playgroundSessionDto), total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.post('/api/playground/sessions', auth, wrap(async (req, res) => {
  const body = z.object({
    title: z.string().min(1).max(160).default('新的操练场会话'),
    type: z.enum(['chat', 'image', 'video', 'multimodal', 'mixed']).default('mixed')
  }).parse(req.body || {});
  const result = await query(
    `INSERT INTO playground_sessions (user_id, title, session_type)
     VALUES (:userId, :title, :sessionType)`,
    { userId: req.user.id, title: body.title, sessionType: body.type }
  );
  const session = (await query('SELECT * FROM playground_sessions WHERE id=:id', { id: result.insertId }))[0];
  res.status(201).json(playgroundSessionDto(session));
}));

app.patch('/api/playground/sessions/:id', auth, wrap(async (req, res) => {
  await ensurePlaygroundSession(req.user.id, req.params.id);
  const body = z.object({
    title: z.string().min(1).max(160).optional(),
    type: z.enum(['chat', 'image', 'video', 'multimodal', 'mixed']).optional(),
    status: z.enum(['active', 'archived']).optional()
  }).parse(req.body || {});
  await query(
    `UPDATE playground_sessions SET
      title = COALESCE(:title, title),
      session_type = COALESCE(:sessionType, session_type),
      status = COALESCE(:status, status)
     WHERE id=:id AND user_id=:userId`,
    {
      id: req.params.id,
      userId: req.user.id,
      title: body.title || null,
      sessionType: body.type || null,
      status: body.status || null
    }
  );
  const session = (await query('SELECT * FROM playground_sessions WHERE id=:id', { id: req.params.id }))[0];
  res.json(playgroundSessionDto(session));
}));

app.delete('/api/playground/sessions/:id', auth, wrap(async (req, res) => {
  await ensurePlaygroundSession(req.user.id, req.params.id);
  await query(`UPDATE playground_sessions SET status='deleted' WHERE id=:id AND user_id=:userId`, {
    id: req.params.id,
    userId: req.user.id
  });
  res.json({ ok: true });
}));

app.get('/api/playground/sessions/:id/messages', auth, wrap(async (req, res) => {
  await ensurePlaygroundSession(req.user.id, req.params.id);
  const { page, pageSize, offset } = pageParams(req);
  const countRows = await query(
    `SELECT COUNT(*) total FROM playground_messages WHERE session_id=:sessionId AND user_id=:userId`,
    { sessionId: req.params.id, userId: req.user.id }
  );
  const rows = await query(
    `SELECT * FROM playground_messages WHERE session_id=:sessionId AND user_id=:userId ORDER BY id ASC LIMIT ${pageSize} OFFSET ${offset}`,
    { sessionId: req.params.id, userId: req.user.id }
  );
  res.json(pagePayload({ rows: rows.map(playgroundMessageDto), total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.post('/api/playground/sessions/:id/messages', auth, wrap(async (req, res) => {
  await ensurePlaygroundSession(req.user.id, req.params.id);
  const body = z.object({
    role: z.enum(['user', 'assistant', 'system']).default('user'),
    mode: z.string().max(80).optional(),
    content: z.string().max(20000).default(''),
    input: z.any().optional(),
    assetRefs: z.array(z.union([z.number(), z.string()])).optional()
  }).parse(req.body || {});
  const result = await query(
    `INSERT INTO playground_messages (session_id, user_id, role, mode, content, input_json, asset_refs_json, status)
     VALUES (:sessionId, :userId, :role, :mode, :content, :input, :assetRefs, 'created')`,
    {
      sessionId: req.params.id,
      userId: req.user.id,
      role: body.role,
      mode: body.mode || null,
      content: body.content,
      input: toJson(body.input || null),
      assetRefs: toJson(body.assetRefs || [])
    }
  );
  const message = (await query('SELECT * FROM playground_messages WHERE id=:id', { id: result.insertId }))[0];
  res.status(201).json(playgroundMessageDto(message));
}));

app.post('/api/playground/sessions/:id/run', auth, wrap(async (req, res) => {
  const body = z.object({
    mode: z.enum(['chat', 'multimodal_chat', 'text_to_image', 'text_to_video', 'image_to_video']),
    capabilityKey: z.string().max(120).optional(),
    input: z.any().default({}),
    params: z.any().default({})
  }).parse(req.body || {});
  const result = await executePlaygroundRun({
    userId: req.user.id,
    sessionId: req.params.id,
    mode: body.mode,
    capabilityKey: body.capabilityKey || '',
    input: body.input || {},
    params: body.params || {}
  });
  res.status(201).json(result);
}));

app.post('/api/playground/sessions/:id/stop', auth, wrap(async (req, res) => {
  await ensurePlaygroundSession(req.user.id, req.params.id);
  await query(
    `UPDATE playground_runs SET status='cancelled'
     WHERE session_id=:sessionId AND user_id=:userId AND status IN ('queued','running','waiting_callback')`,
    { sessionId: req.params.id, userId: req.user.id }
  );
  res.json({ ok: true });
}));

app.post('/api/playground/sessions/:id/rerun-message', auth, wrap(async (req, res) => {
  await ensurePlaygroundSession(req.user.id, req.params.id);
  const body = z.object({ messageId: z.number().int().positive() }).parse(req.body || {});
  const rows = await query(
    `SELECT * FROM playground_messages WHERE id=:messageId AND session_id=:sessionId AND user_id=:userId`,
    { messageId: body.messageId, sessionId: req.params.id, userId: req.user.id }
  );
  if (!rows.length) return res.status(404).json({ message: '历史消息不存在' });
  const message = rows[0];
  const input = json(message.input_json, {}) || {};
  const result = await executePlaygroundRun({
    userId: req.user.id,
    sessionId: req.params.id,
    mode: message.mode || input.mode || 'chat',
    capabilityKey: input.capabilityKey || '',
    input: input.input || { text: message.content },
    params: input.params || {}
  });
  res.status(201).json(result);
}));

app.get('/api/playground/runs/:id', auth, wrap(async (req, res) => {
  const rows = await query(
    `SELECT * FROM playground_runs WHERE id=:id AND user_id=:userId`,
    { id: req.params.id, userId: req.user.id }
  );
  if (!rows.length) return res.status(404).json({ message: '操练场运行记录不存在' });
  res.json(playgroundRunDto(rows[0]));
}));

app.get('/api/provider-jobs', auth, wrap(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req);
  const params = { userId: req.user.id };
  const where = ['user_id=:userId'];
  pushSearchWhere(where, params, String(req.query.q || req.query.keyword || '').trim(), ['id', 'provider_key', 'model_key', 'upstream_job_id', 'status', 'mode']);
  if (req.query.status && req.query.status !== 'all') {
    where.push('status=:status');
    params.status = req.query.status;
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const countRows = await query(`SELECT COUNT(*) total FROM provider_jobs ${whereSql}`, params);
  const rows = await query(
    `SELECT * FROM provider_jobs ${whereSql}
     ORDER BY ${safeOrderBy(req, 'id DESC', {
       id: 'id',
       provider_key: 'provider_key',
       model_key: 'model_key',
       upstream_job_id: 'upstream_job_id',
       mode: 'mode',
       status: 'status',
       asset_id: 'asset_id',
       created_at: 'created_at',
       updated_at: 'updated_at'
     })} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  res.json(pagePayload({ rows, total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.post('/api/provider-jobs/batch-refresh', auth, wrap(async (req, res) => {
  const body = z.object({
    ids: z.array(z.coerce.number().int().positive()).min(1).max(50)
  }).parse(req.body || {});
  const ids = [...new Set(body.ids.map(Number))];
  const idWhere = idListWhere(ids);
  const rows = await query(
    `SELECT * FROM provider_jobs
     WHERE user_id=:userId AND id IN (${idWhere.sql})
     ORDER BY id DESC`,
    { userId: req.user.id, ...idWhere.params }
  );
  const results = [];
  for (const row of rows) {
    try {
      results.push(await refreshProviderJob(row));
    } catch (error) {
      results.push({ id: row.id, status: row.status, error: error.message });
    }
  }
  res.json({ ok: true, requested: ids.length, refreshed: results.length, results });
}));

app.post('/api/provider-jobs/:id/refresh', auth, wrap(async (req, res) => {
  const rows = await query('SELECT * FROM provider_jobs WHERE id=:id AND user_id=:userId', { id: req.params.id, userId: req.user.id });
  if (!rows.length) return res.status(404).json({ message: '上游任务不存在' });
  res.json(await refreshProviderJob(rows[0]));
}));

app.post('/api/provider-jobs/callback', wrap(async (req, res) => {
  const job = await receiveProviderJobCallback({
    queryParams: req.query || {},
    headers: req.headers || {},
    payload: req.body || {}
  });
  res.json({ ok: true, jobId: job.id, status: job.status });
}));

app.post('/api/admin/provider-jobs/:id/refresh', auth, adminOnly, wrap(async (req, res) => {
  const rows = await query('SELECT * FROM provider_jobs WHERE id=:id', { id: req.params.id });
  if (!rows.length) return res.status(404).json({ message: '上游任务不存在' });
  res.json(await refreshProviderJob(rows[0]));
}));

app.post('/api/admin/provider-jobs/poll', auth, adminOnly, wrap(async (req, res) => {
  res.json(await pollProviderJobsOnce());
}));

app.get('/api/admin/overview', auth, adminOnly, wrap(async (req, res) => {
  const [[users], [workflows], [tasks], [orders], [assets], recentTasks, recentOrders] = await Promise.all([
    query('SELECT COUNT(*) count, SUM(balance_cents) balance FROM users'),
    query('SELECT COUNT(*) count FROM workflows'),
    query('SELECT COUNT(*) count, SUM(cost_cents) cost FROM tasks'),
    query('SELECT COUNT(*) count, SUM(amount_cents) amount FROM payment_orders WHERE status = "paid"'),
    query('SELECT COUNT(*) count FROM assets'),
    query('SELECT id, user_id, status, cost_cents, created_at FROM tasks ORDER BY id DESC LIMIT 8'),
    query('SELECT id, user_id, amount_cents, status, channel, created_at FROM payment_orders ORDER BY id DESC LIMIT 8')
  ]);
  res.json({ users, workflows, tasks, orders, assets, recentTasks, recentOrders });
}));

function adminPageParams(req) {
  const page = Math.max(1, Number(req.query.page || req.query.p || 1) || 1);
  const pageSize = Math.max(5, Math.min(Number(req.query.pageSize || req.query.page_size || 20) || 20, 100));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function adminPageResult({ rows, total, page, pageSize }) {
  return {
    items: rows,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize))
  };
}

function adminJsonDto(row) {
  const copy = { ...row };
  for (const key of Object.keys(copy)) {
    if (key.endsWith('_json')) {
      copy[key.replace('_json', '')] = json(copy[key], null);
    }
  }
  return copy;
}

function pushSearchWhere(where, params, keyword, fields) {
  if (!keyword) return;
  const parts = [];
  for (const field of fields) {
    if (field.endsWith('_id') || field === 'id' || field === 'user_id' || field === 'workflow_id' || field === 'task_id') {
      parts.push(`CAST(${field} AS CHAR) LIKE :keyword`);
    } else {
      parts.push(`${field} LIKE :keyword`);
    }
  }
  params.keyword = `%${keyword}%`;
  where.push(`(${parts.join(' OR ')})`);
}

function sortDirection(value, fallback = 'DESC') {
  const normalized = String(value || '').toLowerCase();
  return normalized === 'asc' ? 'ASC' : normalized === 'desc' ? 'DESC' : fallback;
}

function safeOrderBy(req, fallback = 'id DESC', allowed = {}) {
  const rawSort = String(req.query.sortBy || req.query.orderBy || '').trim();
  const legacySort = String(req.query.sort || '').trim();
  const requested = rawSort || (/^-?[a-zA-Z0-9_]+$/.test(legacySort) ? legacySort : '');
  if (!requested) return fallback;
  const descByPrefix = requested.startsWith('-');
  const key = requested.replace(/^-/, '');
  const direction = descByPrefix ? 'DESC' : sortDirection(req.query.sortDir || req.query.order || req.query.direction, 'DESC');
  if (allowed[key]) return `${allowed[key]} ${direction}`;
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)) return `\`${key}\` ${direction}`;
  return fallback;
}

function idListWhere(ids, prefix = 'id') {
  const params = {};
  const placeholders = ids.map((id, index) => {
    const key = `${prefix}${index}`;
    params[key] = id;
    return `:${key}`;
  });
  return { sql: placeholders.join(','), params };
}

async function adminPaginatedSelect({ req, table, select = '*', searchFields = [], statusField = null, orderBy = 'id DESC', sortFields = null, extraWhere = [] }) {
  const { page, pageSize, offset } = adminPageParams(req);
  const params = {};
  const where = [...extraWhere];
  pushSearchWhere(where, params, String(req.query.q || req.query.keyword || '').trim(), searchFields);
  if (statusField && req.query.status && req.query.status !== 'all') {
    where.push(`${statusField} = :status`);
    params.status = req.query.status;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const countRows = await query(`SELECT COUNT(*) total FROM ${table} ${whereSql}`, params);
  const allowedSorts = sortFields || Object.fromEntries(
    [...new Set([...searchFields, statusField, 'id', 'created_at', 'updated_at'].filter(Boolean))]
      .filter((field) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field))
      .map((field) => [field, `\`${field}\``])
  );
  const rows = await query(
    `SELECT ${select} FROM ${table} ${whereSql} ORDER BY ${safeOrderBy(req, orderBy, allowedSorts)} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  return adminPageResult({
    rows: rows.map(adminJsonDto),
    total: Number(countRows[0]?.total || 0),
    page,
    pageSize
  });
}

app.get('/api/admin/users', auth, adminOnly, wrap(async (req, res) => {
  const { page, pageSize, offset } = adminPageParams(req);
  const params = {};
  const where = [];
  pushSearchWhere(where, params, String(req.query.q || req.query.keyword || '').trim(), ['id', 'email', 'display_name', 'role', 'status']);
  if (req.query.role && req.query.role !== 'all') {
    where.push('role = :role');
    params.role = req.query.role;
  }
  if (req.query.status && req.query.status !== 'all') {
    where.push('status = :status');
    params.status = req.query.status;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const countRows = await query(`SELECT COUNT(*) total FROM users ${whereSql}`, params);
  const rows = await query(
    `SELECT id, email, display_name, role, status, balance_cents, created_at, updated_at
     FROM users ${whereSql}
     ORDER BY ${safeOrderBy(req, 'id DESC', {
       id: 'id',
       email: 'email',
       display_name: 'display_name',
       role: 'role',
       status: 'status',
       balance_cents: 'balance_cents',
       created_at: 'created_at',
       updated_at: 'updated_at'
     })} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  res.json(adminPageResult({ rows, total: Number(countRows[0]?.total || 0), page, pageSize }));
}));

app.post('/api/admin/users', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    email: z.string().email(),
    password: z.string().min(8),
    displayName: z.string().min(1).max(80),
    role: z.enum(['creator', 'admin']).default('creator'),
    status: z.enum(['active', 'disabled']).default('active'),
    balanceCents: z.number().int().min(0).default(0)
  }).parse(req.body);
  const passwordHash = await bcrypt.hash(body.password, 10);
  const result = await query(
    `INSERT INTO users (email, password_hash, display_name, role, status, balance_cents, preferences_json)
     VALUES (:email, :passwordHash, :displayName, :role, :status, :balanceCents, :preferences)`,
    {
      email: body.email,
      passwordHash,
      displayName: body.displayName,
      role: body.role,
      status: body.status,
      balanceCents: body.balanceCents,
      preferences: toJson({ theme: 'light' })
    }
  );
  if (body.balanceCents > 0) {
    await query(
      `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
       VALUES (:userId, :amount, 'admin_initial_balance', 'user', :userId)`,
      { userId: result.insertId, amount: body.balanceCents }
    );
  }
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_user_create", :detail)', {
    actorId: req.user.id,
    detail: toJson({ targetUserId: result.insertId, email: body.email, role: body.role, balanceCents: body.balanceCents })
  });
  res.status(201).json({ id: result.insertId });
}));

app.patch('/api/admin/users/:id', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    status: z.enum(['active', 'disabled']).optional(),
    role: z.enum(['creator', 'admin']).optional(),
    displayName: z.string().min(1).max(80).optional(),
    password: z.string().min(8).optional()
  }).parse(req.body);
  const passwordHash = body.password ? await bcrypt.hash(body.password, 10) : null;
  await query(
    `UPDATE users SET
      status = COALESCE(:status, status),
      role = COALESCE(:role, role),
      display_name = COALESCE(:displayName, display_name),
      password_hash = COALESCE(:passwordHash, password_hash)
     WHERE id = :id`,
    {
      id: req.params.id,
      status: body.status || null,
      role: body.role || null,
      displayName: body.displayName || null,
      passwordHash
    }
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_user_update", :detail)', {
    actorId: req.user.id,
    detail: toJson({ targetUserId: req.params.id, ...body })
  });
  res.json({ ok: true });
}));

app.post('/api/admin/users/:id/balance', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    mode: z.enum(['add', 'subtract', 'override']),
    amountCents: z.number().int().min(0),
    reason: z.string().min(1).max(120).default('admin_balance_adjust')
  }).parse(req.body);
  const users = await query('SELECT id, balance_cents FROM users WHERE id = :id', { id: req.params.id });
  if (!users.length) return res.status(404).json({ message: '用户不存在' });
  let delta = body.amountCents;
  if (body.mode === 'subtract') delta = -body.amountCents;
  if (body.mode === 'override') delta = body.amountCents - Number(users[0].balance_cents || 0);
  await query('UPDATE users SET balance_cents = balance_cents + :delta WHERE id = :id', { id: req.params.id, delta });
  await query(
    `INSERT INTO wallet_ledgers (user_id, amount_cents, reason, ref_type, ref_id)
     VALUES (:userId, :amount, :reason, 'admin_user_balance', :actorId)`,
    { userId: req.params.id, amount: delta, reason: body.reason, actorId: req.user.id }
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_user_balance", :detail)', {
    actorId: req.user.id,
    detail: toJson({ targetUserId: req.params.id, mode: body.mode, amountCents: body.amountCents, delta, reason: body.reason })
  });
  res.json({ ok: true, delta });
}));

app.get('/api/admin/provider-models', auth, adminOnly, wrap(async (req, res) => {
  const { page, pageSize, offset } = adminPageParams(req);
  const params = {};
  const where = [];
  const keyword = String(req.query.q || req.query.keyword || '').trim();
  if (keyword) {
    params.keyword = `%${keyword}%`;
    where.push(`(
      CAST(pmr.id AS CHAR) LIKE :keyword OR
      pmr.provider_key LIKE :keyword OR
      pmr.upstream_model_name LIKE :keyword OR
      pmr.status LIKE :keyword OR
      mc.model_key LIKE :keyword OR
      mc.name LIKE :keyword
    )`);
  }
  if (req.query.status && req.query.status !== 'all') {
    where.push('pmr.status = :status');
    params.status = req.query.status;
  }
  const joinSql = `
    FROM provider_models_raw pmr
    LEFT JOIN model_capabilities mc
      ON mc.provider = pmr.provider_key
     AND (
       JSON_UNQUOTE(JSON_EXTRACT(mc.schema_json, '$.upstreamModelName')) = pmr.upstream_model_name OR
       JSON_UNQUOTE(JSON_EXTRACT(mc.schema_json, '$.upstream_model_name')) = pmr.upstream_model_name
     )`;
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const countRows = await query(`SELECT COUNT(*) total ${joinSql} ${whereSql}`, params);
  const rows = await query(
    `SELECT
       pmr.*,
       mc.id mapped_capability_id,
       mc.model_key mapped_model_key,
       mc.name mapped_name,
       mc.modality mapped_modality,
       mc.price_cents mapped_price_cents,
       mc.latency_ms mapped_latency_ms,
       mc.status mapped_capability_status,
       mc.schema_json mapped_schema_json
     ${joinSql}
     ${whereSql}
     ORDER BY ${safeOrderBy(req, 'pmr.id DESC', {
       id: 'pmr.id',
       provider_key: 'pmr.provider_key',
       upstream_model_name: 'pmr.upstream_model_name',
       status: 'pmr.status',
       mapped_model_key: 'mc.model_key',
       mapped_capability_status: 'mc.status',
       mapped_price_cents: 'mc.price_cents',
       synced_at: 'pmr.synced_at'
     })} LIMIT ${pageSize} OFFSET ${offset}`,
    params
  );
  res.json(adminPageResult({
    rows: rows.map(adminJsonDto),
    total: Number(countRows[0]?.total || 0),
    page,
    pageSize
  }));
}));

app.patch('/api/admin/models/:id', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    name: z.string().min(1).max(120).optional(),
    modality: z.enum(['image', 'video', 'audio', 'text', 'utility']).optional(),
    provider: z.string().min(1).max(80).optional(),
    status: z.enum(['online', 'testing', 'offline']).optional(),
    priceCents: z.number().int().min(0).optional(),
    latencyMs: z.number().int().min(0).optional(),
    schema: z.record(z.any()).optional()
  }).parse(req.body);
  const rows = await query('SELECT * FROM model_capabilities WHERE id = :id', { id: req.params.id });
  if (!rows.length) return res.status(404).json({ message: '模型不存在' });
  await query(
    `UPDATE model_capabilities SET
      name = COALESCE(:name, name),
      modality = COALESCE(:modality, modality),
      provider = COALESCE(:provider, provider),
      status = COALESCE(:status, status),
      price_cents = COALESCE(:priceCents, price_cents),
      latency_ms = COALESCE(:latencyMs, latency_ms),
      schema_json = COALESCE(:schema, schema_json)
     WHERE id = :id`,
    {
      id: req.params.id,
      name: body.name || null,
      modality: body.modality || null,
      provider: body.provider || null,
      status: body.status || null,
      priceCents: body.priceCents ?? null,
      latencyMs: body.latencyMs ?? null,
      schema: body.schema ? toJson(body.schema) : null
    }
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_model_update", :detail)', {
    actorId: req.user.id,
    detail: toJson({ modelId: req.params.id, ...body })
  });
  res.json({ ok: true });
}));

app.post('/api/admin/models', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    modelKey: z.string().min(2).max(80).regex(/^[a-z0-9][a-z0-9._-]*$/i),
    name: z.string().min(1).max(120),
    modality: z.enum(['image', 'video', 'audio', 'text', 'utility']),
    provider: z.string().min(1).max(80),
    status: z.enum(['online', 'testing', 'offline']).default('testing'),
    priceCents: z.number().int().min(0).default(0),
    latencyMs: z.number().int().min(0).default(1000),
    schema: z.record(z.any()).default({})
  }).parse(req.body);
  const result = await query(
    `INSERT INTO model_capabilities
      (model_key, name, modality, provider, price_cents, latency_ms, status, schema_json)
     VALUES (:modelKey, :name, :modality, :provider, :priceCents, :latencyMs, :status, :schema)`,
    {
      modelKey: body.modelKey,
      name: body.name,
      modality: body.modality,
      provider: body.provider,
      priceCents: body.priceCents,
      latencyMs: body.latencyMs,
      status: body.status,
      schema: toJson(body.schema)
    }
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_model_create", :detail)', {
    actorId: req.user.id,
    detail: toJson({ modelId: result.insertId, modelKey: body.modelKey, provider: body.provider, modality: body.modality })
  });
  res.status(201).json({ id: result.insertId, ok: true });
}));

app.post('/api/admin/components', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    componentKey: z.string().min(2).max(80).regex(/^[a-z0-9][a-z0-9._-]*$/i),
    label: z.string().min(1).max(120),
    category: z.enum(['input', 'text', 'multimodal', 'image', 'video', 'output']).default('image'),
    description: z.string().min(1).max(255),
    modelKey: z.string().max(80).nullable().optional(),
    inputSchema: z.record(z.any()).default({}),
    outputSchema: z.record(z.any()).default({}),
    uiSchema: z.record(z.any()).default({})
  }).parse(req.body);
  const result = await query(
    `INSERT INTO component_definitions
      (component_key, label, category, description, model_key, input_schema_json, output_schema_json, ui_schema_json)
     VALUES (:componentKey, :label, :category, :description, :modelKey, :inputSchema, :outputSchema, :uiSchema)`,
    {
      componentKey: body.componentKey,
      label: body.label,
      category: body.category,
      description: body.description,
      modelKey: body.modelKey || null,
      inputSchema: toJson(body.inputSchema),
      outputSchema: toJson(body.outputSchema),
      uiSchema: toJson(body.uiSchema)
    }
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_component_create", :detail)', {
    actorId: req.user.id,
    detail: toJson({ componentId: result.insertId, componentKey: body.componentKey, modelKey: body.modelKey || null })
  });
  res.status(201).json({ id: result.insertId, ok: true });
}));

app.patch('/api/admin/components/:id', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    label: z.string().min(1).max(120).optional(),
    category: z.enum(['input', 'text', 'multimodal', 'image', 'video', 'output']).optional(),
    description: z.string().min(1).max(255).optional(),
    modelKey: z.string().max(80).nullable().optional(),
    inputSchema: z.record(z.any()).optional(),
    outputSchema: z.record(z.any()).optional(),
    uiSchema: z.record(z.any()).optional()
  }).parse(req.body);
  await query(
    `UPDATE component_definitions SET
      label = COALESCE(:label, label),
      category = COALESCE(:category, category),
      description = COALESCE(:description, description),
      model_key = IF(:modelKeyProvided, :modelKey, model_key),
      input_schema_json = COALESCE(:inputSchema, input_schema_json),
      output_schema_json = COALESCE(:outputSchema, output_schema_json),
      ui_schema_json = COALESCE(:uiSchema, ui_schema_json)
     WHERE id = :id`,
    {
      id: req.params.id,
      label: body.label || null,
      category: body.category || null,
      description: body.description || null,
      modelKeyProvided: Object.prototype.hasOwnProperty.call(body, 'modelKey'),
      modelKey: body.modelKey ?? null,
      inputSchema: body.inputSchema ? toJson(body.inputSchema) : null,
      outputSchema: body.outputSchema ? toJson(body.outputSchema) : null,
      uiSchema: body.uiSchema ? toJson(body.uiSchema) : null
    }
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_component_update", :detail)', {
    actorId: req.user.id,
    detail: toJson({ componentId: req.params.id, ...body })
  });
  res.json({ ok: true });
}));

app.post('/api/admin/providers', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    providerKey: z.string().trim().min(2).max(80).regex(/^[a-z0-9][a-z0-9._-]*$/i),
    name: z.string().trim().min(1).max(120),
    endpointBaseUrl: z.string().trim().min(1).max(500),
    apiKey: z.string().trim().max(500).optional(),
    status: z.enum(['testing', 'enabled', 'disabled', 'failed']).default('testing'),
    weight: z.number().int().min(1).max(1000).default(1),
    priority: z.number().int().min(1).max(10000).default(100),
    settings: z.any().optional(),
    modelMapping: z.any().optional()
  }).parse(req.body);
  const existing = await query('SELECT id FROM providers WHERE provider_key=:providerKey LIMIT 1', {
    providerKey: body.providerKey
  });
  if (existing.length) {
    return res.status(409).json({ message: '供应方标识已存在，请更换标识或编辑现有供应方' });
  }
  const result = await query(
    `INSERT INTO providers
      (provider_key, name, endpoint_base_url, api_key_encrypted, status, weight, priority, settings_json, model_mapping_json)
     VALUES
      (:providerKey, :name, :endpointBaseUrl, :apiKey, :status, :weight, :priority, :settings, :modelMapping)`,
    {
      providerKey: body.providerKey,
      name: body.name,
      endpointBaseUrl: body.endpointBaseUrl,
      apiKey: encryptProviderKey(body.apiKey),
      status: body.status,
      weight: body.weight,
      priority: body.priority,
      settings: toJson(body.settings || {}),
      modelMapping: toJson(body.modelMapping || {})
    }
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_provider_create", :detail)', {
    actorId: req.user.id,
    detail: toJson({ providerId: result.insertId, providerKey: body.providerKey, status: body.status })
  });
  res.status(201).json({ id: result.insertId });
}));

app.patch('/api/admin/providers/:id', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    name: z.string().trim().min(1).max(120).optional(),
    endpointBaseUrl: z.string().trim().min(1).max(500).optional(),
    apiKey: z.string().trim().max(500).optional(),
    status: z.enum(['testing', 'enabled', 'disabled', 'failed']).optional(),
    weight: z.number().int().min(1).max(1000).optional(),
    priority: z.number().int().min(1).max(10000).optional(),
    settings: z.any().optional(),
    modelMapping: z.any().optional(),
    failureReason: z.string().trim().max(500).optional()
  }).parse(req.body);
  const result = await query(
    `UPDATE providers SET
      name = COALESCE(:name, name),
      endpoint_base_url = COALESCE(:endpointBaseUrl, endpoint_base_url),
      api_key_encrypted = COALESCE(:apiKey, api_key_encrypted),
      status = COALESCE(:status, status),
      weight = COALESCE(:weight, weight),
      priority = COALESCE(:priority, priority),
      settings_json = COALESCE(:settings, settings_json),
      model_mapping_json = COALESCE(:modelMapping, model_mapping_json),
      failure_reason = COALESCE(:failureReason, failure_reason)
     WHERE id = :id`,
    {
      id: req.params.id,
      name: body.name || null,
      endpointBaseUrl: body.endpointBaseUrl || null,
      apiKey: body.apiKey ? encryptProviderKey(body.apiKey) : null,
      status: body.status || null,
      weight: body.weight ?? null,
      priority: body.priority ?? null,
      settings: body.settings === undefined ? null : toJson(body.settings),
      modelMapping: body.modelMapping === undefined ? null : toJson(body.modelMapping),
      failureReason: body.failureReason || null
    }
  );
  if (result.affectedRows === 0) {
    return res.status(404).json({ message: '供应方不存在' });
  }
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_provider_update", :detail)', {
    actorId: req.user.id,
    detail: toJson({ providerId: req.params.id, ...body, apiKey: body.apiKey ? '[updated]' : undefined })
  });
  res.json({ ok: true });
}));

app.post('/api/admin/providers/:id/test', auth, adminOnly, wrap(async (req, res) => {
  const rows = await query('SELECT * FROM providers WHERE id=:id', { id: req.params.id });
  if (!rows.length) return res.status(404).json({ message: '供应方不存在' });
  try {
    const result = await testProvider(rows[0]);
    await query(
      `UPDATE providers
       SET status=CASE WHEN status='disabled' THEN status ELSE 'enabled' END,
           last_test_at=CURRENT_TIMESTAMP,
           last_response_ms=:responseMs,
           failure_reason=NULL
       WHERE id=:id`,
      { id: req.params.id, responseMs: result.responseMs }
    );
    await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_provider_test", :detail)', {
      actorId: req.user.id,
      detail: toJson({ providerId: req.params.id, ok: true, responseMs: result.responseMs, modelCount: result.models.length })
    });
    res.json({ ok: true, responseMs: result.responseMs, modelCount: result.models.length, sampleModels: result.models.slice(0, 12) });
  } catch (error) {
    const message = `供应方测试失败：${error.message}`;
    await query(
      `UPDATE providers SET status='failed', last_test_at=CURRENT_TIMESTAMP, failure_reason=:reason WHERE id=:id`,
      { id: req.params.id, reason: message.slice(0, 500) }
    );
    return res.status(error.status || 502).json({ message, upstreamUrl: error.upstreamUrl });
  }
}));

app.post('/api/admin/providers/:id/sync-models', auth, adminOnly, wrap(async (req, res) => {
  const rows = await query('SELECT * FROM providers WHERE id=:id', { id: req.params.id });
  if (!rows.length) return res.status(404).json({ message: '供应方不存在' });
  try {
    const result = await syncProviderModels(rows[0]);
    await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_provider_sync_models", :detail)', {
      actorId: req.user.id,
      detail: toJson({ providerId: req.params.id, syncedCount: result.syncedCount, responseMs: result.responseMs })
    });
    res.json({ ok: true, syncedCount: result.syncedCount, responseMs: result.responseMs });
  } catch (error) {
    const message = `同步上游模型失败：${error.message}`;
    await query(
      `UPDATE providers SET status='failed', last_test_at=CURRENT_TIMESTAMP, failure_reason=:reason WHERE id=:id`,
      { id: req.params.id, reason: message.slice(0, 500) }
    );
    res.status(error.status || 502).json({ message, upstreamUrl: error.upstreamUrl });
  }
}));

function modalityFromNodeType(nodeType) {
  if (nodeType?.includes('video')) return 'video';
  if (nodeType?.includes('image') && nodeType !== 'image_to_text') return 'image';
  return 'text';
}

function defaultCapabilityKey(nodeType) {
  return ({
    text_to_text: 'text.dialogue',
    image_to_text: 'vision.describe',
    text_to_image: 'image.generate',
    text_to_video: 'video.generate',
    image_to_video: 'video.image.animate'
  })[nodeType] || 'text.dialogue';
}

function inferProviderNodeTypeFromRaw(providerModel) {
  const raw = json(providerModel.raw_json, {});
  const text = [
    providerModel.upstream_model_name,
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

async function mapProviderModelToCapability(providerModel, options = {}) {
  const nodeType = options.nodeType || options.schema?.nodeType || inferProviderNodeTypeFromRaw(providerModel);
  const modelKey = (options.modelKey || `${providerModel.provider_key}.${providerModel.upstream_model_name}`)
    .replace(/[^a-z0-9._-]/gi, '-')
    .slice(0, 80);
  const schema = {
    protocol: 'QuantumNous/new-api-compatible',
    upstreamModelName: providerModel.upstream_model_name,
    nodeType,
    capabilityKey: options.capabilityKey || defaultCapabilityKey(nodeType),
    inputModalities: nodeType === 'image_to_text' || nodeType === 'image_to_video' ? ['image', 'text'] : ['text'],
    outputModalities: nodeType.includes('video') ? ['video'] : (nodeType === 'text_to_image' ? ['image'] : ['text']),
    ...(options.schema || {})
  };
  await query(
    `INSERT INTO model_capabilities (model_key, name, modality, provider, price_cents, latency_ms, status, schema_json)
     VALUES (:modelKey, :name, :modality, :provider, :priceCents, :latencyMs, 'online', :schema)
     ON DUPLICATE KEY UPDATE
      name=VALUES(name), modality=VALUES(modality), provider=VALUES(provider),
      price_cents=VALUES(price_cents), latency_ms=VALUES(latency_ms), status='online', schema_json=VALUES(schema_json)`,
    {
      modelKey,
      name: options.name || providerModel.upstream_model_name,
      modality: options.modality || modalityFromNodeType(nodeType),
      provider: providerModel.provider_key,
      priceCents: options.priceCents ?? 0,
      latencyMs: options.latencyMs ?? 1000,
      schema: toJson(schema)
    }
  );
  await query('UPDATE provider_models_raw SET status="mapped" WHERE id=:id', { id: providerModel.id });
  return { providerModelId: providerModel.id, modelKey, nodeType };
}

app.patch('/api/admin/provider-models/:id', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    status: z.enum(['available', 'mapped', 'disabled']).optional(),
    modelKey: z.string().min(2).max(120).optional(),
    name: z.string().min(1).max(120).optional(),
    modality: z.enum(['image', 'video', 'audio', 'text', 'utility']).optional(),
    nodeType: z.enum(['text_to_text', 'image_to_text', 'text_to_image', 'text_to_video', 'image_to_video']).optional(),
    capabilityKey: z.string().max(120).optional(),
    priceCents: z.number().int().min(0).optional(),
    latencyMs: z.number().int().min(0).optional(),
    schema: z.record(z.any()).optional()
  }).parse(req.body);
  const rows = await query('SELECT * FROM provider_models_raw WHERE id=:id', { id: req.params.id });
  if (!rows.length) return res.status(404).json({ message: '上游模型不存在' });
  const providerModel = rows[0];

  if (body.modelKey || body.nodeType || body.capabilityKey || body.schema) {
    await mapProviderModelToCapability(providerModel, body);
    body.status = body.status || 'mapped';
  }

  await query('UPDATE provider_models_raw SET status=COALESCE(:status, status) WHERE id=:id', { id: req.params.id, status: body.status || null });
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_provider_model_update", :detail)', {
    actorId: req.user.id,
    detail: toJson({ providerModelId: req.params.id, ...body })
  });
  res.json({ ok: true });
}));

app.post('/api/admin/provider-models/batch-map', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    ids: z.array(z.coerce.number().int().positive()).min(1).max(100),
    priceCents: z.number().int().min(0).optional(),
    latencyMs: z.number().int().min(0).optional()
  }).parse(req.body || {});
  const ids = [...new Set(body.ids.map(Number))];
  const idWhere = idListWhere(ids);
  const rows = await query(
    `SELECT * FROM provider_models_raw WHERE id IN (${idWhere.sql}) ORDER BY id DESC`,
    idWhere.params
  );
  const mapped = [];
  for (const row of rows) {
    mapped.push(await mapProviderModelToCapability(row, {
      priceCents: body.priceCents ?? 0,
      latencyMs: body.latencyMs ?? 1000
    }));
  }
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_provider_models_batch_map", :detail)', {
    actorId: req.user.id,
    detail: toJson({ ids, mapped })
  });
  res.json({ ok: true, requested: ids.length, mapped: mapped.length, items: mapped });
}));

app.patch('/api/admin/workshop-reports/:id', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({
    status: z.enum(['accepted', 'rejected']),
    adminNote: z.string().max(500).optional(),
    itemAction: z.enum(['none', 'hidden', 'removed']).default('none')
  }).parse(req.body || {});
  const rows = await query('SELECT * FROM workshop_reports WHERE id=:id', { id: req.params.id });
  if (!rows.length) return res.status(404).json({ message: '举报记录不存在' });
  await query(
    `UPDATE workshop_reports SET status=:status, admin_note=:adminNote WHERE id=:id`,
    { id: req.params.id, status: body.status, adminNote: body.adminNote || null }
  );
  if (body.status === 'accepted' && body.itemAction !== 'none') {
    await query('UPDATE workshop_items SET item_status=:status WHERE id=:itemId', {
      itemId: rows[0].workshop_item_id,
      status: body.itemAction
    });
  }
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_workshop_report_review", :detail)', {
    actorId: req.user.id,
    detail: toJson({ reportId: req.params.id, ...body, itemId: rows[0].workshop_item_id })
  });
  res.json({ ok: true });
}));

app.patch('/api/admin/settings/:key', auth, adminOnly, wrap(async (req, res) => {
  const body = z.object({ value: z.any() }).parse(req.body);
  await query(
    `INSERT INTO platform_settings (setting_key, setting_value)
     VALUES (:key, :value)
     ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)`,
    { key: req.params.key, value: toJson(body.value) }
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_setting_update", :detail)', {
    actorId: req.user.id,
    detail: toJson({ settingKey: req.params.key })
  });
  res.json({ ok: true });
}));

const adminResources = {
  providers: {
    table: 'providers',
    select: 'id, provider_key, name, endpoint_base_url, status, weight, priority, model_mapping_json, settings_json, last_test_at, last_response_ms, failure_reason, created_at, updated_at',
    searchFields: ['id', 'provider_key', 'name', 'endpoint_base_url', 'status', 'failure_reason'],
    statusField: 'status'
  },
  'provider-models': {
    table: 'provider_models_raw',
    searchFields: ['id', 'provider_key', 'upstream_model_name', 'status'],
    statusField: 'status'
  },
  models: {
    table: 'model_capabilities',
    searchFields: ['id', 'model_key', 'name', 'modality', 'provider', 'status'],
    statusField: 'status'
  },
  components: {
    table: 'component_definitions',
    searchFields: ['id', 'component_key', 'label', 'category', 'description', 'model_key']
  },
  workflows: {
    table: 'workflows',
    select: 'id, user_id, title, description, visibility, latest_version, status, created_at, updated_at',
    searchFields: ['id', 'user_id', 'title', 'description', 'visibility', 'status'],
    statusField: 'status'
  },
  'workflow-versions': {
    table: 'workflow_versions',
    select: 'id, workflow_id, user_id, version, title, summary, license_mode, price_cents, status, created_at',
    searchFields: ['id', 'workflow_id', 'user_id', 'version', 'title', 'summary', 'license_mode', 'status'],
    statusField: 'status'
  },
  'workflow-manifests': {
    table: 'workflow_manifests',
    select: 'id, workflow_id, workflow_version_id, user_id, direction, created_at',
    searchFields: ['id', 'workflow_id', 'workflow_version_id', 'user_id', 'direction'],
    statusField: 'direction'
  },
  workshop: {
    table: 'workshop_items',
    searchFields: ['id', 'workflow_id', 'user_id', 'title', 'summary', 'license_mode'],
    statusField: 'license_mode'
  },
  orders: {
    table: 'payment_orders',
    searchFields: ['id', 'user_id', 'external_no', 'channel', 'status', 'purpose', 'ref_type', 'ref_id'],
    statusField: 'status'
  },
  'payment-refunds': {
    table: 'payment_refunds',
    searchFields: ['id', 'payment_order_id', 'user_id', 'channel', 'status', 'admin_note'],
    statusField: 'status'
  },
  billing: {
    table: 'wallet_ledgers',
    searchFields: ['id', 'user_id', 'reason', 'ref_type', 'ref_id']
  },
  'wallet-holds': {
    table: 'wallet_holds',
    searchFields: ['id', 'user_id', 'reason', 'ref_type', 'ref_id', 'status'],
    statusField: 'status'
  },
  'withdraw-orders': {
    table: 'withdraw_orders',
    searchFields: ['id', 'user_id', 'channel', 'status', 'account_name', 'account_no_masked'],
    statusField: 'status'
  },
  coupons: {
    table: 'coupons',
    searchFields: ['id', 'code', 'title', 'status'],
    statusField: 'status'
  },
  'coupon-redemptions': {
    table: 'coupon_redemptions',
    searchFields: ['id', 'coupon_id', 'user_id']
  },
  'invite-rewards': {
    table: 'invite_rewards',
    searchFields: ['id', 'inviter_user_id', 'invitee_user_id', 'status'],
    statusField: 'status'
  },
  'workflow-purchases': {
    table: 'workflow_purchases',
    searchFields: ['id', 'workshop_item_id', 'workflow_id', 'buyer_user_id', 'creator_user_id', 'status'],
    statusField: 'status'
  },
  'platform-revenue': {
    table: 'platform_revenue_ledgers',
    searchFields: ['id', 'reason', 'ref_type', 'ref_id']
  },
  'provider-jobs': {
    table: 'provider_jobs',
    select: 'id, user_id, provider_key, model_key, upstream_model_name, upstream_job_id, local_ref_type, local_ref_id, asset_id, mode, status, polling_url, error_message, created_at, updated_at',
    searchFields: ['id', 'user_id', 'provider_key', 'model_key', 'upstream_job_id', 'mode', 'status', 'error_message'],
    statusField: 'status'
  },
  'workshop-comments': {
    table: 'workshop_comments',
    searchFields: ['id', 'workshop_item_id', 'user_id', 'content', 'status'],
    statusField: 'status'
  },
  'workshop-ratings': {
    table: 'workshop_ratings',
    searchFields: ['id', 'workshop_item_id', 'user_id', 'rating']
  },
  'workshop-favorites': {
    table: 'workshop_favorites',
    searchFields: ['id', 'workshop_item_id', 'user_id']
  },
  'workshop-reports': {
    table: 'workshop_reports',
    searchFields: ['id', 'workshop_item_id', 'reporter_user_id', 'reason', 'status'],
    statusField: 'status'
  },
  tasks: {
    table: 'tasks',
    select: 'id, user_id, workflow_id, workflow_version_id, workshop_item_id, status, cost_cents, error_message, created_at, updated_at',
    searchFields: ['id', 'user_id', 'workflow_id', 'workflow_version_id', 'workshop_item_id', 'status', 'error_message'],
    statusField: 'status'
  },
  'workflow-run-nodes': {
    table: 'workflow_run_nodes',
    select: 'id, task_id, workflow_id, workflow_version_id, node_id, component_key, label, status, cost_cents, error_message, started_at, finished_at, created_at, updated_at',
    searchFields: ['id', 'task_id', 'workflow_id', 'workflow_version_id', 'node_id', 'component_key', 'label', 'status', 'error_message'],
    statusField: 'status'
  },
  assets: {
    table: 'assets',
    searchFields: ['id', 'user_id', 'asset_type', 'title', 'url'],
    statusField: 'asset_type'
  },
  'playground-sessions': {
    table: 'playground_sessions',
    select: 'id, user_id, title, session_type, last_mode, last_capability_key, total_cost_cents, status, created_at, updated_at',
    searchFields: ['id', 'user_id', 'title', 'session_type', 'last_mode', 'last_capability_key', 'status'],
    statusField: 'status'
  },
  'playground/sessions': {
    table: 'playground_sessions',
    select: 'id, user_id, title, session_type, last_mode, last_capability_key, total_cost_cents, status, created_at, updated_at',
    searchFields: ['id', 'user_id', 'title', 'session_type', 'last_mode', 'last_capability_key', 'status'],
    statusField: 'status'
  },
  'playground-runs': {
    table: 'playground_runs',
    select: 'id, session_id, message_id, user_id, mode, model_key, capability_key, provider_key, status, estimated_cost_cents, actual_cost_cents, error_message, created_at, updated_at',
    searchFields: ['id', 'session_id', 'user_id', 'mode', 'model_key', 'capability_key', 'provider_key', 'status', 'error_message'],
    statusField: 'status'
  },
  'playground/runs': {
    table: 'playground_runs',
    select: 'id, session_id, message_id, user_id, mode, model_key, capability_key, provider_key, status, estimated_cost_cents, actual_cost_cents, error_message, created_at, updated_at',
    searchFields: ['id', 'session_id', 'user_id', 'mode', 'model_key', 'capability_key', 'provider_key', 'status', 'error_message'],
    statusField: 'status'
  },
  moderation: {
    table: 'moderation_records',
    searchFields: ['id', 'target_type', 'target_id', 'status', 'reason'],
    statusField: 'status'
  },
  settings: {
    table: 'platform_settings',
    searchFields: ['setting_key'],
    orderBy: 'setting_key ASC'
  },
  'audit-logs': {
    table: 'audit_logs',
    searchFields: ['id', 'actor_id', 'action'],
    statusField: 'action'
  }
};

const adminBatchStatusConfig = {
  users: { table: 'users', field: 'status', values: ['active', 'disabled'] },
  providers: { table: 'providers', field: 'status', values: ['testing', 'enabled', 'disabled', 'failed'] },
  'provider-models': { table: 'provider_models_raw', field: 'status', values: ['available', 'mapped', 'disabled'] },
  models: { table: 'model_capabilities', field: 'status', values: ['online', 'testing', 'offline'] },
  workflows: { table: 'workflows', field: 'status', values: ['draft', 'published', 'archived'] },
  'workflow-versions': { table: 'workflow_versions', field: 'status', values: ['published', 'archived'] },
  coupons: { table: 'coupons', field: 'status', values: ['active', 'disabled', 'expired'] },
  'workshop-comments': { table: 'workshop_comments', field: 'status', values: ['visible', 'hidden', 'removed'] },
  'workshop-reports': { table: 'workshop_reports', field: 'status', values: ['pending', 'accepted', 'rejected'] },
  'wallet-holds': { table: 'wallet_holds', field: 'status', values: ['active', 'captured', 'partially_captured', 'released'] },
  'playground-sessions': { table: 'playground_sessions', field: 'status', values: ['active', 'archived', 'deleted'] },
  moderation: { table: 'moderation_records', field: 'status', values: ['pending', 'approved', 'rejected'] }
};

const adminBatchDeleteConfig = {
  'provider-models': { table: 'provider_models_raw' },
  components: { table: 'component_definitions' },
  'workflow-manifests': { table: 'workflow_manifests' },
  'workshop-comments': { table: 'workshop_comments' },
  'workshop-ratings': { table: 'workshop_ratings' },
  'workshop-favorites': { table: 'workshop_favorites' },
  'workshop-reports': { table: 'workshop_reports' },
  moderation: { table: 'moderation_records' },
  assets: { table: 'assets' },
  'provider-jobs': { table: 'provider_jobs', extraWhere: "status IN ('succeeded','failed','cancelled')" }
};

app.post('/api/admin/:resource/batch-status', auth, adminOnly, wrap(async (req, res) => {
  const resource = String(req.params.resource || '');
  const config = adminBatchStatusConfig[resource];
  if (!config) return res.status(404).json({ message: '该资源不支持批量状态操作' });
  const body = z.object({
    ids: z.array(z.coerce.number().int().positive()).min(1).max(200),
    status: z.string().min(1).max(80)
  }).parse(req.body || {});
  if (!config.values.includes(body.status)) {
    return res.status(400).json({ message: `状态不允许：${body.status}` });
  }
  const ids = [...new Set(body.ids.map(Number))];
  const idWhere = idListWhere(ids);
  const result = await query(
    `UPDATE ${config.table} SET ${config.field}=:status WHERE id IN (${idWhere.sql})`,
    { status: body.status, ...idWhere.params }
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_batch_status", :detail)', {
    actorId: req.user.id,
    detail: toJson({ resource, ids, status: body.status, updated: result.affectedRows || 0 })
  });
  res.json({ ok: true, resource, requested: ids.length, updated: result.affectedRows || 0, status: body.status });
}));

app.post('/api/admin/:resource/batch-delete', auth, adminOnly, wrap(async (req, res) => {
  const resource = String(req.params.resource || '');
  const config = adminBatchDeleteConfig[resource];
  if (!config) return res.status(404).json({ message: '该资源不支持批量删除' });
  const body = z.object({
    ids: z.array(z.coerce.number().int().positive()).min(1).max(200)
  }).parse(req.body || {});
  const ids = [...new Set(body.ids.map(Number))];
  const idWhere = idListWhere(ids);
  const extraWhere = config.extraWhere ? ` AND ${config.extraWhere}` : '';
  const result = await query(
    `DELETE FROM ${config.table} WHERE id IN (${idWhere.sql})${extraWhere}`,
    idWhere.params
  );
  await query('INSERT INTO audit_logs (actor_id, action, detail_json) VALUES (:actorId, "admin_batch_delete", :detail)', {
    actorId: req.user.id,
    detail: toJson({ resource, ids, deleted: result.affectedRows || 0 })
  });
  res.json({ ok: true, resource, requested: ids.length, deleted: result.affectedRows || 0 });
}));

app.get('/api/admin/playground/stats', auth, adminOnly, wrap(async (req, res) => {
  const [sessions, runs, costByMode, failures] = await Promise.all([
    query(`SELECT COUNT(*) count, SUM(total_cost_cents) total_cost FROM playground_sessions WHERE status <> 'deleted'`),
    query(`SELECT COUNT(*) count, SUM(actual_cost_cents) total_cost FROM playground_runs`),
    query(`SELECT mode, COUNT(*) count, SUM(actual_cost_cents) cost FROM playground_runs GROUP BY mode ORDER BY count DESC`),
    query(`SELECT status, COUNT(*) count FROM playground_runs GROUP BY status`)
  ]);
  res.json({
    sessions: sessions[0] || { count: 0, total_cost: 0 },
    runs: runs[0] || { count: 0, total_cost: 0 },
    costByMode,
    failures
  });
}));

for (const [name, config] of Object.entries(adminResources)) {
  app.get(`/api/admin/${name}`, auth, adminOnly, wrap(async (req, res) => {
    res.json(await adminPaginatedSelect({
      req,
      select: config.select || '*',
      table: config.table,
      searchFields: config.searchFields,
      statusField: config.statusField,
      orderBy: config.orderBy || 'id DESC'
    }));
  }));
}

app.use((error, req, res, next) => {
  if (error instanceof z.ZodError) {
    return res.status(400).json({ message: '参数校验失败', issues: error.issues });
  }
  if (error.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ message: '数据已存在，请检查唯一标识是否重复' });
  }
  console.error(error);
  res.status(error.status || 500).json({ message: error.message || '服务器内部错误' });
});

await connectWithRetry();
await migrate();
await cleanupPreviousMockData();
await bootstrapCatalog();
await bootstrapAdmin();
startProviderJobPoller();

app.listen(port, '0.0.0.0', () => {
  console.log(`seeFactory API listening on ${port}`);
});
