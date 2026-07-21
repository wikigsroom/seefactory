import {
  AppConfigModel,
  AgreementModel,
  CaseContentModel,
  CreditRuleModel,
  CryptoAcquiringSettingModel,
  GenerationProviderConfigModel,
  PaymentProviderConfigModel,
  PromptCaseModel,
  RechargeSettingModel,
  ToolCategoryModel,
  ToolModel,
  UserModel,
  WorkflowModel,
  WorkflowVersionModel
} from "../models/index.js";
import { syncPromptCaseContent } from "./case-content.service.js";
import { GENERATION_PROVIDER_REQUEST_TIMEOUT_MS } from "../config/generationTimeouts.js";

export const initialConfigs = [
  ["brand.name", "seeFactory"],
  ["brand.logoUrl", "https://sf-oss.sidcloud.cn/branding/seefactory/home/2026/07/lAJalmQyrdKWH7PXSK.png"],
  ["home.videoUrl", "/home-bg.mp4"],
  ["home.posterUrl", "/home-bg-poster.jpg"],
  ["home.fallbackMode", "deep_motion_poster"],
  ["home.videoFixed", true],
  ["home.videoMuted", true],
  ["home.videoLoop", true],
  ["home.overlayOpacity", 0.58],
  ["home.mainCardOpacity", 0.46],
  ["feature.generationEnabled", true],
  ["feature.rechargeEnabled", true],
  ["feature.galleryEnabled", true],
  ["feature.agentEnabled", true],
  ["generation.maxActiveTasksPerUser", 5],
  ["generation.resultCount", 1],
  ["workflow.priceMinPoints", 7],
  ["workflow.priceMaxPoints", 7000],
  ["workflow.trialLimitMaxPerUser", 20],
  ["workflow.commissionRate", 0.15],
  ["workflow.maxGraphNodes", 20],
  ["workflow.maxGraphModelNodes", 5],
  ["workflow.maxLinearSteps", 8],
  ["workflow.maxLinearModelNodes", 5],
  ["workflow.maxConcurrentRunsPerUser", 5],
  ["workflow.runTimeoutMinutes", 60],
  ["workflow.nodeRetryMax", 1],
  ["workflow.publishMaxPerDay", 0],
  ["workflow.publishMaxTotal", 0],
  ["workflow.publishLimitPolicyRef", "default-workflow-publish-limit"],
  ["promptCase.visibility", "public"],
  ["agent.applyEnabled", false],
  ["legal.operatorName", "seeFactory 平台运营方"],
  ["legal.contactEmail", "support@seefactory.ai"],
  ["legal.contactAddress", "中国北京市海淀区 seeFactory 运营中心"],
  ["legal.jurisdiction", "中华人民共和国法律"],
  ["customer.wechat", "seeFactory-service"],
  ["customer.telegram", "@seeFactorySupport"],
  ["customer.email", "support@seefactory.ai"],
  ["customer.qrCodeUrl", "https://cdn.seefactory.ai/config/customer-wechat-qr.png"],
  ["customer.note", "添加客服获取创作建议和充值说明"],
  ["faq.items", [
    {
      question: "生成失败后点数如何处理？",
      answer: "seeFactory 会按实际产生成本的节点结算。未执行、未产生实际成本或失败释放的部分会回退到可用点数；Workflow 部分成功时，成功节点的中间图片或视频会进入私有作品库。",
      category: "点数与任务",
      sort: 100,
      enabled: true
    },
    {
      question: "PC Dashboard 支持哪些支付方式？",
      answer: "PC Dashboard 首期只接 Crypto 充值和本次生成支付。微信、支付宝、抖音、QQ 支付属于对应小程序端，Telegram Stars 属于 TMA 端。",
      category: "支付与充值",
      sort: 90,
      enabled: true
    },
    {
      question: "作品和分享链接默认公开吗？",
      answer: "不会默认公开。生成结果会先进入你的私有作品库，只有你手动发布到广场或创建分享链接后，其他人才能访问对应公开内容。",
      category: "作品管理",
      sort: 80,
      enabled: true
    },
    {
      question: "购买闭源 Workflow 模板后能做什么？",
      answer: "购买后获得该发布版本的永久运行权，后续运行只支付模型节点点数。闭源模板不会开放 graph、节点内部 prompt、克隆或 .seeflow 导出。",
      category: "Workflow",
      sort: 70,
      enabled: true
    },
    {
      question: "图像分辨率和视频精度在哪里决定？",
      answer: "工具、模型、比例、图像分辨率、视频 480P/720P/1080P 精度和点数消耗都以后端 Admin 配置为准，前端只读取并展示可用选项。",
      category: "工具参数",
      sort: 60,
      enabled: true
    },
    {
      question: "如何联系客服？",
      answer: "帮助中心会展示微信、Telegram、邮箱和二维码入口。这些渠道由 Admin 应用配置统一维护，首期不做工单系统。",
      category: "客服",
      sort: 50,
      enabled: true
    }
  ]],
  ["crypto.bridgeProvider", "crypto_bridge"],
  ["crypto.confirmationSource", "provider_status"],
  ["gallery.defaultVisibility", "private"],
  ["gallery.publishMode", "manual"],
  ["gallery.publicDownloadEnabled", true]
] as const;

