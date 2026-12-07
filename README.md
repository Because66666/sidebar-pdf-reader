# Sidebar PDF Reader

> 在 Obsidian 右侧边栏阅读 PDF 的插件。Obsidian 启动后自动在右侧边栏显示居中的「选择 PDF 文件」入口（配一个微笑图标）；打开 PDF 后可以缩放、连续滚动翻页、输入页码跳转，并会在下次启动时按绝对路径恢复上次打开的 PDF、页码和缩放比例。

<p align="center">
  <img src="assets/preview-empty.png" width="320" alt="空状态：微笑图标与选择 PDF 按钮" />
  <img src="assets/preview-reading.png" width="320" alt="阅读中：工具栏、页码与缩放" />
</p>

左：启动后的空状态；右：打开 PDF 后的阅读界面。

## English

Sidebar PDF Reader lets you read PDF files in Obsidian's right sidebar. When Obsidian starts, the sidebar shows a centered empty state with a smile icon and a "Select PDF" button. You can open a local PDF, pick one from your vault, or drag a PDF into the sidebar. The reader supports continuous vertical scrolling, previous and next page navigation, page-number jumps, fit-to-width layout, and zoom from 50% to 400% with the toolbar or Ctrl/Cmd + mouse wheel.

On startup, the plugin reopens the last PDF by its absolute path and restores the last page and zoom. This works for both vault files and PDFs outside the vault. If the file is no longer at that path, it falls back to the selection screen.

To install manually, copy <code>manifest.json</code>, <code>main.js</code>, and <code>styles.css</code> into <code>.obsidian/plugins/sidebar-pdf-reader/</code> and enable the plugin in Obsidian's community plugin settings. The plugin requires Obsidian 1.11.4 or later. The Chinese sections below contain detailed usage, development instructions, and known limitations.

## 功能特性

- **启动即用**：插件加载时在右侧边栏打开阅读器，空状态居中显示 Lucide 微笑图标和主按钮。
- **恢复上次阅读**：重新启动 Obsidian 时按绝对路径自动打开上次打开的 PDF（库内、库外均可），同时恢复页码和缩放比例；如果文件已经不在原来的路径，则回到选择界面。
- **多种打开方式**：
  - 「选择 PDF 文件」打开系统文件选择器；
  - 「从库中选择」打开库内 PDF 搜索面板；
  - 把 PDF 文件直接拖进侧边栏；
  - 在文件列表中右键 PDF，选择「在侧边栏中打开」；
  - 命令面板中的「打开 PDF 阅读侧边栏」与「从库中选择 PDF 并在侧边栏打开」。
- **连续滚动翻页**：所有页面按纸张卡片纵向排列，上下滚动自然翻页；工具栏提供上一页 / 下一页。
- **页码跳转**：页码输入框随滚动同步更新，输入页码后回车即可跳转。
- **缩放**：50%–400%；工具栏放大 / 缩小按钮、点击百分比恢复适应宽度、Ctrl 或 Command + 滚轮缩放。
- **适应宽度**：100% 表示页面宽度贴合侧边栏；拖动调整侧边栏宽度时自动重排。
- **高清渲染**：Canvas 按设备像素比放大绘制（上限 2 倍），高分屏下文字清晰。
- **页面虚拟化**：只渲染视口附近页面，离开视口的页面释放 Canvas，长文档不会无限占用内存。
- **主题适配**：跟随 Obsidian 浅色 / 深色主题；卡片式布局，无实线分割。
- **错误提示**：损坏、无效或加密的 PDF 显示可读错误和「重新选择」按钮。

## 安装

### 方式一：手动安装构建产物

1. 在库根目录下创建目录：<code>.obsidian/plugins/sidebar-pdf-reader/</code>
2. 把本文件夹中的以下三个文件复制进去：
   - <code>manifest.json</code>
   - <code>main.js</code>
   - <code>styles.css</code>
3. 打开 Obsidian：设置 → 第三方插件 → 关闭安全模式（或启用社区插件）→ 在已安装插件中启用 **Sidebar PDF Reader**。
4. 启用后右侧边栏会自动出现 PDF 阅读器；如果没出现，点击左侧功能区的书本图标，或执行命令「打开 PDF 阅读侧边栏」。

> 插件 id 是 <code>sidebar-pdf-reader</code>，安装目录名必须与之一致，否则 Obsidian 不会加载。

### 方式二：一键安装脚本

在插件目录中打开 PowerShell：

~~~powershell
./install.ps1 -Vault "D:\path\to\your\vault"
~~~

脚本会把 <code>manifest.json</code>、<code>main.js</code>、<code>styles.css</code> 复制到目标库的 <code>.obsidian/plugins/sidebar-pdf-reader/</code>，然后按提示在 Obsidian 中启用即可。

### 方式三：从源码构建

~~~powershell
npm install
npm run build
~~~

