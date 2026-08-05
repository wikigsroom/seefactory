import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

type RouteEntry = {
  method: HttpMethod;
  path: string;
  source: string;
};

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const workspaceRoot = resolve(backendRoot, "..");
const openApiFile = resolve(workspaceRoot, "docs/api/openapi.yaml");
const openApiSource = readFileSync(openApiFile, "utf8");
const normalizedOpenApiSource = openApiSource.replace(/\r\n/g, "\n");

const routeSources = [
  { file: resolve(backendRoot, "src/routes/index.ts"), prefix: "", routers: ["router"] },
  { file: resolve(backendRoot, "src/routes/user.routes.ts"), prefix: "", routers: ["userRouter"] },
  { file: resolve(backendRoot, "src/routes/admin.routes.ts"), prefix: "/admin", routers: ["adminRouter"] }
] as const;

function toOpenApiPath(path: string) {
  return path.replace(/\/\*/g, "/{path}").replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}

function extractExpressRoutes() {
  const routes: RouteEntry[] = [];
  for (const source of routeSources) {
    const content = readFileSync(source.file, "utf8");
    const routerGroup = source.routers.join("|");
    const routePattern = new RegExp(
      `(?:${routerGroup})\\.(get|post|put|patch|delete)\\(\\s*(?:\`([^\`$]+)\`|"([^"$]+)")`,
      "g"
    );
    let match: RegExpExecArray | null;
    while ((match = routePattern.exec(content))) {
      const rawPath = match[2] || match[3];
      if (!rawPath || rawPath.includes("${") || rawPath.includes(":resource")) continue;
      routes.push({
        method: match[1].toUpperCase() as HttpMethod,
        path: toOpenApiPath(`${source.prefix}${rawPath}`),
        source: source.file.replace(`${workspaceRoot}\\`, "")
      });
    }
  }
  return routes.sort((a, b) => `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`));
}

function extractOpenApiRoutes() {
  const routes: Array<Pick<RouteEntry, "method" | "path">> = [];
  let currentPath = "";
  for (const line of openApiSource.split(/\r?\n/)) {
    const pathMatch = line.match(/^  (\/[A-Za-z0-9_{}:/.\\-]+):\s*$/);
    if (pathMatch) {
      currentPath = pathMatch[1];
      continue;
    }
    const methodMatch = line.match(/^    (get|post|put|patch|delete):\s*$/);
    if (methodMatch && currentPath) {
      routes.push({
        method: methodMatch[1].toUpperCase() as HttpMethod,
        path: currentPath
      });
    }
  }
  return routes.sort((a, b) => `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`));
}

function keyOf(route: Pick<RouteEntry, "method" | "path">) {
  return `${route.method} ${route.path}`;
}

function isDocumentedGenericAdminRoute(routeKey: string) {
  return /^((GET|POST|PATCH|DELETE) \/admin\/\{resource\}(?:\/export|\/batch-delete|\/batch-restore|\/\{id\}(?:\/restore)?)?)$/.test(routeKey);
}

function isDocumentedDynamicAdminActionRoute(routeKey: string) {
  return /^POST \/admin\/(?:newapi-providers|generation-provider-configs)\/(?:reorder|\{id\}\/test(?:-model)?)$/.test(routeKey);
}

function assertIncludes(source: string, pattern: string, message: string) {
  assert.ok(source.includes(pattern), message);
}

function extractComponentDefinitions() {
  const definitions = new Set<string>();
  let inComponents = false;
  let currentSection = "";
  const duplicates: string[] = [];

  for (const line of openApiSource.split(/\r?\n/)) {
    if (line === "components:") {
      inComponents = true;
      currentSection = "";
      continue;
    }
    if (inComponents && /^\S/.test(line)) {
      break;
    }
    if (!inComponents) continue;

    const sectionMatch = line.match(/^  ([A-Za-z][A-Za-z0-9_-]*):\s*$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1];
      continue;
    }

    const componentMatch = line.match(/^    ([A-Za-z][A-Za-z0-9_-]*):\s*$/);
    if (componentMatch && currentSection) {
      const key = `${currentSection}/${componentMatch[1]}`;
      if (definitions.has(key)) duplicates.push(key);
      definitions.add(key);
    }
  }

  assert.deepEqual(duplicates, [], "OpenAPI components must not contain duplicate component keys.");
  return definitions;
}

function assertOpenApiLocalRefsResolve() {
  const definitions = extractComponentDefinitions();
  const refs = Array.from(openApiSource.matchAll(/\$ref:\s*["']#\/components\/([^"']+)["']/g)).map((match) => match[1]);
  assert.ok(refs.length > 0, "OpenAPI must contain local component refs.");

  const unresolved = Array.from(new Set(refs.filter((ref) => !definitions.has(ref)))).sort();
  assert.deepEqual(unresolved, [], "OpenAPI local component refs must resolve to declared components.");
}

