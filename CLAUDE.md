# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

链通（LinkPass）：面向非标/准非标工业品（如定制连接器）的 B2B 供需智能匹配平台。核心模式为**技术能力画像 + 智能双向匹配**（供应商登记"能力"而非"产品"，需求单参数硬匹配筛候选池，供应商应标报价，采购商定标）。产品需求见 `1.产品PRD/链通-产品需求文档PRD-V1.0.md`，其中的 5.2 节"关键业务规则"（报价保密、入围锁定+截止前8小时锁定、定标留痕、分批交付按批次判定）是后端实现必须遵守的领域规则。

## 目录结构

- `1.产品PRD/` — 产品需求文档（一切功能的最终依据）
- `2.前端开发/链通-前端原型.html` — **主前端**：单文件高保真原型（约 15 万字符，原生 JS + 内联数据），登录/注册/企业中心已对接真实后端，其余页面仍是模拟数据
- `2.前端开发/liantong-web/` — Vue 3 + Vite + Element Plus 工程（目前只实现了登录/注册/管理员审批首页）
- `3.链通数据库/` — 建表脚本与种子数据 SQL
- `4.后端开发/` — Express 后端（唯一后端工程）
- `5.后台管理系统/` — 空目录，未开始

## 常用命令

```bash
# 后端（Express，端口 3000；连接配置在 4.后端开发/.env）
cd "4.后端开发" && npm run dev          # node --watch src/app.js
curl http://localhost:3000/api/health   # 健康检查（返回库名与表数）

# 前端 Vue 工程（端口 5173，/api 代理到 3000）
cd "2.前端开发/liantong-web" && npm run dev

# 原型 HTML：直接双击浏览器打开即可（后端已开 CORS，file:// 可调通）

# 数据库（MySQL 8.x，库名 `链通1.0`，root 密码见 4.后端开发/.env）
mysql -u root -p --default-character-set=utf8mb4 < "3.链通数据库/链通1.0-数据库建表脚本.sql"
```

无测试、无 lint 配置。npm 安装慢时加 `--registry=https://registry.npmmirror.com`。

## 架构要点

**数据流**：两套前端（原型 HTML 与 liantong-web）→ 同一套 Express API → MySQL `链通1.0`（34 张表）。API 返回约定 `{code:0, message, data}`；错误用 HTTP 状态码 + 中文 message，前端直接展示 message。

**后端**（`4.后端开发/src/`）：`app.js` 入口 → `routes/auth.js`（注册/登录/me/审批）+ `routes/enterprise.js`（企业中心聚合 GET /profile、修改 PUT /）→ `db.js`（mysql2 连接池）→ `middleware/auth.js`（JWT 签发/校验 + adminRequired）。JWT payload：`{userId, enterpriseId, role, isEnterpriseAdmin}`。

**核心业务机制（实现于 auth.js，改动前必读 PRD 5.2）**：
- 注册审批制：企业首位成员自动成为管理员（直接可用），后续成员 `approval_status='pending'`，登录被 403 拦截，管理员通过 `/api/auth/approve` 审批
- 所有登录尝试（成功/失败/拦截）写 `login_log`，供企业中心"最近登录记录"展示
- 企业 `credit_code` 修改后自动重置 `cert_status='pending'`

**数据库关键设计**（详见建表脚本注释，全部中文）：`bid.is_locked + lock_reason`（入围/截止锁定）、`bid_version`（报价版本快照）、`award_record.record_hash`（定标防篡改）、`rfq_delivery_batch`（按批次判定提前/准时/延迟）、`match_rule_config`（五维权重 40/20/15/15/10 按类目可配）。表名/字段名用英文蛇形，注释与初始数据全中文。

## 本机环境陷阱（重要）

- **Windows curl 命令行传中文必乱码**：测试含中文的接口用 `curl --data-binary @body.json`（UTF-8 文件），执行含中文的 SQL 用 `mysql ... < file.sql`，不要用 `-e "中文"`
- **Write/sed 工具在项目目录会残留 `.tmp.*` 文件且普通权限删不掉**（目录树曾有只读 ACL，用户已修复但删除仍受限）——忽略即可，或请用户手动删；`sed -i` 不可用，改文件用 Edit 工具
- Python 用 `D:/Anaconda/python.exe`（PATH 里的 `python` 是 Windows 商店占位 stub）
- MySQL 服务名是 `MySQL`（不是 MySQL80）；旧库 `liantong` 是废弃的早期探索设计，勿使用
- 原型 HTML 的 JS 校验方式：`sed -n '/^<script>$/,/^<\/script>$/p' 文件 | sed '1d;$d' > /tmp/x.js && node --check /tmp/x.js`

## 测试账号（已入库）

企业"苏州汇川精密电子有限公司"：`13812345678 / Hc@2026pass`（王晓峰，企业管理员）、`13900001111 / Lt@2026pass`（李婷，采购员）。
