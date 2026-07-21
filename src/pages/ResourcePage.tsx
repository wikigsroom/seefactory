import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Activity, CheckCircle2, Coins, Download, Eye, KeyRound, Pencil, Plus, RefreshCw, RotateCcw, SlidersHorizontal, Trash2, Undo2, X, XCircle } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, downloadExportTask, type AdminApiError, type ExportTask, type Paged } from "../lib/api";
import { formatDate } from "../lib/utils";
import { sanitizeAdminText, stringifyAdminValue } from "../lib/textSanitizer";
import { resourceTitles } from "../data/navigation";
import { DataTable } from "../components/DataTable";
import { DetailModal } from "../components/DetailModal";
import { useFeedback } from "../components/FeedbackProvider";
import { Input } from "../components/ui/input";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";

type Row = Record<string, unknown>;

type BulkActionResult = {
  matchedCount: number;
  modifiedCount: number;
  items?: unknown[];
};

type AdminUploadPolicy = {
  uploadUrl: string;
  publicUrl: string;
  fields: Record<string, string | number | boolean>;
  uploadMode?: string;
  httpMethod?: string;
  headers?: Record<string, string>;
};

type FieldConfig = {
  key: string;
  label: string;
  type?: "text" | "number" | "boolean" | "textarea" | "json" | "array" | "select" | "multi-select" | "logo-upload";
  placeholder?: string;
  options?: FieldOption[];
  source?: FieldSourceKey;
  readOnly?: boolean;
  helperText?: string;
};

type FieldOption = {
  label: string;
  value: string;
};

type FieldSourceKey =
  | "users"
  | "tools"
  | "tool-categories"
  | "providers"
  | "provider-models"
  | "models"
  | "components"
  | "agents"
  | "workflows"
  | "workflow-versions"
  | "case-contents"
  | "workflow-purchases"
  | "workflow-runs"
  | "generation-tasks"
  | "works";

type SortOrder = "asc" | "desc";

const activeStatusOptions: FieldOption[] = [
  { label: "启用", value: "active" },
  { label: "停用", value: "disabled" }
];

const enabledStatusOptions: FieldOption[] = [
  { label: "测试中", value: "testing" },
  { label: "已启用", value: "enabled" },
  { label: "已停用", value: "disabled" },
  { label: "失败", value: "failed" }
];

const modelStatusFieldOptions: FieldOption[] = [
  { label: "已上线", value: "online" },
  { label: "测试中", value: "testing" },
  { label: "已下线", value: "offline" }
];

const providerModelStatusFieldOptions: FieldOption[] = [
  { label: "映射后上线", value: "online" },
  { label: "映射后测试", value: "testing" },
  { label: "映射后下线", value: "offline" }
];

const authProviderOptions: FieldOption[] = [
  { label: "微信小程序", value: "wechat" },
  { label: "Telegram Mini App", value: "telegram" },
  { label: "支付宝小程序", value: "alipay" },
  { label: "抖音小程序", value: "douyin" },
  { label: "QQ 小程序", value: "qq" },
  { label: "Google 登录", value: "google" },
  { label: "X 登录", value: "x" },
  { label: "邮箱", value: "email" }
];

const agreementTypeOptions: FieldOption[] = [
  { label: "用户服务协议", value: "user" },
  { label: "隐私政策", value: "privacy" },
  { label: "生成内容协议", value: "creation" },
  { label: "代理协议", value: "agent" }
];

const agreementStatusOptions: FieldOption[] = [
  { label: "草稿", value: "draft" },
  { label: "已发布", value: "published" },
  { label: "已归档", value: "archived" }
];

const paymentProviderOptions: FieldOption[] = [
  { label: "微信支付", value: "wechat" },
  { label: "支付宝", value: "alipay" },
  { label: "抖音支付", value: "douyin" },
  { label: "QQ 支付", value: "qq" },
  { label: "Telegram Stars", value: "telegram_stars" },
  { label: "Crypto Bridge", value: "crypto_bridge" }
];

const clientRuntimeOptions: FieldOption[] = [
  { label: "微信小程序", value: "wechat-miniapp" },
  { label: "支付宝小程序", value: "alipay-miniapp" },
  { label: "抖音小程序", value: "douyin-miniapp" },
  { label: "QQ 小程序", value: "qq-miniapp" },
  { label: "Telegram Mini App", value: "telegram-tma" },
  { label: "H5 Google", value: "h5-google" },
  { label: "H5 X", value: "h5-x" },
  { label: "H5 Crypto", value: "h5-crypto" },
  { label: "H5 邮箱", value: "h5-email" }
];

const toolFieldOptions: FieldOption[] = [
  { label: "提示词", value: "prompt" },
  { label: "风格", value: "style" },
  { label: "画面比例", value: "ratio" },
  { label: "分辨率", value: "resolution" },
  { label: "模型", value: "model" },
  { label: "视频时长", value: "duration" },
  { label: "单素材上传", value: "upload" },
  { label: "多素材上传", value: "multiUpload" }
];

const newapiProviderOptions: FieldOption[] = [
  { label: "NewAPI / QuantumNous 兼容", value: "newapi" },
  { label: "OpenAI Compatible", value: "openai-compatible" }
];

const nodeTypeOptions: FieldOption[] = [
  { label: "文本到文本", value: "text_to_text" },
  { label: "图片到文本", value: "image_to_text" },
  { label: "文本到图片", value: "text_to_image" },
  { label: "文本到视频", value: "text_to_video" },
  { label: "图片到视频", value: "image_to_video" }
];

const capabilityOptions: FieldOption[] = [
  { label: "图片生成", value: "image.generate" },
  { label: "视频生成", value: "video.generate" },
  { label: "图片生成视频", value: "video.image.animate" },
  { label: "文本对话", value: "text.dialogue" },
  { label: "视觉理解", value: "vision.describe" }
];

const modalityOptions: FieldOption[] = [
  { label: "图片", value: "image" },
  { label: "视频", value: "video" },
  { label: "文本", value: "text" },
  { label: "音频", value: "audio" },
  { label: "工具/通用", value: "utility" }
];

const componentCategoryOptions: FieldOption[] = [
  { label: "图像", value: "image" },
  { label: "视频", value: "video" },
  { label: "音频", value: "audio" },
  { label: "通用", value: "utility" },
  { label: "输入", value: "input" },
  { label: "输出", value: "output" },
  { label: "控制", value: "control" },
  { label: "模型", value: "model" },
  { label: "媒体", value: "media" },
  { label: "布局", value: "layout" }
];

const chainOptions: FieldOption[] = [
  { label: "TRON", value: "TRON" },
  { label: "Base", value: "Base" },
  { label: "TON", value: "TON" },
  { label: "Ethereum", value: "Ethereum" },
  { label: "BSC", value: "BSC" },
  { label: "Polygon", value: "Polygon" },
  { label: "Arbitrum", value: "Arbitrum" },
  { label: "Optimism", value: "Optimism" }
];

const stableTokenOptions: FieldOption[] = [
  { label: "USDT", value: "USDT" },
  { label: "USDC", value: "USDC" }
];

const workflowLicenseOptions: FieldOption[] = [
  { label: "开源免费", value: "open_free" },
  { label: "闭源付费", value: "closed_paid" }
];

const workflowVisibilityOptions: FieldOption[] = [
  { label: "公开展示", value: "listed" },
  { label: "隐藏", value: "hidden" },
  { label: "禁用", value: "disabled" }
];

const workflowEditorModeOptions: FieldOption[] = [
  { label: "PC 专业画布", value: "graph" },
  { label: "小程序线性链", value: "linear" }
];

const workflowRunStatusOptions: FieldOption[] = [
  { label: "排队中", value: "queued" },
  { label: "处理中", value: "processing" },
  { label: "成功", value: "success" },
  { label: "失败", value: "failed" },
  { label: "已取消", value: "canceled" },
  { label: "已跳过", value: "skipped" }
];

const workflowIncomeStatusOptions: FieldOption[] = [
  { label: "冻结中", value: "frozen" },
  { label: "可用", value: "available" }
];

const bridgeCurrencyOptions: FieldOption[] = [
  { label: "USDT TRC20", value: "USDTTRC" },
  { label: "USDC Base", value: "USDCBASE" },
  { label: "USDT TON", value: "USDTTON" },
  { label: "USDT ERC20", value: "USDTERC" },
  { label: "USDC ERC20", value: "USDCERC" },
  { label: "USDT BSC", value: "USDTBSC" },
  { label: "USDC BSC", value: "USDCBSC" },
  { label: "USDT Polygon", value: "USDTMATIC" },
  { label: "USDC Polygon", value: "USDCMATIC" },
  { label: "USDT Arbitrum", value: "USDTARB" },
  { label: "USDC Arbitrum", value: "USDCARB" },
  { label: "USDT Optimism", value: "USDTOP" },
  { label: "USDC Optimism", value: "USDCOP" }
];

const readonlyResources = new Set([
  "audit-logs",
  "export-tasks",
  "credit-transactions",
  "payment-orders",
  "payment/crypto-orders",
  "payment/telegram-stars-orders",
  "wallet-withdrawals",
  "commission-records",
  "provider-jobs",
  "workflow-purchases",
  "workflow-creator-income",
  "workflow-runs",
  "workflow-run-nodes",
  "workflow-manifests",
  "generation-quotes"
]);

const noCreateEditResources = new Set([
  ...readonlyResources,
  "assets",
  "works",
  "generation-tasks",
  "generation-quotes",
  "provider-models",
  "workflow-purchases",
  "workflow-creator-income",
  "workflow-runs",
  "workflow-run-nodes",
  "workflow-manifests"
]);

const noDeleteRestoreResources = new Set([
  "audit-logs",
  "export-tasks",
  "credit-transactions",
  "generation-tasks",
  "generation-quotes",
  "payment-orders",
  "payment/crypto-orders",
  "payment/telegram-stars-orders",
  "gallery-works",
  "wallet-withdrawals",
  "workflow-purchases",
  "workflow-creator-income",
  "workflow-runs",
  "workflow-run-nodes",
  "workflow-manifests"
]);

const noCreateResources = new Set([
  ...noCreateEditResources,
  "gallery-works"
]);

