# LazyPoe2 繁体中文适配验收文档（国际服专用）

基线版本：`0.3.26`（上游 `andyanthoine/LazyPoe2`，适配仓库 `chenluermax/LazyPoe2-zh`，已作为上游的 GitHub fork 维护）

本次目标：在 **国际服客户端 + 繁体中文（正體中文）游戏语言** 下，能够读取繁体中文物品文本、查国际服物价、使用繁体中文界面与 OCR 屏幕读取；交易站、交易所和 poe.ninja 均只连接国际服。

## 1. 结论摘要

- **交易站固定国际服**：搜索使用 `https://www.pathofexile.com/trade2/search/poe2`，通货交易使用 `https://www.pathofexile.com/trade2/exchange/poe2`，价格来自 poe.ninja 的国际服 PoE2 经济数据；运行时代码不包含 `pathofexile.tw`。
- **台服站逻辑已切掉**：`src-tauri/src/trade.rs`、`src-tauri/src/trade_session.rs` 保持上游国际服实现；`scripts/build-zh-data.mjs` 不再从 `pathofexile.tw` 拉取数据；仅保留构建期第三方数据库 `poe2db.tw`（游戏词缀权重/精髓数据），它不是台服交易站。
- **中文文本先规范化再查询**：繁中基底、传奇名、物品类别、词缀文本先映射为英文规范名与官方 trade stat ID，再拼装国际服查询 URL。
- **同译词缀不会静默选错**：`zh.toEnglishAll` 保留 83 组「同一繁中文本对应多个英文词缀」的候选；交易查询会把同符号的候选 ID 以 `count / min 1` 的 OR 条件一起搜索（其中 25 组的 trade ID 签名不同）。
- **不发送未翻译中文**：若未来出现未映射的基底或传奇名，查询构造会跳过中文 `type` / `name` 字段，避免向国际服 API 发送非法中文查询。
- **界面与 OCR**：界面语言可选「正體中文」；繁中词典 792 键、占位符与法文词典完全对齐；OCR 在界面语言为 `zh` 时使用 `zh-Hant-TW` 等繁体引擎，缺少 OCR 语言包时返回明确错误，不再静默回退。

## 2. 数据覆盖与人工清单

由 `node scripts/build-zh-data.mjs --check` 生成并校验：

| 项目 | 覆盖 | 说明 |
|---|---:|---|
| 模组使用的 stat key | **821 / 821** | 0 缺失；含 30 个位置占位 `#{n}` 模板 |
| 人工补充表 `scripts/zh-stat-overrides.json` | **88 条** | 已全部写入并校验占位符数量；**当前不需要再补充** |
| `toChinese` / `toEnglish` | 4393 / 4462 | 英文词缀 ↔ 繁中词缀 |
| 同译候选 `toEnglishAll` | 83 组 | 25 组 trade ID 签名不同，交易查询全部以 OR 搜索 |
| 基底 `bases` | **1841 / 1869** | 28 个已知缺失，见下 |
| 交易基底 `tradeBases` | **1772 / 1772** | 国际服交易站基底全部覆盖 |
| 所需名称 `names` | **2479 / 2507** | 28 个已知缺失，见下 |
| 英文传奇名 `englishNames` | 526 | 中文传奇名反查英文规范名 |
| 物品类别 `itemClasses` / `classNames` | 88 / 90 | 含「通貨」「可堆疊通貨」「手套」「項鍊」「換界石」等 |
| 地图摘要属性 `properties` | 77 | 换界石/碑牌摘要标签 |

### 28 个已知缺失（无需人工补充）

- 26 个上游未完成占位基底：`[DNT] ...`（24 个）与 `[DNT-UNUSED] ...`（2 个）。
- 2 个特殊/占位基底：`Temporal Blade`、`Primordial Blade`。
- 以上均不在国际服交易基底 `tradeBases`（1772/1772）中，因此不影响正常物品查价。
- 仅存在于名称表的 `Bloodstone of Sevira` 已通过内置覆盖补为「瑟薇拉的血石」。

### 上游数据本身的限制（非适配遗漏）

- 9 条 `toChinese` 模板在所有来源中仍为英文（例如 `Conduit`、`Heartstopper`、`Oasis`、`DNT-UNUSED ...`），对应游戏/官方数据本身尚无繁中文本；中文界面下会原样显示英文。
- 821 个使用中的 stat key 中有 59 个在官方 trade API 的静态数据中缺少可直接查询的筛选 ID（例如 `Loads 2 additional bolts`、`+1 Charm Slot`、`Immune to Maim`）。它们与国际服英文客户端的行为一致，会进入 `unknown` 列表，不会被伪装成错误 ID 发送。

