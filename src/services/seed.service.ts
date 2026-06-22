import {
  AppConfigModel,
  AgreementModel,
  CreditRuleModel,
  CryptoAcquiringSettingModel,
  GenerationProviderConfigModel,
  PaymentProviderConfigModel,
  PromptCaseModel,
  RechargeSettingModel,
  ToolCategoryModel,
  ToolModel
} from "../models/index.js";

export const initialConfigs = [
  ["brand.name", "seeFactory"],
  ["brand.logoUrl", "docs/logo.png"],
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
      gatewayUrl: "https://openapi.alipay.com/gateway.do",
      notifyUrl: "https://api.example.com/api/v1/payments/callback/alipay",
      callbackSecret: "change_me"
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
      pointRate: 7,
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
      pointRate: 7,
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
      timeoutMs: 120000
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
      timeoutMs: 300000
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
    await PromptCaseModel.updateOne({ title: promptCase.title }, { $setOnInsert: promptCase }, { upsert: true });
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
