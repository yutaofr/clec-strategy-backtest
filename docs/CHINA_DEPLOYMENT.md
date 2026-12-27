# 国内免翻墙免费部署指南（开源静态托管）

本应用为纯前端静态站点（所有行情数据与计算逻辑均在浏览器本地执行，无后端接口）。为保障国内网络环境下的打开速度和稳定性，代码层面已完成以下优化：

- **全本地开源字体**：使用 `@fontsource/plus-jakarta-sans` 与 `@fontsource/ibm-plex-mono` 将字体直接打包到静态产物中，移除了国内会被阻断的 `fonts.googleapis.com`、`fonts.gstatic.com` 与 `esm.sh` 外链。
- **首屏极致瘦身**：将 PDF 导出引擎及内置 9.1 MB 中文字体改为按需动态加载，普通访问首屏 JS 体积大幅缩减，在国内移动网络下打开更流畅。
- **动态站点元数据**：支持构建期通过 `VITE_SITE_URL` 自动替换 `canonical`、`og:url`、`og:image` 与 `twitter:image`，确保微信/国内社交分享预览图正常加载；支持通过 `VITE_BASE_PATH` 适配子路径托管。
- **零 404 统计兼容**：仅在 Vercel 构建环境或显式开启 `VITE_ANALYTICS_PROVIDER=vercel` 时挂载 Vercel Analytics，避免非 Vercel 平台出现 `/_vercel/insights/script.js` 404 报错。
- **开箱即用的 Cloudflare Workers Static Assets 配置**：内置 `wrangler.jsonc`、`public/_headers` 静态资源缓存规则以及 `.github/workflows/deploy-cloudflare.yml` 自动部署流水线（Cloudflare Workers 静态资源请求永久免费且不限流量）。只有请求的文件不存在时才会运行 `worker/index.ts`，它让浏览器不要缓存这个 404，避免发布新版本时有人把“文件不存在”记住一年；这类请求计入 Workers 免费额度（每天 10 万次）。

---

## 为什么默认免费域名在国内打不开？

目前主流海外平台的默认分配后缀（`*.vercel.app`、`*.workers.dev`、`*.pages.dev`）在国内均存在 DNS 污染或间歇阻断。因此，要在**零费用、免国内 ICP 备案**的前提下让国内朋友稳定访问，推荐把托管服务（Cloudflare Workers Static Assets 或现有 Vercel）与一个**免费且支持修改 NS 托管到 Cloudflare 的域名**组合起来使用。

---

## 方案一：Cloudflare Workers Static Assets + 免费域名（长期推荐，静态资源免费不限流量）

### 1. 准备一个免费且支持 Cloudflare NS 托管的域名

可选择以下任一公益免费二级域名服务（支持修改 Nameserver 到 Cloudflare，完全免费，无需国内 ICP 备案）：

- **DigitalPlat FreeDomain**（如 `clec-backtest.dpdns.org`）
- **EU.org**（如 `clec-backtest.eu.org`，审核周期略长但历史悠久）
- **DNSHE**（如 `clec-backtest.de5.net`、`clec-backtest.us.ci`）

> 隐私提示：注册免费二级域名或自定义域名时建议直接使用 `clec-backtest` 等项目名称，避免包含个人账号或姓名信息；同时可在 Cloudflare Worker 设置中关闭默认 `workers.dev` 预览路由，仅通过自定义域名访问。

拿到域名后，在 Cloudflare 控制台点击 **Add a Site**（选择 Free 计划），按提示把免费域名后台的 NS 记录改为 Cloudflare 提供的两个 `ns*.cloudflare.com` 地址。

### 2. 部署到 Cloudflare Workers（二选一）

#### 方式 A：Cloudflare Workers Builds 直连 GitHub（最省事，无需手动配 Token）

1. 登录 Cloudflare Dashboard -> **Workers & Pages** -> **Create** -> **Import a repository**。
2. 选择 `clec-strategy-backtest` 仓库，Cloudflare 会自动识别 `wrangler.jsonc`：
   - **Build command**: `bun run build`（若未预装 Bun 可使用 `npm run build`）
   - **Deploy command**: `npx wrangler deploy`
   - **Build variables**：添加 `VITE_SITE_URL=https://你的自定义域名`；如需开启 Cloudflare Web Analytics，再添加 `VITE_ANALYTICS_PROVIDER=cloudflare` 和 `VITE_CF_WEB_ANALYTICS_TOKEN=<你的站点Token>`