function assertOpenApiHeaderContract() {
  for (const pattern of [
    "x-seeFactory-common-headers:",
    "#/components/parameters/ClientRuntimeHeader",
    "#/components/parameters/ClientVersionHeader",
    "#/components/parameters/AdminClientVersionHeader",
    "ClientRuntimeHeader:",
    "name: X-Client-Runtime",
    "ClientVersionHeader:",
    "name: X-Client-Version",
    "AdminClientVersionHeader:",
    "name: x-admin-client-version"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI must document common header contract: ${pattern}`);
  }

  const paymentProvidersBlock = normalizedOpenApiSource.match(/  \/payments\/providers:\n[\s\S]*?\n  \/payments\/orders\/\{orderId\}:/)?.[0] || "";
  assertIncludes(
    paymentProvidersBlock,
    '- $ref: "#/components/parameters/ClientRuntimeHeader"',
    "/payments/providers must reference ClientRuntimeHeader."
  );
  assertIncludes(
    paymentProvidersBlock,
    '- $ref: "#/components/parameters/ClientVersionHeader"',
    "/payments/providers must reference ClientVersionHeader."
  );

  const adminExportBlock = normalizedOpenApiSource.match(/  \/admin\/\{resource\}\/export:\n[\s\S]*?\n  \/admin\/users\/\{id\}\/identities:/)?.[0] || "";
  assertIncludes(adminExportBlock, "      requestBody:\n        $ref: \"#/components/requestBodies/LooseJson\"", "/admin/{resource}/export requestBody must be an operation field.");
  assertIncludes(adminExportBlock, "      responses:\n        \"201\":", "/admin/{resource}/export responses must be an operation field.");
  assert.ok(
    !adminExportBlock.includes("        requestBody:\n          $ref: \"#/components/requestBodies/LooseJson\""),
    "/admin/{resource}/export requestBody must not be nested under parameters."
  );

  const responsesBlock = normalizedOpenApiSource.match(/\n  responses:\n[\s\S]*?\n\n  schemas:/)?.[0] || "";
  assertIncludes(responsesBlock, "RequestIdHeader", "OpenAPI responses must share RequestIdHeader.");
  assertIncludes(responsesBlock, "    ErrorResponse:", "OpenAPI must define components.responses.ErrorResponse.");
  assertIncludes(responsesBlock, "$ref: \"#/components/schemas/ErrorResponse\"", "OpenAPI ErrorResponse response must reference the ErrorResponse schema.");
  for (const responseName of ["OkResponse", "DataResponse", "AppConfigResponse", "CustomerServiceResponse", "FaqListResponse", "ToolCategoryListResponse", "ToolListResponse", "ToolResponse", "PromptCaseListResponse", "PromptCaseResponse", "UploadPolicyResponse", "AssetResponse", "GenerationTaskResponse", "GenerationQuoteResponse", "GenerationTaskSubmitResponse", "WorkReuseContextResponse", "PaymentProviderListResponse", "PaymentOrderResponse", "GenerationPaymentOrderResponse", "CryptoPaymentResponse", "PlatformPaymentResponse", "TelegramStarsPaymentResponse", "WorkListResponse", "WorkResponse", "GalleryWorkListResponse", "GalleryWorkResponse", "AgreementResponse", "DeploymentReadinessResponse", "ListResponse", "PagedResponse", "AuthResponse", "ErrorResponse"]) {
    const responseBlock = responsesBlock.match(new RegExp(`    ${responseName}:\\n[\\s\\S]*?(?=\\n    [A-Za-z]+Response:|\\n\\n  schemas:)`))?.[0] || "";
    assertIncludes(responseBlock, "      headers:", `${responseName} must document response headers.`);
    assertIncludes(responseBlock, "        x-request-id:", `${responseName} must document x-request-id header.`);
    assertIncludes(
      responseBlock,
      "$ref: \"#/components/headers/RequestIdHeader\"",
      `${responseName} must reference RequestIdHeader.`
    );
  }
}

function assertAppConfigOpenApiContract() {
  const appConfigBlock = normalizedOpenApiSource.match(/  \/app\/config:\n[\s\S]*?\n  \/tools\/categories:/)?.[0] || "";
  assertIncludes(appConfigBlock, "$ref: \"#/components/responses/AppConfigResponse\"", "/app/config must use the typed AppConfigResponse.");
  assert.ok(!appConfigBlock.includes("#/components/responses/DataResponse"), "/app/config must not fall back to generic DataResponse.");

  for (const pattern of [
    "AppConfigResponse:",
    "$ref: \"#/components/schemas/AppConfigPayload\"",
    "AppConfigPayload:",
    "required: [brand, home, feature, customer, legal, generation]",
    "AppBrandConfig:",
    "AppHomeConfig:",
    "AppFeatureConfig:",
    "AppCustomerConfig:",
    "AppLegalConfig:",
    "AppGenerationConfig:",
    "generationEnabled:",
    "rechargeEnabled:",
    "galleryEnabled:",
    "agentEnabled:",
    "videoFixed:",
    "videoMuted:",
    "videoLoop:",
    "overlayOpacity:",
    "mainCardOpacity:",
    "operatorName:",
    "contactEmail:",
    "contactAddress:",
    "jurisdiction:",
    "maxActiveTasksPerUser:",
    "resultCount:"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI /app/config typed contract must include ${pattern}.`);
  }
}

