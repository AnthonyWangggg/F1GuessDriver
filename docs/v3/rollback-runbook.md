# 应用回退与故障恢复

M01-D 正式控制器已启用。回退前核对目标制品是否已受信任、是否与活动数据和数据库兼容。当前 R21 已完成独立采用，其他历史制品仍需逐个完成采用审查。

1. 用故障环境的受限执行身份请求 `pnpm run deploy status stg` 或 `pnpm run deploy status prod`。核对活动代次、制品、就绪、pin 和待处理操作，妥善保留私有回执。
2. 回退已提交发布时，目标为该环境的前一个有效制品。恢复待处理操作时，目标为事务绑定的原制品及原代次。数据库或目标兼容性不明时停止并交管理员查验。
3. PROD 通过独立审批者核对同环境备份和迁移状态，再签发限时授权。备份使用控制器生成的回执 ID。

```sh
pnpm run deploy plan stg rollback "$PREVIOUS_RELEASE" "$ROLLBACK_OP" -
pnpm run deploy rollback stg "$PREVIOUS_RELEASE" "$ROLLBACK_OP" -
pnpm run deploy plan prod rollback "$PREVIOUS_RELEASE" "$ROLLBACK_OP" "$BACKUP_ID"
pnpm run deploy rollback prod "$PREVIOUS_RELEASE" "$ROLLBACK_OP" "$BACKUP_ID"
pnpm run deploy plan prod recover "$ORIGINAL_RELEASE" "$RECOVERY_OP" "$BACKUP_ID"
pnpm run deploy recover prod "$ORIGINAL_RELEASE" "$RECOVERY_OP" "$BACKUP_ID"
```

STG 显式恢复使用 `recover stg`，末尾填 `-` 或明确的 STG 备份 ID。完成后核对 PID、制品、健康、就绪、pin 和事务。数据库恢复分别审批，先在独立目标验证 [备份恢复](../production.md)。同一恢复动作中断后沿用原操作 ID，已提交回执可用于确认幂等结果。