export const initialCategories = [
  { key: "featured", name: "热门推荐", sort: 100 },
  { key: "image", name: "图片生成", sort: 90 },
  { key: "video", name: "视频生成", sort: 80 },
  { key: "portrait", name: "头像写真", sort: 70 },
  { key: "commerce", name: "电商营销", sort: 60 },
  { key: "fusion", name: "多模态融合", sort: 50 }
];

export const initialTools = [
  {
    toolKey: "factory-painter",
    name: "AI 图像工厂",
    category: "image",
    description: "通用文生图，适合灵感草图、视觉概念和社媒配图。",
    icon: "image",
    cost: 14,
    fields: ["prompt", "style", "ratio", "resolution"],
    modes: [{
      modeKey: "text_to_image",
      label: "AI 生图",
      outputType: "image",
      fields: ["prompt", "style", "ratio", "resolution"],
      assetSlots: [],
      enabled: true,
      default: true
    }],
    assetSlots: [],
    outputTypes: ["image"],
    homeTabs: ["recommended", "ai_image"],
    homeRecommended: true,
    homeSort: 100,
    searchKeywords: ["生图", "文生图", "灵感草图", "社媒配图"],
    options: {
      ratios: ["1:1", "4:3", "3:4", "16:9", "9:16"],
      resolutions: [
        "512x512",
        "1024x1024",
        "1024x768",
        "1365x1024",
        "768x1024",
        "1024x1365",
        "1024x576",
        "1792x1024",
        "576x1024",
        "1024x1792"
      ],
      ratioResolutionMap: {
        "1:1": ["512x512", "1024x1024"],
        "4:3": ["1024x768", "1365x1024"],
        "3:4": ["768x1024", "1024x1365"],
        "16:9": ["1024x576", "1792x1024"],
        "9:16": ["576x1024", "1024x1792"]
      },
      allowCustomResolution: false
    },
    featured: true,
    sort: 100
  },
  {
    toolKey: "portrait-lab",
    name: "AI 写真头像",
    category: "portrait",
    description: "上传头像素材生成深色科技感写真、证件风或社交头像。",
    icon: "user",
    cost: 28,
    fields: ["upload", "prompt", "style", "ratio"],
    modes: [{
      modeKey: "text_image_to_image",
      label: "图文生图",
      outputType: "image",
      fields: ["prompt", "style", "ratio"],
      assetSlots: [{ slotKey: "reference_image", label: "参考图", type: "image", required: true, minCount: 1, maxCount: 1, acceptTypes: ["image"] }],
      enabled: true,
      default: true
    }],
    assetSlots: [{ slotKey: "reference_image", label: "参考图", type: "image", required: true, minCount: 1, maxCount: 1, acceptTypes: ["image"] }],
    outputTypes: ["image"],
    homeTabs: ["recommended", "ai_image"],
    homeRecommended: true,
    homeSort: 90,
    searchKeywords: ["生图", "图文生图", "头像", "写真"],
    options: { ratios: ["1:1", "3:4", "9:16"] },
    featured: true,
    sort: 90
  },
  {
    toolKey: "story-video",
    name: "文生视频工厂",
    category: "video",
    description: "根据提示词生成 5-12 秒竖版或横版短视频。",
    icon: "video",
    cost: 70,
    fields: ["prompt", "style", "duration", "ratio"],
    modes: [{
      modeKey: "text_to_video",
      label: "AI 生视频",
      outputType: "video",
      fields: ["prompt", "style", "duration", "ratio"],
      assetSlots: [],
      enabled: true,
      default: true
    }],
    assetSlots: [],
    outputTypes: ["video"],
    homeTabs: ["recommended", "ai_video"],
    homeRecommended: true,
    homeSort: 80,
    searchKeywords: ["生视频", "文生视频", "短视频"],
    options: { durations: ["5 秒", "8 秒", "12 秒"] },
    featured: true,
    sort: 80
  },
  {
    toolKey: "product-shot",
    name: "商品图工厂",
    category: "commerce",
    description: "生成电商主图、场景图和营销海报。",
    icon: "package",
    cost: 35,
    fields: ["upload", "prompt", "style", "ratio"],
    modes: [{
      modeKey: "text_image_to_image",
      label: "图文生图",
      outputType: "image",
      fields: ["prompt", "style", "ratio"],
      assetSlots: [{ slotKey: "reference_image", label: "商品参考图", type: "image", required: true, minCount: 1, maxCount: 1, acceptTypes: ["image"] }],
      enabled: true,
      default: true
    }],
    assetSlots: [{ slotKey: "reference_image", label: "商品参考图", type: "image", required: true, minCount: 1, maxCount: 1, acceptTypes: ["image"] }],
    outputTypes: ["image"],
    homeTabs: ["ai_image"],
    homeRecommended: false,
    homeSort: 70,
    searchKeywords: ["商品图", "图文生图", "电商", "营销海报"],
    options: { ratios: ["1:1", "3:4", "16:9"] },
    featured: false,
    sort: 70
  }
];

