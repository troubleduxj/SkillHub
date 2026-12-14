# SkillHub 开放 Agent Skill 规范与安全审核规则

## 1. 目录结构规范

SkillHub 兼容开放的 Agent Skills 目录约定：

```text
<skill-root>/
├── SKILL.md            # 必填：YAML Frontmatter + Markdown 指令正文
├── LICENSE             # 推荐：SPDX 开源许可证文件
├── references/         # 可选：按需读取的参考规范、检查表、API 文档
├── scripts/            # 可选：辅助脚本（安全扫描器会重点静态审计）
└── assets/             # 可选：模板、配置样例或轻量资源文件
```

## 2. `SKILL.md` YAML Frontmatter 规范

```yaml
---
name: sql-migration-auditor
description: Review SQL DDL migrations for lock hazards, backward compatibility, and safe rollout patterns.
version: 1.0.0
license: Apache-2.0
tags:
  - sql
  - database
  - migration
compatibility:
  - any-agent-openapi-v1
---

# SQL Migration Auditor
...
```

| 字段 | 必填 | 说明 |
| :--- | :---: | :--- |
| `name` | 是 | Skill 名称或标准 kebab-case 标识 |
| `description` | 是 | 简明触发描述，用于目录摘要与 Agent 按需检索 |
| `version` | 否 | 语义化版本号（缺失时自动采用提交指定版本或 `0.1.0-<sha7>`） |
| `license` | 否 | SPDX 标识符（如 `MIT`, `Apache-2.0`），与仓库 `LICENSE` 交叉校验 |
| `tags` | 否 | 字符串数组，最多 10 个标签，自动归一化为小写 kebab-case |

## 3. 自动化安全与合规扫描规则

每次导入或同步版本都会自动执行 6 大规则族并输出结构化报告（初始 100 分）：

- **`SPEC-*` 规范校验**：检查 `SKILL.md` 存在性、YAML Frontmatter 语法、`name`/`description` 必填项与长度合理性。
- **`FS-*` 文件安全**：禁止路径穿越（`..`）、拒绝软链接/子模块、拦截 `.exe`/`.dll`/`.so`/`.dylib`/`.bin` 等编译型可执行二进制，校验单文件与总包体积上限。
- **`INJECT-*` Prompt 注入与数据外传检测**：检测隐藏零宽字符/双向覆盖控制符（`U+200B..U+200F`, `U+202A..U+202E`），检测诱导 Agent 读取 `~/.ssh`、`.aws/credentials`、`.env` 并外发或覆写系统安全边界的高危表述。
- **`EXEC-*` 脚本高危执行模式**：静态扫描 `curl | sh`、`wget | bash`、`Invoke-Expression`、`rm -rf /`、反弹 Shell（`/dev/tcp/`、`nc -e`）及混淆动态求值（`eval(atob(...))`）。
- **`SECRET-*` 凭据泄露扫描**：拦截误提交的 GitHub PAT（`ghp_` / `github_pat_`）、AWS Access Key（`AKIA...`）与 PEM 私钥块。
- **`LIC-*` SPDX 许可证合规**：识别 `permissive`（MIT / Apache-2.0 / BSD / ISC）、`weak_copyleft`（MPL-2.0 / LGPL）、`strong_copyleft`（GPL / AGPL）或 `unknown`（未知许可证触发中/高风险提示，须审核员人工确认来源授权）。

### 风险等级与精选准入
- `low`（>= 85 分，无 critical/high）
- `medium`（60–84 分，无 critical）
- `high`（30–59 分或存在 high）
- `critical`（< 30 分或存在任意 critical Finding）—— **不可授予「精选认证 (Curated)」**，审核批准须显式确认风险。
