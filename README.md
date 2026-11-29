# Sprout 共享创作空间

在浏览器里描述一个应用，查看生成过程，在预览中操作它，或者右键一个元素让 Codex 继续修改。所有访客共用一个作品库。首页的「薄荷记账」保留了三轮真实创作的源码、对话和版本差异，首次启动即可打开。

## 启动演示

使用 Node.js 24 和 pnpm 11.25.0。在项目根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm lan
```

终端会显示本机和局域网地址。默认端口为 3000，同一网络的访客打开终端列出的局域网地址即可。首次启动会在 `data/sprout.sqlite` 中写入样例。服务重启会沿用原有作品和业务数据。浏览已有作品、操作预览、查看版本和分享均可直接使用。

开发时可用 `pnpm dev` 启动热更新，或在 Windows 运行 `./start.ps1`。生产模式使用 `pnpm build`、`pnpm start`。

## 连接生成模型

**本机或局域网演示**由运行服务的电脑提供 Codex。先在该机安装官方 Codex CLI，运行 `codex login`。首次配置时复制 `.env.example` 为 `.env`，已有配置只需编辑。设置如下，再重启 `pnpm lan`。

```dotenv
MODEL_PROVIDER=codex
HOST=127.0.0.1
CODEX_EXECUTABLE=codex
CODEX_MODEL=gpt-6.1-terra
```

`CODEX_MODEL` 应填写该账号可用的模型。登录凭证由 CLI 管理；访客通过服务器提交需求，共用服务器账号的生成额度。CLI 子进程使用只读沙箱、独立临时目录及结构化输出。可按需设置 `CODEX_TIMEOUT_MS` 和 `CODEX_PROXY_URL`。局域网模式单独监听私网接口，检查请求来源网段。

**兼容 API 或公网部署**使用 `MODEL_PROVIDER=api`，填写 `MODEL_BASE_URL`、`MODEL_API_KEY` 和 `MODEL_NAME`。服务器向根地址追加 `/chat/completions`。可运行 `node --env-file=.env scripts/check-model.mjs` 检查鉴权和结构化响应，会产生一次真实请求。

## 三分钟演示

| 时间 | 操作 | 观众可以看到 |
| --- | --- | --- |
| 0:00–0:40 | 首页打开「薄荷记账」，新增一笔 25 元的支出，备注填「午餐」。 | 可操作的应用，金额汇总随记录变化。 |
| 0:40–1:15 | 打开「版本历史」，查看 V2 的分类筛选和 V3 的按钮调整，最后回到最新版本。 | 同一应用如何经过三轮对话逐步成形。 |
| 1:15–2:20 | 在最新预览里右键「添加记录」，选「让 Codex 修改此元素」，输入「把按钮改为紫色 #684794，圆角 16px，保留提交功能」。 | 左侧显示所选元素和生成步骤。完成后新版本的按钮样式变化，账目仍在。 |
| 2:20–3:00 | 打开「代码 → styles.css → 版本对比」，再点「分享应用」，用另一浏览器打开链接。 | 具体改动、固定的版本号，以及另一浏览器中同一笔共享账目。 |

模型耗时随服务变化。现场时间紧或未配置模型时，直接打开 V3，对比 V2 的样式并分享 V3，即可展示已有实录。共享的是账本数据，分享链接固定的是代码版本。演示结束后可删除自己添加的记录。

## 工程设计

- React/Vite 工作台提供对话、事件流、桌面和手机预览、右键元素选择、版本对比与验收清单。恢复旧版会创建新版本。分享链接可撤销。
- Express 接收请求，SQLite 保存作品、对话、任务事件、版本、分享记录和预览业务数据。单实例最多并行两个生成任务，同一作品同时运行一个。SSE 支持刷新重连；重启后排队任务继续，已中断任务可重试。
- Planner 拆解需求，Builder 输出源码，esbuild 实际编译。编译出错最多修复两轮。编译结果与人工验收分开记录。每个作品最多 16 个源文件、总计 240KB，入口为 `src/App.tsx`，依赖限于 React、React DOM 和 Lucide。
- 生成代码在带 CSP 的 sandbox iframe 中运行。预览桥接层将业务数据存到服务器，用修订号检测并发写入。旧浏览器的本地记录可迁移到空账本。右键选中元素时，编辑器向模型传递版本、标签、选择器和有限样式。
- SQLite 和进程内队列适合单实例演示。当前设计面向共享空间，访客可以修改同一作品。浏览器执行生成代码仍可能遇到耗时脚本。
- 「薄荷记账」来自真实 Codex 创作。其三版增量源码位于 `server/samples/mint-ledger/`，初始账本为空。「Daylight」是可新建的预置任务应用。

## 验证

```sh
pnpm check
pnpm test
pnpm test:e2e
```

浏览器回归使用 Chrome 或 Chromium。没有本地 Chrome 时可先执行 `pnpm exec playwright-core install chromium`，也可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定可执行文件。`test:e2e` 会构建前端，启动独立临时服务并打开无头浏览器。

HTTP 集成测试覆盖共享访问、旧项目迁移、生成、编译修复、失败、取消、版本恢复、固定版本分享、数据持久化和局域网访问判断。浏览器测试覆盖选中按钮、提交修改、检查新版本、查看差异、复制降级、跨浏览器打开分享，以及首轮请求失败后在同一项目恢复需求。测试注入模型替身，不消耗额度；真实模型的三轮生成可在随附样例中查看。

## 交付与部署

源码包包括应用、样例、测试、锁文件和部署配置。将可写数据库目录挂在持久化磁盘上。迁移已有作品使用 SQLite 在线备份，或停服后复制数据目录（包含 WAL 文件）。备份属于实例数据，单独保管。

容器部署提供 `Dockerfile`、`compose.yaml` 及 `deploy/nginx.conf.example`。创建服务器自己的 `.env` 并配置 API 后运行 `docker compose up -d --build`。容器通过命名卷保存数据库，端口映射到宿主机的 `127.0.0.1:3000`。HTTPS 反向代理须关闭 SSE 缓冲，仅在使用受信任的单层反代时设置 `TRUST_PROXY=true`。本次交付验证使用原生 Node 启动方式。

常用配置包括 `PORT`（默认 3000）、`DATABASE_PATH`（默认 `./data/sprout.sqlite`）和 `DAILY_RUN_LIMIT`（共享空间默认 24 小时 30 次）。其他配置见 `.env.example`。

工作台可以下载单个版本的 JSON 源码快照。使用下列命令还原为独立的 Vite 项目，目标目录需为新路径。

```sh
node scripts/export-project.mjs /path/to/sprout-v1.json /path/to/new-app
```

交互参考 Atoms 的对话工作台与版本历史。Sprout 为独立 Demo。