const resourceFields: Record<string, FieldConfig[]> = {
  users: [
    { key: "nickname", label: "昵称" },
    { key: "email", label: "邮箱" },
    { key: "phone", label: "手机号" },
    { key: "status", label: "状态", type: "select", options: activeStatusOptions },
    { key: "creditBalance", label: "点数余额", type: "number" },
    { key: "creditFrozenBalance", label: "冻结点数", type: "number" },
    { key: "remark", label: "备注", type: "textarea" }
  ],
  "auth-identities": [
    { key: "userId", label: "用户", type: "select", source: "users" },
    { key: "provider", label: "平台", type: "select", options: authProviderOptions },
    { key: "providerUserId", label: "平台用户 ID" },
    { key: "appId", label: "应用 ID" },
    { key: "unionId", label: "Union ID" },
    { key: "nickname", label: "平台昵称" },
    { key: "avatarUrl", label: "平台头像 URL" },
    { key: "setPrimary", label: "设为主身份", type: "boolean" }
  ],
  tools: [
    { key: "toolKey", label: "工具 Key" },
    { key: "name", label: "名称" },
    { key: "category", label: "分类", type: "select", source: "tool-categories" },
    { key: "description", label: "描述", type: "textarea" },
    { key: "icon", label: "图标" },
    { key: "cost", label: "消耗点数", type: "number" },
    { key: "fields", label: "字段", type: "multi-select", options: toolFieldOptions, placeholder: "选择用户端表单字段" },
    { key: "modes", label: "模式 JSON", type: "json", placeholder: "[{\"modeKey\":\"text_to_image\",\"outputType\":\"image\",\"fields\":[\"prompt\"],\"assetSlots\":[]}]" },
    { key: "assetSlots", label: "素材槽位 JSON", type: "json", placeholder: "[{\"slotKey\":\"reference_image\",\"label\":\"参考图\",\"type\":\"image\",\"required\":true,\"maxCount\":1}]" },
    { key: "outputTypes", label: "输出类型", type: "array", placeholder: "image, video" },
    { key: "homeTabs", label: "首页 Tab", type: "array", placeholder: "recommended, ai_image, ai_video" },
    { key: "homeRecommended", label: "首页推荐", type: "boolean" },
    { key: "homeSort", label: "首页排序", type: "number" },
    { key: "searchKeywords", label: "搜索关键词", type: "array", placeholder: "生图, 图生视频, 首尾帧" },
    { key: "options", label: "选项 JSON", type: "json", placeholder: "{\"ratios\":[\"1:1\",\"9:16\"],\"resolutions\":[\"1024x1024\",\"1024x1792\"],\"ratioResolutionMap\":{\"1:1\":[\"1024x1024\"],\"9:16\":[\"1024x1792\"]},\"models\":[\"平台模型modelKey\"]}" },
    { key: "featured", label: "推荐", type: "boolean" },
    { key: "enabled", label: "启用", type: "boolean" },
    { key: "sort", label: "排序", type: "number" }
  ],
  "tool-categories": [
    { key: "key", label: "分类 Key" },
    { key: "name", label: "分类名称" },
    { key: "enabled", label: "启用", type: "boolean" },
    { key: "sort", label: "排序", type: "number" }
  ],
  "prompt-cases": [
    { key: "title", label: "标题" },
    { key: "coverUrl", label: "封面 URL" },
    { key: "outputUrl", label: "结果 URL" },
    { key: "toolKey", label: "工具", type: "select", source: "tools" },
    { key: "category", label: "分类", type: "select", source: "tool-categories" },
    { key: "prompt", label: "完整提示词", type: "textarea" },
    { key: "params", label: "参数 JSON", type: "json" },
    { key: "tags", label: "标签", type: "array" },
    { key: "public", label: "公开", type: "boolean" },
    { key: "sort", label: "排序", type: "number" }
  ],
  "app-configs": [
    { key: "key", label: "配置 Key" },
    { key: "value", label: "配置值 JSON/文本", type: "json" },
    { key: "enabled", label: "启用", type: "boolean" }
  ],
  "credit-rules": [
    { key: "key", label: "规则 Key" },
    { key: "value", label: "规则值 JSON", type: "json", placeholder: '{"newUserGrantPoints":70,"generationFailureRollback":true}' },
    { key: "enabled", label: "启用", type: "boolean" }
  ],
  "recharge-settings": [
    { key: "key", label: "配置 Key" },
    { key: "value", label: "充值配置 JSON", type: "json", placeholder: '{"minAmountCents":100,"allowCustomAmount":true}' },
    { key: "enabled", label: "启用", type: "boolean" }
  ],
  agreements: [
    { key: "type", label: "类型", type: "select", options: agreementTypeOptions },
    { key: "title", label: "标题" },
    { key: "version", label: "版本" },
    { key: "contentMarkdown", label: "正文 Markdown", type: "textarea" },
    { key: "status", label: "状态", type: "select", options: agreementStatusOptions },
    { key: "externalUrl", label: "外部链接" }
  ],
  "payment-providers": [
    { key: "key", label: "渠道 Key" },
    { key: "name", label: "名称" },
    { key: "provider", label: "Provider", type: "select", options: paymentProviderOptions },
    { key: "clientRuntimeScope", label: "运行端范围", type: "multi-select", options: clientRuntimeOptions },
    { key: "enabled", label: "启用", type: "boolean" },
    { key: "sort", label: "排序", type: "number" },
    { key: "configEncrypted", label: "配置 JSON", type: "json" }
  ],
  "newapi-providers": [
    { key: "key", label: "渠道 Key" },
    { key: "name", label: "名称" },
    { key: "provider", label: "Provider", type: "select", options: newapiProviderOptions },
    { key: "enabled", label: "启用", type: "boolean" },
    { key: "sort", label: "轮换顺序", type: "number" },
    { key: "maxAttempts", label: "最大尝试", type: "number" },
    { key: "configEncrypted", label: "配置 JSON", type: "json" }
  ],
  providers: [
    { key: "providerKey", label: "供应方标识" },
    { key: "name", label: "名称" },
    { key: "endpointBaseUrl", label: "接口地址" },
    { key: "logoUrl", label: "渠道 Logo", type: "logo-upload", placeholder: "上传渠道 Logo，未填则用户端显示默认图标" },
    { key: "apiKey", label: "接口密钥", placeholder: "编辑时留空则不修改" },
    { key: "status", label: "状态", type: "select", options: enabledStatusOptions },
    { key: "weight", label: "权重", type: "number" },
    { key: "priority", label: "优先级", type: "number" },
    { key: "settings", label: "高级设置 JSON", type: "json", placeholder: "{\"modelsEndpoint\":\"/v1/models\"}" },
    { key: "modelMapping", label: "模型映射 JSON", type: "json" }
  ],
  "provider-models": [
    { key: "status", label: "状态", type: "select", options: providerModelStatusFieldOptions },
    { key: "modelKey", label: "模型标识", readOnly: true, helperText: "按供应方和上游模型自动生成，避免手填错误。" },
    { key: "name", label: "模型名称" },
    { key: "logoUrl", label: "模型 Logo", type: "logo-upload", placeholder: "可选，留空继承渠道 Logo" },
    { key: "nodeType", label: "基础节点类型", type: "select", options: nodeTypeOptions },
    { key: "capabilityKey", label: "能力标识", type: "select", options: capabilityOptions },
    { key: "modality", label: "输出模态", type: "select", options: modalityOptions },
    { key: "priceCents", label: "价格（分）", type: "number" },
    { key: "latencyMs", label: "延迟估计（ms）", type: "number" },
    { key: "publicName", label: "用户端渠道名称", helperText: "仅展示给用户，不暴露供应方或上游模型标识。" },
    { key: "publicVisible", label: "用户端可见", type: "boolean", helperText: "关闭后完全隐藏；开启但不可选时，用户端显示置灰状态。" },
    { key: "publicEnabled", label: "用户端可选", type: "boolean" },
    { key: "qualityLabel", label: "质量标签", placeholder: "例如：快速、高清、专业" },
    { key: "publicSort", label: "用户端排序", type: "number" },
    { key: "schema", label: "结构配置 JSON", type: "json" }
  ],
  models: [
    { key: "modelKey", label: "模型标识" },
    { key: "name", label: "模型名称" },
    { key: "logoUrl", label: "模型 Logo", type: "logo-upload", placeholder: "可选，留空继承渠道 Logo；没有渠道 Logo 时用户端显示默认图标" },
    { key: "modality", label: "输出模态", type: "select", options: modalityOptions },
    { key: "provider", label: "供应方", type: "select", source: "providers" },
    { key: "upstreamModelName", label: "上游模型", type: "select", source: "provider-models" },
    { key: "capabilityKey", label: "能力标识", type: "select", options: capabilityOptions },
    { key: "nodeType", label: "基础节点类型", type: "select", options: nodeTypeOptions },
    { key: "priceCents", label: "价格（分）", type: "number" },
    { key: "latencyMs", label: "延迟估计（ms）", type: "number" },
    { key: "publicName", label: "用户端渠道名称", helperText: "仅展示给用户，不暴露供应方或上游模型标识。" },
    { key: "publicVisible", label: "用户端可见", type: "boolean", helperText: "关闭后完全隐藏；开启但不可选时，用户端显示置灰状态。" },
    { key: "publicEnabled", label: "用户端可选", type: "boolean" },
    { key: "qualityLabel", label: "质量标签", placeholder: "例如：快速、高清、专业" },
    { key: "pricingVersion", label: "价格版本", type: "number", readOnly: true, helperText: "修改价格时由服务端自动递增。" },
    { key: "publicSort", label: "用户端排序", type: "number" },
    { key: "status", label: "状态", type: "select", options: modelStatusFieldOptions },
    { key: "schema", label: "结构配置 JSON", type: "json" }
  ],
  components: [
    { key: "componentKey", label: "组件 Key" },
    { key: "label", label: "名称" },
    { key: "displayName", label: "展示名称" },
    { key: "category", label: "分类", type: "select", options: componentCategoryOptions },
    { key: "description", label: "说明", type: "textarea" },
    { key: "modelKey", label: "绑定模型", type: "select", source: "models" },
    { key: "enabled", label: "启用", type: "boolean" },
    { key: "supportedPlatforms", label: "支持运行端", type: "multi-select", options: clientRuntimeOptions },
    { key: "allowedInLinear", label: "允许小程序线性链", type: "boolean" },
    { key: "allowedPublishModes", label: "允许发布模式", type: "multi-select", options: workflowLicenseOptions },
    { key: "ratioResolutionMap", label: "比例分辨率映射 JSON", type: "json", placeholder: "{\"1:1\":[\"512x512\",\"1024x1024\"]}" },
    { key: "videoQualityOptions", label: "视频精度选项", type: "array", placeholder: "480P,720P,1080P" },
    { key: "timeoutSeconds", label: "超时时间（秒）", type: "number" },
    { key: "retryPolicy", label: "重试策略 JSON", type: "json", placeholder: "{\"maxRetries\":1}" },
    { key: "inputSchema", label: "输入 Schema", type: "json" },
    { key: "outputSchema", label: "输出 Schema", type: "json" },
    { key: "uiSchema", label: "UI Schema", type: "json" }
  ],
  "crypto-acquiring-settings": [
    { key: "key", label: "线路 Key" },
    { key: "chainName", label: "公链", type: "select", options: chainOptions },
    { key: "token", label: "稳定币", type: "select", options: stableTokenOptions },
    { key: "payCurrency", label: "Provider 币种", type: "select", options: bridgeCurrencyOptions },
    { key: "enabled", label: "启用", type: "boolean" },
    { key: "priority", label: "优先级", type: "number" },
    { key: "sort", label: "排序", type: "number" },
    { key: "remark", label: "备注", type: "textarea" }
  ],
  agents: [
    { key: "userId", label: "用户", type: "select", source: "users" },
    { key: "inviteCode", label: "邀请码" },
    { key: "level", label: "等级", type: "number" },
    { key: "status", label: "状态", type: "select", options: activeStatusOptions },
    { key: "commissionRate", label: "一级佣金比例", type: "number" },
    { key: "secondCommissionRate", label: "二级佣金比例", type: "number" }
  ],
  "agent-relations": [
    { key: "userId", label: "用户", type: "select", source: "users" },
    { key: "agentId", label: "代理", type: "select", source: "agents" },
    { key: "inviteCode", label: "邀请码" },
    { key: "status", label: "状态", type: "select", options: activeStatusOptions }
  ],
  "gallery-works": [
    { key: "galleryTitle", label: "广场标题" },
    { key: "gallerySummary", label: "广场摘要", type: "textarea" },
    { key: "galleryFeatured", label: "精选", type: "boolean" },
    { key: "gallerySort", label: "排序", type: "number" },
    { key: "downloadEnabled", label: "允许下载", type: "boolean" }
  ],
  workflows: [
    { key: "userId", label: "作者用户", type: "select", source: "users" },
    { key: "title", label: "标题" },
    { key: "description", label: "描述", type: "textarea" },
    { key: "coverUrl", label: "封面 URL" },
    { key: "editorMode", label: "编辑模式", type: "select", options: workflowEditorModeOptions },
    { key: "status", label: "状态", type: "select", options: [
      { label: "草稿", value: "draft" },
      { label: "已发布", value: "published" },
      { label: "已归档", value: "archived" }
    ] },
    { key: "latestVersionId", label: "最新发布版本", type: "select", source: "workflow-versions" },
    { key: "lineageSourceWorkflowVersionId", label: "衍生来源版本", type: "select", source: "workflow-versions" },
    { key: "isImportedFromSeeflow", label: "来自 .seeflow 导入", type: "boolean" },
    { key: "graph", label: "Graph JSON", type: "json", placeholder: "{\"schemaVersion\":\"seeFactory.workflow.v1\",\"nodes\":[],\"edges\":[]}" }
  ],
  "workflow-versions": [
    { key: "workflowId", label: "所属 Workflow", type: "select", source: "workflows" },
    { key: "userId", label: "作者用户", type: "select", source: "users" },
    { key: "version", label: "版本号", type: "number" },
    { key: "title", label: "标题" },
    { key: "summary", label: "摘要", type: "textarea" },
    { key: "coverUrl", label: "封面 URL" },
    { key: "category", label: "分类" },
    { key: "tags", label: "标签", type: "array" },
    { key: "licenseMode", label: "授权模式", type: "select", options: workflowLicenseOptions },
    { key: "pricePoints", label: "模板售价点数", type: "number" },
    { key: "allowClone", label: "允许克隆", type: "boolean" },
    { key: "allowExport", label: "允许导出", type: "boolean" },
    { key: "purchaseRequired", label: "购买后运行", type: "boolean" },
    { key: "commissionRate", label: "平台抽佣比例", type: "number" },
    { key: "editorMode", label: "编辑模式", type: "select", options: workflowEditorModeOptions },
    { key: "versionStatus", label: "版本状态", type: "select", options: [
      { label: "可用", value: "active" },
      { label: "隐藏", value: "hidden" },
      { label: "禁用", value: "disabled" }
    ] },
    { key: "visibility", label: "可见性", type: "select", options: workflowVisibilityOptions },
    { key: "disabledReason", label: "禁用原因", type: "textarea" },
    { key: "replacementAvailable", label: "有替代模型", type: "boolean" },
    { key: "lineageSourceWorkflowVersionId", label: "衍生来源版本", type: "select", source: "workflow-versions" },
    { key: "isImportedFromSeeflow", label: "来自 .seeflow 导入", type: "boolean" },
    { key: "trialEnabled", label: "允许试运行", type: "boolean" },
    { key: "trialLimitPerUser", label: "每人试运行次数", type: "number" },
    { key: "publishLimitPolicyRef", label: "发布限制策略" },
    { key: "runForm", label: "运行表单 JSON", type: "json" },
    { key: "replacementPolicy", label: "替代策略 JSON", type: "json" },
    { key: "graph", label: "Graph JSON", type: "json" }
  ],
  "case-contents": [
    { key: "caseType", label: "案例类型", type: "select", options: [
      { label: "提示词案例", value: "prompt" },
      { label: "作品案例", value: "work" },
      { label: "Workflow 案例", value: "workflow" }
    ] },
    { key: "title", label: "标题" },
    { key: "coverUrl", label: "封面 URL" },
    { key: "summary", label: "摘要", type: "textarea" },
    { key: "category", label: "分类" },
    { key: "tags", label: "标签", type: "array" },
    { key: "toolKey", label: "关联工具", type: "select", source: "tools" },
    { key: "workflowVersionId", label: "Workflow 发布版本", type: "select", source: "workflow-versions" },
    { key: "creatorUserId", label: "创作者", type: "select", source: "users" },
    { key: "licenseMode", label: "授权模式", type: "select", options: workflowLicenseOptions },
    { key: "pricePoints", label: "模板售价点数", type: "number" },
    { key: "purchaseRequired", label: "购买后运行", type: "boolean" },
    { key: "allowClone", label: "允许克隆", type: "boolean" },
    { key: "allowExport", label: "允许导出", type: "boolean" },
    { key: "commissionRate", label: "平台抽佣比例", type: "number" },
    { key: "trialEnabled", label: "允许试运行", type: "boolean" },
    { key: "trialLimitPerUser", label: "每人试运行次数", type: "number" },
    { key: "visibility", label: "可见性", type: "select", options: workflowVisibilityOptions },
    { key: "listingStatus", label: "展示状态", type: "select", options: workflowVisibilityOptions },
    { key: "disabledReason", label: "禁用原因", type: "textarea" },
    { key: "replacementAvailable", label: "有替代模型", type: "boolean" },
    { key: "publishLimitPolicyRef", label: "发布限制策略" },
    { key: "public", label: "公开", type: "boolean" },
    { key: "featured", label: "精选", type: "boolean" },
    { key: "sort", label: "排序", type: "number" },
    { key: "prompt", label: "提示词正文", type: "textarea" },
    { key: "params", label: "参数 JSON", type: "json" }
  ],
  "workflow-purchases": [
    { key: "workflowVersionId", label: "Workflow 发布版本", type: "select", source: "workflow-versions", readOnly: true },
    { key: "caseContentId", label: "统一案例", type: "select", source: "case-contents", readOnly: true },
    { key: "buyerUserId", label: "购买用户", type: "select", source: "users", readOnly: true },
    { key: "creatorUserId", label: "创作者", type: "select", source: "users", readOnly: true },
    { key: "pricePoints", label: "售价点数", type: "number", readOnly: true },
    { key: "platformFeePoints", label: "平台抽佣点数", type: "number", readOnly: true },
    { key: "creatorIncomePoints", label: "创作者收益点数", type: "number", readOnly: true },
    { key: "status", label: "状态", type: "select", options: [
      { label: "有效", value: "active" },
      { label: "已禁用", value: "disabled" }
    ], readOnly: true },
    { key: "runnable", label: "可运行", type: "boolean", readOnly: true },
    { key: "disabledReason", label: "禁用原因", type: "textarea", readOnly: true },
    { key: "replacementAvailable", label: "有替代模型", type: "boolean", readOnly: true }
  ],
  "workflow-creator-income": [
    { key: "creatorUserId", label: "创作者", type: "select", source: "users", readOnly: true },
    { key: "sourceType", label: "来源类型", readOnly: true },
    { key: "sourceId", label: "来源购买记录", type: "select", source: "workflow-purchases", readOnly: true },
    { key: "grossPoints", label: "成交点数", type: "number", readOnly: true },
    { key: "platformFeePoints", label: "平台抽佣点数", type: "number", readOnly: true },
    { key: "incomePoints", label: "收益点数", type: "number", readOnly: true },
    { key: "availablePoints", label: "可用点数", type: "number", readOnly: true },
    { key: "usedPoints", label: "已消费点数", type: "number", readOnly: true },
    { key: "status", label: "收益状态", type: "select", options: workflowIncomeStatusOptions, readOnly: true },
    { key: "frozenUntil", label: "冻结到期时间", readOnly: true },
    { key: "settledAt", label: "解冻时间", readOnly: true }
  ],
  "workflow-runs": [
    { key: "userId", label: "运行用户", type: "select", source: "users", readOnly: true },
    { key: "workflowId", label: "Workflow 草稿", type: "select", source: "workflows", readOnly: true },
    { key: "workflowVersionId", label: "Workflow 发布版本", type: "select", source: "workflow-versions", readOnly: true },
    { key: "caseContentId", label: "统一案例", type: "select", source: "case-contents", readOnly: true },
    { key: "templateCreatorUserId", label: "模板创作者", type: "select", source: "users", readOnly: true },
    { key: "status", label: "运行状态", type: "select", options: workflowRunStatusOptions, readOnly: true },
    { key: "isTrial", label: "试运行", type: "boolean", readOnly: true },
    { key: "estimatedPoints", label: "预估点数", type: "number", readOnly: true },
    { key: "actualPoints", label: "实际点数", type: "number", readOnly: true },
    { key: "frozenPoints", label: "冻结点数", type: "number", readOnly: true },
    { key: "settledPoints", label: "结算点数", type: "number", readOnly: true },
    { key: "releasedPoints", label: "释放点数", type: "number", readOnly: true },
    { key: "freezeTransactionId", label: "冻结流水", readOnly: true },
    { key: "settleTransactionId", label: "结算流水", readOnly: true },
    { key: "releaseTransactionId", label: "释放流水", readOnly: true },
    { key: "input", label: "原始输入 JSON", type: "json", readOnly: true },
    { key: "params", label: "参数 JSON", type: "json", readOnly: true },
    { key: "failureReason", label: "失败原因", type: "textarea", readOnly: true }
  ],
  "workflow-run-nodes": [
    { key: "workflowRunId", label: "运行记录", type: "select", source: "workflow-runs", readOnly: true },
    { key: "userId", label: "运行用户", type: "select", source: "users", readOnly: true },
    { key: "workflowVersionId", label: "Workflow 发布版本", type: "select", source: "workflow-versions", readOnly: true },
    { key: "generationTaskId", label: "生成任务", type: "select", source: "generation-tasks", readOnly: true },
    { key: "workId", label: "作品", type: "select", source: "works", readOnly: true },
    { key: "nodeId", label: "节点 ID", readOnly: true },
    { key: "componentKey", label: "组件", type: "select", source: "components", readOnly: true },
    { key: "label", label: "节点名称", readOnly: true },
    { key: "status", label: "节点状态", type: "select", options: workflowRunStatusOptions, readOnly: true },
    { key: "costPoints", label: "消耗点数", type: "number", readOnly: true },
    { key: "isTerminalOutput", label: "最终输出", type: "boolean", readOnly: true },
    { key: "isIntermediateOutput", label: "中间输出", type: "boolean", readOnly: true },
    { key: "input", label: "节点输入 JSON", type: "json", readOnly: true },
    { key: "output", label: "节点输出 JSON", type: "json", readOnly: true },
    { key: "errorMessage", label: "错误信息", type: "textarea", readOnly: true }
  ],
  "workflow-manifests": [
    { key: "userId", label: "用户", type: "select", source: "users", readOnly: true },
    { key: "workflowId", label: "Workflow 草稿", type: "select", source: "workflows", readOnly: true },
    { key: "workflowVersionId", label: "Workflow 发布版本", type: "select", source: "workflow-versions", readOnly: true },
    { key: "direction", label: "方向", type: "select", options: [
      { label: "导入", value: "import" },
      { label: "导出", value: "export" }
    ], readOnly: true },
    { key: "sourceFilename", label: "来源文件名", readOnly: true },
    { key: "manifest", label: "Manifest JSON", type: "json", readOnly: true }
  ]
};

const resourceKeywordPlaceholders: Record<string, string> = {
  users: "搜索昵称、邮箱、手机号或用户 ID",
  "auth-identities": "搜索平台、平台用户 ID、应用 ID 或昵称",
  tools: "搜索工具名称、工具 Key 或分类",
  "tool-categories": "搜索分类名称或分类 Key",
  "prompt-cases": "搜索案例标题、工具 Key、标签或提示词",
  assets: "搜索素材类型、MIME、用户 ID 或 URL",
  works: "搜索作品标题、工具 Key、用户 ID 或状态",
  "gallery-works": "搜索广场标题、摘要、作者或作品 ID",
  "generation-tasks": "搜索任务 ID、工具 Key、用户 ID 或模型 Key",
  "generation-quotes": "搜索报价 ID、工具 Key、用户 ID 或渠道 ID",
  "credit-rules": "搜索点数规则 Key",
  "credit-transactions": "搜索用户 ID、流水原因或关联订单",
  "recharge-settings": "搜索充值配置 Key",
  "payment-orders": "搜索订单号、用户 ID、支付渠道或状态",
  "payment/crypto-orders": "搜索 Crypto 订单号、链、币种或用户 ID",
  "payment/telegram-stars-orders": "搜索 Stars 订单号、用户 ID 或支付状态",
  "payment-providers": "搜索支付渠道 Key、名称或运行端",
  "crypto-acquiring-settings": "搜索公链、稳定币、线路 Key 或收款地址",
  "wallet-withdrawals": "搜索历史提现用户、币种、地址或状态",
  "newapi-providers": "搜索 NewAPI 渠道 Key、名称或 Provider",
  providers: "搜索模型供应方 Key、名称、类型或 Base URL",
  "provider-models": "搜索上游模型、内部模型 Key 或供应方",
  models: "搜索模型 Key、展示名、供应方或能力 Key",
  components: "搜索组件 Key、名称、分类或绑定模型",
  "provider-jobs": "搜索 Provider 任务、上游任务 ID 或状态",
  agents: "搜索代理用户、邀请码或状态",
  "agent-relations": "搜索用户 ID、代理 ID 或邀请码",
  "commission-records": "搜索代理、用户、订单或结算状态",
  agreements: "搜索协议类型、标题或版本",
  "app-configs": "搜索配置 Key、说明或配置值",
  "audit-logs": "搜索管理员、资源、动作或目标 ID",
  "export-tasks": "搜索导出资源、创建人或状态",
  workflows: "搜索 Workflow 标题、作者用户、编辑模式或状态",
  "workflow-versions": "搜索发布版本标题、分类、标签、授权模式或可见性",
  "case-contents": "搜索统一案例标题、分类、标签、授权模式或可见性",
  "workflow-purchases": "搜索购买用户、创作者、案例、版本或状态",
  "workflow-creator-income": "搜索创作者、收益来源或收益状态",
  "workflow-runs": "搜索运行用户、案例、版本、状态或错误摘要",
  "workflow-run-nodes": "搜索运行记录、节点 ID、组件、状态或错误信息",
  "workflow-manifests": "搜索导入导出用户、Workflow、方向或来源文件"
};

const resourceFieldPlaceholders: Record<string, Record<string, string>> = {
  users: {
    nickname: "填写用户在 seeFactory 内展示的昵称",
    email: "填写用户邮箱，例如 user@example.com",
    phone: "填写手机号或区号格式号码",
    status: "选择用户状态",
    creditBalance: "填写调整后的点数余额整数",
    remark: "填写内部备注，仅后台可见"
  },
  "auth-identities": {
    userId: "选择要绑定的 seeFactory 用户",
    provider: "选择登录平台",
    providerUserId: "填写平台返回的用户唯一 ID",
    appId: "填写小程序 AppID 或平台应用 ID",
    unionId: "填写平台 unionId；没有可留空",
    nickname: "填写平台侧昵称，便于后台识别",
    avatarUrl: "填写平台头像 URL",
    setPrimary: "开启后设为该用户主登录身份"
  },
  tools: {
    toolKey: "填写稳定工具 Key，例如 portrait 或 text_to_image",
    name: "填写用户端展示的工具名称",
    category: "选择工具分类",
    description: "填写工具用途、适合场景和输入要求",
    icon: "填写图标 Key，例如 camera、wand、video",
    cost: "填写默认消耗点数，例如 7",
    fields: "选择用户端表单字段；需要分辨率时勾选 resolution，需要模型选择时勾选 model",
    options: "填写工具选项 JSON，例如 {\"ratios\":[\"1:1\",\"9:16\"],\"resolutions\":[\"1024x1024\",\"1024x1792\"],\"ratioResolutionMap\":{\"1:1\":[\"1024x1024\"],\"9:16\":[\"1024x1792\"]},\"models\":[\"已上线平台模型modelKey\"]}",
    sort: "数字越小越靠前，例如 10"
  },
  "tool-categories": {
    key: "填写分类 Key，例如 image、video、brand",
    name: "填写用户端展示的分类名称",
    sort: "数字越小越靠前，例如 10"
  },
  "prompt-cases": {
    title: "填写案例标题，用户端会直接展示",
    coverUrl: "填写封面图片 URL，建议使用 OSS 地址",
    outputUrl: "填写生成结果图片或视频 URL",
    toolKey: "选择关联工具",
    category: "选择案例分类",
    prompt: "填写完整提示词，用户端案例页会完整展示",
    params: "填写生成参数 JSON，例如 {\"ratio\":\"1:1\"}",
    tags: "用英文逗号分隔标签，例如 人像, 电商, 海报",
    sort: "数字越小越靠前，例如 10"
  },
  "app-configs": {
    key: "填写配置 Key，例如 feature.rechargeEnabled",
    value: "填写配置值 JSON，例如 true、\"text\" 或 {\"enabled\":true}"
  },
  "credit-rules": {
    key: "填写规则 Key，例如 default",
    value: "填写规则 JSON，例如 {\"newUserGrantPoints\":70}；固定汇率由系统内置，不读取 pointRate"
  },
  "recharge-settings": {
    key: "填写配置 Key，例如 default",
    value: "填写充值配置 JSON，例如 {\"minAmountCents\":100}；固定汇率由系统内置，不读取 pointRate"
  },
  agreements: {
    type: "选择协议类型",
    title: "填写协议标题，例如 seeFactory 用户服务协议",
    version: "填写版本号，例如 2026-06-21",
    contentMarkdown: "填写 Markdown 正文，发布后用户端读取",
    status: "选择协议发布状态",
    externalUrl: "填写外部协议链接；没有可留空"
  },
  "payment-providers": {
    key: "填写支付渠道 Key，例如 wechat-pay 或 crypto_bridge",
    name: "填写后台识别名称，例如 微信支付主渠道",
    provider: "选择支付渠道类型",
    clientRuntimeScope: "选择该渠道适用的运行端",
    sort: "数字越小优先级越高",
    configEncrypted: "填写渠道配置 JSON；敏感值仅在保存时提交"
  },
  "newapi-providers": {
    key: "填写旧 NewAPI 渠道 Key，例如 newapi-main",
    name: "填写渠道名称，例如 主 NewAPI",
    provider: "选择 Provider 标识",
    sort: "数字越小越优先尝试",
    maxAttempts: "填写单渠道最大尝试次数，最多 5",
    configEncrypted: "填写 NewAPI 旧渠道配置 JSON"
  },
  providers: {
    providerKey: "填写模型供应方 Key，例如 newapi-main",
    name: "填写供应方显示名称，例如 主 NewAPI 供应方",
    type: "填写 newapi 或 openai-compatible",
    endpointBaseUrl: "填写接口根地址，例如 https://api.example.com/v1",
    apiKey: "新建时填写 API Key；编辑时留空则不覆盖",
    status: "选择供应方状态",
    weight: "填写轮换权重，例如 100",
    priority: "填写优先级，数字越小越优先",
    settings: "填写补充配置 JSON，例如 {\"modelsEndpoint\":\"/v1/models\"}",
    modelMapping: "填写兼容映射 JSON；新模型中心优先用上游模型映射"
  },
  "provider-models": {
    modelKey: "系统按供应方和上游模型生成平台模型 Key",
    name: "填写面向用户展示的模型名称",
    nodeType: "选择基础节点类型",
    capabilityKey: "选择模型能力",
    modality: "选择输出模态",
    inputModalities: "用英文逗号分隔输入模态，例如 text,image",
    outputModalities: "用英文逗号分隔输出模态，例如 image",
    pricePoints: "填写单次调用消耗点数，例如 7",
    latencyMs: "填写预估延迟毫秒，例如 30000",
    status: "选择映射后的平台模型状态",
    schema: "填写模型参数 Schema JSON"
  },
  models: {
    modelKey: "选择供应方和上游模型后自动生成；仅手动创建时调整",
    name: "填写用户端展示模型名称",
    modality: "选择输出模态",
    providerKey: "选择已启用供应方",
    upstreamModelName: "选择上游真实模型",
    capabilityKey: "选择模型能力",
    nodeType: "选择基础节点类型",
    inputModalities: "用英文逗号分隔输入模态，例如 text,image",
    outputModalities: "用英文逗号分隔输出模态，例如 image",
    pricePoints: "填写面向用户扣除点数，例如 7",
    latencyMs: "填写预估延迟毫秒，例如 30000",
    status: "选择平台模型状态",
    schema: "填写用户可配置参数 Schema JSON"
  },
  components: {
    componentKey: "填写组件 Key，例如 prompt_input",
    label: "填写后台和用户端展示名称",
    category: "选择组件分类",
    description: "填写组件用途和展示规则",
    modelKey: "选择绑定模型",
    inputSchema: "填写输入字段 Schema JSON",
    outputSchema: "填写输出结构 Schema JSON",
    uiSchema: "填写前端渲染 UI Schema JSON"
  },
  "crypto-acquiring-settings": {
    key: "填写线路 Key，例如 usdt-trc20-main",
    chainName: "选择公链",
    token: "选择稳定币",
    payCurrency: "选择 Bridge 币种",
    priority: "数字越小越优先展示",
    sort: "数字越小越靠前",
    remark: "填写线路用途、限额或维护说明"
  },
  agents: {
    userId: "选择代理绑定的 seeFactory 用户",
    inviteCode: "填写唯一邀请码，例如 SF2026",
    level: "填写代理等级数字，例如 1",
    status: "选择代理状态",
    commissionRate: "填写一级佣金比例，例如 0.1",
    secondCommissionRate: "填写二级佣金比例，例如 0.03"
  },
  "agent-relations": {
    userId: "选择被邀请用户",
    agentId: "选择代理身份",
    inviteCode: "填写触发归因的邀请码",
    status: "选择邀请关系状态"
  },
  "gallery-works": {
    galleryTitle: "填写广场展示标题",
    gallerySummary: "填写广场卡片摘要，说明作品亮点",
    gallerySort: "数字越小越靠前"
  }
};