export const initialPromptCases = [
  {
    title: "深空机械少女头像",
    coverUrl: "https://cdn.seefactory.ai/cases/portrait-deep-space.jpg",
    outputUrl: "https://cdn.seefactory.ai/cases/portrait-deep-space.jpg",
    contentType: "image",
    toolKey: "portrait-lab",
    category: "portrait",
    prompt: "深空电影感头像写真，冷青色边缘光，黑曜石机械纹理，精致面部，真实商业摄影质感，背景为暗色数据流。",
    tags: ["头像", "深色科技", "写真"],
    sort: 100,
    public: true
  },
  {
    title: "未来工厂产品主图",
    coverUrl: "https://cdn.seefactory.ai/cases/product-factory.jpg",
    outputUrl: "https://cdn.seefactory.ai/cases/product-factory.jpg",
    contentType: "image",
    toolKey: "product-shot",
    category: "commerce",
    prompt: "黑曜石质感未来工厂场景，产品悬浮在玻璃平台上，蓝紫光带穿过背景，镜面反射，商业精修，超清细节。",
    tags: ["电商", "产品图", "工厂"],
    sort: 90,
    public: true
  }
];

export const workflowSeedAuthor = {
  account: "seefactory-workflow-seed",
  email: "workflow-seed@seefactory.local",
  nickname: "seeFactory 官方工作流",
  avatarUrl: "https://seefactory.xyz/logo.png"
} as const;

