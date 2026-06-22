import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, DatabaseZap, HelpCircle, Image as ImageIcon, Loader2, Mail, MessageCircle, MonitorPlay, Plus, Power, QrCode, RefreshCw, Save, ScrollText, ShieldCheck, SlidersHorizontal, Trash2, X } from "lucide-react";
import { apiRequest, type Paged } from "../lib/api";
import { useFeedback } from "../components/FeedbackProvider";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ResourcePage } from "./ResourcePage";

type SeedPreviewItem = {
  existing: number;
  incoming: number;
  willCreate?: number;
  willOverwrite?: number;
  willSkip?: number;
};

type SeedPreview = Record<string, SeedPreviewItem>;

type AppConfigRow = {
  id?: string;
  _id?: string;
  key: string;
  value?: unknown;
  enabled?: boolean;
};

type FeatureSwitch = {
  key: string;
  title: string;
  description: string;
  tone: "cyan" | "warm" | "rose" | "muted";
};

type BrandHomeConfigKey =
  | "brand.name"
  | "brand.logoUrl"
  | "brand.faviconUrl"
  | "home.videoUrl"
  | "home.posterUrl"
  | "home.fallbackMode"
  | "home.videoFixed"
  | "home.videoMuted"
  | "home.videoLoop"
  | "home.overlayOpacity"
  | "home.mainCardOpacity";

type BrandHomeToggleKey = "home.videoFixed" | "home.videoMuted" | "home.videoLoop";
type BrandHomeInputKey = Exclude<BrandHomeConfigKey, BrandHomeToggleKey>;

type BrandHomeInputField = {
  key: BrandHomeInputKey;
  label: string;
  placeholder: string;
  help: string;
  inputType?: "text" | "url" | "number";
  min?: number;
  max?: number;
  step?: number;
};

type BrandHomeToggleField = {
  key: BrandHomeToggleKey;
  label: string;
  help: string;
};

type BrandHomeDraft = Record<BrandHomeConfigKey, string | boolean>;

type CustomerConfigKey =
  | "customer.wechat"
  | "customer.telegram"
  | "customer.email"
  | "customer.qrCodeUrl"
  | "customer.note";

type CustomerConfigField = {
  key: CustomerConfigKey;
  label: string;
  placeholder: string;
  help: string;
  kind: "input" | "textarea";
};

type CustomerDraft = Record<CustomerConfigKey, string>;

type FaqDraftItem = {
  question: string;
  answer: string;
  category: string;
  sort: string;
  enabled: boolean;
};

type FaqDraft = FaqDraftItem[];

type LegalConfigKey =
  | "legal.operatorName"
  | "legal.contactEmail"
  | "legal.contactAddress"
  | "legal.jurisdiction";

type LegalConfigField = {
  key: LegalConfigKey;
  label: string;
  placeholder: string;
  help: string;
  kind: "input" | "textarea";
  inputType?: "text" | "email";
};

type LegalDraft = Record<LegalConfigKey, string>;

type WorkflowPolicyConfigKey =
  | "workflow.priceMinPoints"
  | "workflow.priceMaxPoints"
  | "workflow.trialLimitMaxPerUser"
  | "workflow.commissionRate"
  | "workflow.maxGraphNodes"
  | "workflow.maxGraphModelNodes"
  | "workflow.maxLinearSteps"
  | "workflow.maxLinearModelNodes"
  | "workflow.maxConcurrentRunsPerUser"
  | "workflow.runTimeoutMinutes"
  | "workflow.nodeRetryMax"
  | "workflow.publishMaxPerDay"
  | "workflow.publishMaxTotal"
  | "workflow.publishLimitPolicyRef";

type WorkflowPolicyField = {
  key: WorkflowPolicyConfigKey;
  label: string;
  placeholder: string;
  help: string;
  group: "商业化" | "复杂度" | "运行控制";
  inputType?: "number" | "text";
  min?: number;
  max?: number;
  step?: number;
};

type WorkflowPolicyDraft = Record<WorkflowPolicyConfigKey, string>;

const previewLabels: Record<string, string> = {
  configs: "应用配置",
  categories: "工具分类",
  tools: "创作工具",
  promptCases: "提示词案例",
  paymentProviders: "支付渠道",
  newApiProviders: "NewAPI 渠道",
  creditRules: "点数规则",
  rechargeSettings: "充值配置",
  cryptoRoutes: "Crypto 收单路线",
  agreements: "协议文本"
};

const previewOrder = Object.keys(previewLabels);

const FEATURE_SWITCHES: FeatureSwitch[] = [
  {
    key: "feature.generationEnabled",
    title: "生成服务",
    description: "控制首页创作入口、创作中心、工具提交、生成直付和生成任务创建。",
    tone: "cyan"
  },
  {
    key: "feature.galleryEnabled",
    title: "作品广场",
    description: "控制广场入口、公开列表、公开详情、发布到广场和公开下载。",
    tone: "warm"
  },
  {
    key: "feature.rechargeEnabled",
    title: "充值功能",
    description: "控制点数充值、钱包充值、充值订单创建和充值支付入口。",
    tone: "rose"
  },
  {
    key: "feature.agentEnabled",
    title: "代理中心",
    description: "控制代理中心展示、邀请码绑定、代理统计和佣金列表。",
    tone: "muted"
  }
];

const BRAND_HOME_INPUT_FIELDS: BrandHomeInputField[] = [
  {
    key: "brand.name",
    label: "品牌名称",
    placeholder: "seeFactory",
    help: "展示在用户端标题、登录和系统配置摘要中。",
    inputType: "text"
  },
  {
    key: "brand.logoUrl",
    label: "Logo 地址",
    placeholder: "docs/logo.png",
    help: "当前可使用 docs/logo.png，上线后建议迁移为阿里云 OSS URL。",
    inputType: "text"
  },
  {
    key: "brand.faviconUrl",
    label: "Favicon 地址",
    placeholder: "https://cdn.seefactory.ai/config/favicon.png",
    help: "H5 版本使用，可留空。",
    inputType: "url"
  },
  {
    key: "home.videoUrl",
    label: "首页背景视频",
    placeholder: "/home-bg.mp4",
    help: "用户端首页固定背景视频，支持站点静态路径或阿里云 OSS/CDN mp4。",
    inputType: "text"
  },
  {
    key: "home.posterUrl",
    label: "视频封面",
    placeholder: "/home-bg-poster.jpg",
    help: "视频加载前、失败或弱网时展示。",
    inputType: "text"
  },
  {
    key: "home.fallbackMode",
    label: "兜底模式",
    placeholder: "deep_motion_poster",
    help: "当前用户端识别 deep_motion_poster，用于深色科技 fallback。",
    inputType: "text"
  },
  {
    key: "home.overlayOpacity",
    label: "视频遮罩透明度",
    placeholder: "0.58",
    help: "取值 0 到 1，数值越高首页越深邃。",
    inputType: "number",
    min: 0,
    max: 1,
    step: 0.01
  },
  {
    key: "home.mainCardOpacity",
    label: "首页主卡片透明度",
    placeholder: "0.46",
    help: "取值 0 到 1，控制首页主卡片玻璃底色强度。",
    inputType: "number",
    min: 0,
    max: 1,
    step: 0.01
  }
];

const BRAND_HOME_TOGGLE_FIELDS: BrandHomeToggleField[] = [
  {
    key: "home.videoFixed",
    label: "首页背景视频固定",
    help: "开启后背景视频不随页面上下滑动改变相对位置，符合小程序首页沉浸式背景要求。"
  },
  {
    key: "home.videoMuted",
    label: "首页背景视频静音",
    help: "建议保持开启，保证多端背景视频可自动播放。"
  },
  {
    key: "home.videoLoop",
    label: "首页背景视频循环",
    help: "建议保持开启，避免视频结束后首页背景停在黑帧或末帧。"
  }
];

const BRAND_HOME_CONFIG_KEYS: BrandHomeConfigKey[] = [
  "brand.name",
  "brand.logoUrl",
  "brand.faviconUrl",
  "home.videoUrl",
  "home.posterUrl",
  "home.fallbackMode",
  "home.videoFixed",
  "home.videoMuted",
  "home.videoLoop",
  "home.overlayOpacity",
  "home.mainCardOpacity"
];

const EMPTY_BRAND_HOME_DRAFT: BrandHomeDraft = {
  "brand.name": "seeFactory",
  "brand.logoUrl": "docs/logo.png",
  "brand.faviconUrl": "",
  "home.videoUrl": "",
  "home.posterUrl": "",
  "home.fallbackMode": "deep_motion_poster",
  "home.videoFixed": true,
  "home.videoMuted": true,
  "home.videoLoop": true,
  "home.overlayOpacity": "0.58",
  "home.mainCardOpacity": "0.46"
};

