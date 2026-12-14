# SkillHub 免费托管部署手册（Cloudflare + GitHub Actions 全自动部署）

SkillHub 原生支持零服务器费用托管：后端运行在 **Cloudflare Workers + D1 SQLite（免费版无需绑定信用卡）**，前端托管于 **Cloudflare Pages**（或可选 GitHub Pages），精选 Skill 归档至 **GitHub 公开仓库**。

---

## 推荐方式：GitHub Actions 一键全自动部署（无需本地安装 Wrangler）

仓库内置的 [.github/workflows/deploy-cloudflare.yml](../.github/workflows/deploy-cloudflare.yml) 已实现全自动编排，每次推送到 `main` 分支或手动运行工作流时会自动完成：

1. 自动运行后端 TypeScript 检查与全量 Vitest 测试；
2. 自动检测并创建 Cloudflare D1 数据库（默认名 `skillhub-db`）并注入 `database_id`；
3. 自动应用 D1 SQL 建表迁移；首次空库时自动导入初始分类、4 角色演示账号与 6 个精选示例 Skill；
4. 自动部署 Cloudflare Worker（默认名 `skillhub-api`）并同步生产密钥；
5. 自动捕获 Worker 的 `*.workers.dev` 地址注入前端构建，自动创建并部署 Cloudflare Pages（默认名 `skillhub-web`），在 Actions Summary 中输出全部线上访问链接。

### 步骤 1：在 Cloudflare 获取 2 个核心凭证

1. **获取 `CLOUDFLARE_ACCOUNT_ID`**：
   - 登录 https://dash.cloudflare.com/ → 进入左侧 **Workers & Pages** → 在页面右侧栏复制 **Account ID**。
2. **创建 `CLOUDFLARE_API_TOKEN`**：
   - 打开 https://dash.cloudflare.com/profile/api-tokens → 点击 **Create Token** → 选择最下方 **Create Custom Token**。
   - 名称填 `SkillHub-GitHub-Actions`，在 **Permissions** 添加以下 4 条 **Account** 级权限：
     - `Account` → **D1** → `Edit`
     - `Account` → **Workers Scripts** → `Edit`
     - `Account` → **Cloudflare Pages** → `Edit`
     - `Account` → **Account Settings** → `Read`
   - 点击 **Continue to summary** → **Create Token**，复制生成的 Token。

### 步骤 2：在 GitHub 仓库配置 Secrets

打开你的 GitHub 仓库 → **Settings** → **Secrets and variables** → **Actions** → **Secrets** → **New repository secret**：

| Secret 名称 | 是否必填 | 说明 |
| :--- | :---: | :--- |
| `CLOUDFLARE_API_TOKEN` | **必填** | 步骤 1 创建的 Cloudflare API Token |
| `CLOUDFLARE_ACCOUNT_ID` | **必填** | 步骤 1 复制的 Cloudflare Account ID |
| `JWT_SECRET` | **强烈建议** | 至少 32 位随机字符串，用于签发用户登录 JWT |
| `BOOTSTRAP_ADMIN_PASSWORD` | 可选 | 初始管理员密码（仅首次空库有效，不填时示例种子使用默认演示密码） |
| `UPSTREAM_GITHUB_TOKEN` | 可选 | GitHub PAT，提升导入外部仓库时的 GitHub API 速率限制（5,000 次/小时） |
| `CENTRAL_GITHUB_TOKEN` | 可选 | 拥有中央精选仓库 `Contents: Read & Write` 权限的 PAT |

> **可选自定义名称（Actions → Variables）**：如果 `skillhub-api` / `skillhub-web` / `skillhub-db` 已被占用或想自定义，可在 **Variables** 中设置 `CLOUDFLARE_WORKER_NAME`、`CLOUDFLARE_PAGES_PROJECT`、`CLOUDFLARE_D1_NAME`、`CORS_ORIGIN`、`CENTRAL_GITHUB_REPO` 或 `SKILLHUB_API_BASE_URL`。

### 步骤 3：触发首次自动部署

- 进入仓库 **Actions** → 点击 **Deploy SkillHub to Cloudflare (Free Tier)** → 点击右侧 **Run workflow**（或向 `main` 推送新提交）。
- 约 1–2 分钟运行变绿后，点击本次运行详情页，**Summary** 面板会直接列出：
  - **Web Portal**：`https://skillhub-web.pages.dev`
  - **Backend API**：`https://skillhub-api.<your-subdomain>.workers.dev`
  - **OpenAPI 3.1 文档**：`https://skillhub-api.<your-subdomain>.workers.dev/docs`

> **安全提醒**：线上站点部署完成后，请尽快使用管理员账号登录并修改或禁用不需要的演示账号，或在 Cloudflare 控制台替换 `JWT_SECRET`。

---

## 备选方案：GitHub Pages 托管前端 + Cloudflare Workers 后端

1. 先按上方流程部署好 Cloudflare Worker 后端，记录其 URL。
2. 在 GitHub 仓库 **Settings → Pages** 中将 Source 设为 **GitHub Actions**。
3. 在 **Settings → Secrets and variables → Actions → Variables** 中设置 `SKILLHUB_API_BASE_URL` 为你的 Worker URL。
4. 在 **Actions** 手动触发 **Deploy SkillHub Frontend to GitHub Pages** 即可。