export const initialWorkflowCaseSeeds = [
  {
    title: "开源免费：产品主图到社媒海报线性链",
    summary: "把一句产品卖点扩展成电商主图和社媒海报两步创作链。完整 graph、节点提示词和参数公开，可克隆、可导出 .seeflow。",
    coverUrl: "https://seefactory.xyz/home-bg-poster.jpg",
    tags: ["开源", "电商", "海报", "线性链"],
    category: "commerce",
    editorMode: "linear",
    licenseMode: "open_free",
    pricePoints: 0,
    allowClone: true,
    allowExport: true,
    purchaseRequired: false,
    trialEnabled: false,
    trialLimitPerUser: 0,
    featured: true,
    sort: 980,
    graph: {
      schemaVersion: "seeFactory.workflow.v1",
      nodes: [
        {
          id: "key_visual",
          label: "生成产品主视觉",
          toolKey: "image-gpt-image-2",
          promptTemplate: "为 {{prompt}} 生成深邃暗色调电商主视觉，玻璃拟态反射、蓝紫边缘光、产品主体清晰、商业摄影质感。",
          config: {
            toolKey: "image-gpt-image-2",
            costPoints: 5,
            params: {
              style: "冷调商业摄影",
              ratio: "1:1",
              resolution: "1024x1024",
              model: "newapi.gpt-image-2"
            }
          }
        },
        {
          id: "social_poster",
          label: "扩展社媒海报",
          toolKey: "image-gpt-image-2",
          promptTemplate: "基于 {{prompt}} 生成适合社媒发布的高级感海报，保留产品卖点，加入空间纵深、细腻排版留白和品牌活动氛围。",
          config: {
            toolKey: "image-gpt-image-2",
            costPoints: 5,
            params: {
              style: "深空电影感",
              ratio: "1:1",
              resolution: "1024x1024",
              model: "newapi.gpt-image-2"
            }
          }
        }
      ],
      edges: [{ source: "key_visual", target: "social_poster" }]
    },
    runForm: {
      fields: [
        {
          key: "prompt",
          label: "产品卖点",
          type: "textarea",
          required: true,
          placeholder: "例如：一款适合城市通勤的透明外壳机械键盘，主打轻薄、安静、未来感。"
        },
        {
          key: "ratio",
          label: "画面比例",
          type: "select",
          defaultValue: "1:1",
          options: ["1:1", "4:3", "3:4", "16:9", "9:16"]
        },
        {
          key: "resolution",
          label: "图像分辨率",
          type: "select",
          defaultValue: "1024x1024",
          options: ["512x512", "1024x1024", "1024x768", "768x1024", "1024x576", "576x1024"]
        }
      ]
    }
  },
  {
    title: "闭源付费：品牌活动短视频分镜包",
    summary: "输入活动主题后生成高级品牌活动短视频方向。购买前可试运行，购买后永久获得该发布版本运行权；graph、内部节点提示词和 .seeflow 不公开。",
    coverUrl: "https://seefactory.xyz/home-bg-poster.jpg",
    tags: ["闭源", "付费", "短视频", "品牌活动"],
    category: "video",
    editorMode: "linear",
    licenseMode: "closed_paid",
    pricePoints: 140,
    allowClone: false,
    allowExport: false,
    purchaseRequired: true,
    trialEnabled: true,
    trialLimitPerUser: 2,
    featured: true,
    sort: 970,
    graph: {
      schemaVersion: "seeFactory.workflow.v1",
      nodes: [
        {
          id: "campaign_video",
          label: "生成活动短视频",
          toolKey: "video-jimeng-video-3-0-fast",
          promptTemplate: "围绕 {{prompt}} 生成高级品牌活动短视频：开场空间推进、主体出现、光效扫过、结尾留出品牌标语区域，节奏克制但有冲击力。",
          config: {
            toolKey: "video-jimeng-video-3-0-fast",
            costPoints: 30,
            params: {
              style: "产品广告",
              duration: "5 秒",
              ratio: "16:9",
              resolution: "480P",
              model: "newapi.jimeng-video-3.0-fast"
            }
          }
        }
      ],
      edges: []
    },
    runForm: {
      fields: [
        {
          key: "prompt",
          label: "活动主题",
          type: "textarea",
          required: true,
          placeholder: "例如：一场面向年轻创作者的 AI 影像工具发布活动，强调速度、质感和自由创作。"
        },
        {
          key: "ratio",
          label: "视频比例",
          type: "select",
          defaultValue: "16:9",
          options: ["16:9", "9:16", "1:1", "4:3", "3:4"]
        },
        {
          key: "resolution",
          label: "视频精度",
          type: "select",
          defaultValue: "480P",
          options: ["480P", "720P", "1080P"]
        },
        {
          key: "duration",
          label: "生成时长",
          type: "select",
          defaultValue: "5 秒",
          options: ["5 秒", "8 秒", "12 秒"]
        }
      ]
    }
  }
] as const;