const CUSTOMER_CONFIG_FIELDS: CustomerConfigField[] = [
  {
    key: "customer.wechat",
    label: "微信客服",
    placeholder: "seeFactory-service",
    help: "用户端复制微信号时展示。",
    kind: "input"
  },
  {
    key: "customer.telegram",
    label: "Telegram 客服",
    placeholder: "@seeFactorySupport",
    help: "支持 @username 或完整链接，用户端用于复制和跳转。",
    kind: "input"
  },
  {
    key: "customer.email",
    label: "客服邮箱",
    placeholder: "support@seefactory.ai",
    help: "用于 H5 和无法扫码时的兜底联系方式。",
    kind: "input"
  },
  {
    key: "customer.qrCodeUrl",
    label: "客服二维码 URL",
    placeholder: "https://cdn.seefactory.ai/config/customer-wechat-qr.png",
    help: "填写阿里云 OSS 图片地址，用户端弹窗会直接展示二维码。",
    kind: "input"
  },
  {
    key: "customer.note",
    label: "客服说明",
    placeholder: "添加客服获取创作建议和充值说明",
    help: "展示在用户端客服弹窗顶部，保持简短清晰。",
    kind: "textarea"
  }
];

const EMPTY_CUSTOMER_DRAFT: CustomerDraft = {
  "customer.wechat": "",
  "customer.telegram": "",
  "customer.email": "",
  "customer.qrCodeUrl": "",
  "customer.note": ""
};

const DEFAULT_FAQ_DRAFT: FaqDraft = [
  {
    question: "生成失败后点数如何处理？",
    answer: "seeFactory 会按实际产生成本的节点结算。未执行、未产生实际成本或失败释放的部分会回退到可用点数；Workflow 部分成功时，成功节点的中间图片或视频会进入私有作品库。",
    category: "点数与任务",
    sort: "100",
    enabled: true
  },
  {
    question: "PC Dashboard 支持哪些支付方式？",
    answer: "PC Dashboard 首期只接 Crypto 充值和本次生成支付。微信、支付宝、抖音、QQ 支付属于对应小程序端，Telegram Stars 属于 TMA 端。",
    category: "支付与充值",
    sort: "90",
    enabled: true
  }
];

const EMPTY_FAQ_ITEM: FaqDraftItem = {
  question: "",
  answer: "",
  category: "常见问题",
  sort: "10",
  enabled: true
};

const LEGAL_CONFIG_FIELDS: LegalConfigField[] = [
  {
    key: "legal.operatorName",
    label: "运营主体",
    placeholder: "seeFactory 平台运营方",
    help: "用于协议正文、协议页摘要和用户端法务信息展示。",
    kind: "input",
    inputType: "text"
  },
  {
    key: "legal.contactEmail",
    label: "联系邮箱",
    placeholder: "support@seefactory.ai",
    help: "用于协议、隐私政策和用户投诉联系渠道。",
    kind: "input",
    inputType: "email"
  },
  {
    key: "legal.contactAddress",
    label: "联系地址",
    placeholder: "中国北京市海淀区 seeFactory 运营中心",
    help: "用于协议和隐私政策中的运营联系地址。",
    kind: "textarea"
  },
  {
    key: "legal.jurisdiction",
    label: "适用法域",
    placeholder: "中华人民共和国法律",
    help: "用于协议适用法律和争议处理默认口径。",
    kind: "input",
    inputType: "text"
  }
];

const EMPTY_LEGAL_DRAFT: LegalDraft = {
  "legal.operatorName": "seeFactory 平台运营方",
  "legal.contactEmail": "support@seefactory.ai",
  "legal.contactAddress": "中国北京市海淀区 seeFactory 运营中心",
  "legal.jurisdiction": "中华人民共和国法律"
};

const WORKFLOW_POLICY_FIELDS: WorkflowPolicyField[] = [
  {
    key: "workflow.priceMinPoints",
    label: "模板最低售价",
    placeholder: "7",
    help: "闭源付费 workflow 发布时允许的最低模板售价，单位为点数。",
    group: "商业化",
    inputType: "number",
    min: 0,
    step: 1
  },
  {
    key: "workflow.priceMaxPoints",
    label: "模板最高售价",
    placeholder: "7000",
    help: "闭源付费 workflow 发布时允许的最高模板售价，必须不小于最低售价。",
    group: "商业化",
    inputType: "number",
    min: 1,
    step: 1
  },
  {
    key: "workflow.trialLimitMaxPerUser",
    label: "试运行次数上限",
    placeholder: "20",
    help: "作者可配置每用户试运行次数，但不能超过这里设置的上限。",
    group: "商业化",
    inputType: "number",
    min: 0,
    step: 1
  },
  {
    key: "workflow.commissionRate",
    label: "平台抽佣比例",
    placeholder: "0.15",
    help: "模板购买成功后固化到发布版本的抽佣比例，0.15 表示 15%。",
    group: "商业化",
    inputType: "number",
    min: 0,
    max: 1,
    step: 0.01
  },
  {
    key: "workflow.maxGraphNodes",
    label: "PC 画布节点上限",
    placeholder: "20",
    help: "PC Dashboard 专业画布发布时允许的最大总节点数。",
    group: "复杂度",
    inputType: "number",
    min: 1,
    step: 1
  },
  {
    key: "workflow.maxGraphModelNodes",
    label: "PC 模型节点上限",
    placeholder: "5",
    help: "PC Dashboard 专业画布内允许的 AI 模型节点数量上限。",
    group: "复杂度",
    inputType: "number",
    min: 1,
    step: 1
  },
  {
    key: "workflow.maxLinearSteps",
    label: "小程序线性步数上限",
    placeholder: "8",
    help: "小程序线性拼积木模式允许的最大步骤数。",
    group: "复杂度",
    inputType: "number",
    min: 1,
    step: 1
  },
  {
    key: "workflow.maxLinearModelNodes",
    label: "小程序模型节点上限",
    placeholder: "5",
    help: "小程序线性链里允许的 AI 模型节点数量上限。",
    group: "复杂度",
    inputType: "number",
    min: 1,
    step: 1
  },
  {
    key: "workflow.maxConcurrentRunsPerUser",
    label: "单用户并发运行",
    placeholder: "5",
    help: "单个用户同时运行 workflow 的最大数量。",
    group: "运行控制",
    inputType: "number",
    min: 1,
    step: 1
  },
  {
    key: "workflow.runTimeoutMinutes",
    label: "单次运行超时",
    placeholder: "60",
    help: "单个 workflow run 的最长运行分钟数，超过后应失败或取消并释放未消耗冻结点数。",
    group: "运行控制",
    inputType: "number",
    min: 1,
    step: 1
  },
  {
    key: "workflow.nodeRetryMax",
    label: "节点失败重试",
    placeholder: "1",
    help: "单个节点失败后的默认重试次数上限。",
    group: "运行控制",
    inputType: "number",
    min: 0,
    step: 1
  },
  {
    key: "workflow.publishMaxPerDay",
    label: "每日发布上限",
    placeholder: "0",
    help: "单个用户 24 小时内最多发布的 workflow 案例数量，0 表示不限制。",
    group: "运行控制",
    inputType: "number",
    min: 0,
    step: 1
  },
  {
    key: "workflow.publishMaxTotal",
    label: "总发布上限",
    placeholder: "0",
    help: "单个用户累计最多发布的 workflow 案例数量，0 表示不限制。",
    group: "运行控制",
    inputType: "number",
    min: 0,
    step: 1
  },
  {
    key: "workflow.publishLimitPolicyRef",
    label: "发布频率策略 Key",
    placeholder: "default-workflow-publish-limit",
    help: "用于后端引用发布数量与发布频率限制策略，保留为稳定英文 Key。",
    group: "运行控制",
    inputType: "text"
  }
];

const WORKFLOW_POLICY_CONFIG_KEYS = WORKFLOW_POLICY_FIELDS.map((field) => field.key);
const WORKFLOW_POLICY_FIELD_BY_KEY = new Map(WORKFLOW_POLICY_FIELDS.map((field) => [field.key, field]));

const EMPTY_WORKFLOW_POLICY_DRAFT: WorkflowPolicyDraft = {
  "workflow.priceMinPoints": "7",
  "workflow.priceMaxPoints": "7000",
  "workflow.trialLimitMaxPerUser": "20",
  "workflow.commissionRate": "0.15",
  "workflow.maxGraphNodes": "20",
  "workflow.maxGraphModelNodes": "5",
  "workflow.maxLinearSteps": "8",
  "workflow.maxLinearModelNodes": "5",
  "workflow.maxConcurrentRunsPerUser": "5",
  "workflow.runTimeoutMinutes": "60",
  "workflow.nodeRetryMax": "1",
  "workflow.publishMaxPerDay": "0",
  "workflow.publishMaxTotal": "0",
  "workflow.publishLimitPolicyRef": "default-workflow-publish-limit"
};

const disabledValues = new Set(["false", "0", "off", "disabled", "no"]);

function rowId(row?: AppConfigRow) {
  return row?.id || row?._id || "";
}

function isDisabledValue(value: unknown) {
  if (value === false) return true;
  if (typeof value === "number") return value === 0;
  if (typeof value === "string") return disabledValues.has(value.trim().toLowerCase());
  return false;
}

function effectiveFeatureEnabled(row?: AppConfigRow) {
  if (!row || row.enabled === false) return true;
  return !isDisabledValue(row.value);
}

function featureStateLabel(row?: AppConfigRow) {
  if (!row) return "默认开启";
  if (row.enabled === false) return "配置停用，默认开启";
  return effectiveFeatureEnabled(row) ? "已开启" : "已关闭";
}

