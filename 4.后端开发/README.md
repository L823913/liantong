# 链通 LinkPass — 运行说明（登录/注册 V1.0）

## 架构

```
浏览器 ──► 前端 Vue3 + Element Plus（2.前端开发/liantong-web，Vite，端口 5173）
              │  /api 代理
              ▼
        后端 Express（4.后端开发，端口 3000）
              │  mysql2 连接池
              ▼
        MySQL 8.x · 数据库「链通1.0」（34 张表）
```

## 启动步骤

```bash
# 1. 后端（首次需 npm install）
cd 4.后端开发
npm install
npm run dev          # http://localhost:3000

# 2. 前端（首次需 npm install）
cd 2.前端开发/liantong-web
npm install
npm run dev          # http://localhost:5173
```

浏览器访问 http://localhost:5173 即可。

## 已实现接口（/api/auth）

| 接口 | 说明 |
|---|---|
| POST /register | 注册申请：企业名称+员工姓名+部门+岗位+手机号+密码。企业首位成员自动成为管理员（直接可用）；后续成员进入待审批 |
| POST /login | 登录：企业名称+账户+密码。拦截：待审批/已驳回/已停用/企业名不匹配/密码错误；成功签发 JWT（7天），全部写 login_log |
| GET /me | 当前登录用户（JWT 鉴权） |
| GET /pending | 待审批成员列表（仅企业管理员） |
| POST /approve | 审批成员 approve/reject（仅企业管理员） |

## 测试账号（已入库）

| 企业 | 账户 | 密码 | 身份 |
|---|---|---|---|
| 苏州汇川精密电子有限公司 | 13812345678 | Hc@2026pass | 企业管理员（王晓峰） |
| 苏州汇川精密电子有限公司 | 13900001111 | Lt@2026pass | 采购员（李婷，已审批） |

## 环境配置

后端 `.env`：数据库地址/账号/密码、JWT 密钥与有效期、服务端口。
