# RHCloud1 修改说明

本仓库基于 [clash-verge-rev](https://github.com/clash-verge-rev/clash-verge-rev) v2.5.10（GPL-3.0），是 RHCloud 的 Windows 客户端。打包要下载的所有东西都放在 RHCloud1 下面，原作者删库也能照常打包。

## 相比原项目改了什么

**界面和功能**
- `src/rhcloud/`：全新的界面（登录、注册、忘记密码、首页、节点、套餐、账户、设置），登录后自动同步订阅。原版的高级设置全部去掉。
- `src-tauri/src/rhcloud/` 和 `src-tauri/src/cmd/rhcloud.rs`：客户端访问面板的专用入口，以及登录信息的加密存储。原版后端里只有这几处接了进来：`config/prfitem.rs`（下载订阅先走专用入口）、`enhance/mod.rs`（TUN 模式下专用入口直连）、`utils/network.rs`（两个函数改成可复用）。
- 原版前端只改了入口：`src/pages/_routers.tsx`、`src/main.tsx`、`src/pages/_theme.tsx`、`src/index.html` 和中英文语言包。
- 名称、图标、托盘图标换成 RHCloud；只打 Windows 包（`.github/workflows/rhcloud-windows.yml`，原版其他工作流都已停用）。
- 构建默认只出 `-s` 安装包；不带 `-s` 的要在运行工作流时勾选 `full`，会多编译一遍。
- TUN 服务换成自己改名后的 `RHCloud1/RHCloud-service`，不会和电脑上的官方 Clash Verge 冲突。
- 数据文件夹是自己的 `%APPDATA%\cc.rhcloud.desktop`（`src-tauri/src/utils/dirs.rs` 的 `APP_ID`）。1.0.9 及以前和官方 Clash Verge 共用一个文件夹；升级后第一次启动会把登录信息和 5 项设置搬过来（`src-tauri/src/rhcloud/home.rs`），订阅重新下载，旧文件夹不删。
- 内核程序叫 `rhcloud-mihomo.exe`，1.0.10 及以前叫 `verge-mihomo.exe`，和官方 Clash Verge 同名，两个软件同时开时会互相拒绝启动内核。
- TUN 虚拟网卡叫 `RHCloud`（`src-tauri/src/enhance/tun.rs`）。不指定时内核用默认名 `Meta`，和 Clash Verge 的是同一块网卡。
- 安装程序直接装好 TUN 服务（`src-tauri/packages/windows/installer.nsi`），装不上也不影响安装；卸载时一起删除。安装和卸载都不再结束 Clash Verge 的内核。
- 更新改成自己的（`src/rhcloud/update.ts`、`src-tauri/src/rhcloud/update.rs`）：每天看一次有没有新版本，安装包从自己的资源站下载，签名对上才安装。资源站的域名都失败时改走专用入口。原版向 GitHub 检查更新的地址已去掉（`tauri.conf.json` 里 `endpoints` 为空），原版界面里的更新代码留着但用不到。
- 安装界面的图片由 `branding/installer-images.py` 从 logo 生成，换 logo 后重新运行一次。

**打包依赖（全部改到 RHCloud1）**

| 用途 | 原来 | 现在 | 写在哪 |
|---|---|---|---|
| mihomo 内核（正式版） | MetaCubeX/mihomo 最新版 | `RHCloud1/mihomo` release `v1.19.36`（固定版本） | `scripts/prebuild.mjs` 的 `META_VERSION` |
| 规则库 country.mmdb、GeoLite2-ASN.mmdb、geosite.dat、geoip.dat | MetaCubeX/meta-rules-dat | `RHCloud1/RHCloud` release `build-deps` | `scripts/prebuild.mjs` |
| enableLoopback.exe | Kuingsmile/uwp-tool | `RHCloud1/RHCloud` release `build-deps` | `scripts/prebuild.mjs` |
| NSIS 服务插件 | nsis.sourceforge.io | `RHCloud1/RHCloud` release `build-deps` | `scripts/prebuild.mjs` |
| TUN 服务程序 | clash-verge-rev/clash-verge-service-ipc | `RHCloud1/RHCloud-service` release `v2.7.8` | `scripts/service-release.mjs` |
| TUN 服务代码库 | 同上 | `RHCloud1/RHCloud-service` 标签 `rhcloud-2.7.8` | `src-tauri/Cargo.toml` + `Cargo.lock` |
| Rust 依赖 sysproxy | clash-verge-rev/sysproxy-rs | `RHCloud1/sysproxy-rs` | `src-tauri/Cargo.toml` + `Cargo.lock` |
| Rust 依赖 tauri-plugin-mihomo | clash-verge-rev/tauri-plugin-mihomo | `RHCloud1/tauri-plugin-mihomo` | `src-tauri/Cargo.toml` + `Cargo.lock` |
| Rust 依赖 tracing-estuary | Tunglies/tracing-estuary | `RHCloud1/tracing-estuary` | `Cargo.toml` + `Cargo.lock` |
| Rust 依赖 muda | wonfen/muda | `RHCloud1/muda` | `Cargo.toml` + `Cargo.lock` |
| 更新包签名公钥 | 原项目 | 自己的密钥（私钥不在本仓库） | `src-tauri/tauri.conf.json` |

- Rust 依赖都固定在原作者当时的同一 commit，代码没改。
- 内核 zip 的 sha256 与原作者 release 公布的一致；`build-deps` 里的文件校验值见其中的 `SHA256SUMS.txt`。
- npm、crates.io 上的普通依赖走官方仓库，不另外备份。
- Tauri 打安装包时会从 tauri-apps 的 release 下载 NSIS 工具（`nsis-3.13.zip`、`nsis_tauri_utils.dll`，版本由 Tauri 决定）。这部分没有改打包配置，仍从 tauri-apps 下载，只在 `build-deps` 里存了一份。万一 tauri-apps 的文件没了：在工作流 `Build installer` 之前加一步，从 `build-deps` 下载这两个文件，放进 `%LOCALAPPDATA%\tauri\NSIS`（zip 解压到该目录，dll 放到 `Plugins\x86-unicode\additional\`），Tauri 发现已存在就不会再下载。

**专用入口的配置**

入口的地址和密钥不在代码里，构建时从 Actions 加密变量 `RHCLOUD_ENTRY` 读取（一行 JSON，格式见 `src-tauri/src/rhcloud/entry.rs` 的 `Config`，内容另存在私有仓库里）。变量没设置或不完整时，工作流第一步就会报错。本机开发不设也能运行，客户端只用面板域名。

**软件内的教程视频**（1.0.18 起；`src-tauri/src/rhcloud/video.rs`、`src/rhcloud/components/video-guide.tsx`）

- 购买礼品卡的窗口里有一行「如何购买 USDT」，点「看视频」才加载，就地播放。网页组件用 `rhvideo` 协议向软件要数据，自己不联网。
- 连着节点时走节点，没连或节点不通时走专用入口，不直连资源站（站长要求），入口也不通就显示加载失败。没有设置 `RHCLOUD_ENTRY` 的构建放不了视频。
- 换片子只在服务器上换文件，软件不用更新，要求见私有仓库 RHCloud-box 的 `RHCLOUD_GUIDE.md` 3.10。

**打开欧易和币安**（1.0.19 起，未构建；`src-tauri/src/rhcloud/channel.rs`、`src/rhcloud/components/exchange-card.tsx`）

- 购买礼品卡的窗口里有「打开欧易」「打开币安」，没有套餐也能用。点了会另开一个窗口显示注册网页，只有这个窗口里的两家域名走专用通道，其他照常联网。两个窗口各用各的浏览器数据。浏览器和两家的电脑版不受影响，也用不了这条通道。
- 通道由内核连接：点开后给内核加一个节点和一个只通向它的本机端口（`listeners`），不受规则 / 全局模式影响，也不看有没有连节点。托盘的节点列表里不显示它。没点过就不会加。
- 服务器地址、密码和域名名单每次点开时通过专用入口取，不在代码里，改名单不用更新软件。服务器自己也只放行这两家。没有设置 `RHCLOUD_ENTRY` 的构建打不开。
- 服务器端的说明在私有仓库 RHCloud-box 的 `RHCLOUD_GUIDE.md` 3.11。

**没有 IPv6 的节点和局域网**（`src-tauri/src/rhcloud/network.rs`、`node_name.rs`，前端 `src/rhcloud/node-name.ts`）

- 面板里的节点名带 `[v4]` 或 `[IPv4]`（大小写不限，【】和（）也认，必须有括号），表示服务器没有 IPv6。界面和托盘不显示标记，协议后面写「仅 IPv4」。加上或去掉标记后，之前选的节点仍然认得。安卓端是同一条规则。
- 线上的 clash 模板用 fake-ip，节点收到的是域名，自己解析，所以平时不受影响。只有软件自己查到 IPv6 地址再去连时会失败。App 给内核加了 `sniffer`：只看目标是公网 IPv6 的连接，从 TLS、QUIC、HTTP 里读出域名再交给节点。对所有节点都生效，不看标记。
- 读不出域名的 IPv6 连接（例如游戏、部分聊天软件）在这类节点上仍然连不上。
- `.lan`、`.local`、`.home.arpa`、`.localdomain` 不给 fake-ip，用系统（局域网）的 DNS 解析。
- 没有加 `route-exclude-address`：Windows 上同网段的地址本来就不进虚拟网卡；排除 `10.x` 这类网段，会让校园网、公司网里的 DNS 查询绕过内核，国外网站可能解析到错误地址。
- 订阅里自己带了 `sniffer` 时不改动。

## 如果把这个项目备份到其他账号或位置

假设新账号叫 `NEWOWNER`：

1. **复制仓库**：本仓库，以及上表里的 `mihomo`、`RHCloud-service`、`sysproxy-rs`、`tauri-plugin-mihomo`、`tracing-estuary`、`muda`。所有分支和标签都要推，锁定的 commit 必须在某个分支上。
2. **复制 release 文件**：`RHCloud1/mihomo` 的 `v1.19.36`，`RHCloud1/RHCloud` 的 `build-deps`，`RHCloud1/RHCloud-service` 的 `v2.7.8`。release 不会跟着仓库一起复制，要单独下载再上传。
3. **改地址**：把下面文件里的 `RHCloud1` 换成 `NEWOWNER`：
   - `scripts/prebuild.mjs`（内核、规则、插件）
   - `scripts/service-release.mjs`（TUN 服务程序）
   - `Cargo.toml`、`src-tauri/Cargo.toml`（Rust 依赖）
   - `Cargo.lock`（只改 `source = "git+https://github.com/RHCloud1/..."` 这几行的地址，commit 不动）
   - `src-tauri/tauri.conf.json`（更新包签名公钥，一般不用改）
   - `README.md`（下载链接）
4. **RHCloud-service 那边也要改**，见它自己的 RHCLOUD-FORK.md。
5. **设置加密变量** `RHCLOUD_ENTRY`（见上），它不会跟着仓库复制。
6. 检查有没有漏改：`git grep -n -i rhcloud1`

客户端连接的面板域名（`src/rhcloud/domains.ts`）和发卡站地址（`src/rhcloud/request.ts`）和仓库位置无关，不用改。

## 升级 mihomo 内核

内核版本写死在 `scripts/prebuild.mjs` 里，不会自动跟随最新版。要升级时：

1. 把原作者的新分支和标签推到 `RHCloud1/mihomo`（不要用 GitHub 页面的 Sync fork）。
2. 从 MetaCubeX 下载新版 `mihomo-windows-amd64-v2-<版本>.zip`，核对 sha256 后上传到 `RHCloud1/mihomo` 的同名 release。
3. 修改 `META_VERSION`，提交后打包。

规则库要更新时，下载新文件替换 `build-deps` release 里的同名文件，并更新 `SHA256SUMS.txt`。

## 和 Clash Verge 新版本的关系

代码基线停在 v2.5.10，没有整体合并 v2.6.0（改动 474 个文件，和我们冲突 29 个，内容大多是我们已经替换掉的界面）。只挑了用得上的修复：

| 修复 | 来源 | 说明 |
|---|---|---|
| 节点测速超时自动重测一次 | `3eb6883e` | 原样 |
| 重复打开软件时不走系统代理去唤起已有窗口 | `a914a173` | 原样 |
| 订阅下载限制 4 MiB | `884aa246` | 原样 |
| REALITY `short-id` 像 `1234e123` 时不再被读成数字 | `87d9f959` + `a7981195` | 取最终结果，只改 `help.rs` |
| 普通 Windows 用户开不了开机自启 | `9c348647` | 自己写的精简版：计划任务创建失败时改写当前用户的启动项（`RHCloud Auto Launch`）；安装器清理部分照搬 |
| 不再打包 alpha 内核 | `70e55ee3` | 自己改的（v2.6.0 之后的开发分支）：安装包小约 25 MB，选过 alpha 的旧设置自动改回正式版，安装时清掉旧文件 |
| 测速的超时计时器用完就清掉；节点名和组名拼接后不会再撞到一起 | `59c42892` | 只取 `delay.ts` 部分 |

2026-12-24 检查过 v2.6.0 之后的 62 个开发提交，其余都是我们没用到的界面、Tailscale 和 macOS 部分，没有采用。

## 改动记录与回退

出问题时用 `git revert <提交>` 单独回退，再构建；不要用 `reset` / 强推。已知正常的基线：**v1.0.7**（提交 `addab0a9`）。

| 日期 | 提交 | 内容 | 状态 |
|---|---|---|---|
| 2026-12-22 | `807fb359` | mihomo 升级到 v1.19.35 | 已编译（运行 51188340129），未实测 |
| 2026-12-22 | `e91056d7` | 上表的 5 个修复 | 已编译（运行 51188340129），未实测 |
| 2026-12-22 | `d34578ab` | 1.0.8 界面动效，样式集中在 `src/rhcloud/motion.scss` | 已编译（运行 51188340129），未在 Windows 上看过 |
| 2026-12-24 | `989fdca5` | mihomo 升级到 v1.19.36，不再打包 alpha 内核，两处测速修复 | 已编译（运行 51743833484，测试版 v1.0.9），未实测 |
| 2026-12-24 | `77169211` | 专用入口、下载订阅先走专用入口、登录信息加密存储 | 已编译（运行 51743833484）；入口部分联网测过，Windows 上未实测 |
| 2026-12-24 | `5ff8061f` | 1.0.9 界面：套餐、账户、注册、礼品卡充值 | 已编译（运行 51743833484）；单元测试和页面截图检查过，Windows 上未实测 |
| 2026-12-25 | `d6a5819a` | 1.0.10：独立数据文件夹、去掉更新弹窗、安装界面图片、卸载时不再动 Clash Verge 的快捷方式和注册表 | 已编译（运行 51765365815，测试版 v1.0.10），Windows 上未实测 |
| 2026-12-25 | `5a55514b` | 1.0.10：专用入口 3 秒没收到完整回复就换新连接再要一次（下单等只能发一次的请求除外），日志会写订阅是不是从专用入口下载的、用了多久 | 已编译（运行 51765365815，测试版 v1.0.10），Windows 上未实测 |
| 2026-12-25 | `ce7e32f2` | 1.0.11：内核改名、安装时默认装好 TUN 服务。随后的提交给 TUN 网卡单独起名。配套 RHCloud-service 2.7.8，要一起回退 | 已编译（运行 51778103458，测试版 v1.0.11），用户实测没发现问题 |
| 2026-12-25 | `4e7f6c45`、`1e5dcc5b` | 1.0.12 正式版：节点测速测完一个显示一个；点左上角的图标和名称打开官网并自动登录；默认只出 `-s` 安装包，不带域名列表的下载代码 | 已编译（运行 51818067465，16 分钟，正式版 v1.0.12），类型检查和 87 个测试通过；新增的两处还没在 Windows 上看过 |
| 2026-12-26 | `266cd1c3`、`315cb03c`、`493fca72`、`7d5e51d9`、`9a1566d4` | 1.0.13：套餐和账户页 5 分钟内不重复请求；重置订阅或换套餐后自动更新；保存的密码被面板拒绝时回到登录页并说明原因（按「密码错误」「停止使用」判断）；同步失败可以打开官网提交工单 | 构建 51829569427；类型检查和 92 个测试通过，Windows 上未实测 |
| 2026-12-27 | `fae31a9d` | 1.0.14：还有完整月份时，首页一直有「进入下一个月 · 重置流量」按钮（面板的 MonthCycle 插件），确认后马上重置流量；流量没用完时先多问一次。随后的提交改成一直显示 | 类型检查和 97 个测试通过；Windows 上未实测 |
| 2026-12-29 | 本行所在的提交 | 专用入口和面板的域名可以跟着每周的域名检测结果更新，不用出新版；入口一次试两个名字 | 类型检查和 99 个测试通过；已编译（运行 52536138332，测试版 v1.0.15），Windows 上未实测 |
| 2026-12-29 | 本行所在的提交 | 忘记密码在客户端里完成（和注册同一个页面），不再打开网页；请求只发一次，没收到回应时用新密码登录一次来判断有没有改成 | 类型检查和 103 个测试通过；已编译（运行 52536138332，测试版 v1.0.15），Windows 上未实测 |
| 2026-12-29 | 本行所在的提交 | 1.0.15：名字带 `[v4]` / `[IPv4]` 的节点显示「仅 IPv4」；软件直接连 IPv6 地址时，内核改用域名交给节点；`.lan`、`.local` 等名字用局域网自己的 DNS | 用 mihomo 1.19.36 加虚拟网卡在 Linux 上测过；类型检查和 111 个前端测试通过；已编译（运行 52536138332，测试版 v1.0.15），Windows 上未实测 |
| 2026-12-29 | 本行所在的提交 | 应用内更新：设置里「检查更新」，有新版本时提示一次，下载后自动安装并重新打开；首页「进入下一个月」平时改成同步时间旁边的小链接，流量用完时仍是大按钮。1.0.16 正式版 | 类型检查和 118 个前端测试通过，签名用官方 minisign 核对过；已编译（运行 52562497938，正式版 v1.0.16），线上的签名用安装包里的公钥核对过；Windows 上还没实测更新过程 |
| 2026-12-30 | 本行所在的提交 | 「进入下一个月」只在已用流量超过 80% 时显示，没到时也不向面板查询（`runsLow`，安卓同名同规则） | 类型检查和 119 个前端测试通过；随 1.0.17 编译 |
| 2026-12-30 | 本行所在的提交 | 工单改成软件里直接提交和回复（`src/rhcloud/tickets.ts`、`ticket-model.ts`），去掉「网页版用户中心」一行，官网从左上角 logo 进；订单记录点「查看」才展开；「重置订阅」改名「重置订阅链接」；注册时邮箱已存在会提示直接登录或重设密码（按面板的提示文字识别）；更新时下载域名都失败的话，改从专用入口下载，仍然核对签名 | 类型检查、lint 和 119 个前端测试通过，界面用模拟数据看过；已编译（运行 52608383870，正式版 v1.0.17） |
| 2027-01-01 | 本行所在的提交 | 购买礼品卡的窗口里可以直接看「如何购买 USDT」的视频（见上面「软件内的教程视频」），安卓端同步 | 已构建测试版 1.0.18（53156636264）；类型检查和单元测试见提交说明 | `git revert` |
| 2027-01-02 | 本行所在的提交 | 购买礼品卡的窗口里可以「打开欧易」「打开币安」，没有套餐也能用（见上面「打开欧易和币安」），安卓端同步 | **未构建，Rust 未编译**；内核配置和浏览器代理用真实程序试过，前端类型检查、单元测试通过 | `git revert` |

- 1.0.8 的三个提交互不依赖，可以单独回退。
- 1.0.9 的界面依赖它前一个提交：要回退 `77169211`，先回退 `5ff8061f`。
- 从 1.0.9 退回 1.0.8 要重新登录一次，旧版读不了加密的登录信息。
- 从 1.0.10 退回 1.0.9 也要重新登录一次，登录信息已经搬到新文件夹。