function toneClasses(tone: FeatureSwitch["tone"]) {
  const map = {
    cyan: "border-admin-cyan/40 bg-admin-cyan/10 text-admin-cyan",
    warm: "border-admin-warm/40 bg-admin-warm/10 text-admin-warm",
    rose: "border-admin-rose/40 bg-admin-rose/10 text-admin-rose",
    muted: "border-admin-line bg-white/5 text-admin-muted"
  };
  return map[tone];
}

function valueToText(value: unknown) {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function valueToBoolean(value: unknown, fallback = true) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return !disabledValues.has(value.trim().toLowerCase());
  return fallback;
}

function normalizeOverlayOpacity(value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0.58;
  return Math.min(Math.max(parsed, 0), 1);
}

function overlayOpacityPercent(value: unknown) {
  return `${Math.round(normalizeOverlayOpacity(value) * 100)}%`;
}

function rowsToBrandHomeDraft(rows: AppConfigRow[] = []) {
  const rowsByKey = new Map(rows.map((row) => [row.key, row]));
  return {
    ...EMPTY_BRAND_HOME_DRAFT,
    "brand.name": valueToText(rowsByKey.get("brand.name")?.value) || "seeFactory",
    "brand.logoUrl": valueToText(rowsByKey.get("brand.logoUrl")?.value) || "docs/logo.png",
    "brand.faviconUrl": valueToText(rowsByKey.get("brand.faviconUrl")?.value),
    "home.videoUrl": valueToText(rowsByKey.get("home.videoUrl")?.value),
    "home.posterUrl": valueToText(rowsByKey.get("home.posterUrl")?.value),
    "home.fallbackMode": valueToText(rowsByKey.get("home.fallbackMode")?.value) || "deep_motion_poster",
    "home.videoFixed": valueToBoolean(rowsByKey.get("home.videoFixed")?.value, true),
    "home.videoMuted": valueToBoolean(rowsByKey.get("home.videoMuted")?.value, true),
    "home.videoLoop": valueToBoolean(rowsByKey.get("home.videoLoop")?.value, true),
    "home.overlayOpacity": valueToText(rowsByKey.get("home.overlayOpacity")?.value) || "0.58",
    "home.mainCardOpacity": valueToText(rowsByKey.get("home.mainCardOpacity")?.value) || "0.46"
  };
}

function normalizeBrandHomeValue(key: BrandHomeConfigKey, value: string | boolean) {
  if (key === "home.videoFixed" || key === "home.videoMuted" || key === "home.videoLoop") return Boolean(value);
  if (key === "home.overlayOpacity" || key === "home.mainCardOpacity") return normalizeOverlayOpacity(value);
  return String(value || "").trim();
}

function rowsToCustomerDraft(rows: AppConfigRow[] = []) {
  const rowsByKey = new Map(rows.map((row) => [row.key, row]));
  return CUSTOMER_CONFIG_FIELDS.reduce<CustomerDraft>((draft, field) => {
    draft[field.key] = valueToText(rowsByKey.get(field.key)?.value);
    return draft;
  }, { ...EMPTY_CUSTOMER_DRAFT });
}

function rowsToFaqDraft(rows: AppConfigRow[] = []) {
  const row = rows.find((item) => item.key === "faq.items");
  const value = row?.value;
  if (!Array.isArray(value)) return DEFAULT_FAQ_DRAFT.map((item) => ({ ...item }));
  const list = value
    .map((item, index): FaqDraftItem => {
      const payload = item && typeof item === "object" ? item as Record<string, unknown> : {};
      return {
        question: valueToText(payload.question).trim(),
        answer: valueToText(payload.answer).trim(),
        category: valueToText(payload.category).trim() || "常见问题",
        sort: valueToText(payload.sort) || String(Math.max(10, 100 - index * 10)),
        enabled: payload.enabled !== false
      };
    })
    .filter((item) => item.question || item.answer);
  return list.length ? list : DEFAULT_FAQ_DRAFT.map((item) => ({ ...item }));
}

function normalizeFaqDraft(items: FaqDraft) {
  return items
    .map((item, index) => ({
      question: item.question.trim(),
      answer: item.answer.trim(),
      category: item.category.trim() || "常见问题",
      sort: Number.isFinite(Number(item.sort)) ? Number(item.sort) : Math.max(10, 100 - index * 10),
      enabled: item.enabled
    }))
    .filter((item) => item.question && item.answer);
}

function rowsToLegalDraft(rows: AppConfigRow[] = []) {
  const rowsByKey = new Map(rows.map((row) => [row.key, row]));
  return LEGAL_CONFIG_FIELDS.reduce<LegalDraft>((draft, field) => {
    draft[field.key] = valueToText(rowsByKey.get(field.key)?.value) || EMPTY_LEGAL_DRAFT[field.key];
    return draft;
  }, { ...EMPTY_LEGAL_DRAFT });
}

function rowsToWorkflowPolicyDraft(rows: AppConfigRow[] = []) {
  const rowsByKey = new Map(rows.map((row) => [row.key, row]));
  return WORKFLOW_POLICY_CONFIG_KEYS.reduce<WorkflowPolicyDraft>((draft, key) => {
    draft[key] = valueToText(rowsByKey.get(key)?.value) || EMPTY_WORKFLOW_POLICY_DRAFT[key];
    return draft;
  }, { ...EMPTY_WORKFLOW_POLICY_DRAFT });
}

function normalizeWorkflowPolicyValue(key: WorkflowPolicyConfigKey, value: string) {
  if (key === "workflow.publishLimitPolicyRef") {
    return value.trim() || EMPTY_WORKFLOW_POLICY_DRAFT[key];
  }

  const field = WORKFLOW_POLICY_FIELD_BY_KEY.get(key);
  const fallback = Number(EMPTY_WORKFLOW_POLICY_DRAFT[key]);
  const parsed = Number(value);
  const min = field?.min ?? 0;
  const max = field?.max ?? Number.POSITIVE_INFINITY;
  const normalized = Number.isFinite(parsed) ? parsed : fallback;
  const clamped = Math.min(Math.max(normalized, min), max);

  if (key === "workflow.commissionRate") return Number(clamped.toFixed(4));
  return Math.floor(clamped);
}

function normalizeWorkflowPolicyDraft(draft: WorkflowPolicyDraft) {
  const normalized = WORKFLOW_POLICY_CONFIG_KEYS.reduce<Record<WorkflowPolicyConfigKey, string | number>>((payload, key) => {
    payload[key] = normalizeWorkflowPolicyValue(key, draft[key]);
    return payload;
  }, {} as Record<WorkflowPolicyConfigKey, string | number>);

  const minPrice = Number(normalized["workflow.priceMinPoints"]);
  const maxPrice = Number(normalized["workflow.priceMaxPoints"]);
  if (maxPrice < minPrice) normalized["workflow.priceMaxPoints"] = minPrice;

  const maxGraphNodes = Number(normalized["workflow.maxGraphNodes"]);
  const maxGraphModelNodes = Number(normalized["workflow.maxGraphModelNodes"]);
  if (maxGraphModelNodes > maxGraphNodes) normalized["workflow.maxGraphModelNodes"] = maxGraphNodes;

  const maxLinearSteps = Number(normalized["workflow.maxLinearSteps"]);
  const maxLinearModelNodes = Number(normalized["workflow.maxLinearModelNodes"]);
  if (maxLinearModelNodes > maxLinearSteps) normalized["workflow.maxLinearModelNodes"] = maxLinearSteps;

  return normalized;
}

async function saveAppConfigValue(row: AppConfigRow | undefined, key: string, value: unknown) {
  const id = rowId(row);
  const payload = JSON.stringify({ key, value, enabled: true });
  if (id) {
    return apiRequest<AppConfigRow>(`/app-configs/${id}`, {
      method: "PATCH",
      body: payload
    });
  }
  return apiRequest<AppConfigRow>("/app-configs", {
    method: "POST",
    body: payload
  });
}

function totalOf(preview: SeedPreview | null, key: keyof SeedPreviewItem) {
  if (!preview) return 0;
  return Object.values(preview).reduce((sum, item) => sum + Number(item[key] || 0), 0);
}