function assertCustomerServiceOpenApiContract() {
  const customerBlock = normalizedOpenApiSource.match(/  \/customer-service:\n[\s\S]*?\n  \/agreements\/\{type\}:/)?.[0] || "";
  assertIncludes(customerBlock, "$ref: \"#/components/responses/CustomerServiceResponse\"", "/customer-service must use the typed CustomerServiceResponse.");
  assert.ok(!customerBlock.includes("#/components/responses/DataResponse"), "/customer-service must not fall back to generic DataResponse.");

  for (const pattern of [
    "CustomerServiceResponse:",
    "$ref: \"#/components/schemas/CustomerServiceConfig\"",
    "CustomerServiceConfig:",
    "required: [wechat, telegram, email, note]",
    "wechat:",
    "telegram:",
    "email:",
    "qrCodeUrl:",
    "note:",
    "添加客服获取创作建议和充值说明"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI customer service typed contract must include ${pattern}.`);
  }
}

function assertFaqOpenApiContract() {
  const faqBlock = normalizedOpenApiSource.match(/  \/faqs:\n[\s\S]*?\n  \/agreements\/\{type\}:/)?.[0] || "";
  assertIncludes(faqBlock, "$ref: \"#/components/responses/FaqListResponse\"", "/faqs must use the typed FaqListResponse.");
  assert.ok(!faqBlock.includes("#/components/responses/DataResponse"), "/faqs must not fall back to generic DataResponse.");

  for (const pattern of [
    "FaqListResponse:",
    "$ref: \"#/components/schemas/FaqItem\"",
    "FaqItem:",
    "required: [question, answer, category, sort]",
    "question:",
    "answer:",
    "category:",
    "生成失败后点数如何处理？"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI FAQ typed contract must include ${pattern}.`);
  }
}

function assertToolsOpenApiContract() {
  const toolCategoriesBlock = normalizedOpenApiSource.match(/  \/tools\/categories:\n[\s\S]*?\n  \/tools:/)?.[0] || "";
  assertIncludes(toolCategoriesBlock, "$ref: \"#/components/responses/ToolCategoryListResponse\"", "/tools/categories must use ToolCategoryListResponse.");
  assert.ok(!toolCategoriesBlock.includes("#/components/responses/ListResponse"), "/tools/categories must not fall back to generic ListResponse.");

  const toolsBlock = normalizedOpenApiSource.match(/  \/tools:\n[\s\S]*?\n  \/tools\/\{toolKey\}:/)?.[0] || "";
  assertIncludes(toolsBlock, "$ref: \"#/components/responses/ToolListResponse\"", "/tools must use ToolListResponse.");
  assert.ok(!toolsBlock.includes("#/components/responses/ListResponse"), "/tools must not fall back to generic ListResponse.");

  const toolDetailBlock = normalizedOpenApiSource.match(/  \/tools\/\{toolKey\}:\n[\s\S]*?\n  \/prompt-cases:/)?.[0] || "";
  assertIncludes(toolDetailBlock, "$ref: \"#/components/responses/ToolResponse\"", "/tools/{toolKey} must use ToolResponse.");

  for (const pattern of [
    "ToolCategoryListResponse:",
    "$ref: \"#/components/schemas/ToolCategory\"",
    "ToolListResponse:",
    "$ref: \"#/components/schemas/Tool\"",
    "ToolResponse:",
    "ToolCategory:",
    "required: [id, key, name, sort, enabled]",
    "Tool:",
    "required: [id, toolKey, name, category, description, icon, cost, fields, modes, assetSlots, outputTypes, homeTabs, homeRecommended, homeSort, searchKeywords, options, featured, enabled, sort]",
    "toolKey:",
    "fields:",
    "ToolMode:",
    "AssetSlot:",
    "modes:",
    "assetSlots:",
    "allowedModels:",
    "defaultModelKey:",
    "costPoints:",
    "outputTypes:",
    "homeTabs:",
    "homeRecommended:",
    "homeSort:",
    "searchKeywords:",
    "options:",
    "featured:",
    "sort:"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI tools typed contract must include ${pattern}.`);
  }
}

function assertPromptCasesOpenApiContract() {
  const promptCaseListBlock = normalizedOpenApiSource.match(/  \/prompt-cases:\n[\s\S]*?\n  \/prompt-cases\/\{id\}:/)?.[0] || "";
  assertIncludes(promptCaseListBlock, "$ref: \"#/components/responses/PromptCaseListResponse\"", "/prompt-cases must use PromptCaseListResponse.");
  assert.ok(!promptCaseListBlock.includes("#/components/responses/PagedResponse"), "/prompt-cases must not fall back to generic PagedResponse.");

  const promptCaseDetailBlock = normalizedOpenApiSource.match(/  \/prompt-cases\/\{id\}:\n[\s\S]*?\n  \/prompt-cases\/\{id\}\/copy:/)?.[0] || "";
  assertIncludes(promptCaseDetailBlock, "$ref: \"#/components/responses/PromptCaseResponse\"", "/prompt-cases/{id} must use PromptCaseResponse.");
  assert.ok(!promptCaseDetailBlock.includes("#/components/responses/DataResponse"), "/prompt-cases/{id} must not fall back to generic DataResponse.");

  for (const pattern of [
    "PromptCaseListResponse:",
    "$ref: \"#/components/schemas/PromptCase\"",
    "PromptCaseResponse:",
    "PromptCase:",
    "required: [id, title, coverUrl, outputUrl, contentType, toolKey, prompt, params, tags, category, public, sort, viewCount, useCount]",
    "contentType:",
    "enum: [image, video, audio]",
    "toolKey:",
    "prompt:",
    "案例完整提示词，首版公开可见。",
    "params:",
    "tags:",
    "viewCount:",
    "useCount:"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI prompt cases typed contract must include ${pattern}.`);
  }
}