export const initialPaymentProviders = [
  {
    key: "wechat-pay",
    name: "微信支付",
    provider: "wechat-pay",
    enabled: false,
    sort: 10,
    clientRuntimeScope: ["wechat-miniapp"],
    configEncrypted: {
      appId: "wx_app_id",
      mchId: "wechat_mch_id",
      privateKey: "PKCS8_PRIVATE_KEY",
      certificateSerialNo: "wechat_pay_cert_serial_no",
      notifyUrl: "https://api.example.com/api/v1/payments/callback/wechat-pay",
      callbackSecret: "change_me"
    }
  },
  {
    key: "alipay",
    name: "支付宝支付",
    provider: "alipay",
    enabled: false,
    sort: 20,
    clientRuntimeScope: ["alipay-miniapp"],
    configEncrypted: {
      appId: "alipay_app_id",
      privateKey: "APP_PRIVATE_KEY",
      alipayPublicKey: "change_me",
      gatewayUrl: "https://openapi.alipay.com/gateway.do",
      notifyUrl: "https://api.example.com/api/v1/payments/callback/alipay"
    }
  },
  {
    key: "douyin-pay",
    name: "抖音支付",
    provider: "douyin-pay",
    enabled: false,
    sort: 30,
    clientRuntimeScope: ["douyin-miniapp"],
    configEncrypted: {
      createOrderUrl: "https://developer.toutiao.com/api/apps/ecpay/v1/create_order",
      headers: {},
      requestTemplate: {
        out_order_no: "{{orderNo}}",
        total_amount: "{{amountCents}}",
        subject: "{{subject}}",
        open_id: "{{openId}}",
        notify_url: "{{notifyUrl}}"
      },
      responsePayParamsPath: "data",
      responseOrderIdPath: "data.orderInfo.order_id",
      responseTokenPath: "data.orderInfo.order_token",
      callbackSecret: "change_me"
    }
  },
  {
    key: "qq-pay",
    name: "QQ 支付",
    provider: "qq-pay",
    enabled: false,
    sort: 40,
    clientRuntimeScope: ["qq-miniapp"],
    configEncrypted: {
      createOrderUrl: "https://pay.qq.com/cgi-bin/api",
      headers: {},
      requestTemplate: {
        out_trade_no: "{{orderNo}}",
        total_fee: "{{amountCents}}",
        body: "{{subject}}",
        openid: "{{openId}}",
        notify_url: "{{notifyUrl}}"
      },
      responsePayParamsPath: "payParams",
      responseTradeNoPath: "transaction_id",
      callbackSecret: "change_me"
    }
  },
  { key: "telegram-stars", name: "Telegram Stars", provider: "telegram-stars", enabled: false, sort: 50, clientRuntimeScope: ["telegram-tma"] },
  { key: "crypto_bridge", name: "Crypto bridge", provider: "crypto_bridge", enabled: false, sort: 60, clientRuntimeScope: ["telegram-tma", "h5-google", "h5-x"] }
];

export const initialCreditRules = [
  {
    key: "default",
    value: {
      currency: "CNY",
      pointRate: 1,
      newUserGrantPoints: 70,
      generationFailureRollback: true,
      allowPayPerGeneration: true
    },
    enabled: true
  }
] as const;

export const initialRechargeSettings = [
  {
    key: "default",
    value: {
      currency: "CNY",
      pointRate: 1,
      minAmountCents: 100,
      maxAmountCents: 999900,
      allowCustomAmount: true,
      allowPayPerGeneration: true
    },
    enabled: true
  }
] as const;

export const initialCryptoAcquiringSettings = [
  { key: "tron-usdt", chain: "tron", chainName: "TRON", token: "USDT", bridgeCurrency: "USDTTRC", payCurrency: "USDTTRC", active: false, enabled: false, priority: 100, sort: 10 },
  { key: "bsc-usdt", chain: "bsc", chainName: "BNB Smart Chain", token: "USDT", bridgeCurrency: "USDTBSC", payCurrency: "USDTBSC", active: false, enabled: false, priority: 90, sort: 20 },
  { key: "polygon-usdc", chain: "polygon", chainName: "Polygon", token: "USDC", bridgeCurrency: "USDCMATIC", payCurrency: "USDCMATIC", active: false, enabled: false, priority: 80, sort: 30 },
  { key: "ethereum-usdt", chain: "ethereum", chainName: "Ethereum", token: "USDT", bridgeCurrency: "USDT", payCurrency: "USDT", active: false, enabled: false, priority: 70, sort: 40 },
  { key: "solana-usdc", chain: "solana", chainName: "Solana", token: "USDC", bridgeCurrency: "USDCSOL", payCurrency: "USDCSOL", active: false, enabled: false, priority: 60, sort: 50 }
];

export const initialNewApiProviders = [
  {
    key: "newapi-image-primary",
    name: "图片生成主渠道",
    provider: "newapi",
    enabled: false,
    sort: 10,
    maxAttempts: 5,
    configEncrypted: {
      baseUrl: "https://newapi.example.com",
      endpoint: "/v1/images/generations",
      model: "gpt-image-1",
      modelMap: {
        "seeFactory Core": "gpt-image-1"
      },
      requestTemplate: {
        model: "{{model}}",
        prompt: "{{prompt}}",
        n: 1,
        size: "{{size}}",
        response_format: "url",
        input_images: "{{inputAssetUrls}}"
      },
      responseUrlPath: "data.0.url",
      timeoutMs: GENERATION_PROVIDER_REQUEST_TIMEOUT_MS
    }
  },
  {
    key: "newapi-video-primary",
    name: "视频生成主渠道",
    provider: "newapi",
    enabled: false,
    sort: 20,
    maxAttempts: 5,
    configEncrypted: {
      baseUrl: "https://newapi.example.com",
      endpoint: "/v1/videos/generations",
      model: "video-generation-model",
      requestTemplate: {
        model: "{{model}}",
        prompt: "{{prompt}}",
        duration: "{{duration}}",
        ratio: "{{ratio}}",
        input_images: "{{inputAssetUrls}}"
      },
      responseUrlPath: "data.0.url",
      timeoutMs: GENERATION_PROVIDER_REQUEST_TIMEOUT_MS
    }
  }
];

