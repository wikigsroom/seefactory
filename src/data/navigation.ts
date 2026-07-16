import {
  Boxes,
  ChartSpline,
  CircleDollarSign,
  ClipboardList,
  Coins,
  FileText,
  GalleryVerticalEnd,
  KeyRound,
  LayoutDashboard,
  MessageCircle,
  Network,
  Settings,
  Sparkles,
  Users
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type NavigationItem = {
  label: string;
  path: string;
  icon: LucideIcon;
};

export type NavigationGroup = {
  label: string;
  items: NavigationItem[];
};

export const navigationGroups: NavigationGroup[] = [
  {
    label: "工作台",
    items: [
      { label: "总览", path: "/dashboard", icon: LayoutDashboard }
    ]
  },
  {
    label: "用户与身份",
    items: [
      { label: "用户", path: "/users", icon: Users },
      { label: "登录身份", path: "/auth-identities", icon: KeyRound }
    ]
  },
  {
    label: "创作运营",
    items: [
      { label: "工具", path: "/tools", icon: Boxes },
      { label: "工具分类", path: "/tool-categories", icon: Boxes },
      { label: "案例", path: "/prompt-cases", icon: Sparkles },
      { label: "生成任务", path: "/generation-tasks", icon: ChartSpline },
      { label: "生成报价", path: "/generation-quotes", icon: Coins },
      { label: "素材", path: "/assets", icon: GalleryVerticalEnd },
      { label: "作品", path: "/works", icon: GalleryVerticalEnd },
      { label: "作品广场", path: "/gallery-works", icon: GalleryVerticalEnd }
    ]
  },
  {
    label: "Workflow 运营",
    items: [
      { label: "Workflow 草稿", path: "/workflows", icon: Network },
      { label: "发布版本", path: "/workflow-versions", icon: Network },
      { label: "统一案例", path: "/case-contents", icon: Sparkles },
      { label: "购买记录", path: "/workflow-purchases", icon: CircleDollarSign },
      { label: "收益流水", path: "/workflow-creator-income", icon: Coins },
      { label: "运行记录", path: "/workflow-runs", icon: ChartSpline },
      { label: "节点明细", path: "/workflow-run-nodes", icon: ClipboardList },
      { label: "导入导出", path: "/workflow-manifests", icon: FileText }
    ]
  },
  {
    label: "模型接入",
    items: [
      { label: "模型供应方", path: "/providers", icon: Network },
      { label: "上游模型", path: "/provider-models", icon: Boxes },
      { label: "模型能力", path: "/models", icon: Sparkles },
      { label: "组件定义", path: "/components", icon: Boxes },
      { label: "Provider 任务", path: "/provider-jobs", icon: ChartSpline },
      { label: "NewAPI 旧渠道", path: "/newapi-providers", icon: Network }
    ]
  },
  {
    label: "交易与钱包",
    items: [
      { label: "点数规则", path: "/credit-rules", icon: CircleDollarSign },
      { label: "点数流水", path: "/credit-transactions", icon: CircleDollarSign },
      { label: "充值配置", path: "/recharge-settings", icon: Coins },
      { label: "支付订单", path: "/payment-orders", icon: CircleDollarSign },
      { label: "Crypto 订单", path: "/payment/crypto-orders", icon: CircleDollarSign },
      { label: "Stars 订单", path: "/payment/telegram-stars-orders", icon: CircleDollarSign },
      { label: "支付渠道", path: "/payment-providers", icon: Coins },
      { label: "支付收单", path: "/payment/acquiring-setting", icon: Network },
      { label: "收单记录", path: "/crypto-acquiring-settings", icon: Network }
    ]
  },
  {
    label: "代理分销",
    items: [
      { label: "代理", path: "/agents", icon: KeyRound },
      { label: "邀请关系", path: "/agent-relations", icon: ClipboardList },
      { label: "佣金记录", path: "/commission-records", icon: CircleDollarSign }
    ]
  },
  {
    label: "配置与审计",
    items: [
      { label: "应用配置", path: "/app-configs", icon: MessageCircle },
      { label: "协议", path: "/agreements", icon: FileText },
      { label: "导出任务", path: "/export-tasks", icon: FileText },
      { label: "审计日志", path: "/audit-logs", icon: ClipboardList },
      { label: "系统", path: "/settings", icon: Settings }
    ]
  }
];

export const navigation = navigationGroups.flatMap((group) => group.items);

export const resourceTitles: Record<string, string> = {
  users: "用户管理",
  "auth-identities": "登录身份",
  tools: "工具配置",
  "tool-categories": "工具分类",
  "prompt-cases": "案例内容",
  assets: "素材管理",
  works: "作品管理",
  "gallery-works": "作品广场",
  "generation-tasks": "生成任务",
  "generation-quotes": "生成报价",
  workflows: "Workflow 草稿",
  "workflow-versions": "Workflow 发布版本",
  "case-contents": "统一案例内容",
  "workflow-purchases": "Workflow 购买记录",
  "workflow-creator-income": "Workflow 创作者收益",
  "workflow-runs": "Workflow 运行记录",
  "workflow-run-nodes": "Workflow 节点明细",
  "workflow-manifests": "Workflow 导入导出",
  "credit-transactions": "点数流水",
  "credit-rules": "点数规则",
  "recharge-settings": "充值配置",
  "payment-orders": "支付订单",
  "payment/crypto-orders": "Crypto 订单",
  "payment/telegram-stars-orders": "Telegram Stars 订单",
  "payment-providers": "支付渠道",
  "payment/acquiring-setting": "支付收单",
  "crypto-acquiring-settings": "Crypto 收单",
  "wallet-withdrawals": "历史提现记录",
  "newapi-providers": "NewAPI 渠道",
  providers: "模型供应方",
  "provider-models": "上游模型",
  models: "模型能力",
  components: "组件定义",
  "provider-jobs": "Provider 任务",
  agents: "代理身份",
  "agent-relations": "邀请关系",
  "commission-records": "佣金记录",
  "app-configs": "应用配置",
  agreements: "协议管理",
  "audit-logs": "审计日志",
  "export-tasks": "导出任务",
  settings: "系统设置"
};