function assertAssetsAndGenerationTasksOpenApiContract() {
  const uploadPolicyBlock = normalizedOpenApiSource.match(/  \/assets\/upload-token:\n[\s\S]*?\n  \/assets\/local-upload:/)?.[0] || "";
  assertIncludes(uploadPolicyBlock, "$ref: \"#/components/responses/UploadPolicyResponse\"", "/assets/upload-token must use UploadPolicyResponse.");
  assert.ok(!uploadPolicyBlock.includes("#/components/responses/DataResponse"), "/assets/upload-token must not fall back to generic DataResponse.");

  const createAssetBlock = normalizedOpenApiSource.match(/  \/assets:\n[\s\S]*?\n  \/assets\/\{id\}:/)?.[0] || "";
  assertIncludes(createAssetBlock, "$ref: \"#/components/responses/AssetResponse\"", "/assets must use AssetResponse.");
  assert.ok(!createAssetBlock.includes("#/components/responses/DataResponse"), "/assets must not fall back to generic DataResponse.");

  const assetDetailBlock = normalizedOpenApiSource.match(/  \/assets\/\{id\}:\n[\s\S]*?\n  \/generation-tasks:/)?.[0] || "";
  assertIncludes(assetDetailBlock, "$ref: \"#/components/responses/AssetResponse\"", "/assets/{id} must use AssetResponse.");
  assert.ok(!assetDetailBlock.includes("#/components/responses/DataResponse"), "/assets/{id} must not fall back to generic DataResponse.");

  const taskCreateBlock = normalizedOpenApiSource.match(/  \/generation-tasks:\n[\s\S]*?\n  \/generation-tasks\/\{id\}:/)?.[0] || "";
  assertIncludes(taskCreateBlock, "$ref: \"#/components/responses/GenerationTaskSubmitResponse\"", "/generation-tasks must use GenerationTaskSubmitResponse.");
  assert.ok(!taskCreateBlock.includes("#/components/responses/DataResponse"), "/generation-tasks must not fall back to generic DataResponse.");

  const taskDetailBlock = normalizedOpenApiSource.match(/  \/generation-tasks\/\{id\}:\n[\s\S]*?\n  \/generation-tasks\/\{id\}\/cancel:/)?.[0] || "";
  assertIncludes(taskDetailBlock, "$ref: \"#/components/responses/GenerationTaskResponse\"", "/generation-tasks/{id} must use GenerationTaskResponse.");
  assert.ok(!taskDetailBlock.includes("#/components/responses/DataResponse"), "/generation-tasks/{id} must not fall back to generic DataResponse.");

  const taskCancelBlock = normalizedOpenApiSource.match(/  \/generation-tasks\/\{id\}\/cancel:\n[\s\S]*?\n  \/generation-tasks\/\{id\}\/retry:/)?.[0] || "";
  assertIncludes(taskCancelBlock, "$ref: \"#/components/responses/GenerationTaskResponse\"", "/generation-tasks/{id}/cancel must use GenerationTaskResponse.");
  assert.ok(!taskCancelBlock.includes("#/components/responses/DataResponse"), "/generation-tasks/{id}/cancel must not fall back to generic DataResponse.");

  const taskRetryBlock = normalizedOpenApiSource.match(/  \/generation-tasks\/\{id\}\/retry:\n[\s\S]*?\n  \/works:/)?.[0] || "";
  assertIncludes(taskRetryBlock, "$ref: \"#/components/responses/GenerationTaskSubmitResponse\"", "/generation-tasks/{id}/retry must use GenerationTaskSubmitResponse.");
  assert.ok(!taskRetryBlock.includes("#/components/responses/DataResponse"), "/generation-tasks/{id}/retry must not fall back to generic DataResponse.");

  const assetSchemaBlock = normalizedOpenApiSource.match(/    Asset:\n[\s\S]*?\n\n    GenerationTask:/)?.[0] || "";
  for (const forbidden of ["userId:", "ossKey:", "deletedAt:", "deletedBy:"]) {
    assert.ok(!assetSchemaBlock.includes(forbidden), `Asset schema must not expose ${forbidden}`);
  }

  const taskSchemaBlock = normalizedOpenApiSource.match(/    GenerationTask:\n[\s\S]*?\n\n    GenerationTaskSubmitPayload:/)?.[0] || "";
  for (const forbidden of [
    "userId:",
    "providerKey:",
    "newApiModel:",
    "providerRequestId:",
    "consumedTransactionId:",
    "rollbackTransactionId:",
    "deletedAt:",
    "deletedBy:"
  ]) {
    assert.ok(!taskSchemaBlock.includes(forbidden), `GenerationTask schema must not expose ${forbidden}`);
  }

  for (const pattern of [
    "UploadPolicyResponse:",
    "$ref: \"#/components/schemas/UploadPolicy\"",
    "UploadPolicy:",
    "不得包含 AccessKeySecret。",
    "AssetResponse:",
    "$ref: \"#/components/schemas/Asset\"",
    "Asset:",
    "不暴露 userId、ossKey、deletedAt 或 deletedBy。",
    "required: [id, type, url, mimeType, size]",
    "GenerationTaskResponse:",
    "$ref: \"#/components/schemas/GenerationTask\"",
    "GenerationTaskSubmitResponse:",
    "$ref: \"#/components/schemas/GenerationTaskSubmitPayload\"",
    "GenerationTask:",
    "不暴露 providerKey、newApiModel、providerRequestId、交易流水或内部用户对象。",
    "required: [id, toolKey, prompt, params, inputAssetIds, status, resultAssetIds, resultUrls, coverUrl, costPoints, failureReason]",
    "modeKey:",
    "inputAssets:",
    "GenerationInputAssetsMap:",
    "GenerationInputAssetEntry:",
    "slotKey:",
    "assetId:",
    "retryFromTaskId:",
    "CreateGenerationTaskRequest:",
    "oneOf:",
    "GenerationTaskSubmitPayload:",
    "required: [task, work]",
    "$ref: \"#/components/schemas/Work\""
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI assets/generation typed contract must include ${pattern}.`);
  }
}

function assertPaymentProvidersOpenApiContract() {
  const paymentProvidersBlock = normalizedOpenApiSource.match(/  \/payments\/providers:\n[\s\S]*?\n  \/payments\/orders\/\{orderId\}:/)?.[0] || "";
  assertIncludes(paymentProvidersBlock, "$ref: \"#/components/responses/PaymentProviderListResponse\"", "/payments/providers must use PaymentProviderListResponse.");
  assert.ok(!paymentProvidersBlock.includes("#/components/responses/ListResponse"), "/payments/providers must not fall back to generic ListResponse.");

  const providerSchemaBlock = normalizedOpenApiSource.match(/    PaymentProvider:\n[\s\S]*?\n\n    AuthorSummary:/)?.[0] || "";
  for (const forbidden of [
    "configEncrypted:",
    "apiKey:",
    "apiSecret:",
    "bridgeApiKeys:",
    "privateKey:",
    "callbackSecret:",
    "merchantId:",
    "deletedAt:",
    "deletedBy:"
  ]) {
    assert.ok(!providerSchemaBlock.includes(forbidden), `PaymentProvider schema must not expose ${forbidden}`);
  }

  for (const pattern of [
    "PaymentProviderListResponse:",
    "$ref: \"#/components/schemas/PaymentProvider\"",
    "PaymentProvider:",
    "用户端支付渠道发现字段白名单，不暴露 configEncrypted、商户号、私钥、回调密钥、Bridge API key 或后台备注。",
    "required: [id, key, name, provider, enabled, sort, clientRuntimeScope, healthStatus]",
    "enum: [wechat-pay, alipay, douyin-pay, qq-pay, telegram-stars, crypto_bridge, mock]",
    "clientRuntimeScope:",
    "healthStatus:"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI payment providers typed contract must include ${pattern}.`);
  }
}