export const agreementSeeds = [
  { type: "user", title: "seeFactory 用户服务协议", version: "2026-06-19" },
  { type: "privacy", title: "seeFactory 隐私政策", version: "2026-06-19" },
  { type: "creator", title: "seeFactory 创作与生成服务条款", version: "2026-06-19" },
  { type: "agent", title: "seeFactory 代理推广协议", version: "2026-06-19" }
] as const;

function seedDiff(existing: number, incoming: number, matchedSeedRows: number) {
  return {
    existing,
    incoming,
    willCreate: Math.max(incoming - matchedSeedRows, 0),
    willOverwrite: 0,
    willSkip: Math.min(matchedSeedRows, incoming)
  };
}

function estimateSeedWorkflowPoints(graph: any) {
  const nodes = graph && typeof graph === "object" && Array.isArray(graph.nodes) ? graph.nodes : [];
  return nodes.reduce((sum: number, node: any) => {
    const cost = Number(node?.config?.costPoints ?? node?.costPoints ?? 0);
    return sum + (Number.isFinite(cost) ? Math.max(0, Math.ceil(cost)) : 0);
  }, 0);
}

async function importWorkflowCaseSeeds() {
  const author = await UserModel.findOneAndUpdate(
    { account: workflowSeedAuthor.account },
    {
      $set: {
        nickname: workflowSeedAuthor.nickname,
        avatarUrl: workflowSeedAuthor.avatarUrl,
        status: "active",
        remark: "seeFactory official workflow case seed author"
      },
      $setOnInsert: {
        role: "user",
        account: workflowSeedAuthor.account,
        email: workflowSeedAuthor.email,
        creditBalance: 0,
        creditFrozenBalance: 0
      }
    },
    { upsert: true, new: true }
  );

  for (const seed of initialWorkflowCaseSeeds) {
    const existingCase: any = await CaseContentModel.findOne({
      caseType: "workflow",
      title: seed.title,
      deletedAt: null
    });
    if (existingCase?.creatorUserId && String(existingCase.creatorUserId) !== String(author._id)) continue;

    let workflow: any = existingCase?.sourceId
      ? await WorkflowModel.findById(existingCase.sourceId)
      : null;
    if (!workflow) {
      workflow = await WorkflowModel.create({
        userId: author._id,
        title: seed.title,
        description: seed.summary,
        coverUrl: seed.coverUrl,
        graph: seed.graph,
        editorMode: seed.editorMode,
        status: "published",
        isImportedFromSeeflow: false
      });
    } else {
      workflow.title = seed.title;
      workflow.description = seed.summary;
      workflow.coverUrl = seed.coverUrl;
      workflow.graph = seed.graph;
      workflow.editorMode = seed.editorMode;
      workflow.status = "published";
      workflow.isImportedFromSeeflow = false;
    }

    let version: any = existingCase?.workflowVersionId
      ? await WorkflowVersionModel.findById(existingCase.workflowVersionId)
      : null;
    if (!version) {
      version = await WorkflowVersionModel.create({
        workflowId: workflow._id,
        userId: author._id,
        version: 1,
        title: seed.title,
        summary: seed.summary,
        coverUrl: seed.coverUrl,
        tags: seed.tags,
        category: seed.category,
        graph: seed.graph,
        runForm: seed.runForm,
        licenseMode: seed.licenseMode,
        pricePoints: seed.pricePoints,
        allowClone: seed.allowClone,
        allowExport: seed.allowExport,
        purchaseRequired: seed.purchaseRequired,
        commissionRate: 0.15,
        editorMode: seed.editorMode,
        visibility: "listed",
        versionStatus: "active",
        trialEnabled: seed.trialEnabled,
        trialLimitPerUser: seed.trialLimitPerUser,
        publishLimitPolicyRef: "default-workflow-publish-limit",
        priceLockedAt: new Date(),
        publishAgreementAcceptedAt: new Date()
      });
    } else {
      version.title = seed.title;
      version.summary = seed.summary;
      version.coverUrl = seed.coverUrl;
      version.tags = seed.tags;
      version.category = seed.category;
      version.graph = seed.graph;
      version.runForm = seed.runForm;
      version.licenseMode = seed.licenseMode;
      version.pricePoints = seed.pricePoints;
      version.allowClone = seed.allowClone;
      version.allowExport = seed.allowExport;
      version.purchaseRequired = seed.purchaseRequired;
      version.commissionRate = 0.15;
      version.editorMode = seed.editorMode;
      version.visibility = "listed";
      version.versionStatus = "active";
      version.trialEnabled = seed.trialEnabled;
      version.trialLimitPerUser = seed.trialLimitPerUser;
      version.publishLimitPolicyRef = "default-workflow-publish-limit";
      version.priceLockedAt = version.priceLockedAt || new Date();
      version.publishAgreementAcceptedAt = version.publishAgreementAcceptedAt || new Date();
      version.deletedByAuthorAt = undefined;
      version.disabledReason = "";
      await version.save();
    }
    workflow.latestVersionId = version._id;
    await workflow.save();
    const casePayload = {
      caseType: "workflow",
      title: seed.title,
      coverUrl: seed.coverUrl,
      summary: seed.summary,
      tags: seed.tags,
      category: seed.category,
      sourceId: workflow._id,
      sourceVersionId: version._id,
      workflowVersionId: version._id,
      creatorUserId: author._id,
      licenseMode: seed.licenseMode,
      pricePoints: seed.pricePoints,
      purchaseRequired: seed.purchaseRequired,
      allowClone: seed.allowClone,
      allowExport: seed.allowExport,
      commissionRate: 0.15,
      trialEnabled: seed.trialEnabled,
      trialLimitPerUser: seed.trialLimitPerUser,
      publishLimitPolicyRef: "default-workflow-publish-limit",
      visibility: "listed",
      listingStatus: "listed",
      deletedByAuthorAt: undefined,
      disabledReason: "",
      costPoints: estimateSeedWorkflowPoints(seed.graph),
      featured: seed.featured,
      sort: seed.sort,
      public: true
    };
    if (existingCase) {
      await CaseContentModel.updateOne({ _id: existingCase._id }, { $set: casePayload });
    } else {
      await CaseContentModel.create(casePayload);
    }
  }
}

