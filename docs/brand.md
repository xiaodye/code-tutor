# WarmTutor 品牌规范

![WarmTutor 横向品牌横幅](brand/warmtutor-banner.png)

## 名称与定位

**WarmTutor** 由常见正向词 **Warm**（温暖、耐心）与品类词 **Tutor**（私教）组成：产品从计算机 CS 扩展到计算机、数学、物理、金融等硬核概念，名字不再把范围写死在某一个学科里。中文定位语保持：

> 面向硬核概念的跨学科学习工作台

品牌名在拉丁字标中写作 **WarmTutor**（PascalCase）；本地目录、GitHub 仓库、npm scope 等工具链标识使用 kebab-case 的 `warm-tutor`。

## 已确认的技术命名

| 标识 | 值 |
| --- | --- |
| 本地项目目录 | `warm-tutor` |
| GitHub 仓库 | `xiaodye/warm-tutor` |
| 根包名 | `warm-tutor` |
| 工作区包 | `@warm-tutor/web`、`@warm-tutor/server`、`@warm-tutor/shared` |
| Node runtime condition | `warm-tutor-runtime` |
| Docker 镜像 | `warm-tutor-app:latest` |
| 部署日志 | `/tmp/warm-tutor-deploy.log`、`/tmp/warm-tutor-deploy.exit` |
| 数据库用户 / 库名 / 连接串默认值 | `warm-tutor` |
| Docker 卷 | `warm-tutor_pgdata`、`warm-tutor_redisdata` |
| 容器名 | `warm-tutor-postgres`、`warm-tutor-redis`、`warm-tutor-searxng` |
| Mac Mini 部署目录与 CI 默认值 | `apps/warm-tutor`（即 `~/apps/warm-tutor`） |
| 浏览器主题存储键 | `warm-tutor.theme` |

公网域名保持 `tutor.x-pages.cc.cd`。`.scratch/` 下的历史规格与工单保留当时的称谓，不回写；既有 Mac Mini 部署的资源迁移步骤见 [Mac Mini 部署文档](deploy-mac-mini.md)。

## 标志

### 符号：暖弧托点

符号由两道圆润的弧线托住一个钴蓝节点组成：

- **两道暖弧**：像一双手或一片叶，代表耐心的私教与托举；
- **中间的圆点**：正在被理解的概念/记忆节点；
- **钴蓝节点**：沿用原视觉系统克制的强调色，是整套深色界面里唯一的高饱和点。

图形保持抽象几何，不绑定代码尖括号、书本、原子等具象学科图标；在 16px 单色 favicon 中仍能辨认出弧与点的关系。

### 字标

字标 **WarmTutor** 为 IBM Plex Sans 字形轮廓：`Warm` 使用 SemiBold，`Tutor` 使用 Medium，同一基线、无空格。字标已经转为 SVG 路径，UI 与品牌资源都不需要在运行时加载字体。字体遵循 SIL Open Font License 1.1，许可文本见 [OFL-IBMPlexSans.txt](brand/OFL-IBMPlexSans.txt)。

### 容器与配色

- 小尺寸品牌位统一使用圆角方形 chip：石墨底 + 细边框 + 浅色符号 + 钴蓝节点；
- 符号线条在 UI 中使用 `currentColor`，并映射到 `--ct-text`；节点使用 `--ct-accent-ink`；
- 设计系统仍是 **Bench Instrument**（Graphite Neutral + Restrained Cobalt），不新增品牌色；
- 深浅主题由现有 `--ct-*` token 自动切换；不要在组件里写死新的十六进制色。

## 资产清单

| 资产 | 路径 | 用途 |
| --- | --- | --- |
| 独立符号（浅底） | [brand/warmtutor-symbol.svg](brand/warmtutor-symbol.svg) | 浅色背景、文档、印刷 |
| 独立符号（深底） | [brand/warmtutor-symbol-inverse.svg](brand/warmtutor-symbol-inverse.svg) | 深色背景、深色主题 |
| 拉丁字标（浅底） | [brand/warmtutor-wordmark.svg](brand/warmtutor-wordmark.svg) | 浅色背景商标字标 |
| 拉丁字标（深底） | [brand/warmtutor-wordmark-inverse.svg](brand/warmtutor-wordmark-inverse.svg) | 深色背景商标字标 |
| 横向组合（浅底） | [brand/warmtutor-lockup.svg](brand/warmtutor-lockup.svg) | 文档、演示、浅色底 |
| 横向组合（深底） | [brand/warmtutor-lockup-inverse.svg](brand/warmtutor-lockup-inverse.svg) | 深色底、深色主题 |
| 应用图标源文件 | [brand/warmtutor-app-icon.svg](brand/warmtutor-app-icon.svg) | favicon、应用图标源文件 |
| 品牌横幅 | [brand/warmtutor-banner.png](brand/warmtutor-banner.png) | README 头部、文档封面 |
| 站点 favicon | [../apps/web/public/favicon.svg](../apps/web/public/favicon.svg)、[favicon.ico](../apps/web/public/favicon.ico) | 浏览器标签页 |
| Apple Touch Icon | [../apps/web/public/apple-touch-icon.png](../apps/web/public/apple-touch-icon.png) | iOS 主屏幕 |
| PWA 图标 | [../apps/web/public/icon-192.png](../apps/web/public/icon-192.png)、[icon-512.png](../apps/web/public/icon-512.png) | `site.webmanifest` |
| 社交分享图 | [../apps/web/public/og-image.png](../apps/web/public/og-image.png) | Open Graph / Twitter Card |

## 使用规范

- **留白**：独立符号四周至少保留符号高度的一半作为安全区；横向组合优先保持默认间距，不自行拉宽或压扁。
- **最小尺寸**：符号不小于 14px；favicon 使用专用 16/32/48px 尺寸；字标建议高度不小于 11px。
- **不要**：改画学科图标、旋转或拉伸符号、给图形加投影/发光/渐变、用其他高饱和色替换钴蓝节点、把节点改成表情或笑脸。
- **深底场景**：使用 `*-inverse` 资源或 React 的 `currentColor` 语义；不要直接把浅底版贴在深色界面上。
- **小尺寸场景**：优先用 chip 容器内的符号或 favicon；大尺寸文档、封面再使用横向锁定组合。

## 页面接入

- 工作台与落地页复用 `apps/web/src/components/BrandMark.tsx`（chip 符号）和 `BrandWordmark.tsx`（矢量字标）；
- 落地页 `head()` 输出 `og:site_name = WarmTutor`、`og:image` 与 `twitter:image`；
- 应用图标、manifest 与 favicon 都在 `apps/web/public/` 下，由根路由 `<head>` 引用；
- 新页面出现品牌位时，使用上述组件与 token，不要复制一份新的 SVG 内联代码。
