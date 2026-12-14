# SkillHub 免费托管部署手册（Cloudflare + GitHub）

SkillHub 原生支持零服务器费用托管：后端运行在 **Cloudflare Workers + D1 SQLite（免费版无需绑定信用卡）**，前端可托管于 **Cloudflare Pages** 或 **GitHub Pages**，精选 Skill 归档至 **GitHub 公开仓库**。

---

## 方案一：Cloudflare 全家桶免费托管（推荐，完整动态平台）

### 免费额度参考（无需绑卡）
- **Cloudflare Workers**：100,000 次请求 / 天
- **Cloudflare D1 (SQLite + FTS5)**：5 GB 存储、500 万次读取 / 天、10 万次写入 / 天
- **Cloudflare Pages**：静态站点不限流量、自动 HTTPS 与全球 CDN

### 步骤 1：创建 Cloudflare D1 数据库并应用迁移

```bash
cd backend
pnpm install
npx wrangler login
npx wrangler d1 create skillhub-db
```

将命令行输出的 `database_id` 填入 `backend/wrangler.toml` 中的 `[[d1_databases]]` 节点，然后执行远程建表迁移：

```bash
npx wrangler d1 migrations apply skillhub-db --remote
```

### 步骤 2：配置生产密钥并部署 Worker 后端

```bash
# 必填：强随机 JWT 密钥（至少 32 位）
npx wrangler secret put JWT_SECRET

# 必填（首次启动初始化管理员账号后可移除或保留）
npx wrangler secret put BOOTSTRAP_ADMIN_PASSWORD

# 可选：提升上游 GitHub API 速率限制
npx wrangler secret put GITHUB_TOKEN

# 可选：启用中央精选 GitHub 仓库不可变镜像
npx wrangler secret put CENTRAL_GITHUB_TOKEN
```

在 `backend/wrangler.toml` 的 `[vars]` 中设置 `CORS_ORIGIN`（你的前端域名，如 `https://skillhub-web.pages.dev`）和可选 `CENTRAL_GITHUB_REPO`，然后部署：

```bash
npx wrangler deploy
```

> **（可选）导入初始示例数据至远程 D1**：
> ```bash
> pnpm run export-seed-sql
> npx wrangler d1 execute skillhub-db --remote --file=./seed-remote.sql
> ```

### 步骤 3：部署独立前端至 Cloudflare Pages

```bash
cd ../frontend
pnpm install
VITE_API_BASE_URL=https://<your-worker>.workers.dev pnpm run build
npx wrangler pages deploy dist --project-name skillhub-web
```

或者直接在 Cloudflare Dashboard 关联你的 GitHub 仓库：
- Root directory：`frontend`
- Build command：`pnpm install && pnpm run build`
- Output directory：`dist`
- 环境变量：`VITE_API_BASE_URL=https://<your-worker>.workers.dev`

---

## 方案二：GitHub Pages 免费托管前端 + Cloudflare Workers 免费后端

如果你更希望前端与仓库一起托管在 GitHub Pages：

1. 按方案一完成后端 Cloudflare Workers + D1 部署，获取后端 URL（如 `https://skillhub-api.<account>.workers.dev`）。
2. 在 GitHub 仓库 Settings → **Pages** 中将 Source 设为 **GitHub Actions**。
3. 在仓库 Settings → **Secrets and variables → Actions → Variables** 中新增：
   - `SKILLHUB_API_BASE_URL` = `https://skillhub-api.<account>.workers.dev`
4. 确保后端 `CORS_ORIGIN` 包含 `https://<your-github-username>.github.io`。
5. 手动触发或推送到 `main` 分支运行 `.github/workflows/deploy-github-pages.yml`，即可通过 `https://<your-github-username>.github.io/<repo-name>/` 免费访问完整前端门户。

---

## 可选升级：绑定 Cloudflare R2 对象存储

若未来收录包含较大资源文件的 Skill，可在开通 R2（免费 10 GB）后取消注释 `backend/wrangler.toml` 中的 `[[r2_buckets]]` 配置并重新 `wrangler deploy`，后端会自动检测 `env.SKILL_BUCKET` 并切换为 R2 存储驱动，无需修改任何业务代码。