export async function previewSeed() {
  const configKeys = initialConfigs.map(([key]) => key);
  const categoryKeys = initialCategories.map((item) => item.key);
  const toolKeys = initialTools.map((item) => item.toolKey);
  const caseTitles = initialPromptCases.map((item) => item.title);
  const providerKeys = initialPaymentProviders.map((item) => item.key);
  const newApiProviderKeys = initialNewApiProviders.map((item) => item.key);
  const creditRuleKeys = initialCreditRules.map((item) => item.key);
  const rechargeSettingKeys = initialRechargeSettings.map((item) => item.key);
  const cryptoRouteKeys = initialCryptoAcquiringSettings.map((item) => item.key);
  const workflowCaseTitles = initialWorkflowCaseSeeds.map((item) => item.title);
  const agreementQueries = agreementSeeds.map((item) => ({ type: item.type, version: item.version }));
  const [
    configs,
    configMatches,
    categories,
    categoryMatches,
    tools,
    toolMatches,
    cases,
    caseMatches,
    providers,
    providerMatches,
    newApiProviders,
    newApiProviderMatches,
    creditRules,
    creditRuleMatches,
    rechargeSettings,
    rechargeSettingMatches,
    cryptoRoutes,
    cryptoRouteMatches,
    promptCaseContents,
    promptCaseContentMatches,
    workflowCases,
    workflowCaseMatches,
    agreements,
    agreementMatches
  ] = await Promise.all([
    AppConfigModel.countDocuments(),
    AppConfigModel.countDocuments({ key: { $in: configKeys } }),
    ToolCategoryModel.countDocuments(),
    ToolCategoryModel.countDocuments({ key: { $in: categoryKeys } }),
    ToolModel.countDocuments(),
    ToolModel.countDocuments({ toolKey: { $in: toolKeys } }),
    PromptCaseModel.countDocuments(),
    PromptCaseModel.countDocuments({ title: { $in: caseTitles } }),
    PaymentProviderConfigModel.countDocuments(),
    PaymentProviderConfigModel.countDocuments({ key: { $in: providerKeys } }),
    GenerationProviderConfigModel.countDocuments(),
    GenerationProviderConfigModel.countDocuments({ key: { $in: newApiProviderKeys } }),
    CreditRuleModel.countDocuments(),
    CreditRuleModel.countDocuments({ key: { $in: creditRuleKeys } }),
    RechargeSettingModel.countDocuments(),
    RechargeSettingModel.countDocuments({ key: { $in: rechargeSettingKeys } }),
    CryptoAcquiringSettingModel.countDocuments(),
    CryptoAcquiringSettingModel.countDocuments({ key: { $in: cryptoRouteKeys } }),
    CaseContentModel.countDocuments({ caseType: "prompt" }),
    CaseContentModel.countDocuments({ caseType: "prompt", title: { $in: caseTitles } }),
    CaseContentModel.countDocuments({ caseType: "workflow" }),
    CaseContentModel.countDocuments({ caseType: "workflow", title: { $in: workflowCaseTitles } }),
    AgreementModel.countDocuments(),
    AgreementModel.countDocuments({ $or: agreementQueries })
  ]);
  return {
    configs: seedDiff(configs, initialConfigs.length, configMatches),
    categories: seedDiff(categories, initialCategories.length, categoryMatches),
    tools: seedDiff(tools, initialTools.length, toolMatches),
    promptCases: seedDiff(cases, initialPromptCases.length, caseMatches),
    paymentProviders: seedDiff(providers, initialPaymentProviders.length, providerMatches),
    newApiProviders: seedDiff(newApiProviders, initialNewApiProviders.length, newApiProviderMatches),
    creditRules: seedDiff(creditRules, initialCreditRules.length, creditRuleMatches),
    rechargeSettings: seedDiff(rechargeSettings, initialRechargeSettings.length, rechargeSettingMatches),
    cryptoRoutes: seedDiff(cryptoRoutes, initialCryptoAcquiringSettings.length, cryptoRouteMatches),
    promptCaseContents: seedDiff(promptCaseContents, initialPromptCases.length, promptCaseContentMatches),
    workflowCases: seedDiff(workflowCases, initialWorkflowCaseSeeds.length, workflowCaseMatches),
    agreements: seedDiff(agreements, agreementSeeds.length, agreementMatches)
  };
}

