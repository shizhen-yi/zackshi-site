# 访问统计

克隆项目后，两个开关默认为关闭。浏览器跳过会话、定时上报和离页上报；服务端的 v1、v2 统计入口在读取请求体和访问存储前返回 404。联系方式与文字版独立于统计功能。

| 变量 | 用途 |
| --- | --- |
| `NEXT_PUBLIC_ENABLE_VISIT_TRACKING=1` | 构建时开启浏览器采集。页面只向当前站点的 `/api/visit/v2` 上报。 |
| `VISIT_ARCHIVE_ENABLED=1` | 在部署服务端显式开启接收。保留该值为 0 可以单独停止写入。 |
| `BLOB_READ_WRITE_TOKEN` | 仅在自有服务端配置私有 Blob 的写入凭据。也支持 `VERCEL_BLOB_READ_WRITE_TOKEN`。 |
| `VISIT_ARCHIVE_DIR` | 本地测试可选择一个私有目录接收样本；请使用 Git 工作区之外的目录。 |

开启后，接收端检查来源，尊重 DNT/GPC，v2 请求体上限为 1,536 字节。两代入口各次接收均经过限流检查。每个服务实例每 60 秒最多接受 120 次，每个来源最多 30 次，超限返回 429。在 Vercel 上按平台提供的来源地址计数，在本地共用一个计数桶。来源地址只用于短期限流，不写入访客归档。

这些计数在实例之间独立，实例重启会重置计数。关闭归档可以阻止 Blob 写入，公开 URL 仍可能产生网络请求与函数调用。对公网开放采集时，可针对 `/api/visit/*` 配置 [Vercel 防火墙限流](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)，在请求抵达应用前拦截。

[报告脚本](../scripts/visit-archive-report.mjs) 只读操作者自己的私有归档。数据表示匿名会话的可见时长与交互。浏览器隐私设置和网络失败都可能影响覆盖率。
