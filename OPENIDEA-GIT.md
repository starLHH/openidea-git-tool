# OpenIDEA Git

OpenIDEA Git 使用 OpenIDEA 的主题、项目树、提交窗口、Git 日志、差异查看器和编辑器。选择的本地目录会记为受信任项目。打开项目时左侧展开提交窗口，按仓库列出变更。点击仓库行或行尾的 Git 图标，在编辑区查看该仓库的提交图，并可从顶部按分支筛选。点击变更文件，在编辑区预览差异。每个仓库有自己的提交消息草稿。

- `Alt+0` 打开提交窗口。
- `Alt+9` 打开 Git 日志，切换仓库后显示该仓库的分支和提交。
- `Ctrl+Shift+F` 搜索项目内的文件内容。
- `Ctrl+S` 保存当前文件。
- `Alt+F12` 打开内置终端。在项目文件树、提交面板或 Git 日志中右键，可在资源管理器定位文件，或在目标目录打开终端。

Git 模式关闭项目文件和符号索引，以及语言服务器。全局文本搜索按需读取工作区文件，也能搜索已打开文件中的修改。Git 日志使用自己的缓存。

## Windows 构建

需要 Git for Windows、WebView2、Visual Studio C++ Build Tools、Rust 1.97 或更新版本、Node.js 22.22.2 或更新版本及 pnpm 11。

```powershell
pnpm install --frozen-lockfile
node scripts/git-workbench.ts build
```

打开 `target/git-workbench/OpenIDEA-Git-Slim.exe`。旁边的 `openidea.properties` 把配置、数据及日志放进同目录下的 `data` 文件夹。构建使用面向体积的 Release 配置，只注册 Git、文件、编辑、搜索、终端及界面所需的后端命令，并省去 Wasm 插件编译器。构建脚本在支持的 NTFS 卷上使用 Windows 的 LZX 压缩，以降低便携版的磁盘占用。

开发时可以运行 `node scripts/git-workbench.ts dev`。