## 3. 自动化验收结果

在仓库根目录执行：

```bash
npm test                 # Vitest：前端解析 / 交易 / 市场 / 地图 / OCR / i18n
npx vue-tsc --noEmit     # 类型检查
npm run build            # Vite 生产构建
npm run data:zh:check    # 繁中数据完整性与覆盖率校验
git diff --check         # 空白/补丁格式检查
```

Rust 侧在 Windows 上由 GitHub Actions 执行：

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets
```

本次代码改动覆盖的自动化检查点：

- 解析：稀有/魔法/传奇/通货/可堆叠通货/换界石、品质、需求、堆叠数、物品等级、已污染/已汙染、未鉴定（含全角括号）、已破裂/已亵渎/已工艺/附魔、符文、赋予技能、武器 DPS 区间「到/至」、防御值。
- 剪贴板入口：识别 English `Item Class:`、Français `Classe d…`、繁體中文 `物品種類`/`物品類別`（含 BOM、零宽空格、前导空白与简体备用 `物品种类`/`物品类别`），避免繁中物品被误判为「不是物品」。
- 词缀反查：位置占位、`無法變動的值` 后缀、`reduced/less` 反向映射、按基底可生成词缀池解析阶级（如 `Utility Wraps` 的 `Minstrel's / Unreal / Cherub's`）。
- 交易：中文基底/类别/传奇名/词缀 -> 英文规范名/官方 stat ID；同译多 ID OR 查询；未映射中文名称拦截；查询 URL 仅国际服且不含中文。
- 市场：中文通货名 -> `data.exchange` ID -> 国际服 exchange URL；poe.ninja 国际服价格。
- 地图检查：中文词缀 key、摘要标签、标记持久化；交易检索结果列表中文词缀的行评分。
- OCR：中文骨架化、全角数字、`～`/`到`/`至` 区间、中文混合多行词缀、中文名称（含 `3個` 堆叠）、价格标签、Well of Souls / Runeshape tome。
- 界面：792 键与法文词典对齐、占位符一致、通货提示消息、货币名、已保存装备中文传奇名、词缀 tooltip。

## 4. Windows 真机人工验收清单

预计耗时：约 **20–30 分钟**（含安装 OCR 语言包与 10 类物品抽样）。建议在完成 GitHub Actions 构建后，用 Windows 真机逐项勾选。

### 4.1 环境准备

- [ ] Windows 10/11 x64，Path of Exile 2 **国际服**，游戏语言设为 **正體中文**。
- [ ] 安装 Windows 繁体中文 OCR：`设置 → 时间和语言 → 语言和区域 → 添加语言 → 中文(繁體，台灣) → 语言选项 → 可选功能 → 光学字符识别`，装完重启应用。
- [ ] 启动应用，`选项 → 语言` 设为 **正體中文**（若 Windows 是英文而界面设为 `auto`，OCR 会按 Windows 语言选英文引擎；跑中文 OCR 时请显式选「正體中文」）。
- [ ] 国际服交易站在浏览器中已登录（如需藏身处访问/卖家列表）。

### 4.2 剪贴板物品解析（Alt + V / Alt + F）

- [ ] **繁中稀有装备**（例：手套）：基底、类别、词缀阶级、可用词缀列表正确；`Alt + F` 显示行值与区间。
- [ ] **手动查价**：按 `Alt + F` 打开查价面板后不会自动请求交易站；不点「搜尋價格」时无报价、无请求；点击「搜尋價格」后才显示结果；切换物品后旧结果被清空。
- [ ] 打开「Trade site ↗」，地址以 `https://www.pathofexile.com/trade2/search/poe2/` 开头；把 `?q=` 解码后确认：
  - [ ] `type` 为英文基底（或按类别搜索），`query.name` 为英文传奇名；
  - [ ] `stats` 中为 `explicit.stat_*` / `implicit.stat_*`，不含中文字符；
  - [ ] 页面返回国际服真实报价。