function assertPaymentOrdersOpenApiContract() {
  const typedPathContracts: Array<[RegExp, string, string]> = [
    [/  \/credits\/recharge-orders:\n[\s\S]*?\n  \/credits\/generation-payment-orders:/, "PaymentOrderResponse", "/credits/recharge-orders"],
    [/  \/credits\/generation-payment-orders:\n[\s\S]*?\n  \/payments\/providers:/, "GenerationPaymentOrderResponse", "/credits/generation-payment-orders"],
    [/  \/payments\/orders\/\{orderId\}:\n[\s\S]*?\n  \/payments\/crypto-orders:/, "PaymentOrderResponse", "/payments/orders/{orderId}"],
    [/  \/payments\/crypto-orders:\n[\s\S]*?\n  \/payments\/crypto-orders\/\{id\}:/, "CryptoPaymentResponse", "/payments/crypto-orders"],
    [/  \/payments\/crypto-orders\/\{id\}:\n[\s\S]*?\n  \/payments\/platform-orders:/, "CryptoPaymentResponse", "/payments/crypto-orders/{id}"],
    [/  \/payments\/platform-orders:\n[\s\S]*?\n  \/payments\/telegram-stars-orders:/, "PlatformPaymentResponse", "/payments/platform-orders"],
    [/  \/payments\/telegram-stars-orders:\n[\s\S]*?\n  \/payments\/telegram-stars-orders\/\{id\}:/, "TelegramStarsPaymentResponse", "/payments/telegram-stars-orders"],
    [/  \/payments\/telegram-stars-orders\/\{id\}:\n[\s\S]*?\n  \/payments\/callback\/\{provider\}:/, "TelegramStarsPaymentResponse", "/payments/telegram-stars-orders/{id}"],
    [/  \/wallet\/recharge\/crypto\/order:\n[\s\S]*?\n  \/wallet\/recharge\/crypto\/orders\/\{id\}:/, "CryptoPaymentResponse", "/wallet/recharge/crypto/order"],
    [/  \/wallet\/recharge\/crypto\/orders\/\{id\}:\n[\s\S]*?\n  \/wallet\/withdrawal-address:/, "CryptoPaymentResponse", "/wallet/recharge/crypto/orders/{id}"]
  ];

  for (const [blockPattern, responseName, routeName] of typedPathContracts) {
    const block = normalizedOpenApiSource.match(blockPattern)?.[0] || "";
    assertIncludes(block, `$ref: "#/components/responses/${responseName}"`, `${routeName} must use ${responseName}.`);
    assert.ok(!block.includes("#/components/responses/DataResponse"), `${routeName} must not fall back to generic DataResponse.`);
  }

  const paymentOrderSchemaBlock = normalizedOpenApiSource.match(/    PaymentOrder:\n[\s\S]*?\n\n    GenerationPaymentOrderPayload:/)?.[0] || "";
  for (const forbidden of ["userId:", "providerPayload:", "providerTradeNo:", "cryptoPaymentId:", "telegramStarsPaymentId:", "deletedAt:", "deletedBy:"]) {
    assert.ok(!paymentOrderSchemaBlock.includes(forbidden), `PaymentOrder schema must not expose ${forbidden}`);
  }

  const generationPaymentRouteBlock = normalizedOpenApiSource.match(/  \/credits\/generation-payment-orders:\n[\s\S]*?\n  \/payments\/providers:/)?.[0] || "";
  assertIncludes(generationPaymentRouteBlock, "modeKey:", "Generation direct payment request must accept modeKey.");
  for (const pattern of ["modelKey:", "prompt:", "params:", "inputAssetIds:", "inputAssets:", "GenerationInputAssetsMap", "GenerationInputAssetEntry", "oneOf:"]) {
    assertIncludes(generationPaymentRouteBlock, pattern, `Generation direct payment request must accept full generation quote field ${pattern}.`);
  }

  const generationPaymentPayloadBlock = normalizedOpenApiSource.match(/    GenerationPaymentOrderPayload:\n[\s\S]*?\n\n    CryptoPayment:/)?.[0] || "";
  assertIncludes(generationPaymentPayloadBlock, "modeKey:", "Generation direct payment payload must include selected tool modeKey.");
  assertIncludes(generationPaymentPayloadBlock, "modelKey:", "Generation direct payment payload must include selected modelKey.");

  const cryptoPaymentSchemaBlock = normalizedOpenApiSource.match(/    CryptoPayment:\n[\s\S]*?\n\n    PlatformPayment:/)?.[0] || "";
  for (const forbidden of ["bridgeOrderId:", "bridgeToken:", "receiveAddress:", "bridgeReceiveAddress:", "rawCreateResponse:", "rawStatusResponse:", "creditedTransactionId:", "walletTransactionId:", "userId:", "deletedAt:", "deletedBy:"]) {
    assert.ok(!cryptoPaymentSchemaBlock.includes(forbidden), `CryptoPayment schema must not expose ${forbidden}`);
  }

  const platformPaymentSchemaBlock = normalizedOpenApiSource.match(/    PlatformPayment:\n[\s\S]*?\n\n    TelegramStarsPayment:/)?.[0] || "";
  for (const forbidden of ["providerTradeNo:", "configEncrypted:"]) {
    assert.ok(!platformPaymentSchemaBlock.includes(forbidden), `PlatformPayment schema must not expose ${forbidden}`);
  }

  const starsPaymentSchemaBlock = normalizedOpenApiSource.match(/    TelegramStarsPayment:\n[\s\S]*?\n\n    AuthorSummary:/)?.[0] || "";
  for (const forbidden of ["payload:", "telegramPaymentChargeId:", "providerPaymentChargeId:", "creditedTransactionId:", "userId:", "deletedAt:", "deletedBy:"]) {
    assert.ok(!starsPaymentSchemaBlock.includes(forbidden), `TelegramStarsPayment schema must not expose ${forbidden}`);
  }

  for (const pattern of [
    "PaymentOrderResponse:",
    "$ref: \"#/components/schemas/PaymentOrder\"",
    "GenerationPaymentOrderResponse:",
    "$ref: \"#/components/schemas/GenerationPaymentOrderPayload\"",
    "CryptoPaymentResponse:",
    "$ref: \"#/components/schemas/CryptoPayment\"",
    "PlatformPaymentResponse:",
    "$ref: \"#/components/schemas/PlatformPayment\"",
    "TelegramStarsPaymentResponse:",
    "$ref: \"#/components/schemas/TelegramStarsPayment\"",
    "PaymentOrder:",
    "required: [id, orderNo, provider, clientRuntime, amount, amountCents, currency, points, payScene, status]",
    "GenerationPaymentOrderPayload:",
    "required: [order, tool, amountCents, pointRate]",
    "CryptoPayment:",
    "required: [id, bridgeProvider, configured, amount, amountCents, currency, points, chainName, token, payChain, payToken, payCurrency, payAmount, depositAddress, bridgeDepositAddress, status]",
    "PlatformPayment:",
    "required: [paymentOrderId, orderNo, provider, clientRuntime, configured, invokeType, payParams]",
    "TelegramStarsPayment:",
    "required: [id, paymentOrderId, configured, currency, amountCents, starsAmount, starsPerPoint, invoiceLink, status]",
    "starsPerPoint:"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI payment order typed contract must include ${pattern}.`);
  }
}

function assertWorksOpenApiContract() {
  const worksListBlock = normalizedOpenApiSource.match(/  \/works:\n[\s\S]*?\n  \/works\/\{id\}:/)?.[0] || "";
  assertIncludes(worksListBlock, "$ref: \"#/components/responses/WorkListResponse\"", "/works must use WorkListResponse.");
  assert.ok(!worksListBlock.includes("#/components/responses/PagedResponse"), "/works must not fall back to generic PagedResponse.");

  const workDetailBlock = normalizedOpenApiSource.match(/  \/works\/\{id\}:\n[\s\S]*?    delete:/)?.[0] || "";
  assertIncludes(workDetailBlock, "$ref: \"#/components/responses/WorkResponse\"", "/works/{id} must use WorkResponse.");
  assert.ok(!workDetailBlock.includes("#/components/responses/DataResponse"), "/works/{id} must not fall back to generic DataResponse.");

  const shareBlock = normalizedOpenApiSource.match(/  \/works\/share\/\{ticket\}:\n[\s\S]*?\n  \/works\/\{id\}\/download-url:/)?.[0] || "";
  assertIncludes(shareBlock, "$ref: \"#/components/responses/GalleryWorkResponse\"", "/works/share/{ticket} must use GalleryWorkResponse.");
  assert.ok(!shareBlock.includes("#/components/responses/DataResponse"), "/works/share/{ticket} must not fall back to generic DataResponse.");

  const publishBlock = normalizedOpenApiSource.match(/  \/works\/\{id\}\/publish-gallery:\n[\s\S]*?\n  \/works\/\{id\}\/unpublish-gallery:/)?.[0] || "";
  assertIncludes(publishBlock, "$ref: \"#/components/responses/WorkResponse\"", "/works/{id}/publish-gallery must use WorkResponse.");
  assert.ok(!publishBlock.includes("#/components/responses/DataResponse"), "/works/{id}/publish-gallery must not fall back to generic DataResponse.");

  const unpublishBlock = normalizedOpenApiSource.match(/  \/works\/\{id\}\/unpublish-gallery:\n[\s\S]*?\n  \/gallery\/works:/)?.[0] || "";
  assertIncludes(unpublishBlock, "$ref: \"#/components/responses/WorkResponse\"", "/works/{id}/unpublish-gallery must use WorkResponse.");
  assert.ok(!unpublishBlock.includes("#/components/responses/DataResponse"), "/works/{id}/unpublish-gallery must not fall back to generic DataResponse.");

  const galleryListBlock = normalizedOpenApiSource.match(/  \/gallery\/works:\n[\s\S]*?\n  \/gallery\/works\/\{id\}:/)?.[0] || "";
  assertIncludes(galleryListBlock, "$ref: \"#/components/responses/GalleryWorkListResponse\"", "/gallery/works must use GalleryWorkListResponse.");
  assert.ok(!galleryListBlock.includes("#/components/responses/PagedResponse"), "/gallery/works must not fall back to generic PagedResponse.");

  const galleryDetailBlock = normalizedOpenApiSource.match(/  \/gallery\/works\/\{id\}:\n[\s\S]*?\n  \/credits\/balance:/)?.[0] || "";
  assertIncludes(galleryDetailBlock, "$ref: \"#/components/responses/GalleryWorkResponse\"", "/gallery/works/{id} must use GalleryWorkResponse.");
  assert.ok(!galleryDetailBlock.includes("#/components/responses/DataResponse"), "/gallery/works/{id} must not fall back to generic DataResponse.");

  const workSchemaBlock = normalizedOpenApiSource.match(/    Work:\n[\s\S]*?\n\n    GalleryWork:/)?.[0] || "";
  assert.ok(!workSchemaBlock.includes("userId:"), "Work schema must not expose userId.");
  assert.ok(!workSchemaBlock.includes("deletedAt:"), "Work schema must not expose deletedAt.");
  assert.ok(!workSchemaBlock.includes("deletedBy:"), "Work schema must not expose deletedBy.");
  assertIncludes(workSchemaBlock, "modeKey:", "Work schema must expose modeKey.");
  assertIncludes(workSchemaBlock, "inputAssets:", "Work schema must expose inputAssets.");

  for (const pattern of [
    "WorkListResponse:",
    "$ref: \"#/components/schemas/Work\"",
    "WorkResponse:",
    "GalleryWorkListResponse:",
    "$ref: \"#/components/schemas/GalleryWork\"",
    "GalleryWorkResponse:",
    "AuthorSummary:",
    "required: [nickname, avatarUrl]",
    "Work:",
    "required: [id, toolKey, title, prompt, params, type, contentType, resultUrls, coverUrl, status, failureReason, downloadEnabled, galleryVisible, galleryStatus, galleryTitle, gallerySummary, galleryFeatured, gallerySort, viewCount, likeCount, favorited]",
    "不暴露 userId、deletedAt、deletedBy 或内部用户对象。",
    "contentType:",
    "enum: [queued, processing, success, failed, canceled]",
    "downloadEnabled:",
    "shareTicket:",
    "galleryVisible:",
    "galleryStatus:",
    "viewCount:",
    "likeCount:",
    "favorited:",
    "GalleryWork:",
    "required: [author]"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI works typed contract must include ${pattern}.`);
  }
}