构建会先做 TypeScript 严格类型检查，然后用 esbuild 生成压缩后的 <code>main.js</code>。开发时可以用：

~~~powershell
npm run dev
~~~

它会监听源码并自动重建；在 Obsidian 中禁用 / 启用插件即可加载新代码。

## 使用说明

1. 启动 Obsidian，右侧边栏显示空状态卡片。
2. 点击「选择 PDF 文件」选本地文件，或点击「从库中选择」挑选库内 PDF；也可以直接拖入。
3. 打开后：
   - 在页面上滚动即可上下翻阅；
   - 用工具栏上下箭头整页跳转，或在页码框输入数字后回车；
   - 用放大 / 缩小按钮缩放；点击百分比回到适应宽度；
   - 按住 Ctrl 或 Command 滚动鼠标滚轮也可缩放；
   - 点击右上角文件夹按钮可以换一个 PDF；点击叉号清空当前文档并回到选择页。
4. 关闭侧边栏标签不会卸载插件；下次启动会自动恢复上次打开的 PDF、页码和缩放。

## 快捷键

| 操作 | 快捷键 |
| --- | --- |
| 上一页 / 下一页 | PageUp / PageDown |
| 放大 | + 或 = |
| 缩小 | - |
| 恢复适应宽度 | 0 |
| 跳转页码 | 在页码框中输入数字后按 Enter |
| 缩放 | Ctrl / Command + 鼠标滚轮 |
| 关闭输入 | Esc（页码框内） |

普通方向键、触控板滚动保持系统默认的平滑滚动行为。

## 实现说明

- 使用 Obsidian 公开 API <code>loadPdfJs()</code> 取得主程序内置的 PDF.js，不额外打包 pdf.js 或 worker，插件体积小（构建后约 30 KB）。
- 打开任何 PDF 时记录其**绝对路径**、页码和缩放比例，保存在插件 <code>data.json</code>；重启后先校验文件是否存在，再读取并恢复。
- 库内文件通过 <code>vault.readBinary()</code> 读取；库外文件在桌面端通过 Node <code>fs</code> 读取。文件对象取绝对路径时优先用 <code>File.path</code>，新版 Electron 已移除该属性，则退回 <code>electron.webUtils.getPathForFile()</code>。
- 使用 <code>ItemView</code> + <code>registerView</code> 注册侧边栏视图；<code>ensureSideLeaf(type, "right", ...)</code> 在右侧创建 / 复用视图。
- 启动自动打开时通过 <code>active: false</code> 避免抢焦点，并在打开后恢复之前的活动叶节点。
- 文件读取通过 <code>vault.readBinary()</code> 或浏览器 <code>File.arrayBuffer()</code>，只读，不修改 PDF。
- 每页先建立固定宽高比的占位框；<code>IntersectionObserver</code> 在视口上下各 800px 内触发渲染，离开后取消渲染并释放画布。
- 缩放按当前页的相对滚动位置做锚定，重排后仍停在原来的阅读位置。
- 使用 <code>ResizeObserver</code> 监听侧边栏宽度变化，并做了延迟重测，避免侧边栏刚显示时宽度为 0 导致页面过窄。
- 所有图标通过 Obsidian 的 <code>setIcon()</code> 使用内置 Lucide 图标（smile、file-up、library、chevron-up、chevron-down、zoom-in、zoom-out、move-horizontal、alert-circle 等）。

参考文档：

