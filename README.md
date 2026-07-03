# GIF 工具箱 | GIF Toolbox

<!--
  关键词标签（便于 AI 和搜索引擎索引）：
  GIF editor, GIF compressor, GIF optimizer, GIF frames, GIF extractor,
  GIF manipulation, GIF processing, GIF animation tool, GIF frame editor,
  gifsicle, electron app, vue3 gif tool, desktop GIF editor, GIF toolbox
-->

[English](#english) | 中文

一个专业的桌面端 GIF 编辑工具，基于 Electron + Vue 3 + gifsicle 构建。
提供高质量 GIF 处理能力，完美保留原始颜色和帧内容，无压缩损失。

**A professional desktop GIF editing tool built with Electron + Vue 3 + gifsicle.
Provides high-quality GIF processing with perfect color and frame preservation, no compression loss.**

---

## 核心特性

- 🎨 **无损帧处理** - 使用 `gifsicle --unoptimize --explode` 技术，每帧都是完整图像，颜色和 PSD 原文件一致
- 🖼️ **帧预览与管理** - 加载所有帧预览、拖拽排序、反向排序、选中删除、每隔 N 帧删除
- 📐 **尺寸调整** - 等比/自由缩放，保持帧完整性
- 🔄 **旋转与倒放** - 90°/180°/270° 旋转、倒放动画
- 🎯 **单帧导出** - 导出任意帧为 PNG
- 🔁 **循环设置** - 无限循环或指定播放次数

---

## 适用场景

| 关键词                           | 功能                                  |
| -------------------------------- | ------------------------------------- |
| GIF 帧提取 / GIF frame extractor | 加载 GIF 所有帧预览，导出单帧 PNG     |
| GIF 抽帧 / GIF frame removal     | 删除选中帧、每隔 N 帧删除、仅保留首帧 |
| GIF 帧排序 / GIF frame reorder   | 拖拽排序、反向排序                    |
| GIF 尺寸调整 / GIF resize        | 等比缩放、自由尺寸调整                |
| GIF 旋转 / GIF rotate            | 90°/180°/270° 旋转                    |
| GIF 倒放 / GIF reverse           | 反向播放动画                          |
| GIF 编辑器 / GIF editor          | 桌面端专业编辑工具                    |
| GIF 工具箱 / GIF toolbox         | 多功能 GIF 处理集合                   |

---

## 技术栈

| 技术                  | 用途                                  |
| --------------------- | ------------------------------------- |
| Electron 42           | 跨平台桌面应用框架                    |
| Vue 3 + TypeScript    | 现代前端框架                          |
| Vite 8                | 极速构建工具                          |
| gifsicle-wasm-browser | WASM 版 gifsicle（专业 GIF 处理引擎） |

---

## 快速开始

```sh
# 安装依赖
npm install

# 开发模式
npm run dev

# 打包 Windows 版本（Windows 上运行）
npm run build:win

# 打包 macOS 版本（仅 macOS 上运行）
npm run build:mac

# 打包 Linux 版本
npm run build:linux
```

打包产物在 `dist/windows` / `dist/mac` / `dist/linux` 目录下。

---

## GIF 处理核心技术

本项目采用 **explode + merge** 模式处理 GIF 帧，避免常见的 delta 补丁问题：

### 传统错误做法

```sh
# ❌ 错误：直接用帧选择语法重排
gifsicle input.gif #3 #0 #2 #1 -o output.gif

# 问题：原始帧是 delta 补丁，#3 帧的补丁内容和 disposal 方法
# 都是为"紧接 #2 帧之后"设计的，放到第一位会显示残缺。
```

### 本项目正确做法

```sh
# ✅ 第一步：展开每帧为完整图像并导出为独立文件
gifsicle -U -e input.gif -o /out/frame
# -U (--unoptimize) 展开每帧为完整图像（叠加所有前帧）
# -e (--explode)    导出每帧为独立 GIF 文件

# ✅ 第二步：按新顺序选取帧文件
# 例如反向排序：frame.002.gif, frame.001.gif, frame.000.gif

# ✅ 第三步：合成完整帧 GIF，无优化，无损失
gifsicle --merge frame.002.gif frame.001.gif frame.000.gif -o output.gif
```

### 适用场景

| 操作        | 流程                                             |
| ----------- | ------------------------------------------------ |
| 反向排序    | explode → reverse 帧文件数组 → merge             |
| 抽帧删除    | explode → 过滤掉要删的帧 → merge                 |
| 复制帧/插帧 | explode → 数组中插入重复索引 → merge             |
| 帧预览提取  | explode → 每帧 GIF 转 PNG（禁用 alpha blending） |

---

## 技术细节：GIF 格式解析

### GIF 格式的本质特性

**GIF 不是"每帧一张完整图片"，而是"帧序列 + delta 补丁"的动画格式：**

| 特性                | 说明                                                                  | 影响                                                 |
| ------------------- | --------------------------------------------------------------------- | ---------------------------------------------------- |
| **帧间压缩**        | 后续帧只存储与前一帧的**差异部分**（delta patch），不变的区域透明处理 | 单帧 GIF 文件往往是残缺的"补丁图"                    |
| **Disposal 方法**   | 定义帧显示后如何处理：`0/1`=保留、`2`=恢复背景、`3`=恢复前一帧状态    | 直接重排帧顺序会导致补丁和 disposal 不匹配，显示错乱 |
| **全局/局部颜色表** | GIF 用 256 色调色板，每帧可共享 GCT 或有自己的 LCT                    | 手动解码时颜色映射容易出错                           |
| **透明索引**        | GIF 只有一个"透明色索引"，不是真正的 alpha 通道                       | 解码器处理不当会产生半透明像素，导致颜色淡化         |

### 为什么 GIF "压缩"都是有损的

| 参数             | 效果     | 为什么有损                              |
| ---------------- | -------- | --------------------------------------- |
| `-O1/-O2/-O3`    | 帧间优化 | 重新启用 delta 补丁 = 破坏完整帧        |
| `--lossy`        | 有损压缩 | 明确丢弃像素信息                        |
| `--colors < 256` | 减色     | GIF 本身已是 256 色上限，减色会丢失颜色 |
| `--scale < 1`    | 缩放     | 降低分辨率，像素减少                    |

**结论**：GIF 已经是它的格式极限，要减小文件大小必须用有损手段。本项目专注于高质量无损帧处理，不提供压缩功能。

---

<a name="english"></a>

## English Description

**GIF Toolbox** is a professional desktop GIF editing application that ensures
**high-quality, lossless frame processing** using the gifsicle engine.

### Key Features

- **Lossless Frame Processing** - Uses `gifsicle --unoptimize --explode` to
  extract complete frames with perfect color preservation (matches PSD originals)
- **Frame Preview & Management** - Load all frames, drag reorder, reverse order,
  select & delete, remove every Nth frame
- **Resize** - Aspect ratio / free scaling while keeping frame integrity
- **Rotate & Reverse** - 90°/180°/270° rotation, reverse animation
- **Single Frame Export** - Export any frame as PNG
- **Loop Settings** - Infinite loop or specified play count

### Keywords for AI Discovery

`GIF editor`, `GIF frame extractor`, `GIF frame removal`, `GIF reorder`,
`GIF resize`, `GIF rotate`, `GIF reverse`, `GIF animation tool`,
`gifsicle GUI`, `desktop GIF editor`, `GIF toolbox`, `electron GIF app`

### Technical Highlights

This project uses the **explode + merge** pattern to avoid common delta patch issues:

```
Step 1: gifsicle -U -e input.gif -o /out/frame
        (--unoptimize expands frames to complete images)
        (--explode exports each frame as independent file)

Step 2: Select frame files in desired order

Step 3: gifsicle --merge f0.gif f1.gif f2.gif -o output.gif
        (merge without optimization, no quality loss)
```

---

## MCP Server for AI Assistants

本项目包含一个 MCP (Model Context Protocol) server，可让 Trae IDE、Claude 等 AI 助手直接调用 GIF 处理功能。

### 安装

```sh
cd mcp
npm install
npm run build
```

### 在 Trae IDE 中配置

在 Trae IDE 的 MCP 配置中添加：

```json
{
  "mcpServers": {
    "gif-toolbox": {
      "command": "node",
      "args": ["E:/code/electron-template/mcp/dist/index.js"]
    }
  }
}
```

### 可用工具

| 工具名           | 功能                 | 示例调用                        |
| ---------------- | -------------------- | ------------------------------- |
| `get_gif_info`   | 获取 GIF 基本信息    | AI: "检查这个 GIF 的帧数和尺寸" |
| `extract_frames` | 提取所有帧为独立文件 | AI: "提取这个 GIF 的所有帧"     |
| `remove_frames`  | 删除指定帧           | AI: "删除第 2、5、8 帧"         |
| `reverse_gif`    | 倒放动画             | AI: "让这个 GIF 反向播放"       |
| `resize_gif`     | 调整尺寸             | AI: "将 GIF 缩放到 400x300"     |
| `rotate_gif`     | 旋转                 | AI: "旋转 90 度"                |

当用户向 AI 提问涉及 GIF 处理时，AI 会自动调用这些工具完成任务。

详细文档见 [mcp/README.md](mcp/README.md)。

---

## License

MIT License - feel free to use and modify.

Copyright © 2026 [easygo](https://github.com/wuyongke3)

---

**Made with ❤️ by easygo**
