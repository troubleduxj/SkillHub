# SkillHub 系统架构设计

## 1. 产品原则与架构边界

SkillHub 严格遵循独立 Skill 管理与分发平台定位：

1. **职责边界清晰**：只负责 Skill 的发现、导入、安全与许可证审查、人工审核、分类版本管理、中央 GitHub 镜像与开放标准 API 分发；**严禁**引入 Agent 创建、调度、多 Agent 团队协作或 Workflow 编排逻辑。
2. **双运行时无供应商锁定**：核心后端完全采用 Web Standards（Fetch API、`crypto.subtle`、`CompressionStream`）与标准 SQLite/FTS5 编写，既可零成本运行在 **Cloudflare Workers + D1**，也可直接运行在 **Node.js 24 + 内置 `node:sqlite` + 本地 File Vault / Docker**。
3. **前后端彻底解耦**：`backend/` 与 `frontend/` 各自独立维护依赖与构建管道，通过严格的 OpenAPI 3.1 契约通信。

## 2. 双层存储抽象架构

SkillHub 将 **元数据与治理索引** 同 **不可变 Skill 文件载荷** 清晰解耦：

### A. 结构化治理与检索引擎 (`DbAdapter`)
- 接口定义：`backend/src/db/adapter.ts`，所有数据库读写均通过异步接口及原子 `batch()` 完成。
- **Cloudflare D1 驱动 (`D1DatabaseAdapter`)**：免费 5 GB 存储、500 万次读/天，原生 SQLite + FTS5 全文检索引擎。
- **本地自托管驱动 (`NodeSqliteAdapter`)**：直接使用 Node.js 24 内置 `node:sqlite`（SQLite 3.53+），启用 `WAL` 模式与外键约束，零原生编译依赖。
- **FTS5 全文检索**：维护 `skills_fts` 虚拟表，在 Skill 发布、撤回或元数据更新时同步刷新，使用 `bm25(skills_fts)` 进行相关性排序。

### B. 不可变版本文件仓 (`ContentStore`)
每个版本写入后不可修改，并计算全量文件 `sha256` 与清单 `integrity_sha256`：
- **`sqlite` 驱动（Cloudflare 免费免绑卡默认）**：将文件内容存入独立 `skill_version_blobs` 分表，与元数据表隔离；读请求附带 `ETag` 与 `Cache-Control: public, max-age=31536000, immutable`，最大化利用浏览器与边缘缓存。
- **`fs` 驱动（本地 / Docker 默认）**：按 `./data/vault/skills/<slug>/<version>/` 写入 `manifest.json`、`SKILL.md` 及 `files/...` 原始文件树，目录天然人类可读，便于备份或脱离数据库重建索引。
- **`r2` 驱动（可选 Cloudflare R2）**：绑定 `SKILL_BUCKET` 后自动启用对象存储承载版本文件。

## 3. GitHub 混合驱动机制

1. **外部仓库安全导入**：
   - 支持公开 GitHub 仓库根路径及 Monorepo 子目录（如 `https://github.com/org/repo/tree/main/skills/my-skill`）。
   - 使用 GitHub Commits API + Git Trees API (`?recursive=1`) 预先审查文件清单与 Git `mode`，**在下载前**阻断软链接（`120000`）、子模块（`160000`）、路径穿越与超限体积；随后按不可变 `commit_sha` 精准拉取目标目录文件。
   - 不执行 `git clone`，避免 `.git/hooks` 风险，且单次导入远低于 Cloudflare Workers 免费版 CPU 与内存限制。
2. **上游变更不可变同步**：
   - `POST /api/v1/skills/:slug/sync` 检查上游最新 Commit SHA。若发生变化，创建新的 `pending_review` 候选版本并重新执行安全扫描，**绝不静默覆盖线上已发布版本**。
3. **中央精选 GitHub 仓库不可变归档**：
   - 版本审核通过后，若配置了 `CENTRAL_GITHUB_REPO` 与 `CENTRAL_GITHUB_TOKEN`，通过 GitHub Git Data API（Blobs → Tree → Commit → Ref/Tag）原子写入 `registry/<slug>/<version>/` 与 `SKILLHUB_PROVENANCE.json` 溯源证明，并创建不可变标签 `skill/<slug>@<version>`。
   - 未配置 Token 时优雅降级为 `local_archived`，后续随时可通过 API/管理台重试推送。

## 4. 安全与 RBAC 体系

- **独立认证**：`PBKDF2-SHA256`（100,000 迭代 + 16 字节随机盐）密码哈希 + `HS256` JWT Access Token + 数据库可吊销 Refresh Session。
- **角色矩阵**：
  - `consumer`：浏览目录、管理个人只读 API Key。
  - `contributor`：继承 `consumer`，可提交外部 GitHub Skill、触发上游同步。
  - `reviewer`：继承 `contributor`，可查看待审队列、审阅安全报告与 Diff、批准发布/退回/拒绝、授予精选认证、废弃或紧急撤回版本。
  - `admin`：全量治理权限（用户角色/状态、分类维护、中央镜像重试、全量审计日志）。
- **API Key**：格式 `skh_live_<random>`，仅签发时明文展示一次，数据库仅存 `key_prefix` 与 SHA-256 哈希，支持细粒度 Scope（`skills:read`, `skills:submit`）与过期/吊销控制。

## 5. 商业化与多节点演进路径

所有存储与认证均采用抽象接口：
- 数据库可平滑新增 `PostgresAdapter`（`pg` / Hyperdrive）；
- 文件仓可平滑切换至 `R2ContentStore` 或 `S3ContentStore`；
- `users` / `skills` / `api_keys` 可无痛扩展 `organization_id` 支持企业私有 Skill 命名空间。