- [Obsidian Views](https://docs.obsidian.md/Plugins/User+interface/Views)
- [Obsidian Manifest](https://docs.obsidian.md/Reference/Manifest)
- [Obsidian API（loadPdfJs / ensureSideLeaf）](https://docs.obsidian.md/Reference/TypeScript+API/Plugin)
- [PDF.js](https://mozilla.github.io/pdf.js/)

## 目录结构

~~~text
60-ObsidianPDF侧边栏阅读插件/
├── manifest.json              Obsidian 插件清单
├── main.js                    构建产物（Obsidian 实际加载）
├── styles.css                 侧边栏样式
├── versions.json              版本与最低 Obsidian 版本
├── src/
│   ├── main.ts                插件入口：注册视图、命令、菜单、启动恢复
│   ├── view.ts                ItemView：空状态、工具栏、拖拽、文件选择
│   ├── reader.ts              PDF.js 加载、页面虚拟化、缩放、滚动与页码
│   └── source.ts              绝对路径解析、库内/库外文件读取
├── assets/
│   ├── preview-empty.png      空状态预览图
│   └── preview-reading.png    阅读界面预览图
├── install.ps1                安装到指定库的脚本
├── package.json
├── package-lock.json
├── tsconfig.json
├── esbuild.config.mjs
├── LICENSE
└── README.md
~~~

## 已知限制

- **没有文本层**：当前实现只把页面绘制到 Canvas，因此不能选中文字、复制、搜索、跳转目录或点击 PDF 内部链接。这是为了把需求聚焦在「侧边栏阅读 + 缩放 + 滚动翻页」。
- **加密 PDF**：检测到密码保护时会提示，但暂不支持输入密码。
- **中文字体**：依赖 PDF 内嵌字体或 Obsidian 自带的 PDF.js 字体资源；极少数未嵌入中文字体的 PDF 可能显示异常。
- **单个阅读视图**：一个侧边栏只维护一个 PDF；重新打开会替换当前文档。
- **不记录页内滚动位置**：恢复时跳到该页顶部；页码和缩放比例会保存并重放。
- **移动端不恢复库外 PDF**：移动端拿不到文件绝对路径，只有库内 PDF 能按库内路径恢复；桌面端支持任意绝对路径。
- **移动端**：清单中 <code>isDesktopOnly</code> 为 <code>false</code>，但当前只在 Windows 桌面端实测，移动端未验证。
- **PDF.js 版本**：由 Obsidian 主程序提供，版本随 Obsidian 更新，个别新语法页面可能受宿主 PDF.js 能力限制。

## 验证记录

### 1.0.5

- `npm run build`（TypeScript 严格类型检查 + esbuild 生产构建）通过，构建产物约 30 KB。
- `source.ts` 的路径归一化、库内相对路径换算、库内 / 库外文件读取、缺失文件返回 null 等断言在 Node 环境下全部通过。
- 启动恢复涉及 Obsidian 视图生命周期，无法用 Node 完整模拟；安装 1.0.5 后需在实机确认一次「关闭并重开 Obsidian 自动回到上次页与缩放」。

### 1.0.4

在 **Obsidian 1.15.1 / Windows 11 / Electron 43.8.9 / Chrome 150** 的独立测试库中验证：

- 启动后自动打开右侧边栏，空状态居中显示微笑图标与按钮；
- 通过库内打开、拖拽本地文件两种方式打开 8 页 A4 中文 PDF；
- 连续滚动到第 8 页，页码输入框同步为 8；
- 上一页 / 下一页、页码输入跳转、适应宽度、按钮缩放、Ctrl + 滚轮缩放；
- 缩放后画布重绘、横向滚动出现、当前页相对位置保持；
- 拖动侧边栏宽度后页面宽度自动重排；
- 深色 / 浅色主题切换正常；
- 8 页文档只保留 4 个 Canvas（视口附近页面），离开视口释放；
- 打开无效 PDF 时显示「文件不是有效的 PDF」错误卡片与重新选择按钮。

## 更新记录

### 1.0.5

- 无论通过库内选择、文件右键、本地文件选择器还是拖拽打开 PDF，都记录其绝对路径。
- 重启 Obsidian 时按绝对路径恢复上次打开的库内或库外 PDF，并同时恢复页码与缩放比例。
- 文件不在原来的路径时静默回到选择界面，不再打开错误的文件；记录会保留，外接盘重新挂载后仍可恢复。
- 修复启动恢复时侧边栏视图可能尚未完成初始化、导致恢复被跳过的问题。
- 拖拽 <code>file://</code> 链接或绝对路径时可以直接打开库外 PDF。
- 兼容 1.0.4 保存的库内相对路径记录。

### 1.0.4

- 记住上次从库中打开的 PDF 路径和页码；Obsidian 重新启动时自动恢复。
- 如果文件已被移动或删除，自动清除记录并回到选择界面。
- 本地文件选择器/库外文件不会恢复，因为没有稳定的库内路径。
- 关闭当前 PDF 时会清除恢复记录。

### 1.0.3

- 修复社区审查中的 Error：使用 <code>setCssStyles</code> 替代直接写 <code>element.style</code>。
- 使用 Obsidian 的 <code>createDiv</code> / <code>createEl</code> 替代 <code>document.createElement</code>。
- 移除 CSS 中的 <code>!important</code>、重复的 <code>align-items</code>。
- 使用 <code>getMostRecentLeaf()</code> 替代已弃用的 <code>activeLeaf</code>。
- 补充英文 README 说明，满足社区目录的英文描述要求。
- 为 <code>loadPdfJs()</code> 补充类型，移除 <code>any</code> 相关 lint 警告。

### 1.0.2

- 将社区目录描述改为英文短句，符合 Obsidian 社区目录的长度、句号和大小写规范。

### 1.0.1

- 移除 PDF 页面上用于无障碍的 <code>aria-label</code>，避免鼠标悬停页面时出现「第 N 页」悬浮气泡。
- 同时移除阅读区域的 <code>aria-label</code>，避免空白区域出现「PDF 阅读区域」提示。

### 1.0.0

- 首个版本：侧边栏 PDF 阅读、选择文件、缩放、连续滚动翻页、页码跳转、虚拟化渲染。

## License

MIT，见 [LICENSE](LICENSE)。
