import gifsicle from "gifsicle-wasm-browser";

export interface GifInfo {
  width: number;
  height: number;
  frameCount: number;
  fileSize: number;
  loopCount: number;
  delays: number[];
}

export interface GifFrameInfo {
  index: number;
  delay: number;
  width: number;
  height: number;
}

/**
 * Parse the text output of gifsicle --info command
 * Returns structured GIF information
 */
function parseGifInfoText(
  infoText: string,
  fileSize: number,
  defaultWidth: number,
  defaultHeight: number,
): GifInfo {
  const lines = infoText.split("\n");
  let width = defaultWidth;
  let height = defaultHeight;
  let frameCount = 0;
  let loopCount = 0;
  const delays: number[] = [];

  for (const line of lines) {
    // Match logical screen size
    const screenMatch = line.match(/logical screen\s+(\d+)x(\d+)/i);
    if (screenMatch) {
      width = parseInt(screenMatch[1]);
      height = parseInt(screenMatch[2]);
    }
    // Match image lines (each frame)
    const imageMatch = line.match(/image #\d+/i);
    if (imageMatch) {
      frameCount++;
      // Try to extract delay from the image line
      const delayMatch = line.match(/(\d+(?:\.\d+)?)s/i);
      if (delayMatch) {
        delays.push(Math.round(parseFloat(delayMatch[1]) * 100));
      } else {
        delays.push(10); // default 0.1s
      }
    }
    // Match loop count
    const loopMatch = line.match(/loop count\s+(\d+)/i);
    if (loopMatch) {
      loopCount = parseInt(loopMatch[1]);
    }
  }

  return { width, height, frameCount, fileSize, loopCount, delays };
}

class GifEditor {
  /**
   * Get GIF file information
   */
  async getGifInfo(file: File): Promise<GifInfo> {
    const dimensions = await this._getDimensions(file);

    try {
      // Use gifsicle --info to get detailed info
      const result = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`--info input.gif -o /out/info.txt`],
      });

      console.log(
        "[getGifInfo] result files:",
        result.map((f) => f.name),
      );

      // --info outputs to stdout, which gifsicle-wasm-browser captures as a text file
      // Find any text-like file in the result
      for (const f of result) {
        if (
          f.type === "text/plain" ||
          f.name.endsWith(".txt") ||
          f.name === "info.txt"
        ) {
          const text = await f.text();
          console.log("[getGifInfo] info text:", text);
          return parseGifInfoText(
            text,
            file.size,
            dimensions.width,
            dimensions.height,
          );
        }
      }

      // If no text output, check if the single result is the input file (info output went to stdout somehow)
      // Fallback: use -e to count frames
      console.log("[getGifInfo] no text output, using explode fallback");
      const frameCount = await this.getFrameCount(file);
      return {
        width: dimensions.width,
        height: dimensions.height,
        frameCount: frameCount || 1,
        fileSize: file.size,
        loopCount: 0,
        delays: Array(frameCount || 1).fill(10),
      };
    } catch (error) {
      console.error("[getGifInfo] error, using fallback:", error);
      const frameCount = await this.getFrameCount(file).catch(() => 1);
      return {
        width: dimensions.width,
        height: dimensions.height,
        frameCount,
        fileSize: file.size,
        loopCount: 0,
        delays: Array(frameCount).fill(10),
      };
    }
  }

  /**
   * Get frame count by exploding the GIF
   */
  async getFrameCount(file: File): Promise<number> {
    try {
      // -e explodes output as /out/frame.000, /out/frame.001, etc.
      // These files are in /out/ so they'll appear in result
      const result = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`-e input.gif -o /out/frame.gif`],
      });
      // Count non-text output files (frame files don't end with .gif)
      return result.filter(
        (f) => !f.name.endsWith(".txt") && !f.name.endsWith(".json"),
      ).length;
    } catch (error) {
      console.error("getFrameCount error:", error);
      return Math.max(1, Math.floor(file.size / 10000));
    }
  }

  /**
   * Extract all frames from a GIF as **complete composited images**.
   *
   * 使用 gifsicle --unoptimize --explode 导出每帧为独立 GIF 文件，
   * 然后转换为 PNG blob。这完全依赖 gifsicle 的专业 GIF 解码能力，
   * 正确处理全局/局部颜色表、透明索引、disposal 方法等所有细节，
   * 避免手动解码（gifuct-js）可能引入的颜色淡化或透明度处理问题。
   *
   * 缺点：内存占用更高（每帧都是独立 GIF 文件），但换来高质量和正确性。
   */
  async extractFrames(
    file: File,
  ): Promise<{ frames: Blob[]; delays: number[] }> {
    // 第一步：用 gifsicle -U -e 导出每帧为独立 GIF 文件
    // -U (--unoptimize) 展开每帧为完整图像
    // -e (--explode) 导出每帧为单独文件
    const explodeResult = await gifsicle.run({
      input: [{ file, name: "input.gif" }],
      command: [`-U -e input.gif -o /out/frame`],
    });

    // 过滤掉非帧文件（如 .txt、.json 元数据）
    const frameFiles = explodeResult.filter(
      (f) => !f.name.endsWith(".txt") && !f.name.endsWith(".json"),
    );

    if (!frameFiles.length) throw new Error("GIF 中没有找到帧数据");

    // 第二步：用 gifsicle --info 获取每帧的 delay
    // 先获取整体 GIF 信息，gifsicle --info 会列出每帧的 delay
    const delays: number[] = [];
    try {
      const infoResult = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`--info input.gif -o /out/info.txt`],
      });
      const infoFile = infoResult.find(
        (f) => f.type === "text/plain" || f.name.endsWith(".txt"),
      );
      if (infoFile) {
        const infoText = await infoFile.text();
        // 解析每个 "image #N" 行中的 delay (格式如 "delay 10ms" 或 "0.1s")
        const lines = infoText.split("\n");
        for (const line of lines) {
          if (line.match(/image #\d+/i)) {
            const delayMatch = line.match(/(\d+(?:\.\d+)?)s/i);
            if (delayMatch) {
              delays.push(Math.round(parseFloat(delayMatch[1]) * 100));
            } else {
              const msMatch = line.match(/(\d+)ms/i);
              if (msMatch) {
                delays.push(parseInt(msMatch[1]));
              } else {
                delays.push(10); // 默认 0.1s
              }
            }
          }
        }
      }
    } catch {
      // 获取 delay 失败时用默认值
      delays.length = frameFiles.length;
      delays.fill(10);
    }

    // 确保 delays 数量和帧数匹配
    while (delays.length < frameFiles.length) delays.push(10);

    // 第三步：将每个 GIF 帧文件转换为 PNG blob（保持完整颜色，无压缩损失）
    const blobs: Blob[] = [];
    for (const frameFile of frameFiles) {
      // 直接将 GIF 帧转为 PNG（通过 Canvas）
      // GIF 帧已经是完整图像，用 Image 加载后绘制到 Canvas 再转 PNG
      const blob = await new Promise<Blob>((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(frameFile);
        img.onload = () => {
          URL.revokeObjectURL(url);
          const canvas = document.createElement("canvas");
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
          // 禁用 alpha blending，直接复制像素
          ctx.globalCompositeOperation = "copy";
          ctx.drawImage(img, 0, 0);
          canvas.toBlob((b) => {
            if (b) resolve(b);
            else reject(new Error("无法转换帧为 PNG"));
          }, "image/png");
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("无法加载帧图像"));
        };
        img.src = url;
      });
      blobs.push(blob);
    }

    return { frames: blobs, delays };
  }

  /**
   * Remove every Nth frame from a GIF (keep 1, delete every N)
   * E.g. step=2: keep 0, delete 1; keep 2, delete 3; ...
   * E.g. step=3: keep 0,1, delete 2; keep 3,4, delete 5; ...
   */
  async removeEveryNthFrame(file: File, n: number): Promise<File> {
    if (n < 1) throw new Error("间隔必须 ≥ 1");
    const info = await this.getGifInfo(file);
    const indicesToRemove: number[] = [];
    for (let i = 0; i < info.frameCount; i++) {
      // Delete every Nth frame (1-indexed from user perspective)
      // n=2: frame indices 1,3,5... (0-based), i.e. (i+1) % n === 0
      if ((i + 1) % n === 0) {
        indicesToRemove.push(i);
      }
    }
    if (indicesToRemove.length === 0) return file;
    if (indicesToRemove.length >= info.frameCount) {
      throw new Error("不能删除所有帧");
    }
    return this.removeFrames(file, indicesToRemove);
  }

  /**
   * Remove frames from a GIF at specified indices (0-based)
   * 抽帧 - 删除指定帧
   *
   * 使用 explode + merge 模式确保每帧都是完整图像，
   * 避免 delta 补丁导致的显示问题。
   *
   * @param file GIF 文件
   * @param indicesToRemove 要删除的帧索引数组
   * @param optimize 是否在完成后应用帧间优化（默认 true）
   */
  async removeFrames(
    file: File,
    indicesToRemove: number[],
    optimize: boolean = true,
  ): Promise<File> {
    try {
      if (indicesToRemove.length === 0) return file;

      // 记录原文件大小，用于智能压缩
      const originalSize = file.size;

      // 第一步：--unoptimize(-U) 展开每帧为完整图像，--explode(-e) 导出每帧为单独 GIF 文件
      const explodeResult = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`-U -e input.gif -o /out/frame`],
      });

      const frames = explodeResult.filter(
        (f) => !f.name.endsWith(".txt") && !f.name.endsWith(".json"),
      );

      if (frames.length === 0) throw new Error("无法提取帧");

      // 第二步：过滤掉要删除的帧，保留其余帧
      const allIndices = Array.from({ length: frames.length }, (_, i) => i);
      const keepIndices = allIndices.filter(
        (i) => !indicesToRemove.includes(i),
      );

      if (keepIndices.length === 0) {
        throw new Error("不能删除所有帧");
      }

      // 第三步：按保留顺序选取帧文件，用 --merge 合成（不做优化）
      const ordered = keepIndices.map((i) => frames[i]).filter(Boolean);
      const inputs = ordered.map((f, i) => ({ file: f, name: `f${i}.gif` }));
      const fileNames = inputs.map((inp) => inp.name).join(" ");

      const result = await gifsicle.run({
        input: inputs,
        command: [`--merge ${fileNames} -o /out/output.gif`],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];

        // 第四步：如果 optimize=true，应用帧间优化以减小文件大小
        // 传入原文件大小用于智能压缩判断
        if (optimize) {
          return this.compress(outFile as File, 3, originalSize);
        }
        return outFile as File;
      }

      throw new Error("删除帧失败");
    } catch (error) {
      console.error("removeFrames error:", error);
      throw error;
    }
  }

  /**
   * Insert a frame by duplicating a nearby frame at a specific position
   * 插帧功能 — duplicates the closest frame and inserts it
   */
  async insertFrame(file: File, insertAfter: number): Promise<File> {
    const info = await this.getGifInfo(file);
    const srcIdx = Math.max(0, Math.min(insertAfter, info.frameCount - 1));
    return this.duplicateFrame(file, srcIdx, insertAfter);
  }

  /**
   * Duplicate a specific frame at a specific position
   * 复制帧功能
   *
   * 使用 explode + merge 模式确保每帧都是完整图像，
   * 避免 delta 补丁导致的显示问题。
   *
   * @param file GIF 文件
   * @param sourceIndex 要复制的帧索引
   * @param insertAfter 在哪个位置之后插入
   * @param optimize 是否在完成后应用帧间优化（默认 true）
   */
  async duplicateFrame(
    file: File,
    sourceIndex: number,
    insertAfter: number,
    optimize: boolean = true,
  ): Promise<File> {
    try {
      // 记录原文件大小，用于智能压缩
      const originalSize = file.size;

      // 第一步：--unoptimize(-U) 展开每帧为完整图像，--explode(-e) 导出每帧为单独 GIF 文件
      const explodeResult = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`-U -e input.gif -o /out/frame`],
      });

      const frames = explodeResult.filter(
        (f) => !f.name.endsWith(".txt") && !f.name.endsWith(".json"),
      );

      if (frames.length === 0) throw new Error("无法提取帧");

      // 第二步：构建新的帧顺序（包含重复帧）
      // 在 insertAfter+1 位置插入 sourceIndex 的副本
      const insertIdx = Math.min(insertAfter + 1, frames.length);
      const newOrder: number[] = [];
      for (let i = 0; i < insertIdx; i++) {
        newOrder.push(i);
      }
      newOrder.push(sourceIndex); // 插入重复帧
      for (let i = insertIdx; i < frames.length; i++) {
        newOrder.push(i);
      }

      // 第三步：按新顺序选取帧文件（重复帧会选取同一个文件两次），用 --merge 合成
      const ordered = newOrder.map((i) => frames[i]).filter(Boolean);
      const inputs = ordered.map((f, i) => ({ file: f, name: `f${i}.gif` }));
      const fileNames = inputs.map((inp) => inp.name).join(" ");

      const result = await gifsicle.run({
        input: inputs,
        command: [`--merge ${fileNames} -o /out/output.gif`],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];

        // 第四步：如果 optimize=true，应用帧间优化以减小文件大小
        // 传入原文件大小用于智能压缩判断
        if (optimize) {
          return this.compress(outFile as File, 3, originalSize);
        }
        return outFile as File;
      }

      throw new Error("复制帧失败");
    } catch (error) {
      console.error("duplicateFrame error:", error);
      throw error;
    }
  }

  /**
   * Delete a single frame at the specified index
   */
  async deleteFrame(file: File, index: number): Promise<File> {
    return this.removeFrames(file, [index]);
  }

  /**
   * Resize the GIF to specified dimensions
   */
  async resize(
    file: File,
    width?: number,
    height?: number,
    method?: string,
  ): Promise<File> {
    try {
      let sizeParam: string;
      if (width && height) {
        sizeParam = `${width}x${height}`;
      } else if (width) {
        sizeParam = `${width}x_`;
      } else if (height) {
        sizeParam = `_x${height}`;
      } else {
        throw new Error("必须指定宽度或高度");
      }

      const methodFlag = method ? `--resize-method ${method}` : "";

      const result = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [
          `${methodFlag} --resize ${sizeParam} input.gif -o /out/output.gif`,
        ],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];
        return outFile as File;
      }

      throw new Error("调整尺寸失败");
    } catch (error) {
      console.error("resize error:", error);
      throw error;
    }
  }

  /**
   * Scale GIF by a factor (0.5 = 50%)
   */
  async scale(file: File, factor: number): Promise<File> {
    try {
      const result = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`--scale ${factor} -O2 input.gif -o /out/output.gif`],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];
        return outFile as File;
      }

      throw new Error("缩放失败");
    } catch (error) {
      console.error("scale error:", error);
      throw error;
    }
  }

  /**
   * Rotate the GIF by 90, 180, or 270 degrees
   */
  async rotate(file: File, degrees: 90 | 180 | 270): Promise<File> {
    try {
      const result = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`--rotate-${degrees} input.gif -o /out/output.gif`],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];
        return outFile as File;
      }

      throw new Error("旋转失败");
    } catch (error) {
      console.error("rotate error:", error);
      throw error;
    }
  }

  /**
   * Change play speed by modifying frame delays
   * speedFactor: 2 = 2x faster, 0.5 = half speed
   */
  async changeSpeed(file: File, speedFactor: number): Promise<File> {
    try {
      const info = await this.getGifInfo(file);
      if (info.delays.length === 0) return file;

      // Build delay commands for each frame
      const delayCmds: string[] = [];
      for (let i = 0; i < info.delays.length; i++) {
        const newDelay = Math.max(1, Math.round(info.delays[i] / speedFactor));
        delayCmds.push(`-d${newDelay} "#${i}"`);
      }

      const result = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`${delayCmds.join(" ")} input.gif -o /out/output.gif`],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];
        return outFile as File;
      }

      throw new Error("调整速度失败");
    } catch (error) {
      console.error("changeSpeed error:", error);
      throw error;
    }
  }

  /**
   * Merge multiple GIF files into one
   */
  async merge(files: File[]): Promise<File> {
    try {
      const inputs = files.map((file, i) => ({ file, name: `${i + 1}.gif` }));
      const fileNames = inputs.map((inp) => inp.name).join(" ");

      const result = await gifsicle.run({
        input: inputs,
        command: [`--merge ${fileNames} -o /out/output.gif`],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];
        return outFile as File;
      }

      throw new Error("合并失败");
    } catch (error) {
      console.error("merge error:", error);
      throw error;
    }
  }

  /**
   * Crop the GIF to a specific region
   */
  async crop(
    file: File,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Promise<File> {
    try {
      const result = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [
          `--crop ${x},${y}+${width}x${height} input.gif -o /out/output.gif`,
        ],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];
        return outFile as File;
      }

      throw new Error("裁剪失败");
    } catch (error) {
      console.error("crop error:", error);
      throw error;
    }
  }

  /**
   * Change loop count
   * 0 = infinite, N = loop N times
   */
  async setLoopCount(file: File, count: number): Promise<File> {
    try {
      const result = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`--loopcount=${count} input.gif -o /out/output.gif`],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];
        return outFile as File;
      }

      throw new Error("设置循环次数失败");
    } catch (error) {
      console.error("setLoopCount error:", error);
      throw error;
    }
  }

  /**
   * Reverse the GIF animation
   */
  async reverse(file: File, optimize: boolean = true): Promise<File> {
    try {
      // 记录原文件大小，用于智能压缩
      const originalSize = file.size;

      // 第一步：--unoptimize(-U) 展开每帧为完整图像，--explode(-e) 导出每帧为单独 GIF 文件。
      // 这样每帧都是独立的完整图像，不依赖前一帧的状态。
      const explodeResult = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`-U -e input.gif -o /out/frame`],
      });

      // 过滤掉非帧文件（如 .txt、.json 元数据）
      const frames = explodeResult.filter(
        (f) => !f.name.endsWith(".txt") && !f.name.endsWith(".json"),
      );

      if (frames.length <= 1) return file;

      // 第二步：反向排序帧文件，然后合并成 GIF。
      // 手动反向排序避免了 #-1-0 帧选择语法可能导致的 disposal 方法处理问题。
      const reversed = [...frames].reverse();
      const inputs = reversed.map((f, i) => ({
        file: f,
        name: `rev${i}.gif`,
      }));
      const fileNames = inputs.map((inp) => inp.name).join(" ");

      const result = await gifsicle.run({
        input: inputs,
        command: [`--merge ${fileNames} -o /out/output.gif`],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];

        // 第三步：如果 optimize=true，应用帧间优化以减小文件大小
        // 传入原文件大小用于智能压缩判断
        if (optimize) {
          return this.compress(outFile as File, 3, originalSize);
        }
        return outFile as File;
      }

      throw new Error("翻转失败");
    } catch (error) {
      console.error("reverse error:", error);
      throw error;
    }
  }

  /**
   * Compress GIF using frame optimization
   *
   * 提供帧间优化（-O1/-O2/-O3）减小文件大小。
   * 注意：帧间优化会重新启用 delta 压缩，但这在"抽帧后"是必要的，
   * 因为 explode + merge 后每帧都是完整图像，文件可能变大。
   *
   * @param file GIF 文件
   * @param level 优化等级 1-3（1=最快，3=最佳压缩）
   * @param originalSize 原文件大小（可选，用于智能压缩）
   * @returns 压缩后的 GIF 文件
   */
  async compress(
    file: File,
    level: 1 | 2 | 3 = 3,
    originalSize?: number,
  ): Promise<File> {
    try {
      // 先尝试压缩
      const result = await gifsicle.run({
        input: [{ file, name: "input.gif" }],
        command: [`-O${level} input.gif -o /out/output.gif`],
      });

      if (result.length > 0) {
        const outFile =
          result.find((f) => f.name === "output.gif") || result[0];

        // 如果提供了原文件大小，进行智能压缩检查
        if (originalSize && originalSize > 0) {
          const newSize = outFile.size;

          // 如果压缩后还比原文件大，尝试更激进的优化策略
          if (newSize > originalSize) {
            console.warn(
              `压缩后文件大小 (${newSize}) 大于原文件 (${originalSize})，尝试进一步优化`,
            );

            // 策略1：尝试用最强的 -O3（如果还没用）
            if (level < 3) {
              console.log("尝试使用 -O3 优化...");
              return this.compress(file, 3, originalSize);
            }

            // 策略2：尝试无损的颜色表优化（使用 --colors 确保不超过256色）
            // 这是安全的，因为 GIF 本身就是256色，重新优化颜色表不会损失颜色
            const colorOptResult = await gifsicle.run({
              input: [{ file, name: "input.gif" }],
              command: [`-O3 --colors 256 input.gif -o /out/output2.gif`],
            });

            if (colorOptResult.length > 0) {
              const colorOptFile = colorOptResult[0];
              if (colorOptFile.size < newSize) {
                console.log(
                  `颜色表优化有效：${newSize} → ${colorOptFile.size}`,
                );
                return colorOptFile as File;
              }
            }

            // 如果所有无损优化都无法减小到原文件大小，返回最佳压缩结果
            // 并在控制台提示用户已达到无损压缩极限
            console.warn(
              `已达到无损压缩极限，压缩后 (${newSize}) 仍大于原文件 (${originalSize})。` +
                `如需进一步减小，可使用有损压缩（减色、lossy、缩放）`,
            );
          }
        }

        return outFile as File;
      }

      throw new Error("压缩失败");
    } catch (error) {
      console.error("compress error:", error);
      throw error;
    }
  }

  // --- Private helpers ---

  private _getDimensions(
    file: File,
  ): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve({ width: img.width, height: img.height });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("无法加载图片"));
      };
      img.src = url;
    });
  }
}

export default GifEditor;
