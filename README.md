# dsh-study-kit

给 DSH（DeepSeek Harness）用的个人学习流插件套装：初始化向导、题库、依赖图、讲题卡、复习闪卡等 14 个包。

这不是一个「学习 agent 产品」：它没有账号、不会拍照搜题。它做的是把一个通用 agent 调教成「给一个人用的学习工作流」——错题存在本机、按你的教材和选科讲题、跨会话记住你学到哪。题库要你自己拖卷子进来，或者在题库面板里点「下载默认题库」。

## 现状

| 包 | 提供 |
| --- | --- |
| `study-setup` | 初始化向导：配置、persona.md、科目级错题本骨架、空的依赖图与概念索引骨架 |
| `study-config` | 各插件共用的「数据根目录」读取 |
| `question-bank` | 题库面板、`bank_search`、「下载默认题库」 |
| `study-graph` | 概念依赖图面板（读写依赖图，读概念索引和英语错题统计） |
| `study-explain` / `study-capsule` / `study-view` / `review-flash` | 讲题卡、胶囊、视图、复习闪卡面板 |
| `study-profile` / `study-scope` | 画像检索与回写、学习进度与工具收窄 |
| `exam-read` / `study-pdf` | 试卷、PDF 读取 |
| `study-mode` | 学习流人设与 `study` preset |
| `screenshot` | 截图 |

在桌面版自带的 DSH `0.2.2-rc.5` 上实际跑过 `study-setup` 和 `question-bank`（含「下载默认题库」路由），其余包移植过来后还没在社区版里逐一验证。

## 依赖

这些得装进**你自己的 DSH profile**（`dsh plugin --profile <名字> add <包>`），不是装进这个仓库——DSH 是从 profile 的 `node_modules` 加载插件的。仓库里的 `peerDependencies` 只是声明。

| 依赖 | 档位 | 少了会怎样 |
| --- | --- | --- |
| DSH 自带（`@deepseek-ai/dsh-tool-fs` 等） | 必装 | `read_image`、`ask_user`、`todo_write`、`bash`/`pwsh`、`skill`、上下文压缩都来自这里 |
| `dsh-genui` | 必装 | 卡片渲染。向导会检测，没装会明说；也可以把配置里的 `出卡` 关掉。**它要 web 服务**：装进没有 web 服务的 profile（比如 headless）会一直等 `webServer`，整个 profile 起不来 |
| `dsh-ego-browser` | 可选 | 找真卷时兜底（很多站 curl 直接 403） |
| `@a9i5k4/dsh-auto-memory` | 可选 | 它自己注入记忆规则；不装就没有跨会话记忆 |
| `dsh-better-sidebar` | 无关 | 本套装不用它 |

## 安装

1. 克隆或下载这个仓库。
2. 装进 profile：
   ```
   dsh plugin --profile desktop add <仓库路径>/packages/study-setup
   ```
   这个包声明了 `dsh.bundle`，所以装完会自动进 profile 的 `dsh.profile.bundles`。装过了就把同一条命令再跑一遍，它会按 `dsh.bundle` 把包补进 bundles，不用先 remove。
3. 重启桌面版，开一个新会话。

第一次开会话，agent 会问你四件事：省份和教材版本、年级和选科、段位、错题本目录。**你点头之前它不会写任何文件。**

## 初始化会写什么

| 位置 | 内容 |
| --- | --- |
| `~/.dsh/study/config.json`（可用环境变量 `DSH_STUDY_HOME` 改） | 省份、教材版本、年级、选科、段位、错题本目录、同意标记、`出卡` 开关 |
| `<错题本目录>/persona.md` | 你的档案 + 教学约定，**可以直接改**，改完下次会话生效 |
| `<错题本目录>/<科目>/易错点/<科目>易错点.md` | 科目级错题本骨架，只到科目，不替你猜章节 |
| `<错题本目录>/学习者画像/04_高频出错点明细.md`、`09_掌握证据.json` | 高频出错点空表、掌握证据空文件 |
| `<错题本目录>/学习者画像/08_依赖图.json`、`10_概念索引.json` | 空的依赖图和概念索引骨架，节点要你自己或 agent 往里加 |

全部留在本机，不上传。`persona.md` 和这些骨架文件已经存在时都不会被覆盖，重跑向导只改配置。

## 默认题库

题库面板右上角有「下载默认题库」：从发布页拉一份 tar.gz 解到 `<错题本目录>/题库/`。包里必须有 `题库.json`，解完才算装上；题库里已经有 `题库.json` 时会先问你要不要覆盖。

默认指向本仓库的 release 附件（v0.1.0，约 240 MB）：

`https://github.com/02liveforyt/dsh-study-flow/releases/download/v0.1.0/dsh-study-flow-default-bank.tar.gz`

想换成自己的题库包：用环境变量 `DSH_DEFAULT_BANK_URL` 覆盖（指向 release 附件的直链），或者改 `packages/question-bank/index.js` 里的 `DEFAULT_BANK_URL` 再发包。

只收 http/https，只往题库目录里写：绝对路径、盘符、`..`、软硬链接一律不落地。

## 测试

```
npm test
```

## 已知限制

- 只覆盖数学、语文、英语、物理、化学、生物。选到历史、政治、地理，向导照常初始化，但会提示这几科没有依赖图和题库内容，别让 agent 编题。
- `persona.md` 里的「教学约定」目前是占位，等教学法那一半整理完会换掉。
- `study` preset 只在桌面版按插件行声明生效（`cordis.patch.desktop.yml`）；npm CLI 那份要把 `packages/study-mode/presets/study/` 整个复制到 `$DSH_HOME/.agent-presets/`。
- 代码按 MIT 发布。默认题库里的试卷来自公开渠道抓取，不在 MIT 授权范围内，转载或再分发请自行确认来源。
- 插件 API 按 DSH `0.1.0-rc.6` 写的（`ctx.systemPrompt.section` 的 text 可以是同步函数、`ctx.tools.register`）。DSH 还在 RC，升级后先跑一遍 `npm test` 和一次真实初始化。

## 目录

```
packages/               14 个插件包（见上面的表）
examples/               配置和 persona 的示例
```
