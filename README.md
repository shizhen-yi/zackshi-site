# 翡翠星谷 · ZACK SHI

欢迎参考和学习 RC377 的完整实现。翡翠星谷是 [ZACK SHI](https://zackshi.online) 的双语第三人称 3D 个人作品集。它把开屏星图、曲速转场、雨林盆地、三个作品信标、地图、个人档案和键鼠探索放进同一条冒险路线。中文入口是 [/zh](https://zackshi.online/zh)，英文入口是 [/en](https://zackshi.online/en)。

仓库保留网站当前使用的开屏、品牌、微信二维码、公开联系邮箱、模型、美术、音频和其他运行素材，方便学习完整的工程组织方式。仓库保留资产自带的署名与条款，包括 [Vanguard / Mixamo 角色来源](public/models/adventure/SOURCES.md)、[字体](public/fonts/SOURCES.txt)、[环境纹理](public/textures/landscape-SOURCES.md) 和 [环境录音](public/audio/adventure/SOURCES.md)。

![翡翠星谷概念主视觉](docs/key-visual-emerald-star-valley.webp)

![开屏烫金标题](docs/screenshot-title.png)

![落地后的雨林世界](docs/screenshot-world.png)



## 桌面飞行

在雨林谷心的平地按 **F** 或点击「骑乘星翎飞行」。星翎会自动向前滑翔。用 **A / D** 转向、**W / S** 升降、**Shift** 加速，按住鼠标拖动可以环顾。再次按 **F** 可以提前返航，**Esc** 会暂停飞行和计时。

本轮巡航高度为 26 至 48 米，飞行半径为 46 米。靠近谷边时星翎会自行转向，42 秒后自动返回起点。经过作品上空会显示作品名称，落地后仍可按 **E** 查看档案。飞行坐骑仅在首次召唤时加载。

## 本地运行

需要 Node.js 22.12 或更高版本和 npm。在项目根目录执行：

    npm ci
    cp .env.example .env.local
    npm run dev

然后打开 http://127.0.0.1:3000/zh。英文页面是 /en，文字版是 /zh?text=1。不配置任何私有环境变量也可以运行完整站点。公开克隆默认关闭访问统计，联系方式和素材仍按网站现状展示。

常用检查命令：

    npm run lint
    npm test
    npm run build
    npm run start -- --hostname 127.0.0.1 --port 3000

## 代码导读

| 想了解什么 | 从这里读 |
| --- | --- |
| 角色沿斜坡和障碍物移动 | [world/adventure/locomotion.ts](world/adventure/locomotion.ts)、[tests/unit/adventure-locomotion.test.ts](tests/unit/adventure-locomotion.test.ts) |
| 第三人称镜头避开障碍 | [world/adventure/camera-config.ts](world/adventure/camera-config.ts)、[world/adventure/camera-clearance.ts](world/adventure/camera-clearance.ts) |
| 地图上的路线和净空 | [world/adventure/journey.ts](world/adventure/journey.ts)、[tests/unit/journey.test.ts](tests/unit/journey.test.ts) |
| 进度保存与信标发现 | [world/state/progress.ts](world/state/progress.ts)、[tests/unit/progress.test.ts](tests/unit/progress.test.ts) |
| 首屏分批编译与纹理队列 | [world/adventure/compile-scene.ts](world/adventure/compile-scene.ts)、[world/adventure/texture-upload-queue.ts](world/adventure/texture-upload-queue.ts) |
| 静态阴影缓存 | [world/adventure/shadow-cache.ts](world/adventure/shadow-cache.ts) |
| 帧率与转场诊断 | [world/adventure/frame-profiler.ts](world/adventure/frame-profiler.ts)、[world/adventure/transition-profile.ts](world/adventure/transition-profile.ts) |
| 访问统计的双重开关和限流 | [components/adventure/useVisitEvents.ts](components/adventure/useVisitEvents.ts)、[world/state/visit-archive.ts](world/state/visit-archive.ts)、[docs/visit-analytics.md](docs/visit-analytics.md) |
| 页面和双语文案入口 | [app/[locale]/page.tsx](app/%5Blocale%5D/page.tsx)、[messages/zh.json](messages/zh.json)、[messages/en.json](messages/en.json) |
| 世界舞台和地标 | [components/world/](components/world/)、[components/adventure/](components/adventure/)、[world/adventure/](world/adventure/) |

## 许可边界

本仓库是公开源码学习许可，并非 MIT 或其他标准开源许可证。允许个人学习、运行和在非商业项目中参考独立技术模块，须署名 Zack Shi 并链接 zackshi.online 与本仓库。禁止原样部署、改名换皮作为自己的个人网站、商用、模板售卖和二次分发。网站品牌、身份信息、模型、美术、音乐、音效和字体还受其各自来源许可约束。完整条款见 [LICENSE](LICENSE)。

## English

This repository contains the bilingual third-person 3D portfolio world behind zackshi.online. It includes the opening star map, rainforest exploration, three project beacons, map/archive UI, public contact details, and the runtime assets used by the site.

Run npm ci, copy .env.example to .env.local, then start with npm run dev. Visit /en or /zh. Visit analytics is disabled by default. The repository is source-available for personal study and attributed non-commercial reference. Publishing this site as your own portfolio, commercial use, template resale, and redistribution are prohibited without written permission. Third-party assets keep their original licenses. See [LICENSE](LICENSE).
