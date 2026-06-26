# GIF 工具箱

一个基于 Electron + Vue + Vite 的桌面端 GIF 编辑工具，支持抽帧、压缩等功能。

## 功能

- **抽帧**：加载 GIF 所有帧预览，选中后删除指定帧；支持每隔 N 帧自动删除
- **压缩**：O1/O2/O3 优化等级、有损压缩（lossy）、颜色数限制、缩放比例
- **调整尺寸**：等比/自由缩放
- **其他**：旋转（90°/180°/270°）、循环次数设置、倒放、导出单帧

## 技术栈

- Electron 42
- Vue 3 + TypeScript
- Vite 8
- gifsicle-wasm-browser（WASM 版 gifsicle）

## 快速开始

```sh
# 安装依赖
npm install

# 开发模式
npm run dev

# 打包 Windows
npm run build:win

# 打包 macOS
npm run build:mac

# 打包 Linux
npm run build:linux
```

打包产物在 `dist/windows` / `dist/mac` / `dist/linux` 目录下。

## 版权

Copyright © 2026 [easygo](https://github.com/wuyongke3)

MIT License

### 实现思路

## GIF 帧处理核心知识点总结

### 一、GIF 格式的本质特性

**GIF 不是"每帧一张完整图片"，而是"帧序列 + delta 补丁"的动画格式：**

| 特性                | 说明                                                                  | 影响                                                 |
| ------------------- | --------------------------------------------------------------------- | ---------------------------------------------------- |
| **帧间压缩**        | 后续帧只存储与前一帧的**差异部分**（delta patch），不变的区域透明处理 | 单帧 GIF 文件往往是残缺的"补丁图"                    |
| **Disposal 方法**   | 定义帧显示后如何处理：`0/1`=保留、`2`=恢复背景、`3`=恢复前一帧状态    | 直接重排帧顺序会导致补丁和 disposal 不匹配，显示错乱 |
| **全局/局部颜色表** | GIF 用 256 艴调色板，每帧可共享 GCT 或有自己的 LCT                    | 手动解码时颜色映射容易出错                           |
| **透明索引**        | GIF 只有一个"透明色索引"，不是真正的 alpha 通道                       | 解码器处理不当会产生半透明像素，导致颜色淡化         |

### 二、常见错误做法

```
❌ 错误：直接用帧选择语法重排
   gifsicle input.gif #3 #0 #2 #1 -o output.gif

   问题：原始帧是 delta 补丁，#3 帧的补丁内容和 disposal 方法
        都是为"紧接 #2 帧之后"设计的，放到第一位会显示残缺。
```

```
❌ 错误：手动解码 + Canvas alpha blending
   gifuct-js → patch RGBA → ctx.drawImage(tempCanvas)

   问题：解码器的透明索引处理可能不完美，透明像素 alpha ≠ 0 或 255，
        Canvas blending 会把这些"半透明"像素和背景混合，产生淡化效果。
```

```
❌ 错误：用 putImageData 绘制帧补丁
   ctx.putImageData(imgData, dims.left, dims.top)

   问题：putImageData 直接替换像素（包括 alpha 通道），帧补丁中的
        透明像素会覆盖底层内容，丢失 GIF 中不变的部分。
```

### 三、正确处理模式：explode + merge

**核心思想：先把每帧展开成完整图像，再按新顺序合成。**

```
✅ 正确流程：
   第一步：gifsicle -U -e input.gif -o /out/frame
          -U (--unoptimize) 展开每帧为完整图像（叠加所有前帧）
          -e (--explode)     导出每帧为独立 GIF 文件

   第二步：按需选取帧文件，按新顺序排列

   第三步：gifsicle --merge f0.gif f1.gif f2.gif -o output.gif
          --merge 不做优化，每帧保持完整图像
```

**这个模式适用于所有帧操作：**

- **反向排序**：explode → reverse 帧文件数组 → merge
- **抽帧删除**：explode → 过滤掉要删的帧 → merge
- **复制帧/插帧**：explode → 数组中插入重复索引 → merge
- **帧预览提取**：explode → 每帧 GIF 转 PNG（用 `globalCompositeOperation='copy'` 禁用 blending）

### 四、关键代码要点

```typescript
// 1. Unoptimize + Explode
const explodeResult = await gifsicle.run({
  input: [{ file, name: "input.gif" }],
  command: [`-U -e input.gif -o /out/frame`],
});

// 2. 过滤非帧文件（.txt/.json 元数据）
const frames = explodeResult.filter(
  (f) => !f.name.endsWith(".txt") && !f.name.endsWith(".json"),
);

// 3. 按新顺序选取帧，转为 merge 输入格式
const ordered = newOrder.map((i) => frames[i]).filter(Boolean);
const inputs = ordered.map((f, i) => ({ file: f, name: `f${i}.gif` }));
const fileNames = inputs.map((inp) => inp.name).join(" ");

// 4. Merge without optimization
const result = await gifsicle.run({
  input: inputs,
  command: [`--merge ${fileNames} -o /out/output.gif`],
});
```

**帧转 PNG 时禁用 alpha blending：**

```typescript
const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
ctx.globalCompositeOperation = "copy"; // 直接复制像素，不做混合
ctx.drawImage(img, 0, 0);
canvas.toBlob((b) => resolve(b!), "image/png");
```

### 五、决策依据

| 场景                | 推荐方案                              | 原因                                       |
| ------------------- | ------------------------------------- | ------------------------------------------ |
| **预览/分析帧内容** | gifsicle -U -e + Image 转 PNG         | 完全依赖专业工具解码，颜色和透明度处理正确 |
| **帧顺序调整**      | explode + merge                       | 避免 delta 补丁和 disposal 不匹配          |
| **帧删除/插入**     | explode + merge                       | 同上，且重复帧可直接多次选取同一文件       |
| **压缩/缩放/裁剪**  | gifsicle 原生命令                     | 这些操作不改变帧间关系，可直接处理         |
| **简单信息查询**    | gifsicle --info 或 gifuct-js 轻量解析 | 不涉及像素处理时可用轻量方案               |

### 六、性能 vs 质量

- **explode + merge**：内存占用高（每帧独立 GIF 文件），但质量完美
- **帧选择语法 `#0 #2 #5`**：速度快、内存低，但只适用于帧间无依赖的特殊 GIF
- 用户需求明确时可权衡，但**默认应选高质量方案**

### 七、工具链选择

| 工具           | 用途               | 优势                              | 劣势                                 |
| -------------- | ------------------ | --------------------------------- | ------------------------------------ |
| **gifsicle**   | GIF 编解码、处理   | 专业级，正确处理所有 GIF 格式细节 | WASM 版本需异步调用                  |
| **gifuct-js**  | 轻量解析、信息查询 | 纯 JS，速度快，可获取帧级元数据   | 像素解码易出问题（透明度、颜色映射） |
| **Canvas API** | 帧转 PNG、合成     | 浏览器原生，方便                  | alpha blending 需谨慎配置            |

**推荐组合：** gifsicle 做所有帧处理，Canvas 只用于最终 PNG 输出（且用 `copy` 模式）。

---

总结一句话：**GIF 的帧是补丁，不是完整图。处理帧顺序、删除、复制、预览时，必须先用 `gifsicle -U -e` 展开成完整帧，再用 `--merge` 合成，不要依赖帧选择语法或手动解码。**
