# NPC 在线对话接入说明

周宁、陈老师、林夏和余知微共用本站 `/api/npc-chat`。只有在本站注册或登录成功的账号才能使用在线 NPC 对话。服务器签发有效期为 30 天的 HttpOnly Session Cookie。同一账号的多个会话共用调用额度与封禁状态。游客无需申请会话，可继续游玩、保存进度并使用本地 NPC 台词。

## 已部署站点填写或更换密钥

用服务器管理员账号打开 NPC 服务的配置文件。

```bash
sudoedit /etc/bjtu-npc.env
```

在文件中找到 `DEEPSEEK_API_KEY=`，把密钥填到等号右侧并保存。每次新增或更换密钥，只需重启服务。

```bash
sudo systemctl restart bjtu-npc
systemctl is-active bjtu-npc
```

看到 `active` 后，刷新游戏并注册或登录账号。在浏览器开发者工具的「网络」面板中，确认 `POST /api/npc-account/register` 或 `POST /api/npc-account/login` 返回 `200`，响应头含 `X-BJTU-NPC-Protocol: 2` 与 `X-BJTU-Auth-Protocol: 1`。再给已认识的人物发一条消息，确认 `POST /api/npc-chat` 返回 `200`，响应包含 `reply`。密钥只保存在服务器上，前端、部署包和 Git 提交均无需更新。[DeepSeek 密钥管理](https://platform.deepseek.com/api_keys)

同一个文件只保存服务端配置。匿名统计不再读取 IP 或任何密钥，`BJTU_EVENT_IP_KEY` 已停用；修改任一变量后重启 `bjtu-npc`，细节见[匿名行为统计与隐私说明](匿名行为统计与隐私说明.md)。

## 站点部署与旧入口迁移

当前 ECS 站点可直接使用公网 IPv4 的 HTTPS 地址。安全组需要允许 TCP 443 供玩家访问，并保留 TCP 80 供证书签发、续期和旧链接跳转。游戏页面、聊天和存档请求都应使用 HTTPS。

首次切换时，管理员在 root 终端运行 `python3 scripts/enable-game-https.py prepare 公网IPv4`。脚本通过 Certbot 的官方 Snap 安装包申请短期 IP 证书，相应命令会接受 Let’s Encrypt 的订户协议。从服务器外部访问 `https://公网IPv4/.well-known/bjtu-https-ready`，确认证书受信任且返回 `bjtu-https-ready`，再运行 `python3 scripts/enable-game-https.py enable 公网IPv4`。切换会撤销旧 NPC 会话，玩家需重新登录才能获得仅通过 HTTPS 发送的新会话。服务器数据库里的游戏存档和反馈保留。浏览器将 HTTP 与 HTTPS 的本地存储分开，已有 HTTP 存档栏位不会自动出现在新地址。

自动续证定时器为 `snap.certbot.renew.timer`。证书更新后，部署钩子会检查并重新加载 Nginx。管理员可用以下命令查看计划并演练续证。

```bash
systemctl list-timers snap.certbot.renew.timer
/snap/bin/certbot renew --cert-name bjtu-life-ip --dry-run --no-random-sleep-on-renew --run-deploy-hooks
```

现有 Ubuntu 站点使用 Nginx 和 Node.js 24。进入解压后的发布包目录，确认包内有 `install-npc-service.sh`、`site/` 和 `service/`。下面是已配置域名和 HTTPS 的站点示例，执行时将示例地址换成玩家实际使用的协议、域名和端口。

```bash
sudo bash ./install-npc-service.sh https://game.example.com
```

脚本更新现有的 `/etc/nginx/sites-available/bjtu-life`，由 Nginx 把 `/api/npc-` 开头的请求转发到本机 `127.0.0.1:8787`。安装过程验证匿名 `GET` 和 `POST /api/npc-account/session`、匿名 `POST /api/npc-chat` 均返回 `401`。纯静态站点可使用本地台词。

升级时使用同一版本的 `site/` 和 `service/`。新页面先检查账号协议版本，旧服务无法启用在线对话。原 `accounts`、`sessions`、`usage`、`audit` 数据保留，新增 `user_credentials` 表。旧游客账号没有注册凭证，旧 Session 无法通过在线对话鉴权，需要玩家重新注册账号。前端演示手机号登录状态会自动清理，旧游戏存档可继续使用。

在阿里云函数计算控制台停用旧版 DeepSeek 中转函数的公开 HTTP 触发器，或重新部署仓库 `scripts/deepseek-relay.js` 中已停用的处理程序（返回 `410`）。发布前使用不含真实对话的空 POST 请求核验旧公网地址已拒绝访问。单独更新本仓库和 ECS 游戏站点不会停用云函数。

## 注册、登录与会话

账号格式为 3～32 位英文字母、数字、点、下划线或连字符，大小写不敏感。密码为 12～128 个字符，服务器使用随机盐与 scrypt 哈希保存。同一来源 IP 每 10 分钟最多提交五次注册，任意滚动 24 小时最多 30 次注册。登录每 10 分钟最多尝试 30 次（来源 IP）及连续 10 次失败（账号，跨来源，成功登录后清除该账号尝试记录）。

| 接口 | 方法 | 请求体及用途 |
| --- | --- | --- |
| `/api/npc-account/register` | POST | `{username, password}`，注册并登录 |
| `/api/npc-account/login` | POST | `{username, password}`，验证账号并签发新 Session |
| `/api/npc-account/session` | GET 或 POST | GET 无请求体，POST 仅 `{}`，查询已有会话 |
| `/api/npc-account/logout` | POST | `{}`，删除当前服务端会话并清除 Cookie |
| `/api/npc-account/recovery-code` | POST | `{password}`，使用当前会话和密码生成或更换恢复码 |
| `/api/npc-account/reset-password` | POST | `{username, recoveryCode, password}`，消耗恢复码并更新密码 |
| `/api/npc-chat` | POST | 持有效注册账号会话才能调用 |

注册与登录均返回账号编号和账号名，会话随机令牌仅通过 Cookie 返回。玩家账号密码及会话凭证不进入存档或匿名行为统计。开放注册允许持合法注册账号的客户独立构造请求，仍需通过调用额度与封禁检查。注册和登录节流用于降低批量申请及猜测凭证的风险。

注册成功后，页面展示一次恢复码，玩家可以复制或下载为文本。已有账号可登录并在「账号管理」中输入当前密码生成恢复码。每个账号同时只有一个有效恢复码，重新生成会使旧码失效。服务器在 `recovery_codes` 表中保存恢复码的哈希，升级时自动创建该表。

忘记密码时，玩家可凭账号和恢复码设置新密码。重置成功后，服务器消耗该码并撤销该账号所有会话，玩家用新密码登录后可再次生成恢复码。重置请求按来源 IP 和账号分别限流，每 10 分钟上限为 30 次和 10 次。仍能登录的老玩家可随时在账号管理生成恢复码。

## 配额与账号管理

服务器检查会话、封禁状态和 NPC 请求字段，再按任务和人物组装模型消息。0.9.2 的版本 2 请求包含人物、任务和有长度上限的对话资料。服务器决定模型、系统提示词和输出格式。聊天、邀约、回忆来源挑选和分项核对、本轮事实归档、摘要及长期记忆反思共用额度。新旧请求均由服务端调用 DeepSeek 的 deepseek-flash 非思考模式。每个对话账号在任意滚动 60 秒内最多调用 5 次。服务器在调用模型前通过 SQLite 事务检查并记录次数，超额返回 `429`。[Chat Completions 官方文档](https://api-docs.deepseek.com/api/create-chat-completion/)

反滥用检查按钟表分钟分组。一个账号连续 15 个分钟各使用满 5 次时，第 15 个分钟的第 5 次调用照常处理，随后的在线对话请求返回 `403`。封禁从达到条件时起持续 24 小时。遇到未用满的分钟，连续计数中断。封禁记录保存在 SQLite，可通过现有管理员命令解封。

清除站点 Cookie 或换浏览器后需重新登录原账号，仍沿用原调用额度与封禁记录。每个账号在 10 分钟内累计 3 次格式错误会暂停 15 分钟。游客、账号被暂停、额度用完或服务未配置时，游戏使用本地台词。在线会话建立后，若回复格式异常或连接中断，游戏会按现有次数和时限重试。仍未收到有效回复时，四位固定人物都会保留草稿和当前对话，提示玩家重发。主要响应如下。

| 状态码 | 含义 |
| --- | --- |
| `401` | 登录凭证错误，或在线对话缺少有效注册账号会话 |
| `403` | 账号已暂停，或请求来源与游戏站点不符 |
| `409` | 注册账号名已存在 |
| `429` | 注册、登录或模型调用超过额度 |
| `503` | 服务端尚未配置密钥 |

安装脚本使用 `/var/lib/bjtu-npc/accounts.sqlite` 保存账号、会话、额度和违规记录。管理员可在服务器上查看账号列表。

```bash
sudo -u bjtu-npc env NPC_DB=/var/lib/bjtu-npc/accounts.sqlite \
  /opt/bjtu-npc/current/node /opt/bjtu-npc/current/scripts/npc-server.js accounts
```

将命令末尾的 `accounts` 换成 `records ID`、`ban ID` 或 `unban ID`，可分别查看该账号的近期记录、暂停或恢复在线权限，`ID` 取账号列表中的数字。

## 对话与记忆

游戏从存档中取出当前人物的近期问答、累计摘要和相关经历。一轮对话只携带该人物的结构化上下文。服务器从游戏定义中读取人物身份、可邀约的活动和回复格式，前端收到回复后仍按游戏规则校验活动并等待玩家确认。

完成六轮问答后可以更新摘要。学期末或重要经历可触发长期反思，结果保存在当前存档的可选字段 `npcAgentMemory` 中。读取旧档时允许该字段缺省。成绩、关系和毕业条件继续由游戏规则结算。
