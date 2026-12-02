# Open Performance Ledger

Open Performance Ledger 是一个开源的绩效与工作量台账，用于统一管理多个领域、多个部门的项目、人员、任务、周度记录和绩效结果。系统提供通用工时、项目交付、销售业绩、客户服务、生产运营、质量合规等行业模板，也允许使用者按实际业务配置指标与部门。

> **仓库不包含真实业务数据。** 发布或自行部署时，请自行创建 `data/` 目录，并妥善保管其中的业务数据。

## 项目主页

项目介绍页：<https://ice-a.github.io/fde-performance-system/>

源码仓库：<https://github.com/ice-a/fde-performance-system>

## 功能

- 总览仪表盘：汇总项目、人员、工时与绩效指标。
- 项目台账：按年月、状态、类型和关键词查询项目，维护目标、周期、成员与行业模板。
- 工作量管理：记录任务、周期投入、产出量、标准投入和跟进投入。
- 周期台账：集中查询、批量调整和删除周期记录。
- 批量导入：下载 JSON 模板、预览校验数据，再确认写入。
- 绩效结果：维护目标工时、目标产出、实际产出和绩效系数等数据。
- 成员档案：维护成员状态，查看个人绩效历史并导出 JSON。
- 汇总报表：提供月度、年度和趋势报表。
- 评分规则：集中展示按超出率分档的绩效系数规则。
- 月度档案：按年月归档、读取和导出项目数据。
- 存储管理：查看存储状态、校验数据并创建备份。

## 技术栈

- 前端：Vue 3、Vue Router、Vite、ECharts。
- 后端：Node.js、Express 5。
- 数据：本地 JSON 文件，无需独立数据库服务。
- 工程工具：npm、Vite、ES Modules。

## 快速启动

### 环境要求

- Node.js 20 或更高版本
- npm

### 安装与开发

```bash
npm install
npm run dev
```

默认地址：

- Web：<http://localhost:5173>
- API：<http://localhost:3001>

也可以分别启动前后端：

```bash
npm run dev:web
npm run dev:api
```

首次启动时，应用会在 `data/` 下初始化必要的空数据文件。使用者应将真实业务数据只保存在本地或受控环境中，不要提交到版本库。

## 生产启动

```bash
npm install
npm run build
npm start
```

生产服务由 Express 同时提供 API 和构建后的前端页面，默认监听 <http://localhost:3001>。

常用命令：

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 同时启动 Vite 前端和 Express API，并监听文件变化 |
| `npm run dev:web` | 仅启动 Vite 前端 |
| `npm run dev:api` | 仅启动 Express API，并监听文件变化 |
| `npm run build` | 构建生产前端资源 |
| `npm run check` | 执行项目校验；当前等同于 `npm run build` |
| `npm start` | 启动 Express 生产服务 |
| `npm run migrate:json` | 将指定位置的 SQLite 旧数据迁移为 JSON 数据 |
| `npm run legacy:import` | 导入旧版目录结构中的历史数据 |

`migrate:json` 和 `legacy:import` 面向旧数据迁移场景，需要使用者自行提供对应的旧数据源；新部署不需要执行。

## 配置入口

### 环境变量

