# 2026062049 Access Token 会话状态校验说明

版本：`2026-06-20`

本次补齐后端鉴权中间件的会话状态校验，确保退出登录、后台禁用、软删除和角色变更会立即影响现存 Access Token。

## 1. 背景

后端已经通过 `auth_sessions` 管理 Refresh Token，并在 `/auth/logout` 写入 `revokedAt`。但如果受保护接口只验证 Access Token 签名，已退出会话的 Access Token 在自身过期前仍可能继续访问接口。

## 2. 实现规则

- `requireAuth` 验证 Access Token 签名后，必须继续校验 `auth_sessions`。
- `auth_sessions` 必须满足：
  - `_id` 等于 token `sid`；
  - `userId` 等于 token `sub`；
  - `deletedAt=null`；
  - `revokedAt` 为空；
  - `expiresAt` 晚于当前时间；
  - `role` 与 token `role` 一致。
- 用户必须满足：
  - `deletedAt=null`；
  - `status=active`；
  - `role` 与 token `role` 一致。
- 任一条件不满足时返回登录失效，并要求前端重新登录。
- `requireAdmin` 复用 `requireAuth` 的会话校验，再检查 `role=super_admin`。
- `optionalAuth` 仍然不阻断公开浏览接口；无效、过期、已吊销或用户不可用的 token 只按未登录处理。

## 3. 验证

- 新增 `backend/scripts/verifyAuthMiddlewareSecurity.ts`。
- `backend/package.json` 新增 `verify:auth-security`，并纳入 `pnpm verify`。
- 验证覆盖服务端会话校验、吊销会话拒绝、软删除拒绝、过期拒绝、禁用用户拒绝、角色不一致拒绝，以及 `optionalAuth` 非阻断行为。
