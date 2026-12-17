# 打包依赖备份

打包时下载的所有东西都放在 RHCloud1 下面，原作者删库也能照常打包。

| 用途 | 来源（原作者） | RHCloud1 备份 | 当前版本 |
|---|---|---|---|
| mihomo 内核（正式版） | MetaCubeX/mihomo | 源码 fork `RHCloud1/mihomo`，安装包用的文件在它的 release `v1.19.34` | v1.19.34 |
| mihomo 内核（alpha 版，安装包里也带） | MetaCubeX/mihomo Prerelease-Alpha | `RHCloud1/mihomo` release `alpha-148bb6b` | alpha-148bb6b |
| 规则库 country.mmdb、GeoLite2-ASN.mmdb、geosite.dat、geoip.dat | MetaCubeX/meta-rules-dat | `RHCloud1/RHCloud` release `build-deps` | 2026-12-17 存档 |
| enableLoopback.exe | Kuingsmile/uwp-tool | `RHCloud1/RHCloud` release `build-deps` | 2026-12-17 存档 |
| NSIS 服务插件 | nsis.sourceforge.io | `RHCloud1/RHCloud` release `build-deps` | 1.30 |
| TUN 服务 | clash-verge-rev/clash-verge-service-ipc | `RHCloud1/RHCloud-service` | v2.7.7 |
| Rust 依赖 sysproxy、tauri-plugin-mihomo、tracing-estuary、muda | clash-verge-rev、Tunglies、wonfen | `RHCloud1/sysproxy-rs`、`tauri-plugin-mihomo`、`tracing-estuary`、`muda`（fork） | 固定 commit，见 `Cargo.toml` |

文件校验值在 `build-deps` release 的 `SHA256SUMS.txt`。两个内核 zip 的 sha256 与原作者 release 公布的一致。

npm、crates.io 上的普通依赖走官方仓库，不另外备份。

## 升级 mihomo 内核

内核版本写死在 `scripts/prebuild.mjs` 的 `META_VERSION` / `META_ALPHA_VERSION`，不会自动跟随最新版。要升级时：

1. 同步 fork：`git push` 原作者的新分支和标签到 `RHCloud1/mihomo`（不要用 GitHub 页面的 Sync fork）。
2. 从 MetaCubeX 下载新版 `mihomo-windows-amd64-v2-<版本>.zip`，核对 sha256 后上传到 `RHCloud1/mihomo` 的同名 release（alpha 用 `alpha-<commit>` 作 release 名，target 指向该 commit）。
3. 修改 `META_VERSION` / `META_ALPHA_VERSION`，提交后打包。

规则库要更新时，下载新文件替换 `build-deps` release 里的同名文件，并更新 `SHA256SUMS.txt`。