- [ ] **同译词缀**：装备带「增加 X% 暈眩累積」或类似同译词缀时，解码 `q` 可见 `type: "count", value: { min: 1 }` 的 OR 组，且包含对应多个 stat ID。
- [ ] **繁中传奇装备**：名称/基底/类别正确；查询使用英文传奇名；「这是我的装备」保存后，主界面与设置页仍显示繁体中文传奇名，不退回英文。
- [ ] **魔法装备 / 武器**：物理、元素、混沌伤害区间（「到」「至」）解析正确，DPS 与 20% 品质物理 DPS 数量级合理。
- [ ] **通货 / 可堆叠物品**（崇高石、神聖石、瑟薇拉的血石等）：poe.ninja 国际服价格、近 7 天趋势、每小时成交量正确；`Alt + F` 后点击「搜尋價格」，卖家列表加载自国际服 exchange，货币名称显示繁体中文。
- [ ] **换界石 / 碑牌**：地图检查列出中文词缀，摘要标签与标记（无法通关/危险/想要）可用，重新复制同一地图后标记仍在。
- [ ] **状态行**：已污染 / 已汙染、已複製、圣化的、未鑑定（半角与全角括号）、已破裂/已亵渎/已工艺均能识别。
- [ ] **英文/法文回归**：切回 English / Français 客户端复制同一类物品，解析与查价不回归。
- [ ] **未知基底保护**：若未来版本出现未翻译的新基底，打开 Trade site 时 URL 不包含中文参数，应用不崩溃。

### 4.3 OCR 屏幕读取（Alt + B）

- [ ] 打开 **Runeshape tome**，按 `Alt + B`：中文符文名称旁显示 poe.ninja 国际服价格标签；翻页后标签跟随，关闭后自动消失。
- [ ] 对已检查过的中文物品打开 **Well of Souls**，按 `Alt + B`：三个选项旁显示对应阶级标签。
- [ ] 在仅有简体中文/英文 OCR 语言包的机器上测试：界面语言为「正體中文」时应显示「缺少繁体中文 OCR」的明确提示，不静默返回错误结果。
- [ ] 价格标签自动重读、停止后不持续占用 CPU（观察任务管理器）。

### 4.4 构建与发布

- [ ] GitHub Actions `CI` 工作流在 Windows 上通过：前端测试/构建、`cargo test`、`cargo clippy`。
- [ ] GitHub Actions Windows 构建工作流成功产出构建产物（见 `.github/workflows/build-windows.yml`）。
- [ ] 如需启用应用内自动更新：本仓库 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey` 需替换为你自己生成的 Tauri 签名公钥，并在 Actions/发布环境中配置对应私钥 `TAURI_SIGNING_PRIVATE_KEY`；不要沿用上游签名公钥。

### 4.5 出错时导出日志

应用内置两条排障通道，均在 `选项 → 关于/About`：

1. **普通日志**：点击「打开日志 / Open the log」，查看 `lazypoe2.log` 或直接点「复制诊断信息 / Copy diagnostic info」。普通日志不保存任意剪贴板原文，只记录剪贴板长度、行数和错误原因。
2. **问题记录**：在「记录一个问题 / Record a problem」区域点击「开始记录 / Start recording」，回到游戏复现问题，再回来点「停止记录 / Stop the recording」，然后点「复制报告 / Copy the report」或「打开报告 / Open the report」。记录显式开启时才会保存：
   - 被拒绝的剪贴板原文（最多 8000 字符，位于 `[copy] rejected clipboard text`）；
   - 成功读取的道具文本（`[copy] item text received`）；
   - OCR 读到的各行文本（`[ocr] screen read` / `[ocr] read again`）；
   - 快捷键、游戏窗口、交易查询与浮层显示情况。

若仍出现 `The game copied something that isn't an item's text (475 characters)`，请先开启「开始记录」后复现一次，把报告里的 `[copy] rejected clipboard text` 段落（或把游戏内 `Ctrl+C` 的原文）贴出来即可定位新的格式差异。分享前可先阅读报告内容。

## 5. 数据来源与许可

- [RePoE PoE2](https://github.com/poe2/RePoE) / [repoe-fork](https://repoe-fork.github.io/poe2/)：基础物品、词缀定义（数据来源于游戏文件）。
- [poe2db](https://poe2db.tw/)：精髓与词缀生成权重（仅在数据构建期读取，应用运行时不会访问）。
- [Sidekick](https://github.com/Sidekick-Poe/Sidekick)：繁体中文物品/基底/词缀/类别/属性名称（MIT）。
- [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2)：繁体中文词缀与物品名称补充（MIT）。
- 官方国际服 Trade API：`https://www.pathofexile.com/api/trade2/data/*` 与 `www.pathofexile.com/trade2/*`；poe.ninja PoE2 经济 API 用于国际服价格。
- 本项目沿用上游 `GPL-3.0` 许可；Path of Exile 为 Grinding Gear Games 的商标，本项目与 GGG 无关联。