export function AppConfigPage() {
  const { notify } = useFeedback();
  const queryClient = useQueryClient();
  const [importing, setImporting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [savingBrandHome, setSavingBrandHome] = useState(false);
  const [savingFeatureKey, setSavingFeatureKey] = useState("");
  const [savingWorkflowPolicy, setSavingWorkflowPolicy] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [savingFaq, setSavingFaq] = useState(false);
  const [savingLegal, setSavingLegal] = useState(false);
  const [brandHomeDraft, setBrandHomeDraft] = useState<BrandHomeDraft>(EMPTY_BRAND_HOME_DRAFT);
  const [workflowPolicyDraft, setWorkflowPolicyDraft] = useState<WorkflowPolicyDraft>(EMPTY_WORKFLOW_POLICY_DRAFT);
  const [customerDraft, setCustomerDraft] = useState<CustomerDraft>(EMPTY_CUSTOMER_DRAFT);
  const [faqDraft, setFaqDraft] = useState<FaqDraft>(() => DEFAULT_FAQ_DRAFT.map((item) => ({ ...item })));
  const [legalDraft, setLegalDraft] = useState<LegalDraft>(EMPTY_LEGAL_DRAFT);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preview, setPreview] = useState<SeedPreview | null>(null);

  const brandHomeQuery = useQuery({
    queryKey: ["app-config-brand-home"],
    queryFn: async () => {
      const [brand, home] = await Promise.all([
        apiRequest<Paged<AppConfigRow>>("/app-configs?page=1&pageSize=50&keyword=brand."),
        apiRequest<Paged<AppConfigRow>>("/app-configs?page=1&pageSize=50&keyword=home.")
      ]);
      return {
        list: [...(brand.list || []), ...(home.list || [])],
        page: 1,
        pageSize: 100,
        total: Number(brand.total || 0) + Number(home.total || 0),
        hasMore: Boolean(brand.hasMore || home.hasMore)
      } satisfies Paged<AppConfigRow>;
    }
  });

  const featureQuery = useQuery({
    queryKey: ["app-config-feature-switches"],
    queryFn: () => apiRequest<Paged<AppConfigRow>>("/app-configs?page=1&pageSize=50&keyword=feature.")
  });

  const workflowPolicyQuery = useQuery({
    queryKey: ["app-config-workflow-policy"],
    queryFn: () => apiRequest<Paged<AppConfigRow>>("/app-configs?page=1&pageSize=80&keyword=workflow.")
  });

  const customerQuery = useQuery({
    queryKey: ["app-config-customer-service"],
    queryFn: () => apiRequest<Paged<AppConfigRow>>("/app-configs?page=1&pageSize=50&keyword=customer.")
  });

  const faqQuery = useQuery({
    queryKey: ["app-config-faq-items"],
    queryFn: () => apiRequest<Paged<AppConfigRow>>("/app-configs?page=1&pageSize=50&keyword=faq.")
  });

  const legalQuery = useQuery({
    queryKey: ["app-config-legal-operator"],
    queryFn: () => apiRequest<Paged<AppConfigRow>>("/app-configs?page=1&pageSize=50&keyword=legal.")
  });

  const brandHomeRowsByKey = useMemo(() => {
    const rows = brandHomeQuery.data?.list || [];
    return new Map(rows.map((row) => [row.key, row]));
  }, [brandHomeQuery.data]);

  const featureRowsByKey = useMemo(() => {
    const rows = featureQuery.data?.list || [];
    return new Map(rows.map((row) => [row.key, row]));
  }, [featureQuery.data]);

  const workflowPolicyRowsByKey = useMemo(() => {
    const rows = workflowPolicyQuery.data?.list || [];
    return new Map(rows.map((row) => [row.key, row]));
  }, [workflowPolicyQuery.data]);

  const customerRowsByKey = useMemo(() => {
    const rows = customerQuery.data?.list || [];
    return new Map(rows.map((row) => [row.key, row]));
  }, [customerQuery.data]);

  const faqRowsByKey = useMemo(() => {
    const rows = faqQuery.data?.list || [];
    return new Map(rows.map((row) => [row.key, row]));
  }, [faqQuery.data]);

  const legalRowsByKey = useMemo(() => {
    const rows = legalQuery.data?.list || [];
    return new Map(rows.map((row) => [row.key, row]));
  }, [legalQuery.data]);

  useEffect(() => {
    if (brandHomeQuery.data) {
      setBrandHomeDraft(rowsToBrandHomeDraft(brandHomeQuery.data.list));
    }
  }, [brandHomeQuery.data]);

  useEffect(() => {
    if (customerQuery.data) {
      setCustomerDraft(rowsToCustomerDraft(customerQuery.data.list));
    }
  }, [customerQuery.data]);

  useEffect(() => {
    if (workflowPolicyQuery.data) {
      setWorkflowPolicyDraft(rowsToWorkflowPolicyDraft(workflowPolicyQuery.data.list));
    }
  }, [workflowPolicyQuery.data]);

  useEffect(() => {
    if (faqQuery.data) {
      setFaqDraft(rowsToFaqDraft(faqQuery.data.list));
    }
  }, [faqQuery.data]);

  useEffect(() => {
    if (legalQuery.data) {
      setLegalDraft(rowsToLegalDraft(legalQuery.data.list));
    }
  }, [legalQuery.data]);

  const updateBrandHomeDraft = (key: BrandHomeConfigKey, value: string | boolean) => {
    setBrandHomeDraft((current) => ({ ...current, [key]: value }));
  };

  const saveBrandHomeConfig = async () => {
    setSavingBrandHome(true);
    try {
      await Promise.all(
        BRAND_HOME_CONFIG_KEYS.map((key) =>
          saveAppConfigValue(brandHomeRowsByKey.get(key), key, normalizeBrandHomeValue(key, brandHomeDraft[key]))
        )
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["app-config-brand-home"] }),
        queryClient.invalidateQueries({ queryKey: ["resource"] })
      ]);
      notify({
        title: "品牌首页配置已保存",
        description: "用户端 /app/config 会返回最新品牌、Logo、首页视频和遮罩配置。",
        variant: "success"
      });
    } catch (error) {
      notify({
        title: "品牌首页配置保存失败",
        description: error instanceof Error ? error.message : "请稍后再试",
        variant: "danger"
      });
    } finally {
      setSavingBrandHome(false);
    }
  };

  const toggleFeature = async (feature: FeatureSwitch) => {
    const row = featureRowsByKey.get(feature.key);
    const nextEnabled = !effectiveFeatureEnabled(row);
    setSavingFeatureKey(feature.key);
    try {
      await saveAppConfigValue(row, feature.key, nextEnabled);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["app-config-feature-switches"] }),
        queryClient.invalidateQueries({ queryKey: ["resource"] })
      ]);
      notify({
        title: `${feature.title}${nextEnabled ? "已开启" : "已关闭"}`,
        description: "用户端入口和后端服务端拦截会按该开关同步生效。",
        variant: "success"
      });
    } catch (error) {
      notify({
        title: "运行开关保存失败",
        description: error instanceof Error ? error.message : "请稍后再试",
        variant: "danger"
      });
    } finally {
      setSavingFeatureKey("");
    }
  };

  const updateWorkflowPolicyDraft = (key: WorkflowPolicyConfigKey, value: string) => {
    setWorkflowPolicyDraft((current) => ({ ...current, [key]: value }));
  };

  const saveWorkflowPolicyConfig = async () => {
    const normalized = normalizeWorkflowPolicyDraft(workflowPolicyDraft);
    setSavingWorkflowPolicy(true);
    try {
      await Promise.all(
        WORKFLOW_POLICY_CONFIG_KEYS.map((key) =>
          saveAppConfigValue(workflowPolicyRowsByKey.get(key), key, normalized[key])
        )
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["app-config-workflow-policy"] }),
        queryClient.invalidateQueries({ queryKey: ["resource"] })
      ]);
      setWorkflowPolicyDraft(rowsToWorkflowPolicyDraft(WORKFLOW_POLICY_CONFIG_KEYS.map((key) => ({
        key,
        value: normalized[key],
        enabled: true
      }))));
      notify({
        title: "Workflow 发布策略已保存",
        description: "售价、抽佣、试运行、复杂度、并发、超时和重试限制已同步到 AppConfig。",
        variant: "success"
      });
    } catch (error) {
      notify({
        title: "Workflow 发布策略保存失败",
        description: error instanceof Error ? error.message : "请稍后再试",
        variant: "danger"
      });
    } finally {
      setSavingWorkflowPolicy(false);
    }
  };

  const updateCustomerDraft = (key: CustomerConfigKey, value: string) => {
    setCustomerDraft((current) => ({ ...current, [key]: value }));
  };

  const saveCustomerConfig = async () => {
    setSavingCustomer(true);
    try {
      await Promise.all(
        CUSTOMER_CONFIG_FIELDS.map((field) =>
          saveAppConfigValue(customerRowsByKey.get(field.key), field.key, customerDraft[field.key].trim())
        )
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["app-config-customer-service"] }),
        queryClient.invalidateQueries({ queryKey: ["resource"] })
      ]);
      notify({
        title: "客服配置已保存",
        description: "用户端客服弹窗会读取最新联系方式，支持复制、跳转和二维码预览。",
        variant: "success"
      });
    } catch (error) {
      notify({
        title: "客服配置保存失败",
        description: error instanceof Error ? error.message : "请稍后再试",
        variant: "danger"
      });
    } finally {
      setSavingCustomer(false);
    }
  };

  const updateFaqItem = (index: number, field: keyof FaqDraftItem, value: string | boolean) => {
    setFaqDraft((current) =>
      current.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item)
    );
  };

  const addFaqItem = () => {
    setFaqDraft((current) => [
      ...current,
      {
        ...EMPTY_FAQ_ITEM,
        sort: String(Math.max(10, 100 - current.length * 10))
      }
    ]);
  };

  const removeFaqItem = (index: number) => {
    setFaqDraft((current) => current.filter((_, itemIndex) => itemIndex !== index));
  };

  const moveFaqItem = (index: number, direction: -1 | 1) => {
    setFaqDraft((current) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      const currentItem = next[index];
      next[index] = next[nextIndex];
      next[nextIndex] = currentItem;
      return next.map((item, itemIndex) => ({ ...item, sort: String(Math.max(10, 100 - itemIndex * 10)) }));
    });
  };

  const saveFaqConfig = async () => {
    const normalized = normalizeFaqDraft(faqDraft);
    if (!normalized.length) {
      notify({
        title: "FAQ 至少需要一条完整问答",
        description: "请填写问题和答案后再保存，或使用默认问答作为兜底。",
        variant: "danger"
      });
      return;
    }
    setSavingFaq(true);
    try {
      await saveAppConfigValue(faqRowsByKey.get("faq.items"), "faq.items", normalized);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["app-config-faq-items"] }),
        queryClient.invalidateQueries({ queryKey: ["resource"] })
      ]);
      notify({
        title: "FAQ 配置已保存",
        description: "Dashboard 帮助中心会读取 /faqs 展示最新常见问题。",
        variant: "success"
      });
    } catch (error) {
      notify({
        title: "FAQ 配置保存失败",
        description: error instanceof Error ? error.message : "请稍后再试",
        variant: "danger"
      });
    } finally {
      setSavingFaq(false);
    }
  };

  const updateLegalDraft = (key: LegalConfigKey, value: string) => {
    setLegalDraft((current) => ({ ...current, [key]: value }));
  };

  const saveLegalConfig = async () => {
    setSavingLegal(true);
    try {
      await Promise.all(
        LEGAL_CONFIG_FIELDS.map((field) =>
          saveAppConfigValue(legalRowsByKey.get(field.key), field.key, legalDraft[field.key].trim() || EMPTY_LEGAL_DRAFT[field.key])
        )
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["app-config-legal-operator"] }),
        queryClient.invalidateQueries({ queryKey: ["resource"] })
      ]);
      notify({
        title: "法务主体配置已保存",
        description: "协议默认主体、联系邮箱、联系地址和适用法域已同步到 AppConfig。",
        variant: "success"
      });
    } catch (error) {
      notify({
        title: "法务主体配置保存失败",
        description: error instanceof Error ? error.message : "请稍后再试",
        variant: "danger"
      });
    } finally {
      setSavingLegal(false);
    }
  };

  const openPreview = async () => {
    setPreviewing(true);
    try {
      const data = await apiRequest<SeedPreview>("/bootstrap-configs/preview");
      setPreview(data);
      setPreviewOpen(true);
    } catch (error) {
      notify({
        title: "预览失败",
        description: error instanceof Error ? error.message : "请稍后再试",
        variant: "danger"
      });
    } finally {
      setPreviewing(false);
    }
  };

  const importSeed = async () => {
    setImporting(true);
    try {
      const data = await apiRequest<SeedPreview>("/bootstrap-configs/import", { method: "POST", body: "{}" });
      setPreview(data);
      await queryClient.invalidateQueries({ queryKey: ["resource"] });
      setPreviewOpen(false);
      notify({ title: "初始配置已导入", description: "品牌、首页视频、客服、协议和工具默认值已同步。", variant: "success" });
    } catch (error) {
      notify({
        title: "导入失败",
        description: error instanceof Error ? error.message : "请稍后再试",
        variant: "danger"
      });
    } finally {
      setImporting(false);
    }
  };

  const workflowPolicyPreview = normalizeWorkflowPolicyDraft(workflowPolicyDraft);
  const workflowCommissionPercent = `${Math.round(Number(workflowPolicyPreview["workflow.commissionRate"]) * 100)}%`;
  const workflowPriceRange = `${workflowPolicyPreview["workflow.priceMinPoints"]} - ${workflowPolicyPreview["workflow.priceMaxPoints"]} 点`;

  return (
    <>
      <section className="mb-4 rounded-lg border border-admin-line bg-admin-panel/85 p-4 shadow-glow sm:p-5">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-2 rounded-md border border-admin-blue/30 bg-admin-blue/10 px-2 py-1 text-xs font-medium text-admin-cyan">
              <ImageIcon size={13} />
              品牌首页
            </div>
            <h2 className="text-xl font-semibold text-admin-text">品牌与首页视觉</h2>
            <p className="mt-1 max-w-3xl text-sm text-admin-muted">
              这里维护用户端 /app/config 读取的品牌、Logo、首页固定背景视频和深色遮罩配置。首页视频建议走阿里云 OSS 或 CDN。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={brandHomeQuery.isFetching || savingBrandHome}
              onClick={() => void brandHomeQuery.refetch()}
            >
              <RefreshCw size={14} className={brandHomeQuery.isFetching ? "animate-spin" : ""} />
              刷新首页
            </Button>
            <Button size="sm" disabled={brandHomeQuery.isLoading || savingBrandHome} onClick={() => void saveBrandHomeConfig()}>
              {savingBrandHome ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
              {savingBrandHome ? "保存中" : "保存首页"}
            </Button>
          </div>
        </div>

        {brandHomeQuery.isError ? (
          <div className="mt-4 rounded-md border border-admin-rose/40 bg-admin-rose/10 px-3 py-2 text-sm text-admin-rose">
            品牌首页配置加载失败：{brandHomeQuery.error instanceof Error ? brandHomeQuery.error.message : "请稍后再试"}
          </div>
        ) : null}

        <div className="mt-4 grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
          <div className="grid gap-3 sm:grid-cols-2">
            {BRAND_HOME_INPUT_FIELDS.map((field) => (
              <label key={field.key} className={field.key === "home.overlayOpacity" || field.key === "home.mainCardOpacity" ? "sm:col-span-2" : ""}>
                <span className="text-sm font-medium text-admin-text">{field.label}</span>
                <Input
                  className="mt-2"
                  disabled={brandHomeQuery.isLoading || savingBrandHome}
                  value={String(brandHomeDraft[field.key] || "")}
                  placeholder={field.placeholder}
                  type={field.inputType || "text"}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  onChange={(event) => updateBrandHomeDraft(field.key, event.target.value)}
                />
                {field.key === "home.overlayOpacity" || field.key === "home.mainCardOpacity" ? (
                  <input
                    className="mt-3 h-2 w-full accent-admin-cyan"
                    disabled={brandHomeQuery.isLoading || savingBrandHome}
                    min={0}
                    max={1}
                    step={0.01}
                    type="range"
                    value={String(brandHomeDraft[field.key] || field.placeholder)}
                    onChange={(event) => updateBrandHomeDraft(field.key, event.target.value)}
                    aria-label={field.label}
                  />
                ) : null}
                <span className="mt-1 block text-xs leading-5 text-admin-muted">{field.help}</span>
              </label>
            ))}

            {BRAND_HOME_TOGGLE_FIELDS.map((field) => (
              <label key={field.key} className="flex items-start gap-3 rounded-md border border-admin-line bg-black/20 p-3">
                <input
                  className="mt-1 h-4 w-4 accent-admin-cyan"
                  type="checkbox"
                  disabled={brandHomeQuery.isLoading || savingBrandHome}
                  checked={Boolean(brandHomeDraft[field.key])}
                  onChange={(event) => updateBrandHomeDraft(field.key, event.target.checked)}
                />
                <span>
                  <span className="block text-sm font-medium text-admin-text">{field.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-admin-muted">{field.help}</span>
                </span>
              </label>
            ))}
          </div>

          <div className="rounded-lg border border-admin-line bg-black/20 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-admin-text">首页配置预览</div>
                <div className="mt-1 text-xs text-admin-muted">保存后由用户端 /app/config 返回。</div>
              </div>
              {brandHomeQuery.isFetching ? <Loader2 className="animate-spin text-admin-muted" size={17} /> : <MonitorPlay size={17} className="text-admin-cyan" />}
            </div>

            <div className="mt-4 rounded-lg border border-admin-line bg-[radial-gradient(circle_at_top,rgba(92,231,255,0.16),rgba(255,255,255,0.03)_45%,rgba(0,0,0,0.2))] p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-admin-line bg-black/30">
                  {String(brandHomeDraft["brand.logoUrl"] || "") ? (
                    <img src={String(brandHomeDraft["brand.logoUrl"])} alt="品牌 Logo 预览" className="h-full w-full object-contain" />
                  ) : (
                    <ImageIcon size={22} className="text-admin-muted" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-base font-semibold text-admin-text">{String(brandHomeDraft["brand.name"] || "seeFactory")}</div>
                  <div className="mt-1 truncate text-xs text-admin-muted">{String(brandHomeDraft["brand.logoUrl"] || "未配置 Logo")}</div>
                </div>
              </div>

              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <BrandHomePreviewItem
                  icon={<MonitorPlay size={14} />}
                  label="背景视频"
                  value={String(brandHomeDraft["home.videoUrl"] || "") ? "已配置" : "未配置"}
                />
                <BrandHomePreviewItem
                  icon={<ImageIcon size={14} />}
                  label="视频封面"
                  value={String(brandHomeDraft["home.posterUrl"] || "") ? "已配置" : "未配置"}
                />
                <BrandHomePreviewItem
                  icon={<SlidersHorizontal size={14} />}
                  label="遮罩透明度"
                  value={overlayOpacityPercent(brandHomeDraft["home.overlayOpacity"])}
                />
                <BrandHomePreviewItem
                  icon={<SlidersHorizontal size={14} />}
                  label="主卡片透明度"
                  value={overlayOpacityPercent(brandHomeDraft["home.mainCardOpacity"])}
                />
                <BrandHomePreviewItem
                  icon={<Power size={14} />}
                  label="背景位置"
                  value={Boolean(brandHomeDraft["home.videoFixed"]) ? "固定" : "跟随滚动"}
                />
                <BrandHomePreviewItem
                  icon={<Power size={14} />}
                  label="播放方式"
                  value={`${Boolean(brandHomeDraft["home.videoMuted"]) ? "静音" : "有声"} / ${Boolean(brandHomeDraft["home.videoLoop"]) ? "循环" : "不循环"}`}
                />
              </div>

              <div className="mt-4 rounded-md border border-admin-line bg-black/20 p-3 text-xs leading-5 text-admin-muted">
                {String(brandHomeDraft["home.fallbackMode"] || "deep_motion_poster")} · {String(brandHomeDraft["brand.faviconUrl"] || "H5 favicon 未配置")}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mb-4 rounded-lg border border-admin-line bg-admin-panel/85 p-4 shadow-glow sm:p-5">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-2 rounded-md border border-admin-cyan/30 bg-admin-cyan/10 px-2 py-1 text-xs font-medium text-admin-cyan">
              <ShieldCheck size={13} />
              运行开关
            </div>
            <h2 className="text-xl font-semibold text-admin-text">核心功能即时开关</h2>
            <p className="mt-1 max-w-3xl text-sm text-admin-muted">
              这里直接写入 AppConfig 的 feature key。后台服务端也会同步拦截，避免只隐藏入口但接口仍可调用。
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={featureQuery.isFetching}
            onClick={() => void featureQuery.refetch()}
          >
            <RefreshCw size={14} className={featureQuery.isFetching ? "animate-spin" : ""} />
            刷新开关
          </Button>
        </div>

        {featureQuery.isError ? (
          <div className="mt-4 rounded-md border border-admin-rose/40 bg-admin-rose/10 px-3 py-2 text-sm text-admin-rose">
            运行开关加载失败：{featureQuery.error instanceof Error ? featureQuery.error.message : "请稍后再试"}
          </div>
        ) : null}

        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {FEATURE_SWITCHES.map((feature) => {
            const row = featureRowsByKey.get(feature.key);
            const enabled = effectiveFeatureEnabled(row);
            const saving = savingFeatureKey === feature.key;
            return (
              <div key={feature.key} className="rounded-lg border border-admin-line bg-black/20 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className={`inline-flex h-9 w-9 items-center justify-center rounded-md border ${toneClasses(feature.tone)}`}>
                    <Power size={16} />
                  </div>
                  <span className={enabled ? "rounded-md border border-admin-cyan/30 bg-admin-cyan/10 px-2 py-1 text-xs text-admin-cyan" : "rounded-md border border-admin-rose/30 bg-admin-rose/10 px-2 py-1 text-xs text-admin-rose"}>
                    {featureStateLabel(row)}
                  </span>
                </div>
                <h3 className="mt-3 text-base font-semibold text-admin-text">{feature.title}</h3>
                <p className="mt-2 min-h-16 text-sm leading-6 text-admin-muted">{feature.description}</p>
                <div className="mt-4 text-xs text-admin-muted">{feature.key}</div>
                <Button
                  className="mt-3 w-full"
                  variant={enabled ? "secondary" : "default"}
                  disabled={saving || featureQuery.isLoading}
                  onClick={() => void toggleFeature(feature)}
                >
                  {saving ? <Loader2 className="animate-spin" size={15} /> : <Power size={15} />}
                  {saving ? "保存中" : enabled ? "关闭功能" : "开启功能"}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mb-4 rounded-lg border border-admin-line bg-admin-panel/85 p-4 shadow-glow sm:p-5">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-2 rounded-md border border-admin-warm/30 bg-admin-warm/10 px-2 py-1 text-xs font-medium text-admin-warm">
              <SlidersHorizontal size={13} />
              Workflow 策略
            </div>
            <h2 className="text-xl font-semibold text-admin-text">Workflow 发布策略</h2>
            <p className="mt-1 max-w-3xl text-sm text-admin-muted">
              这里维护闭源模板售价、平台抽佣、试运行次数、PC 画布复杂度、小程序线性链复杂度以及运行并发超时限制。保存后会写入 AppConfig 的 workflow.* key。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={workflowPolicyQuery.isFetching || savingWorkflowPolicy}
              onClick={() => void workflowPolicyQuery.refetch()}
            >
              <RefreshCw size={14} className={workflowPolicyQuery.isFetching ? "animate-spin" : ""} />
              刷新策略
            </Button>
            <Button size="sm" disabled={workflowPolicyQuery.isLoading || savingWorkflowPolicy} onClick={() => void saveWorkflowPolicyConfig()}>
              {savingWorkflowPolicy ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
              {savingWorkflowPolicy ? "保存中" : "保存策略"}
            </Button>
          </div>
        </div>

        {workflowPolicyQuery.isError ? (
          <div className="mt-4 rounded-md border border-admin-rose/40 bg-admin-rose/10 px-3 py-2 text-sm text-admin-rose">
            Workflow 发布策略加载失败：{workflowPolicyQuery.error instanceof Error ? workflowPolicyQuery.error.message : "请稍后再试"}
          </div>
        ) : null}

        <div className="mt-4 grid gap-4 xl:grid-cols-[1.35fr_0.65fr]">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {WORKFLOW_POLICY_FIELDS.map((field) => (
              <label key={field.key} className={field.key === "workflow.publishLimitPolicyRef" ? "sm:col-span-2 xl:col-span-3" : ""}>
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-admin-text">{field.label}</span>
                  <span className="rounded-md border border-admin-line bg-white/5 px-2 py-0.5 text-[11px] text-admin-muted">{field.group}</span>
                </span>
                <Input
                  className="mt-2"
                  disabled={workflowPolicyQuery.isLoading || savingWorkflowPolicy}
                  value={workflowPolicyDraft[field.key]}
                  placeholder={field.placeholder}
                  type={field.inputType || "number"}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  onChange={(event) => updateWorkflowPolicyDraft(field.key, event.target.value)}
                />
                {field.key === "workflow.commissionRate" ? (
                  <input
                    className="mt-3 h-2 w-full accent-admin-warm"
                    disabled={workflowPolicyQuery.isLoading || savingWorkflowPolicy}
                    min={0}
                    max={1}
                    step={0.01}
                    type="range"
                    value={String(workflowPolicyDraft[field.key] || field.placeholder)}
                    onChange={(event) => updateWorkflowPolicyDraft(field.key, event.target.value)}
                    aria-label={field.label}
                  />
                ) : null}
                <span className="mt-1 block text-xs leading-5 text-admin-muted">{field.help}</span>
              </label>
            ))}
          </div>

          <div className="rounded-lg border border-admin-line bg-black/20 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-admin-text">策略生效预览</div>
                <div className="mt-1 text-xs text-admin-muted">保存后由后端发布、购买和运行校验读取。</div>
              </div>
              {workflowPolicyQuery.isFetching ? <Loader2 className="animate-spin text-admin-muted" size={17} /> : <ShieldCheck size={17} className="text-admin-warm" />}
            </div>

            <div className="mt-4 grid gap-2">
              <WorkflowPolicyPreviewItem label="模板售价范围" value={workflowPriceRange} />
              <WorkflowPolicyPreviewItem label="平台抽佣" value={workflowCommissionPercent} />
              <WorkflowPolicyPreviewItem label="试运行次数上限" value={`${workflowPolicyPreview["workflow.trialLimitMaxPerUser"]} 次 / 用户`} />
              <WorkflowPolicyPreviewItem
                label="PC 画布复杂度"
                value={`${workflowPolicyPreview["workflow.maxGraphNodes"]} 节点 · ${workflowPolicyPreview["workflow.maxGraphModelNodes"]} 模型节点`}
              />
              <WorkflowPolicyPreviewItem
                label="小程序线性链"
                value={`${workflowPolicyPreview["workflow.maxLinearSteps"]} 步 · ${workflowPolicyPreview["workflow.maxLinearModelNodes"]} 模型节点`}
              />
              <WorkflowPolicyPreviewItem
                label="运行控制"
                value={`${workflowPolicyPreview["workflow.maxConcurrentRunsPerUser"]} 并发 · ${workflowPolicyPreview["workflow.runTimeoutMinutes"]} 分钟 · 重试 ${workflowPolicyPreview["workflow.nodeRetryMax"]} 次`}
              />
              <WorkflowPolicyPreviewItem
                label="发布数量限制"
                value={`每日 ${workflowPolicyPreview["workflow.publishMaxPerDay"] || 0} · 总计 ${workflowPolicyPreview["workflow.publishMaxTotal"] || 0}，0 表示不限制`}
              />
              <WorkflowPolicyPreviewItem label="发布频率策略" value={String(workflowPolicyPreview["workflow.publishLimitPolicyRef"])} />
            </div>

            <div className="mt-4 rounded-md border border-admin-line bg-white/5 p-3 text-xs leading-5 text-admin-muted">
              若输入值越界，保存时会自动归一化：最高售价不低于最低售价，模型节点数不超过总节点数，抽佣比例限制在 0 到 1。
            </div>
          </div>
        </div>
      </section>

      <section className="mb-4 rounded-lg border border-admin-line bg-admin-panel/80 p-4 shadow-glow sm:p-5">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-2 rounded-md border border-admin-cyan/30 bg-admin-cyan/10 px-2 py-1 text-xs font-medium text-admin-cyan">
              <HelpCircle size={13} />
              帮助中心 FAQ
            </div>
            <h2 className="text-xl font-semibold text-admin-text">常见问题配置</h2>
            <p className="mt-1 max-w-3xl text-sm text-admin-muted">
              这里维护 Dashboard 帮助中心读取的 `faq.items`。保存后由用户端 `GET /faqs` 返回，未启用或问答不完整的条目不会展示。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={faqQuery.isFetching || savingFaq}
              onClick={() => void faqQuery.refetch()}
            >
              <RefreshCw size={14} className={faqQuery.isFetching ? "animate-spin" : ""} />
              刷新 FAQ
            </Button>
            <Button variant="secondary" size="sm" disabled={faqQuery.isLoading || savingFaq} onClick={addFaqItem}>
              <Plus size={14} />
              新增问答
            </Button>
            <Button size="sm" disabled={faqQuery.isLoading || savingFaq} onClick={() => void saveFaqConfig()}>
              {savingFaq ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
              {savingFaq ? "保存中" : "保存 FAQ"}
            </Button>
          </div>
        </div>

        {faqQuery.isError ? (
          <div className="mt-4 rounded-md border border-admin-rose/40 bg-admin-rose/10 px-3 py-2 text-sm text-admin-rose">
            FAQ 配置加载失败：{faqQuery.error instanceof Error ? faqQuery.error.message : "请稍后再试"}
          </div>
        ) : null}

        <div className="mt-4 grid gap-3">
          {faqDraft.map((item, index) => (
            <div key={`${index}-${item.question || "empty"}`} className="rounded-lg border border-admin-line bg-black/20 p-4">
              <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="rounded-md border border-admin-cyan/30 bg-admin-cyan/10 px-2 py-1 text-xs font-medium text-admin-cyan">
                    FAQ #{index + 1}
                  </span>
                  <button
                    type="button"
                    className={item.enabled ? "rounded-md border border-admin-cyan/30 bg-admin-cyan/10 px-2 py-1 text-xs text-admin-cyan" : "rounded-md border border-admin-rose/30 bg-admin-rose/10 px-2 py-1 text-xs text-admin-rose"}
                    disabled={savingFaq || faqQuery.isLoading}
                    onClick={() => updateFaqItem(index, "enabled", !item.enabled)}
                  >
                    {item.enabled ? "已启用" : "已停用"}
                  </button>
                  <span className="text-xs text-admin-muted">保存到 AppConfig: faq.items</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" size="sm" disabled={index === 0 || savingFaq} onClick={() => moveFaqItem(index, -1)}>
                    <ArrowUp size={14} />
                    上移
                  </Button>
                  <Button variant="ghost" size="sm" disabled={index === faqDraft.length - 1 || savingFaq} onClick={() => moveFaqItem(index, 1)}>
                    <ArrowDown size={14} />
                    下移
                  </Button>
                  <Button variant="danger" size="sm" disabled={faqDraft.length <= 1 || savingFaq} onClick={() => removeFaqItem(index)}>
                    <Trash2 size={14} />
                    删除
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 lg:grid-cols-[0.8fr_0.45fr_0.25fr]">
                <label>
                  <span className="text-sm font-medium text-admin-text">问题</span>
                  <Input
                    className="mt-2"
                    disabled={faqQuery.isLoading || savingFaq}
                    value={item.question}
                    placeholder="例如：生成失败后点数如何处理？"
                    onChange={(event) => updateFaqItem(index, "question", event.target.value)}
                  />
                </label>
                <label>
                  <span className="text-sm font-medium text-admin-text">分类</span>
                  <Input
                    className="mt-2"
                    disabled={faqQuery.isLoading || savingFaq}
                    value={item.category}
                    placeholder="点数与任务"
                    onChange={(event) => updateFaqItem(index, "category", event.target.value)}
                  />
                </label>
                <label>
                  <span className="text-sm font-medium text-admin-text">排序</span>
                  <Input
                    className="mt-2"
                    disabled={faqQuery.isLoading || savingFaq}
                    value={item.sort}
                    placeholder="100"
                    type="number"
                    onChange={(event) => updateFaqItem(index, "sort", event.target.value)}
                  />
                </label>
              </div>
              <label className="mt-3 block">
                <span className="text-sm font-medium text-admin-text">答案</span>
                <textarea
                  className="focus-ring mt-2 min-h-24 w-full resize-y rounded-md border border-admin-line bg-black/20 px-3 py-2 text-sm leading-6 text-admin-text placeholder:text-admin-muted disabled:opacity-60"
                  disabled={faqQuery.isLoading || savingFaq}
                  value={item.answer}
                  placeholder="用中文清楚说明处理规则，避免暴露 provider、API Key 或内部成本价。"
                  onChange={(event) => updateFaqItem(index, "answer", event.target.value)}
                />
              </label>
            </div>
          ))}
        </div>

        <div className="mt-4 rounded-md border border-admin-line bg-white/5 p-3 text-xs leading-5 text-admin-muted">
          当前可展示 FAQ：{normalizeFaqDraft(faqDraft).filter((item) => item.enabled).length} 条。用户端会按排序值倒序展示，并隐藏停用或问答不完整的条目。
        </div>
      </section>

      <section className="mb-4 rounded-lg border border-admin-line bg-admin-panel/80 p-4 shadow-glow sm:p-5">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-2 rounded-md border border-admin-warm/30 bg-admin-warm/10 px-2 py-1 text-xs font-medium text-admin-warm">
              <MessageCircle size={13} />
              客服配置
            </div>
            <h2 className="text-xl font-semibold text-admin-text">用户端客服联系方式</h2>
            <p className="mt-1 max-w-3xl text-sm text-admin-muted">
              这里直接维护用户端客服弹窗读取的 AppConfig key。首版不做工单系统，只展示微信、Telegram、邮箱和二维码。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={customerQuery.isFetching || savingCustomer}
              onClick={() => void customerQuery.refetch()}
            >
              <RefreshCw size={14} className={customerQuery.isFetching ? "animate-spin" : ""} />
              刷新客服
            </Button>
            <Button size="sm" disabled={customerQuery.isLoading || savingCustomer} onClick={() => void saveCustomerConfig()}>
              {savingCustomer ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
              {savingCustomer ? "保存中" : "保存客服"}
            </Button>
          </div>
        </div>

        {customerQuery.isError ? (
          <div className="mt-4 rounded-md border border-admin-rose/40 bg-admin-rose/10 px-3 py-2 text-sm text-admin-rose">
            客服配置加载失败：{customerQuery.error instanceof Error ? customerQuery.error.message : "请稍后再试"}
          </div>
        ) : null}

        <div className="mt-4 grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
          <div className="grid gap-3 sm:grid-cols-2">
            {CUSTOMER_CONFIG_FIELDS.map((field) => (
              <label key={field.key} className={field.kind === "textarea" ? "sm:col-span-2" : ""}>
                <span className="text-sm font-medium text-admin-text">{field.label}</span>
                {field.kind === "textarea" ? (
                  <textarea
                    className="focus-ring mt-2 min-h-24 w-full resize-y rounded-md border border-admin-line bg-black/20 px-3 py-2 text-sm leading-6 text-admin-text placeholder:text-admin-muted disabled:opacity-60"
                    disabled={customerQuery.isLoading || savingCustomer}
                    value={customerDraft[field.key]}
                    placeholder={field.placeholder}
                    onChange={(event) => updateCustomerDraft(field.key, event.target.value)}
                  />
                ) : (
                  <Input
                    className="mt-2"
                    disabled={customerQuery.isLoading || savingCustomer}
                    value={customerDraft[field.key]}
                    placeholder={field.placeholder}
                    type={field.key === "customer.email" ? "email" : field.key === "customer.qrCodeUrl" ? "url" : "text"}
                    onChange={(event) => updateCustomerDraft(field.key, event.target.value)}
                  />
                )}
                <span className="mt-1 block text-xs leading-5 text-admin-muted">{field.help}</span>
              </label>
            ))}
          </div>

          <div className="rounded-lg border border-admin-line bg-black/20 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-admin-text">用户端展示预览</div>
                <div className="mt-1 text-xs text-admin-muted">保存后由 /customer-service 返回。</div>
              </div>
              {customerQuery.isFetching ? <Loader2 className="animate-spin text-admin-muted" size={17} /> : <QrCode size={17} className="text-admin-warm" />}
            </div>
            <div className="mt-4 space-y-3">
              <ContactPreview icon={<MessageCircle size={15} />} label="微信" value={customerDraft["customer.wechat"] || "未配置"} />
              <ContactPreview icon={<MessageCircle size={15} />} label="Telegram" value={customerDraft["customer.telegram"] || "未配置"} />
              <ContactPreview icon={<Mail size={15} />} label="邮箱" value={customerDraft["customer.email"] || "未配置"} />
              <ContactPreview icon={<QrCode size={15} />} label="二维码" value={customerDraft["customer.qrCodeUrl"] || "未配置"} muted={!customerDraft["customer.qrCodeUrl"]} />
            </div>
            <div className="mt-4 rounded-md border border-admin-line bg-white/5 p-3 text-sm leading-6 text-admin-muted">
              {customerDraft["customer.note"] || "未配置客服说明"}
            </div>
          </div>
        </div>
      </section>

      <section className="mb-4 rounded-lg border border-admin-line bg-admin-panel/80 p-4 shadow-glow sm:p-5">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-2 rounded-md border border-admin-cyan/30 bg-admin-cyan/10 px-2 py-1 text-xs font-medium text-admin-cyan">
              <ScrollText size={13} />
              法务主体
            </div>
            <h2 className="text-xl font-semibold text-admin-text">协议运营主体信息</h2>
            <p className="mt-1 max-w-3xl text-sm text-admin-muted">
              这里维护协议默认主体和联系方式。协议正文仍通过“协议”模块按版本编辑和发布。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={legalQuery.isFetching || savingLegal}
              onClick={() => void legalQuery.refetch()}
            >
              <RefreshCw size={14} className={legalQuery.isFetching ? "animate-spin" : ""} />
              刷新法务
            </Button>
            <Button size="sm" disabled={legalQuery.isLoading || savingLegal} onClick={() => void saveLegalConfig()}>
              {savingLegal ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
              {savingLegal ? "保存中" : "保存法务"}
            </Button>
          </div>
        </div>

        {legalQuery.isError ? (
          <div className="mt-4 rounded-md border border-admin-rose/40 bg-admin-rose/10 px-3 py-2 text-sm text-admin-rose">
            法务主体配置加载失败：{legalQuery.error instanceof Error ? legalQuery.error.message : "请稍后再试"}
          </div>
        ) : null}

        <div className="mt-4 grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
          <div className="grid gap-3 sm:grid-cols-2">
            {LEGAL_CONFIG_FIELDS.map((field) => (
              <label key={field.key} className={field.kind === "textarea" ? "sm:col-span-2" : ""}>
                <span className="text-sm font-medium text-admin-text">{field.label}</span>
                {field.kind === "textarea" ? (
                  <textarea
                    className="focus-ring mt-2 min-h-24 w-full resize-y rounded-md border border-admin-line bg-black/20 px-3 py-2 text-sm leading-6 text-admin-text placeholder:text-admin-muted disabled:opacity-60"
                    disabled={legalQuery.isLoading || savingLegal}
                    value={legalDraft[field.key]}
                    placeholder={field.placeholder}
                    onChange={(event) => updateLegalDraft(field.key, event.target.value)}
                  />
                ) : (
                  <Input
                    className="mt-2"
                    disabled={legalQuery.isLoading || savingLegal}
                    value={legalDraft[field.key]}
                    placeholder={field.placeholder}
                    type={field.inputType || "text"}
                    onChange={(event) => updateLegalDraft(field.key, event.target.value)}
                  />
                )}
                <span className="mt-1 block text-xs leading-5 text-admin-muted">{field.help}</span>
              </label>
            ))}
          </div>

          <div className="rounded-lg border border-admin-line bg-black/20 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-admin-text">协议页引用预览</div>
                <div className="mt-1 text-xs text-admin-muted">保存后由用户端 /app/config 返回。</div>
              </div>
              {legalQuery.isFetching ? <Loader2 className="animate-spin text-admin-muted" size={17} /> : <ScrollText size={17} className="text-admin-cyan" />}
            </div>
            <div className="mt-4 space-y-3">
              <LegalPreviewItem label="运营主体" value={legalDraft["legal.operatorName"] || EMPTY_LEGAL_DRAFT["legal.operatorName"]} />
              <LegalPreviewItem label="联系邮箱" value={legalDraft["legal.contactEmail"] || EMPTY_LEGAL_DRAFT["legal.contactEmail"]} />
              <LegalPreviewItem label="联系地址" value={legalDraft["legal.contactAddress"] || EMPTY_LEGAL_DRAFT["legal.contactAddress"]} />
              <LegalPreviewItem label="适用法域" value={legalDraft["legal.jurisdiction"] || EMPTY_LEGAL_DRAFT["legal.jurisdiction"]} />
            </div>
            <div className="mt-4 rounded-md border border-admin-line bg-white/5 p-3 text-xs leading-5 text-admin-muted">
              协议正文发布仍在“协议”模块完成；这里仅作为默认主体信息源，便于多端展示一致。
            </div>
          </div>
        </div>
      </section>

      <ResourcePage
        resourceOverride="app-configs"
        extraHeaderActions={
          <Button variant="secondary" size="sm" disabled={importing || previewing} onClick={openPreview}>
            {previewing ? <Loader2 className="animate-spin" size={14} /> : <DatabaseZap size={14} />}
            {previewing ? "预览中" : importing ? "导入中" : "导入初始配置"}
          </Button>
        }
      />
      {previewOpen ? (
        <div className="fixed inset-0 z-50 flex items-end bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:justify-center sm:p-6">
          <div className="max-h-[92vh] w-full overflow-hidden rounded-t-lg border border-admin-line bg-admin-panel2 shadow-glow sm:max-w-4xl sm:rounded-lg">
            <div className="flex items-start justify-between gap-3 border-b border-admin-line p-4 sm:p-5">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-admin-text">初始配置导入预览</h2>
                <p className="mt-1 text-sm text-admin-muted">导入只会补齐缺失项，不覆盖已有配置。导入后仍可在后台编辑、禁用或删除。</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setPreviewOpen(false)} aria-label="关闭预览">
                <X size={18} />
              </Button>
            </div>
            <div className="max-h-[calc(92vh-156px)] overflow-y-auto p-4 sm:p-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <SummaryCard label="将新增" value={totalOf(preview, "willCreate")} tone="cyan" />
                <SummaryCard label="将跳过" value={totalOf(preview, "willSkip")} tone="muted" />
                <SummaryCard label="将覆盖" value={totalOf(preview, "willOverwrite")} tone="warm" />
              </div>
              <div className="mt-4 overflow-hidden rounded-md border border-admin-line">
                <div className="grid grid-cols-[1.4fr_repeat(5,minmax(54px,1fr))] gap-0 border-b border-admin-line bg-white/5 px-3 py-2 text-xs text-admin-muted">
                  <span>模块</span>
                  <span className="text-right">现有</span>
                  <span className="text-right">待导入</span>
                  <span className="text-right">新增</span>
                  <span className="text-right">覆盖</span>
                  <span className="text-right">跳过</span>
                </div>
                {previewOrder.map((key) => {
                  const item = preview?.[key] || { existing: 0, incoming: 0, willCreate: 0, willOverwrite: 0, willSkip: 0 };
                  return (
                    <div key={key} className="grid grid-cols-[1.4fr_repeat(5,minmax(54px,1fr))] gap-0 border-b border-admin-line/70 px-3 py-2 text-sm last:border-b-0">
                      <span className="truncate text-admin-text">{previewLabels[key]}</span>
                      <span className="text-right text-admin-muted">{item.existing}</span>
                      <span className="text-right text-admin-muted">{item.incoming}</span>
                      <span className="text-right text-admin-cyan">{item.willCreate || 0}</span>
                      <span className="text-right text-admin-warm">{item.willOverwrite || 0}</span>
                      <span className="text-right text-admin-muted">{item.willSkip || 0}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col-reverse gap-2 border-t border-admin-line p-4 sm:flex-row sm:justify-end sm:p-5">
              <Button variant="secondary" disabled={importing} onClick={() => setPreviewOpen(false)}>
                暂不导入
              </Button>
              <Button disabled={importing} onClick={importSeed}>
                {importing ? <Loader2 className="animate-spin" size={16} /> : <DatabaseZap size={16} />}
                {importing ? "导入中" : "确认导入"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function SummaryCard({ label, value, tone }: { label: string; value: number; tone: "cyan" | "warm" | "muted" }) {
  const toneClass = tone === "cyan" ? "text-admin-cyan" : tone === "warm" ? "text-admin-warm" : "text-admin-muted";
  return (
    <div className="rounded-md border border-admin-line bg-black/20 p-3">
      <div className="text-xs text-admin-muted">{label}</div>
      <div className={`mt-2 text-2xl font-semibold ${toneClass}`}>{value}</div>
    </div>
  );
}

function ContactPreview({ icon, label, value, muted = false }: { icon: ReactNode; label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-admin-line bg-white/[0.03] px-3 py-2">
      <span className={muted ? "text-admin-muted" : "text-admin-cyan"}>{icon}</span>
      <span className="w-20 shrink-0 text-xs text-admin-muted">{label}</span>
      <span className={muted ? "min-w-0 flex-1 truncate text-sm text-admin-muted" : "min-w-0 flex-1 truncate text-sm text-admin-text"}>
        {value}
      </span>
    </div>
  );
}

function LegalPreviewItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-admin-line bg-white/[0.03] p-3">
      <div className="text-xs text-admin-muted">{label}</div>
      <div className="mt-2 break-words text-sm font-medium leading-6 text-admin-text">{value}</div>
    </div>
  );
}

function WorkflowPolicyPreviewItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-admin-line bg-white/[0.03] p-3">
      <div className="text-xs text-admin-muted">{label}</div>
      <div className="mt-2 break-words text-sm font-medium leading-6 text-admin-text">{value}</div>
    </div>
  );
}

function BrandHomePreviewItem({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-md border border-admin-line bg-white/[0.03] p-3">
      <div className="flex items-center gap-2 text-xs text-admin-muted">
        <span className="text-admin-cyan">{icon}</span>
        {label}
      </div>
      <div className="mt-2 truncate text-sm font-medium text-admin-text">{value}</div>
    </div>
  );
}