Object.assign(resourceKeywordPlaceholders, {
  providers: "搜索供应方标识、名称、接口地址或失败原因",
  "provider-models": "搜索供应方、上游模型、映射后的平台模型或状态",
  models: "搜索模型标识、模型名称、供应方、上游模型或能力标识"
});

Object.assign(resourceFieldPlaceholders, {
  providers: {
    providerKey: "填写唯一供应方标识，例如 newapi-main",
    name: "填写后台显示名称，例如 主 NewAPI 供应方",
    endpointBaseUrl: "填写兼容 QuantumNous/new-api 的接口地址，例如 https://api.example.com",
    apiKey: "新建时填写接口密钥；编辑时留空则不修改",
    status: "选择供应方状态",
    weight: "填写轮换权重，参考仓库默认 1",
    priority: "填写优先级，数字越小越优先，参考仓库默认 100",
    settings: "填写高级设置 JSON，例如 {\"modelsEndpoint\":\"/v1/models\",\"timeoutMs\":30000}",
    modelMapping: "填写兼容映射 JSON；常规情况下可保持为空对象"
  },
  "provider-models": {
    status: "选择映射后的平台模型状态",
    modelKey: "系统按供应方和上游模型生成平台模型标识",
    name: "填写模型展示名称；默认使用上游模型名",
    nodeType: "选择基础节点类型",
    capabilityKey: "选择能力标识",
    modality: "选择输出模态",
    priceCents: "填写参考仓库价格字段，单位为分，例如 700",
    latencyMs: "填写预估延迟毫秒数，例如 30000",
    schema: "填写结构配置 JSON，需包含 protocol、nodeType、capabilityKey 和 upstreamModelName"
  },
  models: {
    modelKey: "填写平台模型标识，例如 newapi-main.gpt-image",
    name: "填写模型展示名称，例如 图像生成 Pro",
    modality: "选择输出模态",
    provider: "选择供应方",
    upstreamModelName: "选择上游真实模型",
    capabilityKey: "选择能力标识",
    nodeType: "选择基础节点类型",
    priceCents: "填写参考仓库价格字段，单位为分，例如 700",
    latencyMs: "填写预估延迟毫秒数，例如 30000",
    status: "选择平台模型状态",
    schema: "填写结构配置 JSON，例如 {\"protocol\":\"QuantumNous/new-api-compatible\",\"nodeType\":\"text_to_image\"}"
  },
  workflows: {
    userId: "选择草稿归属作者；用户端只允许作者管理自己的草稿",
    title: "填写 Workflow 草稿标题，发布后会作为默认案例标题",
    description: "填写用途、适合人群、输入素材要求和预期输出",
    coverUrl: "填写 OSS 或公开封面 URL",
    editorMode: "选择 PC 专业画布或小程序线性链模式",
    status: "草稿可编辑；已发布版本不可直接更新，只能克隆为新草稿",
    latestVersionId: "选择该草稿最近一次发布产生的版本；通常由系统自动写入",
    lineageSourceWorkflowVersionId: "选择衍生来源版本；用于后台 lineage 追踪，不在前台强制署名",
    isImportedFromSeeflow: "导入 .seeflow 后由系统标记，人工编辑时请谨慎调整",
    graph: "填写 Workflow Graph JSON，例如 {\"schemaVersion\":\"seeFactory.workflow.v1\",\"nodes\":[],\"edges\":[]}"
  },
  "workflow-versions": {
    workflowId: "选择本发布版本对应的 Workflow 草稿",
    userId: "选择版本作者",
    version: "填写版本号；同一 workflowId 下必须唯一",
    title: "填写发布版本标题，用户端案例卡片会展示",
    summary: "填写案例摘要、适合场景和运行效果",
    coverUrl: "填写 OSS 或公开封面 URL",
    category: "填写作者自定义分类；Admin 可事后调整",
    tags: "用英文逗号分隔标签，例如 电商, 海报, 人像",
    licenseMode: "选择开源免费或闭源付费；闭源不会向用户返回 graph",
    pricePoints: "闭源付费模板售价点数；开源免费应为 0",
    allowClone: "开源免费通常开启；闭源付费必须关闭",
    allowExport: "开源免费通常开启；闭源付费必须关闭",
    purchaseRequired: "闭源付费必须开启，开源免费应关闭",
    commissionRate: "填写平台抽佣比例，例如 0.15；最终由 Admin 配置策略控制",
    editorMode: "选择该版本来源编辑器模式",
    versionStatus: "选择版本运营状态",
    visibility: "公开展示、隐藏或禁用；禁用会阻止运行",
    disabledReason: "禁用时填写用户侧和客服排查可理解的原因",
    replacementAvailable: "已有可替代模型时开启，购买状态接口会返回该信息",
    lineageSourceWorkflowVersionId: "选择衍生来源版本，用于后台追踪",
    isImportedFromSeeflow: "标记是否由 .seeflow 导入后发布",
    trialEnabled: "闭源付费可由作者决定是否允许购买前试运行",
    trialLimitPerUser: "填写每个用户可试运行次数，需小于等于 Admin 全局上限",
    publishLimitPolicyRef: "填写发布频率策略 Key，例如 default-workflow-publish-limit",
    runForm: "填写运行表单 JSON，声明哪些参数可由运行者覆盖",
    replacementPolicy: "填写替代模型策略 JSON；没有替代方案可留空对象",
    graph: "仅开源版本可向用户返回完整 graph；闭源 graph 只供后台和执行器使用"
  },
  "case-contents": {
    caseType: "选择统一案例类型；Workflow 案例请选择 workflow",
    title: "填写公开案例标题",
    coverUrl: "填写 OSS 或公开封面 URL",
    summary: "填写公开案例摘要",
    category: "填写作者自填分类；Admin 可直接修正",
    tags: "用英文逗号分隔标签，例如 工作流, 电商, 批量生成",
    toolKey: "提示词或作品案例可选择关联工具；Workflow 案例可留空",
    workflowVersionId: "Workflow 案例必须选择对应发布版本",
    creatorUserId: "选择案例创作者",
    licenseMode: "选择开源免费或闭源付费",
    pricePoints: "闭源付费模板售价点数；前端可折算展示人民币",
    purchaseRequired: "闭源付费必须开启，未购买用户不可正式运行",
    allowClone: "开源免费可开启；闭源付费必须关闭",
    allowExport: "开源免费可开启；闭源付费必须关闭",
    commissionRate: "填写平台抽佣比例，例如 0.15",
    trialEnabled: "闭源付费是否开放购买前试运行",
    trialLimitPerUser: "每个用户购买前可试运行次数",
    visibility: "公开展示、隐藏或禁用；隐藏不影响已购权益，禁用阻止运行",
    listingStatus: "与 visibility 保持一致，用于列表展示兼容",
    disabledReason: "禁用或隐藏时填写治理原因",
    replacementAvailable: "是否存在替代模型或替代版本",
    publishLimitPolicyRef: "填写发布限制策略 Key",
    public: "关闭后不进入公开广场和公开搜索",
    featured: "开启后作为精选案例展示",
    sort: "数字越小越靠前，例如 10",
    prompt: "提示词案例填写完整提示词；Workflow 案例可留空",
    params: "填写公开参数 JSON，不得包含密钥或供应方私有配置"
  },
  "workflow-purchases": {
    workflowVersionId: "购买锁定的发布版本，作者删除或隐藏不删除该权益",
    caseContentId: "购买对应的统一案例",
    buyerUserId: "购买用户",
    creatorUserId: "模板创作者",
    pricePoints: "购买时锁定的模板售价点数",
    platformFeePoints: "平台抽佣点数",
    creatorIncomePoints: "创作者冻结收益点数",
    status: "购买记录状态；保留审计，不做物理删除",
    runnable: "Admin 禁用案例后可运行状态应关闭",
    disabledReason: "记录暂停运行原因",
    replacementAvailable: "是否存在替代模型"
  },
  "workflow-creator-income": {
    creatorUserId: "收益归属创作者",
    sourceType: "收益来源类型，当前为 workflow_purchase",
    sourceId: "关联购买记录",
    grossPoints: "模板成交总点数",
    platformFeePoints: "平台抽佣点数",
    incomePoints: "创作者应得点数",
    availablePoints: "72 小时冻结结束后的可用点数",
    usedPoints: "创作者已在平台内消费的收益点数",
    status: "收益冻结或可用状态",
    frozenUntil: "购买成功后固定冻结 72 小时",
    settledAt: "收益解冻入账时间"
  },
  "workflow-runs": {
    userId: "运行发起用户；作品归该用户所有",
    workflowId: "运行来源 Workflow 草稿",
    workflowVersionId: "运行锁定的发布版本",
    caseContentId: "运行来源统一案例",
    templateCreatorUserId: "模板创作者，仅获得模板购买收益",
    status: "运行状态",
    isTrial: "试运行结果会进入私有作品库，购买前不可下载或发布",
    estimatedPoints: "运行前预估冻结点数",
    actualPoints: "运行完成后的实际结算点数",
    input: "永久保存的原始输入、素材引用和运行表单快照",
    params: "永久保存的参数快照",
    failureReason: "失败摘要；中间成功结果仍应入用户私有作品库"
  },
  "workflow-run-nodes": {
    workflowRunId: "所属 Workflow 运行记录",
    userId: "运行用户",
    workflowVersionId: "节点所属发布版本",
    nodeId: "Graph 中的节点 ID",
    componentKey: "节点绑定组件",
    label: "节点展示名称",
    status: "节点执行状态",
    costPoints: "该节点实际消耗点数",
    input: "节点输入快照，Admin 可查看完整明细",
    output: "节点输出快照，包含中间素材引用",
    errorMessage: "节点失败错误摘要"
  },
  "workflow-manifests": {
    userId: "导入或导出用户",
    workflowId: "关联 Workflow 草稿",
    workflowVersionId: "关联发布版本",
    direction: "选择导入或导出方向",
    sourceFilename: "导入文件名或导出来源说明",
    manifest: ".seeflow manifest JSON；只记录公开 URL/引用，不打包二进制素材"
  }
});

function keywordPlaceholder(resource: string) {
  return resourceKeywordPlaceholders[resource] || `搜索${resourceTitles[resource] || "当前资源"}的名称、ID 或状态`;
}

function fieldPlaceholder(resource: string, field: FieldConfig) {
  const explicit = resourceFieldPlaceholders[resource]?.[field.key] || field.placeholder;
  if (explicit) return explicit;
  if (field.type === "logo-upload") return "输入图片 URL，或上传 JPG / PNG / WebP 后自动填入";
  if (field.type === "json") return `填写${field.label} JSON，例如 {}`;
  if (field.type === "array") return `用英文逗号分隔多个${field.label}`;
  if (field.type === "multi-select") return `请选择一个或多个${field.label}`;
  if (field.type === "select") return `请选择${field.label}`;
  if (field.type === "number") return `填写${field.label}数字`;
  if (field.type === "textarea") return `填写${field.label}说明`;
  return `填写${field.label}`;
}

const statusOptions: Record<string, Array<{ label: string; value: string }>> = {
  users: [
    { label: "启用", value: "active" },
    { label: "停用", value: "disabled" }
  ],
  works: [
    { label: "排队中", value: "queued" },
    { label: "生成中", value: "processing" },
    { label: "成功", value: "success" },
    { label: "失败", value: "failed" },
    { label: "已取消", value: "canceled" }
  ],
  "generation-tasks": [
    { label: "排队中", value: "queued" },
    { label: "生成中", value: "processing" },
    { label: "成功", value: "success" },
    { label: "失败", value: "failed" },
    { label: "已取消", value: "canceled" }
  ],
  "payment-orders": [
    { label: "待支付", value: "pending" },
    { label: "已支付", value: "paid" },
    { label: "已关闭", value: "closed" },
    { label: "失败", value: "failed" }
  ],
  "payment/crypto-orders": [
    { label: "待支付", value: "pending" },
    { label: "已支付", value: "paid" },
    { label: "已过期", value: "expired" },
    { label: "失败", value: "failed" }
  ],
  "payment/telegram-stars-orders": [
    { label: "待支付", value: "pending" },
    { label: "已支付", value: "paid" },
    { label: "已过期", value: "expired" },
    { label: "失败", value: "failed" }
  ],
  agreements: [
    { label: "草稿", value: "draft" },
    { label: "已发布", value: "published" },
    { label: "已归档", value: "archived" }
  ],
  agents: [
    { label: "启用", value: "active" },
    { label: "停用", value: "disabled" }
  ],
  "agent-relations": [
    { label: "启用", value: "active" },
    { label: "停用", value: "disabled" }
  ],
  "commission-records": [
    { label: "待统计", value: "pending" },
    { label: "已统计", value: "settled" },
    { label: "已作废", value: "void" }
  ],
  "export-tasks": [
    { label: "排队中", value: "queued" },
    { label: "处理中", value: "processing" },
    { label: "成功", value: "success" },
    { label: "失败", value: "failed" }
  ],
  "wallet-withdrawals": [
    { label: "待审核", value: "pending" },
    { label: "已批准", value: "approved" },
    { label: "已驳回", value: "rejected" },
    { label: "已打款", value: "paid" },
    { label: "已取消", value: "cancelled" }
  ],
  providers: [
    { label: "测试中", value: "testing" },
    { label: "已启用", value: "enabled" },
    { label: "已停用", value: "disabled" },
    { label: "失败", value: "failed" }
  ],
  "provider-models": [
    { label: "可映射", value: "available" },
    { label: "已映射", value: "mapped" },
    { label: "已禁用", value: "disabled" }
  ],
  models: [
    { label: "已上线", value: "online" },
    { label: "测试中", value: "testing" },
    { label: "已下线", value: "offline" }
  ],
  "provider-jobs": [
    { label: "排队中", value: "queued" },
    { label: "处理中", value: "processing" },
    { label: "已成功", value: "succeeded" },
    { label: "失败", value: "failed" },
    { label: "已取消", value: "cancelled" }
  ],
  workflows: [
    { label: "草稿", value: "draft" },
    { label: "已发布", value: "published" },
    { label: "已归档", value: "archived" }
  ],
  "workflow-versions": [
    { label: "可用", value: "active" },
    { label: "隐藏", value: "hidden" },
    { label: "禁用", value: "disabled" }
  ],
  "case-contents": [
    { label: "公开展示", value: "listed" },
    { label: "隐藏", value: "hidden" },
    { label: "禁用", value: "disabled" }
  ],
  "workflow-purchases": [
    { label: "有效", value: "active" },
    { label: "已禁用", value: "disabled" }
  ],
  "workflow-creator-income": [
    { label: "冻结中", value: "frozen" },
    { label: "可用", value: "available" }
  ],
  "workflow-runs": [
    { label: "排队中", value: "queued" },
    { label: "处理中", value: "processing" },
    { label: "成功", value: "success" },
    { label: "失败", value: "failed" },
    { label: "已取消", value: "canceled" }
  ],
  "workflow-run-nodes": [
    { label: "排队中", value: "queued" },
    { label: "处理中", value: "processing" },
    { label: "成功", value: "success" },
    { label: "失败", value: "failed" },
    { label: "已跳过", value: "skipped" }
  ]
};

const enabledFilterResources = new Set([
  "tools",
  "tool-categories",
  "prompt-cases",
  "app-configs",
  "credit-rules",
  "recharge-settings",
  "payment-providers",
  "newapi-providers",
  "generation-provider-configs",
  "crypto-acquiring-settings"
]);

function idText(value: unknown) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (typeof value !== "object") return "";
  const candidate = value as { $oid?: unknown; id?: unknown; toHexString?: () => string; toString?: () => string };
  if (typeof candidate.$oid === "string") return candidate.$oid;
  if (typeof candidate.id === "string" || typeof candidate.id === "number") return String(candidate.id);
  if (typeof candidate.toHexString === "function") return candidate.toHexString();
  if (typeof candidate.toString === "function" && candidate.toString !== Object.prototype.toString) {
    const text = candidate.toString();
    return text && text !== "[object Object]" ? text : "";
  }
  return "";
}

function rowId(row: Row) {
  return idText(row.id) || idText(row._id);
}

function exportFileStem(resource: string) {
  return resource.replace(/[\\/]+/g, "-");
}

function errorMessage(error: unknown, fallback = "操作失败，请稍后再试") {
  return error instanceof Error ? sanitizeAdminText(error.message, fallback) : fallback;
}

function displayText(value: unknown, fallback = "-") {
  return sanitizeAdminText(value, fallback);
}

function displayJson(value: unknown) {
  return stringifyAdminValue(value || {});
}

function apiFieldErrors(error: unknown) {
  return (error as AdminApiError | undefined)?.fieldErrors || {};
}

function taskCanCancel(status: unknown) {
  return ["queued", "processing"].includes(String(status || ""));
}

function hasMeaningfulValue(value: unknown) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return Boolean(value.trim());
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

const nodeTypeDefaults: Record<string, { capabilityKey: string; modality: string; inputModalities: string[]; outputModalities: string[] }> = {
  text_to_text: { capabilityKey: "text.dialogue", modality: "text", inputModalities: ["text"], outputModalities: ["text"] },
  image_to_text: { capabilityKey: "vision.describe", modality: "text", inputModalities: ["image", "text"], outputModalities: ["text"] },
  text_to_image: { capabilityKey: "image.generate", modality: "image", inputModalities: ["text"], outputModalities: ["image"] },
  text_to_video: { capabilityKey: "video.generate", modality: "video", inputModalities: ["text"], outputModalities: ["video"] },
  image_to_video: { capabilityKey: "video.image.animate", modality: "video", inputModalities: ["image", "text"], outputModalities: ["video"] }
};

