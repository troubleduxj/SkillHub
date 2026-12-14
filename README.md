# SkillHub

> 一个完全独立、GitHub 驱动的精选 Agent Skills 管理与分发平台。

SkillHub 面向所有 Agent 开发者和使用者，提供 Agent Skill 的发现、提交、自动化安全与许可证扫描、人工审核、分类与版本管理、中央 GitHub 仓库精选镜像以及面向第三方 Agent 的开放标准 OpenAPI v1 按需检索与资源获取服务。

---

## 核心定位与边界

- **GitHub 作为版本与分发基础设施**：支持导入外部公开 GitHub 仓库/子目录并锁定精确 Commit SHA，经安全与人工审核后同步归档至中央精选 GitHub 仓库并创建不可变 Tag。
- **按需加载，告别重复安装**：任意第三方 Agent 可通过标准 REST API + API Key 按需检索、`ETag` 缓存加载 `SKILL.md` 及附属 `references/`、`scripts/`、`assets/` 资源或下载 `.tar.gz` 归档包。
- **完全独立产品**：独立前后端工程（`backend/` 与 `frontend/`）、独立零中间件存储（SQLite / Cloudflare D1 + 可插拔文件仓）、独立用户与 RBAC 权限体系、独立部署，**不包含任何 Agent 创建、调度、团队管理或 Workflow 编排**。
- **免费云托管与自托管双模支持**：同一套代码原生支持 **Cloudflare 免费版（Workers + D1 + Pages，无需绑卡）**、**GitHub Pages 前端托管** 以及 **本地 Node.js 24 / Docker Compose 独立自托管**。

---

## 工程结构

```text
SkillHub/
├── backend/                     # 独立后端工程 (Hono + OpenAPI 3.1 + D1/node:sqlite + ContentStore)
│   ├── migrations/              # 统一 SQLite / Cloudflare D1 数据库迁移
│   ├── src/
│   │   ├── worker.ts            # Cloudflare Workers 入口
│   │   ├── node.ts              # Node.js 24 / Docker 独立服务入口
│   │   ├── db/                  # 统一异步 DbAdapter (D1 / node:sqlite WAL + FTS5)
│   │   ├── storage/             # 可插拔 ContentStore (sqlite / fs / r2) + Web Standard tar.gz
│   │   ├── services/            # Auth, API Keys, GitHub Trees, Parser, Scanner, Mirror, Review, Skill, Audit
│   │   └── routes/              # OpenAPI v1 REST 路由与 /docs 文档
│   ├── wrangler.toml            # Cloudflare Workers + D1 部署配置
│   └── Dockerfile
├── frontend/                    # 独立前端工程 (Vite + React 19 + TypeScript + Tailwind CSS v4)
│   ├── src/                     # 探索广场、详情页、GitHub 导入、审核工作台、API Key、管理后台
│   ├── public/_redirects        # Cloudflare Pages SPA 路由支持
│   ├── nginx.conf
│   └── Dockerfile
├── docs/                        # 架构设计、开放 Skill 规范与免费托管指南
├── .github/workflows/           # Cloudflare 免费版 & GitHub Pages 自动化部署流水线
└── docker-compose.yml           # 单目录 ./data 持久化自托管编排
```

---

## 快速开始（本地独立运行）

前置条件：**Node.js >= 24**、**pnpm >= 10**（无需安装 PostgreSQL / Redis / C++ 编译工具）。

### 1. 启动独立后端（`backend/`）

```bash
cd backend
pnpm install
pnpm run seed          # 初始化 SQLite + FTS5 + 演示角色账号 + 6 个精选示例 Skill
pnpm run dev           # 默认监听 http://localhost:8787
```

- 交互式 OpenAPI 3.1 文档：`http://localhost:8787/docs`
- OpenAPI JSON 契约：`http://localhost:8787/openapi.json`
- 健康检查：`http://localhost:8787/api/v1/health`

### 2. 启动独立前端（`frontend/`）

```bash
cd frontend
pnpm install
pnpm run dev           # 默认监听 http://localhost:5173（自动代理 /api 与 /docs）
```

### 3. 本地演示账号（仅在运行 `pnpm run seed` 后创建）

| 角色 | 用户名 | 密码 | 权限说明 |
| :--- | :--- | :--- | :--- |
| `admin` | `admin` | `Admin@SkillHub2026!` | 平台全量治理、用户角色、分类、镜像与审计日志 |
| `reviewer` | `reviewer` | `Reviewer@SkillHub2026!` | 待审队列审查、安全复核、批准发布、精选加标、撤回 |
| `contributor` | `contributor` | `Contrib@SkillHub2026!` | 提交外部 GitHub Skill、发起上游同步、查看我的提交 |
| `consumer` | `consumer` | `Consumer@SkillHub2026!` | 浏览目录、签发只读 API Key 供第三方 Agent 调用 |

---

## 免费云托管与独立部署

- **Cloudflare 免费版（Workers + D1 + Pages，无需信用卡）** & **GitHub Pages 前端托管**：详见 [docs/deploy-free.md](docs/deploy-free.md)。
- **Docker Compose 独立自托管**：

```bash
cp .env.example .env
# 修改 .env 中的 JWT_SECRET 及可选 GitHub 配置
docker compose up -d --build
# 访问 http://localhost:8080
```

---

## 第三方 Agent 标准 API 示例

```bash
# 1. 按需检索高安全评级 Skill（支持公开目录或携带 API Key）
curl -H "Authorization: Bearer skh_live_your_api_key" \
  "http://localhost:8787/api/v1/catalog/skills?q=sql&max_risk=low&curated_only=true"

# 2. 按需获取最新版本 SKILL.md（纯 Markdown + ETag 缓存）
curl -H "Accept: text/markdown" \
  "http://localhost:8787/api/v1/skills/sql-migration-auditor/versions/latest/content"

# 3. 按需读取附属脚本或参考资料
curl "http://localhost:8787/api/v1/skills/sql-migration-auditor/versions/latest/resources/references/postgres-lock-matrix.md"

# 4. 下载带完整性校验的不可变 .tar.gz 归档包
curl -O "http://localhost:8787/api/v1/skills/sql-migration-auditor/versions/latest/bundle"
```

---

## 相关文档

- [系统架构与双层存储设计](docs/architecture.md)
- [开放 Agent Skill 规范与安全扫描规则](docs/skill-spec.md)
- [Cloudflare + GitHub 免费托管部署手册](docs/deploy-free.md)