function assertAgreementOpenApiContract() {
  const agreementBlock = normalizedOpenApiSource.match(/  \/agreements\/\{type\}:\n[\s\S]*?\n  \/admin\/auth\/login:/)?.[0] || "";
  assertIncludes(agreementBlock, "$ref: \"#/components/responses/AgreementResponse\"", "/agreements/{type} must use the typed AgreementResponse.");
  assert.ok(!agreementBlock.includes("#/components/responses/DataResponse"), "/agreements/{type} must not fall back to generic DataResponse.");

  for (const pattern of [
    "AgreementResponse:",
    "$ref: \"#/components/schemas/Agreement\"",
    "Agreement:",
    "required: [id, type, title, version, contentMarkdown, status]",
    "enum: [user, privacy, creator, agent]",
    "contentMarkdown:",
    "Admin 发布的完整协议 Markdown 正文。",
    "externalUrl:",
    "enum: [published]",
    "publishedAt:"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI agreement typed contract must include ${pattern}.`);
  }
}

function assertDeploymentReadinessOpenApiContract() {
  const readinessBlock = normalizedOpenApiSource.match(/  \/admin\/system\/readiness:\n[\s\S]*?\ncomponents:/)?.[0] || "";
  assertIncludes(readinessBlock, "$ref: \"#/components/responses/DeploymentReadinessResponse\"", "/admin/system/readiness must use DeploymentReadinessResponse.");
  assert.ok(!readinessBlock.includes("#/components/responses/DataResponse"), "/admin/system/readiness must not fall back to generic DataResponse.");

  for (const pattern of [
    "DeploymentReadinessResponse:",
    "$ref: \"#/components/schemas/DeploymentReadiness\"",
    "DeploymentReadiness:",
    "required: [status, checkedAt, environment, summary, sections, coverage, manualAcceptanceRequired]",
    "ReadinessSection:",
    "required: [key, title, status, readyCount, total, blockers, warnings, items]",
    "ReadinessItem:",
    "required: [key, label, status, message, owner, action]",
    "enum: [ready, warning, blocked]",
    "manualAcceptanceRequired:"
  ]) {
    assertIncludes(openApiSource, pattern, `OpenAPI deployment readiness contract must include ${pattern}.`);
  }
}

const expressRoutes = extractExpressRoutes();
const openApiRoutes = extractOpenApiRoutes();
const expressKeys = new Set(expressRoutes.map(keyOf));
const openApiKeys = new Set(openApiRoutes.map(keyOf));

const missingFromOpenApi = expressRoutes
  .filter((route) => !openApiKeys.has(keyOf(route)))
  .map((route) => ({ route: keyOf(route), source: route.source }));

const undocumentedInExpress = openApiRoutes
  .filter((route) =>
    !expressKeys.has(keyOf(route)) &&
    !isDocumentedGenericAdminRoute(keyOf(route)) &&
    !isDocumentedDynamicAdminActionRoute(keyOf(route))
  )
  .map((route) => keyOf(route));

const summary = {
  expressConcreteRoutes: expressRoutes.length,
  openApiRoutes: openApiRoutes.length,
  missingFromOpenApi,
  undocumentedInExpress,
  checkedContracts: [
    "common user and admin client headers",
    "local component $ref integrity",
    "x-request-id response header components",
    "/app/config typed AppConfig response",
    "/customer-service typed CustomerService response",
    "/faqs typed FAQ response",
    "/tools typed ToolCategory and Tool responses",
    "/prompt-cases typed PromptCase responses",
    "/assets and /generation-tasks typed responses",
    "/payments/providers typed PaymentProvider response",
    "/payments payment order typed responses",
    "/works and /gallery/works typed Work responses",
    "/agreements/{type} typed Agreement response",
    "/admin/system/readiness typed DeploymentReadiness response",
    "dynamic NewAPI admin action routes",
    "/payments/providers runtime and version headers",
    "/admin/{resource}/export operation structure"
  ]
};

assertOpenApiLocalRefsResolve();
assertOpenApiHeaderContract();
assertAppConfigOpenApiContract();
assertCustomerServiceOpenApiContract();
assertFaqOpenApiContract();
assertToolsOpenApiContract();
assertPromptCasesOpenApiContract();
assertAssetsAndGenerationTasksOpenApiContract();
assertPaymentProvidersOpenApiContract();
assertPaymentOrdersOpenApiContract();
assertWorksOpenApiContract();
assertAgreementOpenApiContract();
assertDeploymentReadinessOpenApiContract();

if (missingFromOpenApi.length || undocumentedInExpress.length) {
  console.error(JSON.stringify(summary, null, 2));
  process.exit(1);
}

console.log(JSON.stringify(summary, null, 2));