3. 部署完成后，在 Worker 详情页进入 **Settings -> Domains & Routes -> Add -> Custom Domain**，填入托管在 Cloudflare 的域名，即可自动配置路由、免费 HTTPS 证书与全球边缘加速。

#### 方式 B：使用仓库自带的 GitHub Actions 自动部署

本仓库已内置 `.github/workflows/deploy-cloudflare.yml`（每次推送到 `main` 会先跑完 Lint、格式检查、单元测试再执行 `wrangler deploy`）。只需在 GitHub 仓库的 **Settings -> Secrets and variables -> Actions** 中配置：

- **Secrets**：
  - `CLOUDFLARE_API_TOKEN`（在 Cloudflare Dashboard 创建 Account API Token，选择 **Edit Cloudflare Workers** 模板并限定当前账号）
  - `CLOUDFLARE_ACCOUNT_ID`（在 Cloudflare Dashboard 右侧栏或 URL 中查看）
- **Variables**（可选）：
  - `CF_SITE_URL`（如 `https://clec-backtest.dpdns.org`）
  - `CF_WEB_ANALYTICS_TOKEN`（可选，填入后自动启用 Cloudflare Web Analytics 访客统计）
  - `CF_WEB_ANALYTICS_SCRIPT_URL`（可选，自定义反代统计脚本地址，默认使用官方 `beacon.min.js`）

---

## 访客统计（对标 Vercel Analytics）

部署到 Cloudflare 后可以同时利用两层免费、免 Cookie 的访客统计：

1. **Cloudflare 边缘流量统计（强烈推荐，国内 100% 有效）**：
   - 将免费自定义域名接入 Cloudflare DNS 并开启代理后，在 Cloudflare 控制台 **Analytics & Logs -> Traffic** 即可直接查看独立访客（Unique Visitors）、请求量、国家/地区分布和流量统计。
   - 该统计由边缘节点直接完成，不依赖浏览器加载外部 JS，在国内网络和广告拦截插件环境下同样稳定准确。
2. **Cloudflare Web Analytics（PV/UV、访问来源、设备与页面性能）**：
   - **托管自定义域名（最省事）**：在 Cloudflare 控制台 **Web Analytics -> Add a site** 选择你的代理域名并开启自动注入，统计数据会自动上报到自有域名的 `/cdn-cgi/rum`。
   - **Workers 默认域名或手动模式**：通过环境变量配置 `VITE_ANALYTICS_PROVIDER=cloudflare` 与 `VITE_CF_WEB_ANALYTICS_TOKEN`。代码在应用挂载后以 `async + defer` 异步方式注入并自动防重复，即使访客网络屏蔽了 `static.cloudflareinsights.com`，也不会阻塞首屏渲染或报错。

---

## 方案二：复用现有 Vercel + 免费域名 + Cloudflare 代理（3 分钟最快生效）

项目已经部署在 Vercel（`clec-strategy-backtest`），如果不想新建 Workers，也可以直接复用现有 Vercel：

1. 将上一步申请到的免费域名 NS 托管到 Cloudflare。
2. 在 Vercel 项目的 **Settings -> Domains** 中添加你的自定义域名，并在环境变量中配置 `VITE_SITE_URL=https://你的自定义域名`。
3. 在 Cloudflare 的 DNS 页面添加一条 `CNAME` 记录指向 Vercel 分配的目标（国内直连也可尝试 `cname-china.vercel-dns.com`），并**开启橙色云朵代理（Proxied）**，SSL/TLS 模式设为 **Full (strict)**。

---

## 方案三：零域名备用方案

- **Netlify**：直接关联本 GitHub 仓库，构建命令 `bun run build`，输出目录 `dist`。默认分配的 `*.netlify.app` 在国内多数地区可直接打开，适合完全不想注册域名的场景，个别地区偶尔会有延迟波动。
- **GitHub Pages**：本仓库已包含 `.github/workflows/deploy-github-pages.yml`（兼容仓库 `local_only` Actions 安全策略），手动触发后会将编译产物推送到 `gh-pages` 分支，在 GitHub 仓库 **Settings -> Pages** 将分支切换为 `gh-pages` 即可上线。注意默认 `*.github.io` 域名会包含 GitHub 用户名，若不想暴露账号信息建议绑定自定义域名（或在变量 `GH_SITE_URL` 中配置自定义域名）。
- **自托管开源 Docker 容器**：任意支持 Docker 的香港或国内服务器均可直接构建运行：

```bash
docker build \
  --build-arg VITE_SITE_URL=https://你的域名 \
  -t clec-strategy-backtest .
docker run -d -p 80:80 clec-strategy-backtest
```