export async function importSeed(contentMarkdown = "# seeFactory 协议文本\n\n默认协议正文请在 Admin 后台编辑。") {
  for (const [key, value] of initialConfigs) {
    await AppConfigModel.updateOne({ key }, { $setOnInsert: { key, value, enabled: true } }, { upsert: true });
  }
  for (const category of initialCategories) {
    await ToolCategoryModel.updateOne({ key: category.key }, { $setOnInsert: category }, { upsert: true });
  }
  for (const tool of initialTools) {
    await ToolModel.updateOne({ toolKey: tool.toolKey }, { $setOnInsert: tool }, { upsert: true });
  }
  for (const promptCase of initialPromptCases) {
    const savedPromptCase = await PromptCaseModel.findOneAndUpdate(
      { title: promptCase.title },
      { $setOnInsert: promptCase },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    await syncPromptCaseContent(savedPromptCase);
  }
  for (const provider of initialPaymentProviders) {
    await PaymentProviderConfigModel.updateOne({ key: provider.key }, { $setOnInsert: provider }, { upsert: true });
  }
  for (const provider of initialNewApiProviders) {
    await GenerationProviderConfigModel.updateOne({ key: provider.key }, { $setOnInsert: provider }, { upsert: true });
  }
  for (const rule of initialCreditRules) {
    await CreditRuleModel.updateOne({ key: rule.key }, { $setOnInsert: rule }, { upsert: true });
  }
  for (const setting of initialRechargeSettings) {
    await RechargeSettingModel.updateOne({ key: setting.key }, { $setOnInsert: setting }, { upsert: true });
  }
  for (const route of initialCryptoAcquiringSettings) {
    await CryptoAcquiringSettingModel.updateOne(
      { key: route.key },
      {
        $setOnInsert: {
          ...route,
          bridgeProvider: "crypto_bridge",
          confirmationSource: "provider_status",
          healthStatus: "unknown"
        }
      },
      { upsert: true }
    );
  }
  await importWorkflowCaseSeeds();
  for (const agreement of agreementSeeds) {
    await AgreementModel.updateOne(
      { type: agreement.type, version: agreement.version },
      {
        $setOnInsert: {
          ...agreement,
          contentMarkdown,
          status: "published",
          publishedAt: new Date()
        }
      },
      { upsert: true }
    );
  }
  return previewSeed();
}