可使用以下环境变量配置服务：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3001` | Express 服务端口 |
| `HOST` | `0.0.0.0` | Express 监听地址；本机访问可设为 `127.0.0.1` |
| `DATA_DIR` | `./data` | JSON 运行数据目录 |

在 Bash 或兼容 shell 中可这样传入：

```bash
PORT=3001 DATA_DIR=./data npm start
```

项目不会自动读取 `.env` 文件。请通过 shell、容器、进程管理器或部署平台注入环境变量；`.env.example` 仅作为可复制的变量清单。

### 业务配置

- `shared/app-config.js`：应用展示信息、部门、状态、项目类型和导航配置。
- `shared/industry-templates.js`：业务模板、指标定义和默认模板。
- `shared/scoring.js`：评分策略、系数规则和统一绩效计算函数。
- `src/`：前端页面、路由、组件和接口调用。
- `server/`：Express API 与 JSON 数据仓库。

## JSON 数据目录

运行数据默认保存在 `data/`：

- `manifest.json`：存储版本、统计信息和最近备份时间。
- `employees.json`：成员档案。
- `monthly/YYYY-MM.json`：月度档案。
- `backups/`：应用生成的带时间戳备份目录。

`data/README.md` 说明了数据目录约定。部署前应确保数据目录可写，并将备份存放在受控位置。

## 导入与导出

### 周度数据导入

1. 在「周度导入」页面选择项目并下载 JSON 模板。
2. 按模板填写或整理周度记录。
3. 上传文件进行预览，检查人员、日期、产出量和工时等问题。
4. 确认无误后写入项目。

### 数据导出

系统支持以下 JSON 导出：

- 人员绩效记录：`GET /api/employees/:id/export.json`
- 完整项目数据：`GET /api/projects/:id/export.json`
- 项目汇总：`GET /api/projects/:id/summary.json`
- 月度档案：通过「月度档案」页面读取和导出。

### 备份与恢复

- 在「存储管理」页面创建备份，或调用 `POST /api/storage/backup`。
- 备份保存在 `data/backups/<时间戳>/`。
- 恢复前先停止服务并保留当前数据副本，再将目标备份中的 `manifest.json`、`employees.json` 和 `monthly/` 文件复制回数据目录。

## API 概览

API 基础路径为 `/api`，成功响应通常为 `{ "data": ... }`，失败响应为 `{ "error": "..." }`。

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/health` | 健康检查 |
| `GET /api/employees` | 获取人员列表 |
| `PUT /api/employees/:id` | 更新人员信息 |
| `GET /api/employees/:id/performance` | 获取人员绩效，可按 `year` 筛选 |
| `GET /api/projects` | 查询项目，支持 `year`、`month`、`status`、`q` 等筛选 |
| `POST /api/projects` | 新建项目 |
| `GET /api/projects/:id` | 获取项目详情 |
| `PUT /api/projects/:id` | 更新项目 |
| `DELETE /api/projects/:id` | 删除项目 |
| `PUT /api/projects/:id/status` | 更新项目状态 |
| `GET /api/projects/:id/tasks` | 获取项目任务 |
| `POST /api/projects/:id/tasks` | 新建任务 |
| `GET /api/projects/:id/weekly` | 获取项目周度记录 |
| `POST /api/projects/:id/weekly` | 新建周度记录 |
| `PUT /api/weekly/:id` | 更新周度记录 |
| `PUT /api/weekly/batch` | 批量调整周度记录 |
| `DELETE /api/weekly/:id` | 删除周度记录 |
| `GET /api/imports/weekly/template.json` | 下载周度导入模板 |
| `POST /api/imports/weekly/preview` | 预览周度导入数据 |
| `POST /api/imports/weekly/commit` | 确认导入周度数据 |
| `GET /api/reports/monthly` | 月度报表，参数为 `year`、`month` |
| `GET /api/reports/annual` | 年度报表，参数为 `year` |
| `GET /api/reports/trend` | 年度趋势报表，参数为 `year` |
| `GET /api/months` | 获取月度档案列表 |
| `GET /api/months/:year/:month` | 获取指定月度档案 |
| `GET /api/storage/status` | 获取存储状态 |
| `GET /api/storage/validate` | 校验数据存储 |
| `POST /api/storage/backup` | 创建数据备份 |

## 隐私与安全

- 本项目面向可信网络中的内部使用场景，默认未提供身份认证和租户隔离；将其直接暴露到公网前，应在反向代理或网关层补充访问控制、HTTPS 和审计策略。
- JSON 数据以明文文件保存，可能包含姓名、工时、产出和绩效等敏感信息。请限制文件访问权限，不要提交到版本库，也不要上传到公开制品或日志系统。
- 备份文件同样包含敏感数据，应单独加密、限权并设置保留期限。
- 请遵循 `SECURITY.md` 报告安全问题。

## 开源许可

项目采用 [MIT License](LICENSE)。Copyright © 2026 Performance System Contributors。

参与贡献前请阅读 [贡献指南](CONTRIBUTING.md) 和[行为准则](CODE_OF_CONDUCT.md)。