function objectValue(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function parseObjectValue(value: unknown) {
  if (typeof value === "string") {
    try {
      return objectValue(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return objectValue(value);
}

function firstText(row: Row, keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value === undefined || value === null) continue;
    if (typeof value === "object") {
      const objectId = idText(value);
      if (objectId) return objectId;
      continue;
    }
    if (String(value).trim()) return String(value).trim();
  }
  return "";
}

function compactValues(values: Array<string | undefined>) {
  return values
    .map((value) => String(value || "").trim())
    .filter(Boolean);
}

function jsonStringList(value: unknown) {
  return ([] as unknown[])
    .concat(value as any || [])
    .map((item) => String(item || "").trim())
    .filter(Boolean);
}

function endpointTypeList(value: unknown) {
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return [];
    try {
      return endpointTypeList(JSON.parse(text));
    } catch {
      return text.split(",").map((item) => item.trim()).filter(Boolean);
    }
  }
  return jsonStringList(value);
}

function modelRoutingSchema(row: Row) {
  return parseObjectValue(row.schema || row.mappedSchemaJson || row.mapped_schema_json);
}

function modelEndpointTypes(row: Row) {
  const schema = modelRoutingSchema(row);
  const raw = parseObjectValue(row.raw || row.rawJson || row.raw_json);
  return uniqueJsonList([
    ...endpointTypeList(row.endpointTypes),
    ...endpointTypeList(row.supportedEndpointTypes),
    ...endpointTypeList(row.supported_endpoint_types),
    ...endpointTypeList(schema.endpointTypes),
    ...endpointTypeList(schema.supportedEndpointTypes),
    ...endpointTypeList(raw.supported_endpoint_types),
    ...endpointTypeList(raw.supportedEndpointTypes)
  ]);
}

function modelRoutingValue(row: Row, key: string) {
  const schema = modelRoutingSchema(row);
  const value = row[key] ?? schema[key];
  return typeof value === "boolean" ? String(value) : String(value || "").trim();
}

function modelRoutingSummary(row: Row) {
  const endpointTypes = modelEndpointTypes(row);
  const selectedEndpointType = modelRoutingValue(row, "selectedEndpointType") || modelRoutingValue(row, "endpointType");
  const selectedEndpoint = modelRoutingValue(row, "selectedEndpoint");
  const protocolRoute = modelRoutingValue(row, "protocolRoute");
  const mediaChatAdapter = modelRoutingValue(row, "mediaChatAdapter");
  const endpointMetadataPresent = modelRoutingValue(row, "endpointMetadataPresent");
  const endpointMetadataSource = modelRoutingValue(row, "endpointMetadataSource") || (endpointTypes.length ? "raw.supported_endpoint_types" : "");
  const endpointRoutable = modelRoutingValue(row, "endpointRoutable");
  return [
    endpointTypes.length ? `types=${endpointTypes.join(", ")}` : "types=-",
    selectedEndpointType ? `selectedType=${selectedEndpointType}` : "",
    selectedEndpoint ? `selected=${selectedEndpoint}` : "",
    protocolRoute ? `route=${protocolRoute}` : "",
    mediaChatAdapter ? `mediaChatAdapter=${mediaChatAdapter}` : "",
    endpointMetadataPresent ? `metadata=${endpointMetadataPresent}` : "",
    endpointMetadataSource ? `source=${endpointMetadataSource}` : "",
    endpointRoutable ? `routable=${endpointRoutable}` : ""
  ].filter(Boolean).join(" | ");
}

function uniqueJsonList(values: unknown[]) {
  return Array.from(new Set(values.map((item) => String(item || "").trim()).filter(Boolean)));
}

function makeOptionLabel(row: Row, labelKeys: string[], metaKeys: string[] = []) {
  const label = firstText(row, labelKeys) || "未命名";
  const meta = compactValues(metaKeys.map((key) => firstText(row, [key]))).filter((item) => item !== label);
  return meta.length ? `${label}（${meta.slice(0, 2).join(" / ")}）` : label;
}

function makeFieldOptions(rows: Row[], valueKeys: string[], labelKeys: string[], metaKeys: string[] = []) {
  const seen = new Set<string>();
  return rows.reduce<FieldOption[]>((options, row) => {
    const value = firstText(row, valueKeys);
    if (!value || seen.has(value)) return options;
    seen.add(value);
    options.push({
      value,
      label: sanitizeAdminText(makeOptionLabel(row, labelKeys, metaKeys), value)
    });
    return options;
  }, []);
}

function mergeCurrentOptions(options: FieldOption[], currentValue: string) {
  const values = compactValues(currentValue.split(","));
  const seen = new Set<string>();
  const uniqueOptions = options.filter((option) => {
    if (!option.value || seen.has(option.value)) return false;
    seen.add(option.value);
    return true;
  });
  const currentOptions = values
    .filter((value) => !seen.has(value))
    .map((value) => ({ value, label: `当前值：${value}` }));
  return [...currentOptions, ...uniqueOptions];
}

async function fetchResourceSelectOptions(): Promise<Record<FieldSourceKey, FieldOption[]>> {
  const [
    users,
    tools,
    toolCategories,
    providers,
    providerModels,
    models,
    components,
    agents,
    workflows,
    workflowVersions,
    caseContents,
    workflowPurchases,
    workflowRuns,
    generationTasks,
    works
  ] = await Promise.all([
    apiRequest<Paged<Row>>("/users?page=1&pageSize=200&includeDeleted=false&sortBy=createdAt&sortOrder=desc"),
    apiRequest<Paged<Row>>("/tools?page=1&pageSize=200&includeDeleted=false&sortBy=sort&sortOrder=asc"),
    apiRequest<Paged<Row>>("/tool-categories?page=1&pageSize=200&includeDeleted=false&sortBy=sort&sortOrder=asc"),
    apiRequest<Paged<Row>>("/providers?page=1&pageSize=200&includeDeleted=false&sortBy=priority&sortOrder=asc"),
    apiRequest<Paged<Row>>("/provider-models?page=1&pageSize=500&includeDeleted=false&sortBy=upstreamModelName&sortOrder=asc"),
    apiRequest<Paged<Row>>("/models?page=1&pageSize=500&includeDeleted=false&sortBy=modelKey&sortOrder=asc"),
    apiRequest<Paged<Row>>("/components?page=1&pageSize=500&includeDeleted=false&sortBy=componentKey&sortOrder=asc"),
    apiRequest<Paged<Row>>("/agents?page=1&pageSize=200&includeDeleted=false&sortBy=createdAt&sortOrder=desc"),
    apiRequest<Paged<Row>>("/workflows?page=1&pageSize=500&includeDeleted=false&sortBy=updatedAt&sortOrder=desc"),
    apiRequest<Paged<Row>>("/workflow-versions?page=1&pageSize=500&includeDeleted=false&sortBy=createdAt&sortOrder=desc"),
    apiRequest<Paged<Row>>("/case-contents?page=1&pageSize=500&includeDeleted=false&sortBy=sort&sortOrder=asc"),
    apiRequest<Paged<Row>>("/workflow-purchases?page=1&pageSize=500&includeDeleted=false&sortBy=purchasedAt&sortOrder=desc"),
    apiRequest<Paged<Row>>("/workflow-runs?page=1&pageSize=500&includeDeleted=false&sortBy=createdAt&sortOrder=desc"),
    apiRequest<Paged<Row>>("/generation-tasks?page=1&pageSize=500&includeDeleted=false&sortBy=createdAt&sortOrder=desc"),
    apiRequest<Paged<Row>>("/works?page=1&pageSize=500&includeDeleted=false&sortBy=createdAt&sortOrder=desc")
  ]);

  return {
    users: makeFieldOptions(users.list || [], ["id", "_id"], ["nickname", "email", "phone"], ["email", "phone", "id", "_id"]),
    tools: makeFieldOptions(tools.list || [], ["toolKey"], ["name", "toolKey"], ["toolKey", "category"]),
    "tool-categories": makeFieldOptions(toolCategories.list || [], ["key"], ["name", "key"], ["key"]),
    providers: makeFieldOptions(providers.list || [], ["providerKey", "key"], ["name", "providerKey", "key"], ["providerKey", "status"]),
    "provider-models": makeFieldOptions(
      providerModels.list || [],
      ["upstreamModelName", "upstream_model_name"],
      ["upstreamModelName", "upstream_model_name", "mappedName", "name"],
      ["providerKey", "mappedModelKey", "status"]
    ),
    models: makeFieldOptions(models.list || [], ["modelKey"], ["name", "modelKey"], ["modelKey", "provider", "status"]),
    components: makeFieldOptions(components.list || [], ["componentKey"], ["label", "componentKey"], ["componentKey", "category"]),
    agents: makeFieldOptions(agents.list || [], ["id", "_id"], ["inviteCode", "userId"], ["userId", "status", "id", "_id"]),
    workflows: makeFieldOptions(workflows.list || [], ["id", "_id"], ["title"], ["status", "editorMode", "id", "_id"]),
    "workflow-versions": makeFieldOptions(workflowVersions.list || [], ["id", "_id"], ["title"], ["licenseMode", "visibility", "id", "_id"]),
    "case-contents": makeFieldOptions(caseContents.list || [], ["id", "_id"], ["title"], ["caseType", "licenseMode", "id", "_id"]),
    "workflow-purchases": makeFieldOptions(workflowPurchases.list || [], ["id", "_id"], ["caseContentId", "workflowVersionId"], ["buyerUserId", "status", "id", "_id"]),
    "workflow-runs": makeFieldOptions(workflowRuns.list || [], ["id", "_id"], ["caseContentId", "workflowVersionId"], ["userId", "status", "id", "_id"]),
    "generation-tasks": makeFieldOptions(generationTasks.list || [], ["id", "_id"], ["toolKey", "prompt"], ["status", "modelKey", "id", "_id"]),
    works: makeFieldOptions(works.list || [], ["id", "_id"], ["title", "toolKey"], ["status", "modelKey", "id", "_id"])
  };
}

function safeModelKey(value: string) {
  return value.replace(/[^a-z0-9._-]/gi, "-").slice(0, 120);
}

function inferProviderModelNodeType(row: Row) {
  const raw = parseObjectValue(row.raw || row.raw_json);
  const text = [
    firstText(row, ["upstreamModelName", "upstream_model_name"]),
    raw.id,
    raw.name,
    raw.model,
    raw.object,
    raw.capability,
    JSON.stringify(raw.capabilities || raw.modalities || raw.output_modalities || "")
  ].filter(Boolean).join(" ").toLowerCase();
  const hasVideo = /video|sora|veo|kling|wan|seedance|hailuo|runway|luma/.test(text);
  const hasImage = /image|img|vision|vl|multimodal|flux|sdxl|stable|dall|midjourney|mj/.test(text);
  if (hasVideo && hasImage) return "image_to_video";
  if (hasVideo) return "text_to_video";
  if (/vision|vl|multimodal|image[-_ ]?to[-_ ]?text|describe/.test(text)) return "image_to_text";
  if (/chat|text|gpt|llm|claude|gemini|qwen|deepseek/.test(text)) return "text_to_text";
  return "text_to_image";
}

function providerModelFormValue(row: Row, field: FieldConfig) {
  const providerKey = firstText(row, ["providerKey", "provider_key"]);
  const upstreamModelName = firstText(row, ["upstreamModelName", "upstream_model_name"]);
  const mappedSchema = parseObjectValue(row.mappedSchemaJson || row.mapped_schema_json || row.schema);
  const nodeType = String(mappedSchema.nodeType || inferProviderModelNodeType(row));
  const defaults = nodeTypeDefaults[nodeType] || nodeTypeDefaults.text_to_image;
  const schema = {
    protocol: "QuantumNous/new-api-compatible",
    upstreamModelName,
    capabilityKey: defaults.capabilityKey,
    inputModalities: defaults.inputModalities,
    outputModalities: defaults.outputModalities,
    ...mappedSchema,
    nodeType
  };
  const values: Record<string, unknown> = {
    status: firstText(row, ["mappedCapabilityStatus", "mapped_capability_status"]) || (row.status === "disabled" ? "offline" : "online"),
    modelKey: firstText(row, ["mappedModelKey", "mapped_model_key"]) || safeModelKey(`${providerKey}.${upstreamModelName}`),
    name: firstText(row, ["mappedName", "mapped_name"]) || upstreamModelName,
    logoUrl: firstText(row, ["mappedLogoUrl", "mapped_logo_url", "logoUrl", "logo_url"]),
    nodeType,
    capabilityKey: schema.capabilityKey || defaults.capabilityKey,
    modality: firstText(row, ["mappedModality", "mapped_modality"]) || defaults.modality,
    priceCents: row.mappedPriceCents ?? row.mapped_price_cents ?? row.priceCents ?? row.pricePoints ?? 0,
    latencyMs: row.mappedLatencyMs ?? row.mapped_latency_ms ?? row.latencyMs ?? 1000,
    publicName: firstText(row, ["mappedPublicName", "mapped_public_name"]),
    publicVisible: row.mappedPublicVisible ?? row.mapped_public_visible ?? true,
    publicEnabled: row.mappedPublicEnabled ?? row.mapped_public_enabled ?? false,
    qualityLabel: firstText(row, ["mappedQualityLabel", "mapped_quality_label"]),
    publicSort: row.mappedPublicSort ?? row.mapped_public_sort ?? 0,
    schema
  };
  return values[field.key];
}

function modelFormValue(row: Row, field: FieldConfig) {
  if (field.key === "provider") return row.provider ?? row.providerKey ?? "";
  if (field.key === "priceCents") return row.priceCents ?? row.pricePoints ?? 0;
  return row[field.key];
}

function initialFormValue(resource: string, row: Row | null, field: FieldConfig) {
  if (!row) {
    if (resource === "providers") {
      const defaults: Record<string, unknown> = {
        status: "testing",
        weight: 1,
        priority: 100,
        settings: { modelsEndpoint: "/v1/models" },
        modelMapping: {}
      };
      return defaults[field.key];
    }
    if (resource === "models") {
      const defaults: Record<string, unknown> = {
        modality: "image",
        nodeType: "text_to_image",
        capabilityKey: "image.generate",
        priceCents: 0,
        latencyMs: 1000,
        publicVisible: true,
        publicEnabled: true,
        qualityLabel: "",
        pricingVersion: 1,
        publicSort: 0,
        status: "testing",
        schema: {
          protocol: "QuantumNous/new-api-compatible",
          nodeType: "text_to_image",
          capabilityKey: "image.generate",
          inputModalities: ["text"],
          outputModalities: ["image"]
        }
      };
      return defaults[field.key];
    }
    if (resource === "workflows") {
      const defaults: Record<string, unknown> = {
        editorMode: "graph",
        status: "draft",
        isImportedFromSeeflow: false,
        graph: { schemaVersion: "seeFactory.workflow.v1", nodes: [], edges: [] }
      };
      return defaults[field.key];
    }
    if (resource === "workflow-versions") {
      const defaults: Record<string, unknown> = {
        version: 1,
        tags: [],
        graph: { schemaVersion: "seeFactory.workflow.v1", nodes: [], edges: [] },
        runForm: {},
        licenseMode: "open_free",
        pricePoints: 0,
        allowClone: true,
        allowExport: true,
        purchaseRequired: false,
        commissionRate: 0.15,
        editorMode: "graph",
        versionStatus: "active",
        visibility: "listed",
        replacementAvailable: false,
        isImportedFromSeeflow: false,
        trialEnabled: false,
        trialLimitPerUser: 0,
        replacementPolicy: {}
      };
      return defaults[field.key];
    }
    if (resource === "case-contents") {
      const defaults: Record<string, unknown> = {
        caseType: "workflow",
        tags: [],
        licenseMode: "open_free",
        pricePoints: 0,
        purchaseRequired: false,
        allowClone: true,
        allowExport: true,
        commissionRate: 0.15,
        trialEnabled: false,
        trialLimitPerUser: 0,
        visibility: "listed",
        listingStatus: "listed",
        replacementAvailable: false,
        public: true,
        featured: false,
        sort: 0,
        params: {}
      };
      return defaults[field.key];
    }
    return undefined;
  }
  if (resource === "provider-models") return providerModelFormValue(row, field);
  if (resource === "models") return modelFormValue(row, field);
  return row[field.key];
}

function stripFixedPointRateFromConfig(payload: Row) {
  const value = parseObjectValue(payload.value);
  if (!Object.prototype.hasOwnProperty.call(value, "pointRate")) return payload;
  const { pointRate: _pointRate, ...fixedRateSafeValue } = value;
  return {
    ...payload,
    value: fixedRateSafeValue
  };
}

function normalizeWorkflowCommercialFields(payload: Row): Row {
  const licenseMode = String(payload.licenseMode || "open_free");
  if (licenseMode === "closed_paid") {
    return {
      ...payload,
      allowClone: false,
      allowExport: false,
      purchaseRequired: true,
      pricePoints: Math.max(1, Number(payload.pricePoints || 0))
    };
  }
  return {
    ...payload,
    licenseMode: "open_free",
    allowClone: payload.allowClone === undefined ? true : Boolean(payload.allowClone),
    allowExport: payload.allowExport === undefined ? true : Boolean(payload.allowExport),
    purchaseRequired: false,
    pricePoints: 0,
    trialEnabled: false,
    trialLimitPerUser: 0
  };
}

function normalizeResourcePayload(resource: string, payload: Row) {
  if (resource === "credit-rules" || resource === "recharge-settings") {
    return stripFixedPointRateFromConfig(payload);
  }
  if (resource === "workflow-versions" || resource === "case-contents") {
    const normalized = normalizeWorkflowCommercialFields(payload);
    if (resource === "case-contents" && normalized.visibility) {
      normalized.listingStatus = normalized.listingStatus || normalized.visibility;
    }
    return normalized;
  }
  if (resource === "models") {
    const provider = payload.provider ?? payload.providerKey;
    const priceCents = payload.priceCents ?? payload.pricePoints;
    return {
      ...payload,
      ...(provider ? { provider, providerKey: provider } : {}),
      ...(priceCents !== undefined ? { priceCents, pricePoints: priceCents } : {})
    };
  }
  if (resource !== "provider-models") return payload;
  const cleaned = Object.fromEntries(
    Object.entries(payload).filter(([, value]) => hasMeaningfulValue(value))
  ) as Row;
  const mappingKeys = ["modelKey", "name", "nodeType", "capabilityKey", "modality", "priceCents", "latencyMs", "publicName", "publicVisible", "publicEnabled", "qualityLabel", "publicSort", "schema"];
  const shouldMap = mappingKeys.some((key) => hasMeaningfulValue(cleaned[key]));
  if (shouldMap && !["online", "testing", "offline"].includes(String(cleaned.status || ""))) {
    cleaned.status = "online";
  }
  return cleaned;
}

const modelAccessResources = new Set(["providers", "provider-models", "models", "components"]);

const economyResources = new Set([
  "credit-rules",
  "recharge-settings",
  "payment-orders",
  "payment/crypto-orders",
  "payment/telegram-stars-orders",
  "wallet-withdrawals"
]);

const workflowOpsResources = new Set([
  "workflows",
  "workflow-versions",
  "case-contents",
  "workflow-purchases",
  "workflow-creator-income",
  "workflow-runs",
  "workflow-run-nodes",
  "workflow-manifests"
]);

const economyRateCards = [
  { label: "人民币支付", value: "1 CNY = 1 点" },
  { label: "USD 支付", value: "1 USD = 7 点" },
  { label: "USDT/USDC 支付", value: "1 USDT/USDC = 7 点" },
  { label: "Telegram Stars", value: "2 Stars = 1 点" }
];

const modelAccessSteps = [
  {
    resource: "providers",
    title: "接入供应方",
    body: "填写供应方标识、接口地址、接口密钥、权重、优先级和高级设置。",
    action: "管理供应方"
  },
  {
    resource: "provider-models",
    title: "同步上游模型",
    body: "从供应方拉取原始模型清单，并确认可用、已映射或禁用状态。",
    action: "查看上游模型"
  },
  {
    resource: "models",
    title: "映射平台模型",
    body: "把上游模型映射为平台模型，配置节点类型、能力标识、价格和状态。",
    action: "管理平台模型"
  },
  {
    resource: "components",
    title: "开放节点组件",
    body: "把平台模型能力绑定到组件，供工具、工作流和用户侧生成入口使用。",
    action: "管理组件"
  }
];

const workflowOpsSteps = [
  {
    resource: "workflows",
    title: "草稿与画布",
    body: "查看用户创建的 Workflow 草稿、来源链路和编辑模式，区分 PC 画布与小程序线性链。",
    action: "管理草稿"
  },
  {
    resource: "workflow-versions",
    title: "不可变版本",
    body: "发布版本承载 graph、runForm、价格、试运行和授权模式，用户运行时只读取版本快照。",
    action: "查看版本"
  },
  {
    resource: "case-contents",
    title: "案例治理",
    body: "统一案例负责公开广场、精选、排序、隐藏、恢复和禁用，是 Admin 事后治理的主入口。",
    action: "治理案例"
  },
  {
    resource: "workflow-purchases",
    title: "购买权益",
    body: "闭源模板购买记录永久保留，作者隐藏或删除案例不删除已购用户权益。",
    action: "查看购买"
  },
  {
    resource: "workflow-creator-income",
    title: "收益冻结",
    body: "模板收益购买后先冻结，72 小时后转为平台内可用点数，不提供提现。",
    action: "查看收益"
  },
  {
    resource: "workflow-runs",
    title: "运行审计",
    body: "保留运行输入、参数、点数冻结结算、失败摘要和节点输出来源，便于排错和风控。",
    action: "查看运行"
  }
];

function ModelAccessPanel({ activeResource }: { activeResource: string }) {
  if (!modelAccessResources.has(activeResource)) return null;
  return (
    <section className="rounded-lg border border-admin-line bg-admin-panel2/80 p-4 shadow-glow">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
        <div>
          <p className="text-xs uppercase tracking-[0.18em] text-admin-cyan">Model access</p>
          <h2 className="mt-1 text-lg font-semibold text-admin-text">模型接入流程</h2>
          <p className="mt-1 max-w-3xl text-sm text-admin-muted">
            对标参考仓库的接入链路：新增 provider 后先测试连接，再同步上游模型，最后映射为面向用户的模型能力。
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {modelAccessSteps.map((step, index) => {
          const active = step.resource === activeResource;
          return (
            <Link
              key={step.resource}
              to={`/${step.resource}`}
              className={`focus-ring rounded-md border p-3 transition ${
                active
                  ? "border-admin-cyan/60 bg-admin-cyan/10 text-admin-text"
                  : "border-admin-line bg-black/20 text-admin-muted hover:border-admin-cyan/40 hover:text-admin-text"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-admin-cyan">{String(index + 1).padStart(2, "0")}</span>
                <span className="text-xs">{step.action}</span>
              </div>
              <div className="mt-3 text-sm font-semibold text-admin-text">{step.title}</div>
              <p className="mt-1 text-xs leading-5 text-admin-muted">{step.body}</p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function EconomyRulesPanel({ activeResource }: { activeResource: string }) {
  if (!economyResources.has(activeResource)) return null;
  return (
    <section className="rounded-lg border border-admin-line bg-admin-panel2/80 p-4 shadow-glow">
      <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-start">
        <div>
          <p className="text-xs uppercase tracking-[0.18em] text-admin-cyan">Fixed economy rules</p>
          <h2 className="mt-1 text-lg font-semibold text-admin-text">经济系统固定换算</h2>
          <p className="mt-1 max-w-3xl text-sm text-admin-muted">
            新充值统一购买点数，提现通道关闭。汇率由系统固定实现，Admin 仅展示订单快照与入账结果，不提供汇率修改入口。
          </p>
        </div>
        <Badge>rateVersion: 20260625-fixed-v2</Badge>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {economyRateCards.map((card) => (
          <div key={card.label} className="rounded-md border border-admin-line bg-black/20 p-3">
            <div className="text-xs text-admin-muted">{card.label}</div>
            <div className="mt-2 text-sm font-semibold text-admin-text">{card.value}</div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs leading-5 text-admin-muted">
        非 Stars 支付按 floor(amount * rate) 入账，到账点数低于 1 的订单不得创建；Stars 必须按 2 的整数倍创建和入账。
      </p>
    </section>
  );
}

function WorkflowOpsPanel({ activeResource }: { activeResource: string }) {
  if (!workflowOpsResources.has(activeResource)) return null;
  return (
    <section className="rounded-lg border border-admin-line bg-admin-panel2/80 p-4 shadow-glow">
      <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-start">
        <div>
          <p className="text-xs uppercase tracking-[0.18em] text-admin-cyan">Workflow operations</p>
          <h2 className="mt-1 text-lg font-semibold text-admin-text">Workflow 生命周期治理</h2>
          <p className="mt-1 max-w-3xl text-sm text-admin-muted">
            从草稿、发布版本、统一案例、购买权益到运行审计，Admin 负责事后治理、排序精选、禁用恢复和完整记录留存。
          </p>
        </div>
        <Badge>open_free / closed_paid</Badge>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {workflowOpsSteps.map((step) => {
          const active = step.resource === activeResource;
          return (
            <Link
              key={step.resource}
              to={`/${step.resource}`}
              className={`focus-ring rounded-md border p-3 transition ${
                active
                  ? "border-admin-cyan/60 bg-admin-cyan/10 text-admin-text"
                  : "border-admin-line bg-black/20 text-admin-muted hover:border-admin-cyan/40 hover:text-admin-text"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-admin-text">{step.title}</div>
                  <p className="mt-1 text-xs leading-5 text-admin-muted">{step.body}</p>
                </div>
                <span className="shrink-0 rounded-md border border-admin-line bg-black/30 px-2 py-1 text-[11px] text-admin-cyan">
                  {step.action}
                </span>
              </div>
            </Link>
          );
        })}
      </div>
      <p className="mt-3 text-xs leading-5 text-admin-muted">
        公开案例可克隆和导出，闭源案例只购买运行权；禁用案例会保留购买记录和收益流水，但购买状态接口会阻止继续运行。
      </p>
    </section>
  );
}

export function ResourcePage({
  resourceOverride,
  extraHeaderActions
}: {
  resourceOverride?: string;
  extraHeaderActions?: ReactNode;
} = {}) {
  const params = useParams();
  const resource = resourceOverride || params.resource || "users";
  const { notify } = useFeedback();
  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [enabledFilter, setEnabledFilter] = useState<"all" | "true" | "false">("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exportingKey, setExportingKey] = useState("");
  const [bulkActionKey, setBulkActionKey] = useState("");
  const [batchMapping, setBatchMapping] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewingRow, setViewingRow] = useState<Row | null>(null);
  const [editingRow, setEditingRow] = useState<Row | null>(null);
  const [creditAdjustRow, setCreditAdjustRow] = useState<Row | null>(null);
  const [agentRebindRow, setAgentRebindRow] = useState<Row | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adjustingCredits, setAdjustingCredits] = useState(false);
  const [loadingDetailId, setLoadingDetailId] = useState("");
  const [viewingDetailId, setViewingDetailId] = useState("");
  const [actionLoadingKey, setActionLoadingKey] = useState("");
  const [formError, setFormError] = useState("");
  const [formFieldErrors, setFormFieldErrors] = useState<Record<string, string>>({});

  const buildListParams = () => {
    const queryParams = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      includeDeleted: includeDeleted ? "true" : "false",
      sortBy,
      sortOrder
    });
    if (keyword.trim()) queryParams.set("keyword", keyword.trim());
    if (statusFilter) queryParams.set("status", statusFilter);
    if (enabledFilter !== "all") queryParams.set("enabled", enabledFilter);
    if (dateFrom) queryParams.set("dateFrom", dateFrom);
    if (dateTo) queryParams.set("dateTo", dateTo);
    return queryParams;
  };

  const buildExportFilters = (mode: "filtered" | "selected" | "all") => {
    if (mode === "all") return {};
    return {
      keyword: keyword.trim() || undefined,
      includeDeleted: includeDeleted ? "true" : "false",
      status: statusFilter || undefined,
      enabled: enabledFilter !== "all" ? enabledFilter : undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      sortBy,
      sortOrder
    };
  };

  const query = useQuery({
    queryKey: ["resource", resource, keyword, statusFilter, enabledFilter, dateFrom, dateTo, includeDeleted, page, pageSize, sortBy, sortOrder],
    queryFn: () => apiRequest<Paged<Row>>(`/${resource}?${buildListParams().toString()}`)
  });

  useEffect(() => {
    setSelectedIds([]);
    setPage(1);
  }, [resource, keyword, statusFilter, enabledFilter, dateFrom, dateTo, includeDeleted, pageSize, sortBy, sortOrder]);

  useEffect(() => {
    if (!filtersOpen || typeof document === "undefined") return undefined;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [filtersOpen]);

  const runAction = async (path: string, successMessage = "操作已完成") => {
    setActionLoadingKey(path);
    try {
      await apiRequest(path, { method: "POST" });
      await query.refetch();
      notify({ title: successMessage, variant: "success" });
    } catch (error) {
      notify({ title: "操作失败", description: errorMessage(error), variant: "danger" });
    } finally {
      setActionLoadingKey("");
    }
  };

  const canCreate = !noCreateResources.has(resource);
  const canEdit = !noCreateEditResources.has(resource);
  const canDeleteRestore = !noDeleteRestoreResources.has(resource);
  const canFilterStatus = Boolean(statusOptions[resource]?.length);
  const canFilterEnabled = enabledFilterResources.has(resource);
  const activeFilterCount = [
    statusFilter,
    enabledFilter !== "all",
    dateFrom,
    dateTo,
    includeDeleted
  ].filter(Boolean).length;
  const fields = resourceFields[resource] || [
    { key: "name", label: "名称" },
    { key: "title", label: "标题" },
    { key: "enabled", label: "启用", type: "boolean" },
    { key: "sort", label: "排序", type: "number" }
  ];

  const openCreate = () => {
    setEditingRow(null);
    setFormError("");
    setFormFieldErrors({});
    setFormOpen(true);
  };

  const openDetail = async (row: Row) => {
    const id = rowId(row);
    setViewingDetailId(id);
    try {
      const detail = await apiRequest<Row>(`/${resource}/${id}`);
      setViewingRow(detail || row);
    } catch (error) {
      setViewingRow(row);
      notify({ title: "详情加载失败", description: `${errorMessage(error)}，已使用列表数据展示。`, variant: "warning" });
    } finally {
      setViewingDetailId("");
    }
  };

  const openEdit = async (row: Row) => {
    const id = rowId(row);
    setLoadingDetailId(id);
    try {
      const detail = await apiRequest<Row>(`/${resource}/${id}`);
      setEditingRow(detail || row);
      setFormError("");
      setFormFieldErrors({});
    } catch (error) {
      setEditingRow(row);
      notify({ title: "详情加载失败", description: `${errorMessage(error)}，已使用列表数据打开表单。`, variant: "warning" });
    } finally {
      setLoadingDetailId("");
      setFormOpen(true);
    }
  };

  const saveRow = async (payload: Row) => {
    setSaving(true);
    setFormError("");
    setFormFieldErrors({});
    try {
      const id = editingRow ? rowId(editingRow) : "";
      const requestPayload = normalizeResourcePayload(resource, payload);
      await apiRequest(editingRow ? `/${resource}/${id}` : `/${resource}`, {
        method: editingRow ? "PATCH" : "POST",
        body: JSON.stringify(requestPayload)
      });
      setFormOpen(false);
      setEditingRow(null);
      notify({ title: editingRow ? "修改已保存" : "新建已完成", variant: "success" });
      await query.refetch();
    } catch (error) {
      setFormError(errorMessage(error));
      setFormFieldErrors(apiFieldErrors(error));
      notify({ title: "保存失败", description: errorMessage(error), variant: "danger" });
    } finally {
      setSaving(false);
    }
  };

  const deleteRow = async (row: Row) => {
    const id = rowId(row);
    try {
      await apiRequest(`/${resource}/${id}`, { method: "DELETE" });
      await query.refetch();
      notify({ title: "已软删除", variant: "success" });
    } catch (error) {
      notify({ title: "删除失败", description: errorMessage(error), variant: "danger" });
    }
  };

  const restoreRow = async (row: Row) => {
    const id = rowId(row);
    try {
      await apiRequest(`/${resource}/${id}/restore`, { method: "POST" });
      await query.refetch();
      notify({ title: "已恢复", variant: "success" });
    } catch (error) {
      notify({ title: "恢复失败", description: errorMessage(error), variant: "danger" });
    }
  };

  const adjustUserCredits = async (row: Row, payload: { amount: number; reason: string }) => {
    setAdjustingCredits(true);
    try {
      await apiRequest(`/users/${rowId(row)}/credits-adjust`, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setCreditAdjustRow(null);
      await query.refetch();
      notify({ title: "点数已调整", description: `本次调整 ${payload.amount > 0 ? "+" : ""}${payload.amount} 点。`, variant: "success" });
    } catch (error) {
      notify({ title: "点数调整失败", description: errorMessage(error), variant: "danger" });
    } finally {
      setAdjustingCredits(false);
    }
  };

  const unbindAgentRelation = async (row: Row) => {
    const path = `/agent-relations/${rowId(row)}/unbind`;
    setActionLoadingKey(path);
    try {
      await apiRequest(path, { method: "POST" });
      await query.refetch();
      notify({ title: "邀请关系已解绑", variant: "success" });
    } catch (error) {
      notify({ title: "解绑失败", description: errorMessage(error), variant: "danger" });
    } finally {
      setActionLoadingKey("");
    }
  };

  const rebindAgentRelation = async (row: Row, payload: { agentId: string; inviteCode?: string }) => {
    const path = `/agent-relations/${rowId(row)}/rebind`;
    setActionLoadingKey(path);
    try {
      await apiRequest(path, { method: "POST", body: JSON.stringify(payload) });
      setAgentRebindRow(null);
      await query.refetch();
      notify({ title: "邀请关系已改绑", variant: "success" });
    } catch (error) {
      notify({ title: "改绑失败", description: errorMessage(error), variant: "danger" });
    } finally {
      setActionLoadingKey("");
    }
  };

  const exportRows = async (mode: "filtered" | "selected" | "all", ids?: string[]) => {
    setExportingKey(mode);
    try {
      const task = await apiRequest<ExportTask>("/export-tasks", {
        method: "POST",
        body: JSON.stringify({
          module: resource,
          filters: buildExportFilters(mode),
          ids: mode === "selected" && ids?.length ? ids : undefined
        })
      });
      const readyTask = await downloadExportTask(task, `seefactory-${exportFileStem(resource)}.csv`);
      task.totalRows = readyTask.totalRows;
      notify({ title: "CSV 已导出", description: `共 ${task.totalRows || 0} 行。`, variant: "success" });
    } catch (error) {
      notify({ title: "导出失败", description: errorMessage(error), variant: "danger" });
    } finally {
      setExportingKey("");
    }
  };

  const runBulkAction = async (action: "delete" | "restore") => {
    if (!selectedIds.length) {
      notify({ title: "请先选择数据", variant: "warning" });
      return;
    }
    const actionKey = action === "delete" ? "bulk-delete" : "bulk-restore";
    setBulkActionKey(actionKey);
    try {
      const result = await apiRequest<BulkActionResult>(`/${resource}/batch-${action}`, {
        method: "POST",
        body: JSON.stringify({ ids: selectedIds })
      });
      setSelectedIds([]);
      await query.refetch();
      notify({
        title: action === "delete" ? "已批量软删除" : "已批量恢复",
        description: `匹配 ${result.matchedCount || 0} 条，实际处理 ${result.modifiedCount || 0} 条。`,
        variant: "success"
      });
    } catch (error) {
      notify({
        title: action === "delete" ? "批量删除失败" : "批量恢复失败",
        description: errorMessage(error),
        variant: "danger"
      });
    } finally {
      setBulkActionKey("");
    }
  };

  const batchMapProviderModels = async () => {
    if (!selectedIds.length) {
      notify({ title: "请先选择上游模型", variant: "warning" });
      return;
    }
    setBatchMapping(true);
    try {
      const result = await apiRequest<BulkActionResult>("/provider-models/batch-map", {
        method: "POST",
        body: JSON.stringify({
          ids: selectedIds,
          status: "online"
        })
      });
      setSelectedIds([]);
      await query.refetch();
      notify({
        title: "已批量映射上游模型",
        description: `匹配 ${result.matchedCount || 0} 条，完成映射 ${result.modifiedCount || 0} 条。`,
        variant: "success"
      });
    } catch (error) {
      notify({ title: "批量映射失败", description: errorMessage(error), variant: "danger" });
    } finally {
      setBatchMapping(false);
    }
  };

  const clearFilters = () => {
    setKeyword("");
    setStatusFilter("");
    setEnabledFilter("all");
    setDateFrom("");
    setDateTo("");
    setIncludeDeleted(false);
    setSortBy("createdAt");
    setSortOrder("desc");
  };

  const renderFilterControls = (showClear = true) => (
    <>
      {canFilterStatus ? (
        <select
          className="focus-ring h-10 rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          <option value="">全部状态</option>
          {statusOptions[resource].map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      ) : null}
      {canFilterEnabled ? (
        <select
          className="focus-ring h-10 rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text"
          value={enabledFilter}
          onChange={(event) => setEnabledFilter(event.target.value as "all" | "true" | "false")}
        >
          <option value="all">全部启用状态</option>
          <option value="true">启用</option>
          <option value="false">停用</option>
        </select>
      ) : null}
      <Input className="lg:w-36" type="date" aria-label="开始日期" title="按创建时间筛选：开始日期" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
      <Input className="lg:w-36" type="date" aria-label="结束日期" title="按创建时间筛选：结束日期" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
      <Button
        variant={includeDeleted ? "secondary" : "ghost"}
        size="sm"
        onClick={() => setIncludeDeleted((value) => !value)}
      >
        {includeDeleted ? "隐藏已删" : "显示已删"}
      </Button>
      {showClear ? (
        <Button variant="ghost" size="sm" onClick={clearFilters}>
          清空筛选
        </Button>
      ) : null}
    </>
  );

  const columns = useMemo(() => {
    const base = [
      { key: "name", label: "名称" },
      { key: "title", label: "标题" },
      { key: "nickname", label: "昵称" },
      { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || row.enabled || "-")} /> },
      { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
    ];
    if (resource === "users") {
      return [
        { key: "nickname", label: "昵称" },
        { key: "email", label: "邮箱" },
        { key: "creditBalance", label: "点数" },
        { key: "creditFrozenBalance", label: "冻结点数" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "createdAt", label: "注册时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "auth-identities") {
      return [
        { key: "userId", label: "用户 ID" },
        { key: "provider", label: "平台" },
        { key: "providerUserId", label: "平台用户 ID" },
        { key: "appId", label: "应用 ID" },
        { key: "nickname", label: "平台昵称" },
        {
          key: "deletedAt",
          label: "状态",
          render: (row: Row) => <Status value={row.deletedAt ? "已解绑" : "已绑定"} />
        },
        { key: "createdAt", label: "绑定时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "tool-categories") {
      return [
        { key: "key", label: "分类 Key" },
        { key: "name", label: "分类名称" },
        { key: "enabled", label: "状态", render: (row: Row) => <Status value={String(row.enabled)} /> },
        { key: "sort", label: "排序" },
        { key: "updatedAt", label: "更新时间", render: (row: Row) => formatDate(row.updatedAt as string) }
      ];
    }
    if (resource === "assets") {
      return [
        { key: "type", label: "类型" },
        { key: "mimeType", label: "MIME" },
        { key: "size", label: "大小/字节" },
        { key: "userId", label: "用户 ID" },
        { key: "url", label: "URL", render: (row: Row) => <span className="line-clamp-2">{displayText(row.url)}</span> },
        { key: "createdAt", label: "上传时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "works") {
      return [
        { key: "title", label: "标题" },
        { key: "toolKey", label: "工具" },
        { key: "type", label: "类型" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "galleryStatus", label: "广场状态", render: (row: Row) => <Status value={String(row.galleryStatus || "-")} /> },
        { key: "downloadEnabled", label: "下载", render: (row: Row) => <Status value={String(row.downloadEnabled)} /> },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "generation-tasks") {
      return [
        { key: "toolKey", label: "工具" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "modelKey", label: "模型" },
        { key: "capabilityKey", label: "能力" },
        { key: "costPoints", label: "消耗" },
        { key: "providerAttempts", label: "尝试" },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "generation-quotes") {
      return [
        { key: "toolKey", label: "工具" },
        { key: "modeKey", label: "模式" },
        { key: "channelOfferId", label: "渠道 ID" },
        { key: "pricePoints", label: "锁定点数" },
        { key: "pricingVersion", label: "价格版本" },
        { key: "consumedAt", label: "使用时间", render: (row: Row) => formatDate(row.consumedAt as string) },
        { key: "expiresAt", label: "过期时间", render: (row: Row) => formatDate(row.expiresAt as string) },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "providers") {
      return [
        { key: "providerKey", label: "供应方标识" },
        { key: "name", label: "名称" },
        { key: "endpointBaseUrl", label: "接口地址", render: (row: Row) => <span className="line-clamp-1">{displayText(row.endpointBaseUrl)}</span> },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "weight", label: "权重" },
        { key: "priority", label: "优先级" },
        { key: "lastResponseMs", label: "响应/ms" },
        { key: "lastTestAt", label: "最近测试", render: (row: Row) => formatDate(row.lastTestAt as string) }
      ];
    }
    if (resource === "provider-models") {
      return [
        { key: "endpointRouting", label: "端点路由", render: (row: Row) => <span className="line-clamp-2" title={modelRoutingSummary(row)}>{displayText(modelRoutingSummary(row))}</span> },
        { key: "providerKey", label: "供应方" },
        { key: "upstreamModelName", label: "上游模型" },
        { key: "status", label: "上游状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "mappedModelKey", label: "平台模型", render: (row: Row) => displayText(row.mappedModelKey || row.mapped_model_key) },
        { key: "mappedCapabilityStatus", label: "平台状态", render: (row: Row) => <Status value={String(row.mappedCapabilityStatus || row.mapped_capability_status || "-")} /> },
        { key: "mappedPriceCents", label: "价格/分", render: (row: Row) => displayText(row.mappedPriceCents ?? row.mapped_price_cents) },
        { key: "syncedAt", label: "同步时间", render: (row: Row) => formatDate(row.syncedAt as string) }
      ];
    }
    if (resource === "models") {
      return [
        { key: "endpointRouting", label: "端点路由", render: (row: Row) => <span className="line-clamp-2" title={modelRoutingSummary(row)}>{displayText(modelRoutingSummary(row))}</span> },
        { key: "modelKey", label: "模型标识" },
        { key: "name", label: "名称" },
        { key: "publicName", label: "用户端渠道" },
        { key: "publicVisible", label: "可见", render: (row: Row) => <Status value={row.publicVisible === false ? "disabled" : "enabled"} /> },
        { key: "publicEnabled", label: "可选", render: (row: Row) => <Status value={row.publicEnabled === false ? "disabled" : "enabled"} /> },
        { key: "modality", label: "输出模态" },
        { key: "nodeType", label: "节点" },
        { key: "provider", label: "供应方", render: (row: Row) => displayText(row.provider || row.providerKey) },
        { key: "upstreamModelName", label: "上游模型" },
        { key: "priceCents", label: "价格/分", render: (row: Row) => displayText(row.priceCents ?? row.pricePoints ?? 0) },
        { key: "pricingVersion", label: "价格版本" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> }
      ];
    }
    if (resource === "components") {
      return [
        { key: "componentKey", label: "组件 Key" },
        { key: "label", label: "名称" },
        { key: "category", label: "分类" },
        { key: "modelKey", label: "模型" },
        { key: "updatedAt", label: "更新时间", render: (row: Row) => formatDate(row.updatedAt as string) }
      ];
    }
    if (resource === "provider-jobs") {
      return [
        { key: "providerKey", label: "供应方" },
        { key: "modelKey", label: "模型" },
        { key: "upstreamJobId", label: "上游任务" },
        { key: "mode", label: "模式" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "lastPolledAt", label: "最近轮询", render: (row: Row) => formatDate(row.lastPolledAt as string) },
        { key: "updatedAt", label: "更新时间", render: (row: Row) => formatDate(row.updatedAt as string) }
      ];
    }
    if (resource === "workflows") {
      return [
        { key: "title", label: "标题" },
        { key: "userId", label: "作者" },
        { key: "editorMode", label: "编辑模式" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "isImportedFromSeeflow", label: "导入", render: (row: Row) => <Status value={String(row.isImportedFromSeeflow)} /> },
        { key: "latestVersionId", label: "最新版本", render: (row: Row) => displayText(row.latestVersionId) },
        { key: "updatedAt", label: "更新时间", render: (row: Row) => formatDate(row.updatedAt as string) }
      ];
    }
    if (resource === "workflow-versions") {
      return [
        { key: "title", label: "标题" },
        { key: "licenseMode", label: "授权" },
        { key: "pricePoints", label: "售价/点" },
        { key: "visibility", label: "可见性", render: (row: Row) => <Status value={String(row.visibility || "-")} /> },
        { key: "versionStatus", label: "版本状态", render: (row: Row) => <Status value={String(row.versionStatus || "-")} /> },
        { key: "trialEnabled", label: "试运行", render: (row: Row) => <Status value={String(row.trialEnabled)} /> },
        { key: "createdAt", label: "发布时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "case-contents") {
      return [
        { key: "title", label: "标题" },
        { key: "caseType", label: "类型" },
        { key: "category", label: "分类" },
        { key: "licenseMode", label: "授权" },
        { key: "pricePoints", label: "售价/点" },
        { key: "visibility", label: "可见性", render: (row: Row) => <Status value={String(row.visibility || "-")} /> },
        { key: "featured", label: "精选", render: (row: Row) => <Status value={String(row.featured)} /> },
        { key: "sort", label: "排序" },
        { key: "updatedAt", label: "更新时间", render: (row: Row) => formatDate(row.updatedAt as string) }
      ];
    }
    if (resource === "workflow-purchases") {
      return [
        { key: "buyerUserId", label: "购买用户" },
        { key: "creatorUserId", label: "创作者" },
        { key: "pricePoints", label: "售价/点" },
        { key: "creatorIncomePoints", label: "创作者收益" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "runnable", label: "可运行", render: (row: Row) => <Status value={String(row.runnable)} /> },
        { key: "purchasedAt", label: "购买时间", render: (row: Row) => formatDate(row.purchasedAt as string) }
      ];
    }
    if (resource === "workflow-creator-income") {
      return [
        { key: "creatorUserId", label: "创作者" },
        { key: "grossPoints", label: "成交点数" },
        { key: "platformFeePoints", label: "平台抽佣" },
        { key: "incomePoints", label: "应得收益" },
        { key: "availablePoints", label: "可用点数" },
        { key: "status", label: "收益状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "frozenUntil", label: "冻结到期", render: (row: Row) => formatDate(row.frozenUntil as string) }
      ];
    }
    if (resource === "workflow-runs") {
      return [
        { key: "userId", label: "运行用户" },
        { key: "caseContentId", label: "案例" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "isTrial", label: "试运行", render: (row: Row) => <Status value={String(row.isTrial)} /> },
        { key: "estimatedPoints", label: "预估/点" },
        { key: "actualPoints", label: "实际/点" },
        { key: "frozenPoints", label: "冻结/点" },
        { key: "settledPoints", label: "结算/点" },
        { key: "releasedPoints", label: "释放/点" },
        { key: "failureReason", label: "失败摘要", render: (row: Row) => <span className="line-clamp-2">{displayText(row.failureReason)}</span> },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "workflow-run-nodes") {
      return [
        { key: "workflowRunId", label: "运行记录" },
        { key: "generationTaskId", label: "生成任务" },
        { key: "workId", label: "作品" },
        { key: "nodeId", label: "节点 ID" },
        { key: "componentKey", label: "组件" },
        { key: "label", label: "节点名称" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "costPoints", label: "消耗/点" },
        { key: "isTerminalOutput", label: "最终输出", render: (row: Row) => <Status value={String(row.isTerminalOutput)} /> },
        { key: "isIntermediateOutput", label: "中间输出", render: (row: Row) => <Status value={String(row.isIntermediateOutput)} /> },
        { key: "errorMessage", label: "错误摘要", render: (row: Row) => <span className="line-clamp-2">{displayText(row.errorMessage)}</span> },
        { key: "updatedAt", label: "更新时间", render: (row: Row) => formatDate(row.updatedAt as string) }
      ];
    }
    if (resource === "workflow-manifests") {
      return [
        { key: "userId", label: "用户" },
        { key: "direction", label: "方向" },
        { key: "workflowId", label: "Workflow" },
        { key: "workflowVersionId", label: "发布版本" },
        { key: "sourceFilename", label: "来源文件" },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "payment-orders") {
      return [
        { key: "orderNo", label: "订单号" },
        { key: "provider", label: "渠道" },
        { key: "amount", label: "金额/分" },
        { key: "points", label: "点数" },
        { key: "creditedPoints", label: "入账点数" },
        { key: "rateVersion", label: "汇率版本" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "payment/crypto-orders") {
      return [
        { key: "bridgeProvider", label: "Bridge" },
        { key: "chainName", label: "公链" },
        { key: "token", label: "稳定币" },
        { key: "payAmount", label: "应付数量" },
        { key: "payCurrency", label: "支付币种" },
        { key: "creditedPoints", label: "入账点数" },
        { key: "rateVersion", label: "汇率版本" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "bridgeStatus", label: "Provider 状态" },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "payment/telegram-stars-orders") {
      return [
        { key: "amountCents", label: "金额/分" },
        { key: "starsAmount", label: "Stars" },
        { key: "starsPerPoint", label: "Stars/点" },
        { key: "points", label: "订单点数" },
        { key: "creditedPoints", label: "入账点数" },
        { key: "rateVersion", label: "汇率版本" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "telegramPaymentChargeId", label: "Telegram Charge" },
        { key: "expiresAt", label: "过期时间", render: (row: Row) => formatDate(row.expiresAt as string) },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "credit-rules" || resource === "recharge-settings") {
      return [
        { key: "key", label: "Key" },
        { key: "value", label: "配置值", render: (row: Row) => <span className="line-clamp-2">{displayJson(row.value)}</span> },
        { key: "enabled", label: "状态", render: (row: Row) => <Status value={String(row.enabled)} /> },
        { key: "updatedAt", label: "更新时间", render: (row: Row) => formatDate(row.updatedAt as string) }
      ];
    }
    if (resource === "credit-transactions") {
      return [
        { key: "userId", label: "用户 ID" },
        { key: "type", label: "类型" },
        { key: "amount", label: "变动点数" },
        { key: "balanceAfter", label: "变动后余额" },
        { key: "frozenAfter", label: "变动后冻结" },
        { key: "reason", label: "原因" },
        { key: "operatorId", label: "操作人" },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "commission-records") {
      return [
        { key: "agentUserId", label: "代理用户" },
        { key: "paymentOrderId", label: "支付订单" },
        { key: "level", label: "层级" },
        { key: "sourceAmountCents", label: "来源金额/分" },
        { key: "commissionAmountCents", label: "佣金/分" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "settleAt", label: "应结算时间", render: (row: Row) => formatDate(row.settleAt as string) },
        { key: "settledAt", label: "实际结算", render: (row: Row) => formatDate(row.settledAt as string) },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "export-tasks") {
      return [
        { key: "module", label: "模块" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "totalRows", label: "行数" },
        { key: "fileSize", label: "文件大小" },
        { key: "provider", label: "存储" },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    if (resource === "wallet-withdrawals") {
      return [
        { key: "userId", label: "用户 ID" },
        { key: "amount", label: "金额" },
        { key: "currency", label: "币种" },
        { key: "chain", label: "提现链" },
        { key: "token", label: "代币" },
        { key: "status", label: "状态", render: (row: Row) => <Status value={String(row.status || "-")} /> },
        { key: "payoutRef", label: "付款凭证" },
        { key: "createdAt", label: "创建时间", render: (row: Row) => formatDate(row.createdAt as string) }
      ];
    }
    return base;
  }, [resource]);

  return (
    <div className="space-y-4">
      <ModelAccessPanel activeResource={resource} />
      <EconomyRulesPanel activeResource={resource} />
      <WorkflowOpsPanel activeResource={resource} />
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-semibold">{resourceTitles[resource] || "数据管理"}</h1>
          <p className="mt-1 text-sm text-admin-muted">支持分页、搜索、批量选择、CSV 导出、软删除、恢复和关键业务操作。</p>
        </div>
        <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center lg:justify-end">
          <div className="flex gap-2 lg:hidden">
            <Input className="min-w-0 flex-1" placeholder={keywordPlaceholder(resource)} value={keyword} onChange={(event) => setKeyword(event.target.value)} />
            <Button variant="secondary" size="sm" onClick={() => setFiltersOpen(true)}>
              <SlidersHorizontal size={15} />
              筛选{activeFilterCount ? ` ${activeFilterCount}` : ""}
            </Button>
          </div>
          <div className="hidden flex-wrap items-center justify-end gap-2 lg:flex">
            <Input className="lg:w-64" placeholder={keywordPlaceholder(resource)} value={keyword} onChange={(event) => setKeyword(event.target.value)} />
            {renderFilterControls()}
          </div>
        </div>
      </div>

      <DataTable
        title={resourceTitles[resource] || resource}
        rows={query.data?.list}
        columns={columns.map((column) => ({ sortable: true, ...column }))}
        loading={query.isLoading}
        refreshing={query.isFetching && !query.isLoading}
        errorText={query.isError ? errorMessage(query.error, "列表加载失败") : ""}
        onRefresh={() => query.refetch()}
        pagination={{
          page: query.data?.page || page,
          pageSize: query.data?.pageSize || pageSize,
          total: query.data?.total || 0,
          hasMore: query.data?.hasMore,
          onPageChange: setPage,
          onPageSizeChange: setPageSize
        }}
        selectable
        selectedIds={selectedIds}
        onSelectedIdsChange={setSelectedIds}
        rowId={rowId}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(nextSortBy, nextSortOrder) => {
          setSortBy(nextSortBy);
          setSortOrder(nextSortOrder);
        }}
        headerActions={
          <>
            {extraHeaderActions}
            {resource === "commission-records" ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={actionLoadingKey === "/commission-records/settle-due"}
                onClick={() => runAction("/commission-records/settle-due", "到期佣金已结算")}
              >
                <CheckCircle2 size={14} />
                {actionLoadingKey === "/commission-records/settle-due" ? "结算中" : "结算到期"}
              </Button>
            ) : null}
            {resource === "provider-jobs" ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={actionLoadingKey === "/provider-jobs/poll"}
                onClick={() => runAction("/provider-jobs/poll", "Provider 任务轮询完成")}
              >
                <RefreshCw size={14} />
                {actionLoadingKey === "/provider-jobs/poll" ? "轮询中" : "手动轮询"}
              </Button>
            ) : null}
            {resource === "provider-models" ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={!selectedIds.length || batchMapping}
                onClick={batchMapProviderModels}
              >
                <CheckCircle2 size={14} />
                {batchMapping ? "映射中" : "批量映射"}
              </Button>
            ) : null}
            {canCreate ? (
              <Button size="sm" onClick={openCreate}>
                <Plus size={14} />
                新建
              </Button>
            ) : null}
            {canDeleteRestore ? (
              <>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={!selectedIds.length || Boolean(bulkActionKey)}
                  onClick={() => runBulkAction("delete")}
                >
                  <Trash2 size={14} />
                  {bulkActionKey === "bulk-delete" ? "删除中" : "删除已选"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!selectedIds.length || Boolean(bulkActionKey)}
                  onClick={() => runBulkAction("restore")}
                >
                  <Undo2 size={14} />
                  {bulkActionKey === "bulk-restore" ? "恢复中" : "恢复已选"}
                </Button>
              </>
            ) : null}
            <Button variant="secondary" size="sm" disabled={Boolean(exportingKey)} onClick={() => exportRows("filtered")}>
              <Download size={14} />
              {exportingKey === "filtered" ? "导出中" : "导出筛选"}
            </Button>
            <Button variant="ghost" size="sm" disabled={!selectedIds.length || Boolean(exportingKey)} onClick={() => exportRows("selected", selectedIds)}>
              <Download size={14} />
              {exportingKey === "selected" ? "导出中" : "导出已选"}
            </Button>
            <Button variant="ghost" size="sm" disabled={Boolean(exportingKey)} onClick={() => exportRows("all")}>
              <Download size={14} />
              {exportingKey === "all" ? "导出中" : "导出全量"}
            </Button>
          </>
        }
        actions={(row) => {
          const id = rowId(row);
          const caseContentVisibility = String(row.visibility || row.listingStatus || "");
          const isCaseContent = resource === "case-contents";
          const caseContentHidden = caseContentVisibility === "hidden" || row.public === false;
          const caseContentDisabled = caseContentVisibility === "disabled";
          return (
            <>
              <Button variant="secondary" size="sm" disabled={viewingDetailId === id} onClick={() => openDetail(row)}>
                <Eye size={14} />
                {viewingDetailId === id ? "加载" : "详情"}
              </Button>
              {resource === "generation-tasks" ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={String(row.status) !== "failed"}
                    onClick={() => runAction(`/generation-tasks/${id}/retry`, "任务已重新排队")}
                  >
                    <RotateCcw size={14} />
                    重试
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => runAction(`/generation-tasks/${id}/sync`, "任务状态已同步")}>
                    <RefreshCw size={14} />
                    同步
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={!taskCanCancel(row.status) || actionLoadingKey === `/generation-tasks/${id}/cancel`}
                    onClick={() => runAction(`/generation-tasks/${id}/cancel`, "任务已取消")}
                  >
                    <XCircle size={14} />
                    {actionLoadingKey === `/generation-tasks/${id}/cancel` ? "取消中" : "取消"}
                  </Button>
                </>
              ) : null}
              {resource === "auth-identities" && !row.deletedAt ? (
                <Button variant="ghost" size="sm" onClick={() => runAction(`/auth-identities/${id}/set-primary`, "已设为主身份")}>
                  <KeyRound size={14} />
                  设主
                </Button>
              ) : null}
              {resource === "users" ? (
                <Button variant="secondary" size="sm" onClick={() => setCreditAdjustRow(row)}>
                  <Coins size={14} />
                  调点数
                </Button>
              ) : null}
              {resource === "gallery-works" ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={actionLoadingKey === `/gallery-works/${id}/feature` || actionLoadingKey === `/gallery-works/${id}/unfeature`}
                    onClick={() => {
                      if (row.galleryFeatured) {
                        void runAction(`/gallery-works/${id}/unfeature`, "已取消精选");
                      } else {
                        void runAction(`/gallery-works/${id}/feature`, "已设为精选");
                      }
                    }}
                  >
                    <CheckCircle2 size={14} />
                    {row.galleryFeatured ? "取消精选" : "精选"}
                  </Button>
                  <Button
                    variant={String(row.galleryStatus) === "hidden" || row.galleryVisible === false ? "secondary" : "ghost"}
                    size="sm"
                    disabled={actionLoadingKey === `/gallery-works/${id}/hide` || actionLoadingKey === `/gallery-works/${id}/restore`}
                    onClick={() => {
                      if (String(row.galleryStatus) === "hidden" || row.galleryVisible === false) {
                        void runAction(`/gallery-works/${id}/restore`, "作品已恢复公开");
                      } else {
                        void runAction(`/gallery-works/${id}/hide`, "作品已隐藏");
                      }
                    }}
                  >
                    {String(row.galleryStatus) === "hidden" || row.galleryVisible === false ? <Undo2 size={14} /> : <XCircle size={14} />}
                    {String(row.galleryStatus) === "hidden" || row.galleryVisible === false ? "恢复公开" : "隐藏"}
                  </Button>
                </>
              ) : null}
              {isCaseContent ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={actionLoadingKey === `/case-contents/${id}/feature` || actionLoadingKey === `/case-contents/${id}/unfeature`}
                    onClick={() => {
                      if (row.featured) {
                        void runAction(`/case-contents/${id}/unfeature`, "统一案例已取消精选");
                      } else {
                        void runAction(`/case-contents/${id}/feature`, "统一案例已设为精选");
                      }
                    }}
                  >
                    <CheckCircle2 size={14} />
                    {row.featured ? "取消精选" : "精选"}
                  </Button>
                  <Button
                    variant={caseContentHidden || caseContentDisabled ? "secondary" : "ghost"}
                    size="sm"
                    disabled={actionLoadingKey === `/case-contents/${id}/hide` || actionLoadingKey === `/case-contents/${id}/list`}
                    onClick={() => {
                      if (caseContentHidden || caseContentDisabled) {
                        void runAction(`/case-contents/${id}/list`, "统一案例已恢复公开");
                      } else {
                        void runAction(`/case-contents/${id}/hide`, "统一案例已隐藏");
                      }
                    }}
                  >
                    {caseContentHidden || caseContentDisabled ? <Undo2 size={14} /> : <XCircle size={14} />}
                    {caseContentHidden || caseContentDisabled ? "恢复公开" : "隐藏"}
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={caseContentDisabled || actionLoadingKey === `/case-contents/${id}/disable`}
                    onClick={() => runAction(`/case-contents/${id}/disable`, "统一案例已禁用")}
                  >
                    <XCircle size={14} />
                    {actionLoadingKey === `/case-contents/${id}/disable` ? "禁用中" : "禁用"}
                  </Button>
                </>
              ) : null}
              {resource === "payment-orders" ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={String(row.status) === "paid" || actionLoadingKey === `/payment-orders/${id}/mark-paid`}
                    onClick={() => runAction(`/payment-orders/${id}/mark-paid`, "订单已标记为已支付")}
                  >
                    <CheckCircle2 size={14} />
                    {actionLoadingKey === `/payment-orders/${id}/mark-paid` ? "处理中" : "标已付"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={String(row.status) === "paid" || actionLoadingKey === `/payment-orders/${id}/close`}
                    onClick={() => runAction(`/payment-orders/${id}/close`, "订单已关闭")}
                  >
                    <XCircle size={14} />
                    {actionLoadingKey === `/payment-orders/${id}/close` ? "处理中" : "关闭"}
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={String(row.status) === "paid" || actionLoadingKey === `/payment-orders/${id}/mark-failed`}
                    onClick={() => runAction(`/payment-orders/${id}/mark-failed`, "订单已标记失败")}
                  >
                    <XCircle size={14} />
                    {actionLoadingKey === `/payment-orders/${id}/mark-failed` ? "处理中" : "失败"}
                  </Button>
                </>
              ) : null}
              {resource === "payment-providers" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={actionLoadingKey === `/payment-providers/${id}/test`}
                  onClick={() => runAction(`/payment-providers/${id}/test`, "支付渠道测试完成")}
                >
                  <Activity size={14} />
                  {actionLoadingKey === `/payment-providers/${id}/test` ? "测试中" : "测配置"}
                </Button>
              ) : null}
              {(resource === "newapi-providers" || resource === "generation-provider-configs") ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={actionLoadingKey === `/newapi-providers/${id}/test`}
                    onClick={() => runAction(`/newapi-providers/${id}/test`, "NewAPI 渠道测试完成")}
                  >
                    <Activity size={14} />
                    {actionLoadingKey === `/newapi-providers/${id}/test` ? "测试中" : "测配置"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={actionLoadingKey === `/newapi-providers/${id}/test-model`}
                    onClick={() => runAction(`/newapi-providers/${id}/test-model`, "模型连通性测试完成")}
                  >
                    <RefreshCw size={14} />
                    {actionLoadingKey === `/newapi-providers/${id}/test-model` ? "测试中" : "测模型"}
                  </Button>
                </>
              ) : null}
              {resource === "providers" ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={actionLoadingKey === `/providers/${id}/test`}
                    onClick={() => runAction(`/providers/${id}/test`, "模型供应方测试完成")}
                  >
                    <Activity size={14} />
                    {actionLoadingKey === `/providers/${id}/test` ? "测试中" : "测连接"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={actionLoadingKey === `/providers/${id}/sync-models`}
                    onClick={() => runAction(`/providers/${id}/sync-models`, "上游模型同步完成")}
                  >
                    <RefreshCw size={14} />
                    {actionLoadingKey === `/providers/${id}/sync-models` ? "同步中" : "同步模型"}
                  </Button>
                </>
              ) : null}
              {resource === "provider-models" ? (
                <Button variant="secondary" size="sm" disabled={loadingDetailId === id} onClick={() => openEdit(row)}>
                  <Pencil size={14} />
                  {loadingDetailId === id ? "加载" : "映射"}
                </Button>
              ) : null}
              {resource === "provider-jobs" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={actionLoadingKey === `/provider-jobs/${id}/refresh`}
                  onClick={() => runAction(`/provider-jobs/${id}/refresh`, "Provider 任务已刷新")}
                >
                  <RefreshCw size={14} />
                  {actionLoadingKey === `/provider-jobs/${id}/refresh` ? "刷新中" : "刷新"}
                </Button>
              ) : null}
              {resource === "payment/crypto-orders" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={actionLoadingKey === `/payment/crypto-orders/${id}/sync`}
                  onClick={() => runAction(`/payment/crypto-orders/${id}/sync`, "Crypto 订单已同步")}
                >
                  <RefreshCw size={14} />
                  {actionLoadingKey === `/payment/crypto-orders/${id}/sync` ? "同步中" : "同步"}
                </Button>
              ) : null}
              {resource === "payment/telegram-stars-orders" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={actionLoadingKey === `/payment/telegram-stars-orders/${id}/sync`}
                  onClick={() => runAction(`/payment/telegram-stars-orders/${id}/sync`, "Stars 订单已同步")}
                >
                  <RefreshCw size={14} />
                  {actionLoadingKey === `/payment/telegram-stars-orders/${id}/sync` ? "同步中" : "同步"}
                </Button>
              ) : null}
              {resource === "agreements" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={String(row.status) === "published" || actionLoadingKey === `/agreements/by-id/${id}/publish`}
                  onClick={() => runAction(`/agreements/by-id/${id}/publish`, "协议已发布")}
                >
                  <CheckCircle2 size={14} />
                  {actionLoadingKey === `/agreements/by-id/${id}/publish` ? "发布中" : "发布"}
                </Button>
              ) : null}
              {resource === "agent-relations" ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={actionLoadingKey === `/agent-relations/${id}/rebind`}
                    onClick={() => setAgentRebindRow(row)}
                  >
                    <KeyRound size={14} />
                    改绑
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={String(row.status) !== "active" || actionLoadingKey === `/agent-relations/${id}/unbind`}
                    onClick={() => unbindAgentRelation(row)}
                  >
                    <XCircle size={14} />
                    {actionLoadingKey === `/agent-relations/${id}/unbind` ? "解绑中" : "解绑"}
                  </Button>
                </>
              ) : null}
              {(canEdit || canDeleteRestore) ? (
                <>
                  {canEdit ? (
                    <Button variant="secondary" size="sm" disabled={loadingDetailId === id} onClick={() => openEdit(row)}>
                      <Pencil size={14} />
                      {loadingDetailId === id ? "加载" : "编辑"}
                    </Button>
                  ) : null}
                  {canDeleteRestore ? (
                    row.deletedAt ? (
                      <Button variant="ghost" size="sm" onClick={() => restoreRow(row)}>
                        <Undo2 size={14} />
                        恢复
                      </Button>
                    ) : (
                      <Button variant="danger" size="sm" onClick={() => deleteRow(row)}>
                        <Trash2 size={14} />
                        删除
                      </Button>
                    )
                  ) : null}
                </>
              ) : null}
            </>
          );
        }}
      />
      {formOpen ? (
        <ResourceFormModal
          title={`${editingRow ? "编辑" : "新建"}${resourceTitles[resource] || resource}`}
          resource={resource}
          fields={fields}
          row={editingRow}
          saving={saving}
          error={formError}
          fieldErrors={formFieldErrors}
          onClose={() => setFormOpen(false)}
          onSave={saveRow}
        />
      ) : null}
      {viewingRow ? (
        <DetailModal
          title={`${resourceTitles[resource] || resource}详情`}
          subtitle={rowId(viewingRow) ? `ID：${rowId(viewingRow)}` : undefined}
          data={viewingRow}
          onClose={() => setViewingRow(null)}
        />
      ) : null}
      {creditAdjustRow ? (
        <CreditAdjustModal
          row={creditAdjustRow}
          saving={adjustingCredits}
          onClose={() => setCreditAdjustRow(null)}
          onSave={(payload) => adjustUserCredits(creditAdjustRow, payload)}
        />
      ) : null}
      {agentRebindRow ? (
        <AgentRelationRebindModal
          row={agentRebindRow}
          saving={actionLoadingKey === `/agent-relations/${rowId(agentRebindRow)}/rebind`}
          onClose={() => setAgentRebindRow(null)}
          onSave={(payload) => rebindAgentRelation(agentRebindRow, payload)}
        />
      ) : null}
      {filtersOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="筛选条件">
          <button
            type="button"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            aria-label="关闭筛选"
            onClick={() => setFiltersOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[86vh] overflow-y-auto rounded-t-lg border border-admin-line bg-admin-panel2 p-4 shadow-glow">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-admin-text">筛选条件</h2>
                <p className="mt-1 text-xs text-admin-muted">当前列表会按所选条件实时刷新。</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setFiltersOpen(false)} aria-label="关闭筛选">
                <X size={18} />
              </Button>
            </div>

            <div className="grid gap-3">
              {renderFilterControls(false)}
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={clearFilters}>清空筛选</Button>
              <Button onClick={() => setFiltersOpen(false)}>完成</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CreditAdjustModal({
  row,
  saving,
  onClose,
  onSave
}: {
  row: Row;
  saving?: boolean;
  onClose: () => void;
  onSave: (payload: { amount: number; reason: string }) => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("admin_adjust");
  const [error, setError] = useState("");
  const currentBalance = Number(row.creditBalance || 0);

  const submit = async () => {
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount === 0) {
      setError("请输入非 0 的点数调整值");
      return;
    }
    if (!Number.isInteger(numericAmount)) {
      setError("点数调整值必须为整数");
      return;
    }
    setError("");
    await onSave({
      amount: numericAmount,
      reason: reason.trim() || "admin_adjust"
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:justify-center sm:p-6">
      <div className="w-full rounded-t-lg border border-admin-line bg-admin-panel2 p-4 shadow-glow sm:max-w-lg sm:rounded-lg sm:p-5">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-admin-text">调整用户点数</h2>
            <p className="mt-1 text-xs text-admin-muted">直接写入点数流水和审计日志，不需要二次确认。</p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭点数调整">
            <X size={18} />
          </Button>
        </div>

        <div className="grid gap-3">
          <div className="rounded-md border border-admin-line bg-black/20 p-3">
            <div className="text-xs text-admin-muted">用户</div>
            <div className="mt-2 text-sm text-admin-text">{displayText(row.nickname || row.email || row.account || rowId(row))}</div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-md border border-admin-line bg-black/20 p-3">
              <div className="text-xs text-admin-muted">当前余额</div>
              <div className="mt-2 text-xl font-semibold text-admin-cyan">{currentBalance}</div>
            </div>
            <div className="rounded-md border border-admin-line bg-black/20 p-3">
              <div className="text-xs text-admin-muted">调整后预估</div>
              <div className="mt-2 text-xl font-semibold text-admin-text">{Number.isFinite(Number(amount)) ? currentBalance + Number(amount || 0) : currentBalance}</div>
            </div>
          </div>
          <label className="space-y-2">
            <span className="text-sm text-admin-muted">调整点数</span>
            <Input
              type="number"
              value={amount}
              placeholder="增加填正数，扣减填负数"
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <label className="space-y-2">
            <span className="text-sm text-admin-muted">流水原因</span>
            <Input
              value={reason}
              placeholder="填写流水原因，例如 人工补点、异常扣回、活动赠送"
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          {error ? <div className="rounded-md border border-admin-rose/30 bg-admin-rose/10 p-3 text-sm text-admin-rose">{error}</div> : null}
        </div>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose}>取消</Button>
          <Button disabled={saving} onClick={submit}>{saving ? "调整中" : "保存调整"}</Button>
        </div>
      </div>
    </div>
  );
}

function AgentRelationRebindModal({
  row,
  saving,
  onClose,
  onSave
}: {
  row: Row;
  saving?: boolean;
  onClose: () => void;
  onSave: (payload: { agentId: string; inviteCode?: string }) => Promise<void>;
}) {
  const agentOptionsQuery = useQuery({
    queryKey: ["resource-form-select-options"],
    queryFn: fetchResourceSelectOptions,
    staleTime: 60_000
  });
  const [agentId, setAgentId] = useState(() => firstText(row, ["agentId"]));
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState("");
  const agentOptions = mergeCurrentOptions(agentOptionsQuery.data?.agents || [], agentId);

  const submit = async () => {
    if (!agentId.trim()) {
      setError("请选择新的代理");
      return;
    }
    setError("");
    await onSave({
      agentId: agentId.trim(),
      inviteCode: inviteCode.trim() || undefined
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:justify-center sm:p-6">
      <div className="w-full rounded-t-lg border border-admin-line bg-admin-panel2 p-4 shadow-glow sm:max-w-lg sm:rounded-lg sm:p-5">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-admin-text">改绑邀请关系</h2>
            <p className="mt-1 text-xs text-admin-muted">改绑后该用户只保留一个有效代理关系，并写入审计日志。</p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭改绑邀请关系">
            <X size={18} />
          </Button>
        </div>

        <div className="grid gap-3">
          <div className="rounded-md border border-admin-line bg-black/20 p-3">
            <div className="text-xs text-admin-muted">当前绑定用户</div>
            <div className="mt-2 text-sm text-admin-text">{displayText(row.userId || rowId(row))}</div>
          </div>
          <label className="space-y-2">
            <span className="text-sm text-admin-muted">新代理</span>
            <select
              className="focus-ring h-10 w-full rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text disabled:cursor-not-allowed disabled:opacity-70"
              value={agentId}
              disabled={agentOptionsQuery.isLoading}
              onChange={(event) => setAgentId(event.target.value)}
            >
              <option value="">{agentOptionsQuery.isLoading ? "加载代理列表中..." : "选择新的代理身份"}</option>
              {agentOptions.map((option) => (
                <option key={`rebind-agent-${option.value}`} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-2">
            <span className="text-sm text-admin-muted">邀请码</span>
            <Input value={inviteCode} placeholder="可选：填写本次归因邀请码，留空使用代理默认邀请码" onChange={(event) => setInviteCode(event.target.value)} />
          </label>
          {error ? <div className="rounded-md border border-admin-rose/30 bg-admin-rose/10 p-3 text-sm text-admin-rose">{error}</div> : null}
          {agentOptionsQuery.isError ? (
            <div className="rounded-md border border-admin-amber/30 bg-admin-amber/10 p-3 text-sm text-admin-amber">
              代理列表加载失败，请稍后重试。
            </div>
          ) : null}
        </div>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose}>取消</Button>
          <Button disabled={saving} onClick={submit}>{saving ? "改绑中" : "保存改绑"}</Button>
        </div>
      </div>
    </div>
  );
}

function ResourceFormModal({
  title,
  resource,
  fields,
  row,
  saving,
  error,
  fieldErrors = {},
  onClose,
  onSave
}: {
  title: string;
  resource: string;
  fields: FieldConfig[];
  row: Row | null;
  saving?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  onClose: () => void;
  onSave: (payload: Row) => Promise<void>;
}) {
  const hasOptionSources = useMemo(() => fields.some((field) => field.source), [fields]);
  const optionQuery = useQuery({
    queryKey: ["resource-form-select-options"],
    queryFn: fetchResourceSelectOptions,
    enabled: hasOptionSources,
    staleTime: 60_000
  });
  const [localFieldErrors, setLocalFieldErrors] = useState<Record<string, string>>({});
  const [uploadingField, setUploadingField] = useState("");
  const [form, setForm] = useState<Record<string, string | boolean>>(() => {
    const initial: Record<string, string | boolean> = {};
    for (const field of fields) {
      const value = initialFormValue(resource, row, field);
      if (field.type === "boolean") {
        initial[field.key] = Boolean(value);
      } else if (field.type === "array" || field.type === "multi-select") {
        initial[field.key] = Array.isArray(value) ? value.join(",") : String(value || "");
      } else if (field.type === "json") {
        initial[field.key] = value === undefined || value === null
          ? ""
          : typeof value === "string"
            ? value
            : JSON.stringify(value, null, 2);
      } else {
        initial[field.key] = String(value ?? "");
      }
    }
    return initial;
  });

  useEffect(() => {
    if (resource !== "models") return;
    const provider = String(form.provider || "").trim();
    const upstreamModelName = String(form.upstreamModelName || "").trim();
    const modelKey = String(form.modelKey || "").trim();
    if (!provider || !upstreamModelName || modelKey) return;
    setForm((current) => ({
      ...current,
      modelKey: safeModelKey(`${provider}.${upstreamModelName}`)
    }));
  }, [resource, form.provider, form.upstreamModelName, form.modelKey]);

  const update = (key: string, value: string | boolean) => {
    setForm((current) => ({ ...current, [key]: value }));
    setLocalFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const toggleMultiOption = (key: string, optionValue: string) => {
    const selected = compactValues(String(form[key] || "").split(","));
    const next = selected.includes(optionValue)
      ? selected.filter((value) => value !== optionValue)
      : [...selected, optionValue];
    update(key, next.join(","));
  };

  const uploadLogoFile = async (key: string, file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setLocalFieldErrors((current) => ({ ...current, [key]: "请上传 JPG、PNG 或 WebP 图片" }));
      return;
    }
    setUploadingField(key);
    setLocalFieldErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    try {
      const policy = await apiRequest<AdminUploadPolicy>("/assets/upload-token", {
        method: "POST",
        body: JSON.stringify({
          purpose: "logo",
          type: "image",
          filename: file.name,
          mimeType: file.type,
          size: file.size
        })
      });
      let response: Response;
      if (policy.uploadMode === "signed-put") {
        response = await fetch(policy.uploadUrl, {
          method: policy.httpMethod || "PUT",
          headers: policy.headers || {},
          body: file
        });
      } else {
        const body = new FormData();
        Object.entries(policy.fields || {}).forEach(([fieldKey, value]) => {
          body.append(fieldKey, String(value));
        });
        body.append("file", file);
        response = await fetch(policy.uploadUrl, { method: "POST", body });
      }
      if (!response.ok) {
        throw new Error("Logo 上传失败，请稍后再试");
      }
      update(key, policy.publicUrl);
    } catch (error) {
      setLocalFieldErrors((current) => ({ ...current, [key]: errorMessage(error, "Logo 上传失败，请稍后再试") }));
    } finally {
      setUploadingField("");
    }
  };

  const fieldError = (key: string) => {
    if (localFieldErrors[key]) return localFieldErrors[key];
    if (fieldErrors[key]) return fieldErrors[key];
    const nested = Object.entries(fieldErrors).find(([fieldKey]) => fieldKey.startsWith(`${key}.`));
    return nested?.[1] || "";
  };

  const formatJson = (key: string) => {
    const text = String(form[key] || "").trim();
    if (!text) return;
    try {
      update(key, JSON.stringify(JSON.parse(text), null, 2));
    } catch {
      setLocalFieldErrors((current) => ({ ...current, [key]: "JSON 格式错误，请检查括号、引号和逗号" }));
    }
  };

  const jsonTemplateForField = (field: FieldConfig) => {
    if (resource === "tools" && field.key === "options") {
      return {
        ratios: ["1:1", "3:4", "4:3", "9:16", "16:9"],
        resolutions: ["512x512", "1024x1024"],
        ratioResolutionMap: {
          "1:1": ["512x512", "1024x1024"],
          "9:16": ["720x1280", "1080x1920"],
          "16:9": ["1280x720", "1920x1080"]
        },
        qualities: ["480P", "720P", "1080P"],
        models: ["请从平台模型列表选择 modelKey 后替换"]
      };
    }
    if (resource === "tools" && field.key === "modes") {
      return [
        {
          modeKey: "text_to_image",
          label: "文生图",
          outputType: "image",
          fields: ["prompt", "style", "ratio", "resolution", "model"],
          assetSlots: [],
          allowedModels: []
        }
      ];
    }
    if (resource === "tools" && field.key === "assetSlots") {
      return [
        {
          slotKey: "reference_image",
          label: "参考图",
          type: "image",
          required: true,
          minCount: 1,
          maxCount: 1,
          acceptTypes: ["image"]
        }
      ];
    }
    if (resource === "components" && field.key === "ratioResolutionMap") {
      return {
        "1:1": ["512x512", "1024x1024"],
        "3:4": ["768x1024", "1080x1440"],
        "4:3": ["1024x768", "1440x1080"],
        "9:16": ["720x1280", "1080x1920"],
        "16:9": ["1280x720", "1920x1080"]
      };
    }
    if (resource === "components" && field.key === "retryPolicy") {
      return { maxRetries: 1, retryOn: ["provider_timeout", "provider_failed"], backoffMs: 1500 };
    }
    if (resource === "components" && field.key === "inputSchema") {
      return {
        type: "object",
        properties: {
          prompt: { type: "string" },
          ratio: { type: "string", enum: ["1:1", "9:16", "16:9"] },
          resolution: { type: "string", enum: ["1024x1024"] }
        },
        required: ["prompt"]
      };
    }
    if (resource === "components" && field.key === "outputSchema") {
      return { type: "object", outputModalities: ["image"], properties: { resultUrls: { type: "array" } } };
    }
    if (resource === "components" && field.key === "uiSchema") {
      return {
        fields: [
          { key: "prompt", label: "提示词", type: "textarea", required: true },
          { key: "ratio", label: "比例", type: "select" },
          { key: "resolution", label: "分辨率", type: "select" }
        ]
      };
    }
    if (resource === "workflow-versions" && field.key === "runForm") {
      return {
        schemaVersion: "seeFactory.runForm.v1",
        fields: [
          { key: "prompt", label: "提示词", type: "textarea", required: true },
          { key: "ratio", label: "比例", type: "select", options: ["1:1", "9:16", "16:9"] }
        ]
      };
    }
    if (resource === "workflow-versions" && field.key === "replacementPolicy") {
      return {
        map: {
          "原平台模型modelKey": "替代平台模型modelKey"
        },
        fallbackModelKey: "兜底平台模型modelKey"
      };
    }
    return null;
  };

  const applyJsonTemplate = (field: FieldConfig) => {
    const template = jsonTemplateForField(field);
    if (!template) return;
    update(field.key, JSON.stringify(template, null, 2));
  };

  const jsonObjectForField = (field: FieldConfig) => parseObjectValue(form[field.key]);

  const updateJsonObject = (field: FieldConfig, updater: (current: Record<string, unknown>) => Record<string, unknown>) => {
    const next = updater(jsonObjectForField(field));
    update(field.key, JSON.stringify(next, null, 2));
  };

  const toggleJsonListItem = (field: FieldConfig, key: string, value: string) => {
    updateJsonObject(field, (current) => {
      const selected = jsonStringList(current[key]);
      const next = selected.includes(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value];
      return { ...current, [key]: next };
    });
  };

  const setToolImagePreset = (field: FieldConfig) => {
    updateJsonObject(field, (current) => ({
      ...current,
      ratios: ["1:1", "3:4", "4:3", "9:16", "16:9"],
      resolutions: ["512x512", "768x1024", "1024x768", "1024x1024", "1024x1792", "1792x1024"],
      ratioResolutionMap: {
        "1:1": ["512x512", "1024x1024"],
        "3:4": ["768x1024", "1024x1365"],
        "4:3": ["1024x768", "1365x1024"],
        "9:16": ["720x1280", "1024x1792"],
        "16:9": ["1280x720", "1792x1024"]
      }
    }));
  };

  const setToolVideoPreset = (field: FieldConfig) => {
    updateJsonObject(field, (current) => ({
      ...current,
      ratios: ["4:3", "3:4", "16:9", "9:16", "1:1"],
      resolutions: ["480P", "720P", "1080P"],
      qualities: ["480P", "720P", "1080P"],
      videoQualityOptions: ["480P", "720P", "1080P"]
    }));
  };

  const setRatioResolutionMapPreset = (field: FieldConfig) => {
    updateJsonObject(field, (current) => ({
      ...current,
      "1:1": ["512x512", "1024x1024"],
      "3:4": ["768x1024", "1024x1365"],
      "4:3": ["1024x768", "1365x1024"],
      "9:16": ["720x1280", "1024x1792"],
      "16:9": ["1280x720", "1792x1024"]
    }));
  };

  const toggleToolQuality = (field: FieldConfig, quality: string) => {
    updateJsonObject(field, (current) => {
      const toggle = (value: unknown) => {
        const selected = jsonStringList(value);
        return selected.includes(quality)
          ? selected.filter((item) => item !== quality)
          : [...selected, quality];
      };
      return {
        ...current,
        qualities: toggle(current.qualities),
        videoQualityOptions: toggle(current.videoQualityOptions),
        resolutions: toggle(current.resolutions)
      };
    });
  };

  const updateRatioResolution = (field: FieldConfig, ratio: string, value: string) => {
    updateJsonObject(field, (current) => {
      const map = objectValue(current.ratioResolutionMap);
      const resolutions = uniqueJsonList(value.split(/[,，\s]+/));
      return {
        ...current,
        ratios: uniqueJsonList([...jsonStringList(current.ratios), ratio]),
        resolutions: uniqueJsonList([...jsonStringList(current.resolutions), ...resolutions]),
        ratioResolutionMap: {
          ...map,
          [ratio]: resolutions
        }
      };
    });
  };

  const updateRunFormField = (field: FieldConfig, runField: Record<string, unknown>, enabled: boolean) => {
    updateJsonObject(field, (current) => {
      const fieldsValue = Array.isArray(current.fields) ? current.fields.filter((item) => item && typeof item === "object") as Record<string, unknown>[] : [];
      const key = String(runField.key || "");
      const nextFields = enabled
        ? [
          ...fieldsValue.filter((item) => item.key !== key),
          runField
        ]
        : fieldsValue.filter((item) => item.key !== key);
      return {
        schemaVersion: "seeFactory.runForm.v1",
        ...current,
        fields: nextFields
      };
    });
  };

  const renderJsonAssistant = (field: FieldConfig, fieldOptions: FieldOption[]) => {
    if (field.type !== "json" || field.readOnly) return null;
    const jsonValue = jsonObjectForField(field);
    const modelOptions = optionQuery.data?.models || [];
    const selectedModels = jsonStringList(jsonValue.models);
    const ratios = jsonStringList(jsonValue.ratios);
    const ratioResolutionMap = objectValue(jsonValue.ratioResolutionMap);

    if (resource === "tools" && field.key === "options") {
      return (
        <div className="mb-2 rounded-md border border-admin-cyan/25 bg-admin-cyan/5 p-3 text-xs text-admin-muted">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-admin-text">工具选项向导</span>
            <span className="flex flex-wrap gap-2">
              <button type="button" className="focus-ring rounded border border-admin-line px-2 py-1 text-admin-cyan" onClick={() => setToolImagePreset(field)}>套用生图规格</button>
              <button type="button" className="focus-ring rounded border border-admin-line px-2 py-1 text-admin-cyan" onClick={() => setToolVideoPreset(field)}>套用生视频规格</button>
            </span>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <div className="mb-1 text-admin-text">可选模型</div>
              <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto rounded border border-admin-line bg-black/20 p-2">
                {modelOptions.length ? modelOptions.map((option) => (
                  <button
                    type="button"
                    key={`tool-option-model-${option.value}`}
                    className={`focus-ring rounded px-2 py-1 ${selectedModels.includes(option.value) ? "bg-admin-cyan/20 text-admin-text" : "bg-white/5 text-admin-muted"}`}
                    onClick={() => toggleJsonListItem(field, "models", option.value)}
                  >
                    {option.label}
                  </button>
                )) : <span>暂无模型选项，请先在模型中心完成映射和上线。</span>}
              </div>
              <select
                className="focus-ring mt-2 h-9 w-full rounded border border-admin-line bg-black/20 px-2 text-admin-text"
                value={String(jsonValue.defaultModelKey || "")}
                onChange={(event) => updateJsonObject(field, (current) => ({ ...current, defaultModelKey: event.target.value || undefined }))}
              >
                <option value="">默认模型跟随后端策略</option>
                {modelOptions.map((option) => <option value={option.value} key={`default-${option.value}`}>{option.label}</option>)}
              </select>
            </div>
            <div>
              <div className="mb-1 text-admin-text">比例与清晰度</div>
              <div className="flex flex-wrap gap-2">
                {["1:1", "3:4", "4:3", "9:16", "16:9"].map((ratio) => (
                  <button
                    type="button"
                    key={`tool-ratio-${ratio}`}
                    className={`focus-ring rounded px-2 py-1 ${ratios.includes(ratio) ? "bg-admin-cyan/20 text-admin-text" : "bg-white/5 text-admin-muted"}`}
                    onClick={() => toggleJsonListItem(field, "ratios", ratio)}
                  >
                    {ratio}
                  </button>
                ))}
                {["480P", "720P", "1080P"].map((quality) => (
                  <button
                    type="button"
                    key={`tool-quality-${quality}`}
                    className={`focus-ring rounded px-2 py-1 ${jsonStringList(jsonValue.qualities || jsonValue.videoQualityOptions || jsonValue.resolutions).includes(quality) ? "bg-admin-cyan/20 text-admin-text" : "bg-white/5 text-admin-muted"}`}
                    onClick={() => toggleToolQuality(field, quality)}
                  >
                    {quality}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {["1:1", "3:4", "4:3", "9:16", "16:9"].map((ratio) => (
              <label key={`ratio-map-${ratio}`} className="grid gap-1">
                <span>{ratio} 分辨率，逗号分隔</span>
                <input
                  className="focus-ring h-9 rounded border border-admin-line bg-black/20 px-2 text-admin-text"
                  value={jsonStringList(ratioResolutionMap[ratio]).join(", ")}
                  placeholder="例如 1024x1024, 2048x2048"
                  onChange={(event) => updateRatioResolution(field, ratio, event.target.value)}
                />
              </label>
            ))}
          </div>
        </div>
      );
    }

    if (resource === "components" && field.key === "ratioResolutionMap") {
      return (
        <div className="mb-2 rounded-md border border-admin-cyan/25 bg-admin-cyan/5 p-3 text-xs text-admin-muted">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-medium text-admin-text">组件比例分辨率向导</span>
            <button type="button" className="focus-ring rounded border border-admin-line px-2 py-1 text-admin-cyan" onClick={() => setRatioResolutionMapPreset(field)}>套用常用生图矩阵</button>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {["1:1", "3:4", "4:3", "9:16", "16:9"].map((ratio) => (
              <label key={`component-ratio-map-${ratio}`} className="grid gap-1">
                <span>{ratio} 分辨率</span>
                <input
                  className="focus-ring h-9 rounded border border-admin-line bg-black/20 px-2 text-admin-text"
                  value={jsonStringList(jsonValue[ratio]).join(", ")}
                  placeholder="例如 512x512, 1024x1024"
                  onChange={(event) => updateJsonObject(field, (current) => ({ ...current, [ratio]: uniqueJsonList(event.target.value.split(/[,，\s]+/)) }))}
                />
              </label>
            ))}
          </div>
        </div>
      );
    }

    if (resource === "workflow-versions" && field.key === "runForm") {
      const fieldsValue = Array.isArray(jsonValue.fields) ? jsonValue.fields as Record<string, unknown>[] : [];
      const enabled = (key: string) => fieldsValue.some((item) => item.key === key);
      const runFields = [
        { key: "prompt", label: "提示词", type: "textarea", required: true, help: "运行者必须填写主提示词。" },
        { key: "ratio", label: "比例", type: "select", options: ["1:1", "3:4", "4:3", "9:16", "16:9"] },
        { key: "resolution", label: "图像分辨率", type: "select" },
        { key: "quality", label: "视频精度", type: "select", options: ["480P", "720P", "1080P"] },
        { key: "inputAssetIds", label: "输入素材", type: "upload", acceptTypes: ["image", "video"], maxCount: 1 }
      ];
      return (
        <div className="mb-2 rounded-md border border-admin-cyan/25 bg-admin-cyan/5 p-3 text-xs text-admin-muted">
          <div className="mb-2 font-medium text-admin-text">运行表单向导</div>
          <div className="flex flex-wrap gap-2">
            {runFields.map((runField) => (
              <button
                type="button"
                key={`run-form-${runField.key}`}
                className={`focus-ring rounded px-2 py-1 ${enabled(runField.key) ? "bg-admin-cyan/20 text-admin-text" : "bg-white/5 text-admin-muted"}`}
                onClick={() => updateRunFormField(field, runField, !enabled(runField.key))}
              >
                {runField.label}
              </button>
            ))}
          </div>
          <p className="mt-2">前端只渲染这里声明的字段；模型、比例、分辨率和精度仍由后端组件/工具能力校验。</p>
        </div>
      );
    }

    if (resource === "workflow-versions" && field.key === "replacementPolicy") {
      return (
        <div className="mb-2 rounded-md border border-admin-cyan/25 bg-admin-cyan/5 p-3 text-xs text-admin-muted">
          <div className="mb-2 font-medium text-admin-text">替代模型策略向导</div>
          <select
            className="focus-ring h-9 w-full rounded border border-admin-line bg-black/20 px-2 text-admin-text"
            value={String(jsonValue.fallbackModelKey || "")}
            onChange={(event) => updateJsonObject(field, (current) => ({ ...current, fallbackModelKey: event.target.value || undefined }))}
          >
            <option value="">未设置兜底模型</option>
            {modelOptions.map((option) => <option value={option.value} key={`fallback-${option.value}`}>{option.label}</option>)}
          </select>
          <p className="mt-2">高级映射可继续在 JSON 的 map 字段中维护，例如 {"{\"old.model\":\"new.model\"}"}。</p>
        </div>
      );
    }

    return null;
  };

  const submit = async () => {
    const nextErrors: Record<string, string> = {};
    const payload: Row = {};
    for (const field of fields) {
      const value = form[field.key];
      if (field.type === "boolean") {
        payload[field.key] = Boolean(value);
      } else if (field.type === "number") {
        if (value !== "") {
          const numberValue = Number(value);
          if (!Number.isFinite(numberValue)) {
            nextErrors[field.key] = "请输入有效数字";
          } else {
            payload[field.key] = numberValue;
          }
        }
      } else if (field.type === "array" || field.type === "multi-select") {
        payload[field.key] = String(value || "")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
      } else if (field.type === "json") {
        const text = String(value || "").trim();
        if (!text) {
          if (row && (row[field.key] === undefined || row[field.key] === null)) {
            continue;
          }
          payload[field.key] = null;
        } else {
          try {
            payload[field.key] = JSON.parse(text);
          } catch {
            nextErrors[field.key] = "JSON 格式错误，请检查后再保存";
          }
        }
      } else {
        payload[field.key] = String(value || "");
      }
    }
    if (Object.keys(nextErrors).length) {
      setLocalFieldErrors(nextErrors);
      return;
    }
    setLocalFieldErrors({});
    await onSave(payload);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:justify-center sm:p-6">
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-lg border border-admin-line bg-admin-panel2 p-4 shadow-glow sm:max-w-2xl sm:rounded-lg sm:p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{title}</h2>
            <p className="mt-1 text-xs text-admin-muted">保存后立即写入后台，并记录审计日志。</p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X size={18} />
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((field) => {
            const placeholder = fieldPlaceholder(resource, field);
            const optionSource = field.source ? optionQuery.data?.[field.source] || [] : [];
            const fieldOptions = mergeCurrentOptions([...(field.options || []), ...optionSource], String(form[field.key] || ""));
            const selectedValues = compactValues(String(form[field.key] || "").split(","));
            const isLoadingOptions = Boolean(field.source && optionQuery.isLoading);
            const jsonTemplate = field.type === "json" ? jsonTemplateForField(field) : null;
            const jsonAssistant = renderJsonAssistant(field, fieldOptions);
            return (
              <label key={field.key} className={field.type === "textarea" || field.type === "json" ? "sm:col-span-2" : ""}>
                <span className="mb-1 flex items-center justify-between gap-2 text-xs text-admin-muted">
                  <span>{field.label}</span>
                  {field.type === "json" ? (
                    <span className="flex flex-wrap justify-end gap-2">
                      {jsonTemplate ? (
                        <button
                          type="button"
                          className="focus-ring rounded px-2 py-1 text-admin-cyan transition hover:bg-white/10"
                          onClick={() => applyJsonTemplate(field)}
                        >
                          套用模板
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="focus-ring rounded px-2 py-1 text-admin-cyan transition hover:bg-white/10"
                        onClick={() => formatJson(field.key)}
                      >
                        格式化 JSON
                      </button>
                    </span>
                  ) : null}
                </span>
                {jsonAssistant}
                {field.type === "boolean" ? (
                  <span className="flex h-10 items-center gap-2 rounded-md border border-admin-line bg-black/20 px-3 text-sm">
                    <input
                      type="checkbox"
                      checked={Boolean(form[field.key])}
                      onChange={(event) => update(field.key, event.target.checked)}
                    />
                    启用
                  </span>
                ) : field.type === "select" ? (
                  <select
                    className="focus-ring h-10 w-full rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text disabled:cursor-not-allowed disabled:opacity-70"
                    value={String(form[field.key] || "")}
                    disabled={field.readOnly || isLoadingOptions}
                    onChange={(event) => update(field.key, event.target.value)}
                  >
                    <option value="">{isLoadingOptions ? "加载选项中..." : placeholder}</option>
                    {fieldOptions.map((option) => (
                      <option key={`${field.key}-${option.value}`} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                ) : field.type === "multi-select" ? (
                  <div className="min-h-10 rounded-md border border-admin-line bg-black/20 p-2">
                    {isLoadingOptions ? (
                      <p className="px-1 py-1 text-xs text-admin-muted">加载选项中...</p>
                    ) : fieldOptions.length ? (
                      <div className="flex flex-wrap gap-2">
                        {fieldOptions.map((option) => {
                          const checked = selectedValues.includes(option.value);
                          return (
                            <button
                              key={`${field.key}-${option.value}`}
                              type="button"
                              className={`focus-ring rounded-md border px-2.5 py-1.5 text-xs transition ${
                                checked
                                  ? "border-admin-cyan/70 bg-admin-cyan/15 text-admin-text"
                                  : "border-admin-line bg-black/20 text-admin-muted hover:border-admin-cyan/40 hover:text-admin-text"
                              }`}
                              onClick={() => toggleMultiOption(field.key, option.value)}
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="px-1 py-1 text-xs text-admin-muted">暂无可选项</p>
                    )}
                  </div>
                ) : field.type === "logo-upload" ? (
                  <div className="rounded-md border border-admin-line bg-black/20 p-2">
                    <Input
                      type="text"
                      value={String(form[field.key] || "")}
                      placeholder={placeholder}
                      readOnly={field.readOnly}
                      className={field.readOnly ? "cursor-not-allowed opacity-75" : undefined}
                      onChange={(event) => update(field.key, event.target.value)}
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={field.readOnly || uploadingField === field.key}
                        className="block max-w-full text-xs text-admin-muted file:mr-3 file:rounded-md file:border-0 file:bg-admin-cyan/15 file:px-3 file:py-1.5 file:text-admin-cyan hover:file:bg-admin-cyan/25 disabled:cursor-not-allowed disabled:opacity-60"
                        onChange={(event) => {
                          const file = event.target.files?.[0] || null;
                          void uploadLogoFile(field.key, file);
                          event.target.value = "";
                        }}
                      />
                      {uploadingField === field.key ? (
                        <span className="text-xs text-admin-cyan">上传中...</span>
                      ) : null}
                      {String(form[field.key] || "").trim() ? (
                        <a
                          className="text-xs text-admin-cyan hover:underline"
                          href={String(form[field.key])}
                          target="_blank"
                          rel="noreferrer"
                        >
                          查看 Logo
                        </a>
                      ) : null}
                    </div>
                  </div>
                ) : field.type === "textarea" || field.type === "json" ? (
                  <textarea
                    className="focus-ring min-h-32 w-full rounded-md border border-admin-line bg-black/20 px-3 py-2 text-sm text-admin-text placeholder:text-admin-muted"
                    value={String(form[field.key] || "")}
                    placeholder={placeholder}
                    readOnly={field.readOnly}
                    onChange={(event) => update(field.key, event.target.value)}
                  />
                ) : (
                  <Input
                    type={field.type === "number" ? "number" : "text"}
                    value={String(form[field.key] || "")}
                    placeholder={placeholder}
                    readOnly={field.readOnly}
                    className={field.readOnly ? "cursor-not-allowed opacity-75" : undefined}
                    onChange={(event) => update(field.key, event.target.value)}
                  />
                )}
                {field.helperText ? (
                  <span className="mt-1 block text-xs text-admin-muted">{field.helperText}</span>
                ) : null}
                {fieldError(field.key) ? (
                  <span className="mt-1 block text-xs text-admin-rose">{fieldError(field.key)}</span>
                ) : null}
              </label>
            );
          })}
        </div>

        {hasOptionSources && optionQuery.isError ? (
          <div className="mt-4 rounded-md border border-admin-amber/30 bg-admin-amber/10 p-3 text-sm text-admin-amber">
            部分联动选项加载失败，请检查登录态或稍后重试；当前值仍可保存。
          </div>
        ) : null}

        {error ? (
          <div className="mt-4 rounded-md border border-admin-rose/30 bg-admin-rose/10 p-3 text-sm text-admin-rose">{error}</div>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button disabled={saving} onClick={submit}>{saving ? "保存中" : "保存"}</Button>
        </div>
      </div>
    </div>
  );
}

function Status({ value }: { value: string }) {
  const label = displayText(value);
  const normalized = label.toLowerCase();
  if (label === "已绑定") return <Badge variant="success">已绑定</Badge>;
  if (label === "已解绑") return <Badge variant="warning">已解绑</Badge>;
  if (normalized === "true") return <Badge variant="success">启用</Badge>;
  if (normalized === "false") return <Badge variant="warning">停用</Badge>;
  if (normalized === "archived") return <Badge variant="warning">已归档</Badge>;
  if (normalized === "draft") return <Badge variant="info">草稿</Badge>;
  if (normalized === "published") return <Badge variant="success">已发布</Badge>;
  if (normalized === "listed") return <Badge variant="success">公开展示</Badge>;
  if (normalized === "hidden") return <Badge variant="warning">隐藏</Badge>;
  if (normalized === "active") return <Badge variant="success">可用</Badge>;
  if (normalized === "available") return <Badge variant="success">可用</Badge>;
  if (normalized === "frozen") return <Badge variant="warning">冻结中</Badge>;
  if (normalized === "queued") return <Badge variant="warning">排队中</Badge>;
  if (normalized === "processing") return <Badge variant="info">处理中</Badge>;
  if (normalized === "success") return <Badge variant="success">成功</Badge>;
  if (normalized === "failed") return <Badge variant="danger">失败</Badge>;
  if (normalized === "canceled" || normalized === "cancelled") return <Badge variant="warning">已取消</Badge>;
  if (normalized === "skipped") return <Badge variant="warning">已跳过</Badge>;
  const variant = normalized.includes("fail") || normalized.includes("disabled")
    ? "danger"
    : normalized.includes("pending") || normalized.includes("queued")
      ? "warning"
      : "success";
  return <Badge variant={variant}>{label}</Badge>;
}
