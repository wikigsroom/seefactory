# 2026062019 Crypto 收单唯一 Active 约束实现说明

## 背景

支付部分必须按照 `C:/dev/sandbox/GPT共享经济/docs/完整支付skill.md` 的完整支付规范实现。Crypto bridge 收单配置属于平台真实收款路线，任意时刻只能存在一个 `bridgeProvider=crypto_bridge && active=true && enabled=true && deletedAt=null` 的有效配置。

## 本次补齐范围

- 后端在 `backend/src/routes/admin.routes.ts` 增加统一仲裁逻辑。
- `PUT /api/v1/admin/payment/acquiring-setting` 保存唯一 active 配置后，会自动取消其他有效 active 配置。
- `POST /api/v1/admin/payment/acquiring-settings` 创建有效 active 路线后，会自动保留本次路线为唯一有效 active。
- `PATCH /api/v1/admin/payment/acquiring-settings/:id` 编辑为有效 active 路线后，会自动取消其他有效 active 路线。
- 通用资源接口 `POST /api/v1/admin/crypto-acquiring-settings` 与 `PATCH /api/v1/admin/crypto-acquiring-settings/:id` 也执行同样的唯一 active 仲裁。
- 单条恢复与批量恢复 `crypto-acquiring-settings` 时，如恢复出的数据包含多个有效 active，后端会保留优先恢复项或最近更新项，并取消其他有效 active。

## 规则

- 只有 `active=true && enabled=true` 才被视为有效 active。
- 软删除记录不参与当前有效 active 判断。
- `bridgeProvider` 固定为 `crypto_bridge`。
- `confirmationSource` 固定为 `provider_status`。
- API key 与 secret 不允许通过 Admin 表单保存，只允许部署环境变量注入。
- 所有创建、更新、恢复动作仍写入审计日志。

## 验收点

- 无论后台页面使用专用接口还是通用 CRUD，都不能产生两个同时有效的 Crypto bridge 收单配置。
- 恢复历史配置不会破坏当前唯一有效收单路线。
- 查询当前配置时，`GET /api/v1/admin/payment/acquiring-setting` 只返回有效 active 配置。
