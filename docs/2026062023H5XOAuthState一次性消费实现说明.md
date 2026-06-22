# 2026062023 H5 X OAuth State 一次性消费实现说明

## 背景

前端修改需求明确要求 H5 X OAuth 登录必须校验 `state`，且 `state` 不能复用。此前后端已校验 state 签名和过期时间，但未记录 state 是否已经被使用，存在重复提交同一个回调的风险。

## 本次实现

- 新增 `AuthOAuthState` 模型，用于记录 OAuth state 的哈希、provider、redirectUri、过期时间和使用时间。
- 创建 X 授权 URL 时，后端生成签名 state，并写入 state 哈希记录。
- 不保存原始 state，只保存 SHA-256 base64url 哈希。
- X 登录校验时先校验 state 签名和过期时间，再按 `provider + stateHash + redirectUri + usedAt=null + expiresAt>now` 原子更新 `usedAt`。
- 重复提交、过期、未登记或 redirectUri 不一致的 state 会返回 `OAUTH_STATE_CONSUMED_OR_UNKNOWN`。
- state 记录设置 TTL 索引，过期后自动清理。

## 涉及文件

- `backend/src/models/index.ts`
- `backend/src/services/platform-auth.service.ts`
- `backend/src/routes/user.routes.ts`

## 验证

- `pnpm.cmd -C backend verify` 通过。
- `pnpm.cmd -C backend build` 通过。
- OpenAPI 路由校验无缺失路由。
