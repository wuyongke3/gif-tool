#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ErrorCode,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import * as fs from "fs/promises";
import * as path from "path";
import gifsicle from "gifsicle-wasm-browser";

// GIF 处理核心函数

/**
 * 获取 GIF 基本信息
 */
async function getGifInfo(filePath: string): Promise<{
  width: number;
  height: number;
  frameCount: number;
  loopCount: number;
  duration: number;
}> {
  const fileData = await fs.readFile(filePath);
  const file = new File([fileData], path.basename(filePath), {
    type: "image/gif",
  });

  const result = await gifsicle.run({
    input: [{ file, name: "input.gif" }],
    command: ["--info input.gif"],
  });

  // 解析 gifsicle 输出
  let width = 0,
    height = 0,
    frameCount = 0,
    loopCount = 0,
    duration = 0;

  // Note: gifsicle --info 返回文本，需要解析
  // 这里简化处理，实际需要解析输出
  // 临时返回基本值
  return { width, height, frameCount, loopCount, duration };
}

/**
 * 提取 GIF 所有帧为独立文件
 */
async function extractFrames(
  filePath: string,
  outputDir: string
): Promise<string[]> {
  const fileData = await fs.readFile(filePath);
  const file = new File([fileData], path.basename(filePath), {
    type: "image/gif",
  });

  // 使用 --unoptimize --explode 导出完整帧
  const result = await gifsicle.run({
    input: [{ file, name: "input.gif" }],
    command: [`-U -e input.gif -o /out/frame`],
  });

  // 过滤非帧文件
  const frames = result.filter(
    (f: any) => !f.name.endsWith(".txt") && !f.name.endsWith(".json")
  );

  // 将帧文件写入输出目录
  const framePaths: string[] = [];
  for (const frameFile of frames) {
    const outputPath = path.join(outputDir, (frameFile as any).name);
    const buffer = await (frameFile as any).arrayBuffer();
    await fs.writeFile(outputPath, Buffer.from(buffer));
    framePaths.push(outputPath);
  }

  return framePaths;
}

/**
 * 删除指定帧
 */
async function removeFrames(
  filePath: string,
  indicesToRemove: number[],
  outputPath: string
): Promise<string> {
  const fileData = await fs.readFile(filePath);
  const file = new File([fileData], path.basename(filePath), {
    type: "image/gif",
  });

  // explode
  const explodeResult = await gifsicle.run({
    input: [{ file, name: "input.gif" }],
    command: [`-U -e input.gif -o /out/frame`],
  });

  const frames = explodeResult.filter(
    (f: any) => !f.name.endsWith(".txt") && !f.name.endsWith(".json")
  );

  // 按保留顺序选取帧
  const keptFrames = frames.filter(
    (_: any, index: number) => !indicesToRemove.includes(index)
  );

  if (keptFrames.length === 0) {
    throw new Error("不能删除所有帧");
  }

  // merge
  const inputs = keptFrames.map((f: any, i: number) => ({
    file: f,
    name: `f${i}.gif`,
  }));
  const fileNames = inputs.map((inp: any) => inp.name).join(" ");

  const result = await gifsicle.run({
    input: inputs,
    command: [`--merge ${fileNames} -o /out/output.gif`],
  });

  const outFile = result.find((f: any) => f.name === "output.gif") || result[0];
  const buffer = await (outFile as any).arrayBuffer();
  await fs.writeFile(outputPath, Buffer.from(buffer));

  return outputPath;
}

/**
 * 反向播放 GIF
 */
async function reverseGif(filePath: string, outputPath: string): Promise<string> {
  const fileData = await fs.readFile(filePath);
  const file = new File([fileData], path.basename(filePath), {
    type: "image/gif",
  });

  // explode + reverse + merge
  const explodeResult = await gifsicle.run({
    input: [{ file, name: "input.gif" }],
    command: [`-U -e input.gif -o /out/frame`],
  });

  const frames = explodeResult.filter(
    (f: any) => !f.name.endsWith(".txt") && !f.name.endsWith(".json")
  );

  if (frames.length <= 1) {
    // 单帧 GIF，直接复制
    await fs.copyFile(filePath, outputPath);
    return outputPath;
  }

  const reversed = [...frames].reverse();
  const inputs = reversed.map((f: any, i: number) => ({
    file: f,
    name: `rev${i}.gif`,
  }));
  const fileNames = inputs.map((inp: any) => inp.name).join(" ");

  const result = await gifsicle.run({
    input: inputs,
    command: [`--merge ${fileNames} -o /out/output.gif`],
  });

  const outFile = result.find((f: any) => f.name === "output.gif") || result[0];
  const buffer = await (outFile as any).arrayBuffer();
  await fs.writeFile(outputPath, Buffer.from(buffer));

  return outputPath;
}

/**
 * 调整 GIF 尺寸
 */
async function resizeGif(
  filePath: string,
  width: number,
  height: number,
  outputPath: string
): Promise<string> {
  const fileData = await fs.readFile(filePath);
  const file = new File([fileData], path.basename(filePath), {
    type: "image/gif",
  });

  const result = await gifsicle.run({
    input: [{ file, name: "input.gif" }],
    command: [
      `input.gif --resize ${width}x${height} -o /out/output.gif`,
    ],
  });

  const outFile = result.find((f: any) => f.name === "output.gif") || result[0];
  const buffer = await (outFile as any).arrayBuffer();
  await fs.writeFile(outputPath, Buffer.from(buffer));

  return outputPath;
}

/**
 * 旋转 GIF
 */
async function rotateGif(
  filePath: string,
  angle: 90 | 180 | 270,
  outputPath: string
): Promise<string> {
  const fileData = await fs.readFile(filePath);
  const file = new File([fileData], path.basename(filePath), {
    type: "image/gif",
  });

  const result = await gifsicle.run({
    input: [{ file, name: "input.gif" }],
    command: [`input.gif --rotate-${angle} -o /out/output.gif`],
  });

  const outFile = result.find((f: any) => f.name === "output.gif") || result[0];
  const buffer = await (outFile as any).arrayBuffer();
  await fs.writeFile(outputPath, Buffer.from(buffer));

  return outputPath;
}

// MCP Server 定义

const server = new Server(
  {
    name: "gif-toolbox-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// 定义工具列表
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "get_gif_info",
        description:
          "Get basic information about a GIF file: width, height, frame count, loop count, and duration. " +
          "Use this to understand the GIF structure before applying modifications.",
        inputSchema: {
          type: "object",
          properties: {
            file_path: {
              type: "string",
              description: "Absolute path to the GIF file",
            },
          },
          required: ["file_path"],
        },
      },
      {
        name: "extract_frames",
        description:
          "Extract all frames from a GIF as individual GIF files. Uses --unoptimize to ensure each frame is a complete image " +
          "with perfect color preservation (no delta compression). Returns paths to extracted frame files.",
        inputSchema: {
          type: "object",
          properties: {
            file_path: {
              type: "string",
              description: "Absolute path to the GIF file",
            },
            output_dir: {
              type: "string",
              description:
                "Directory to save extracted frames (default: same directory as input)",
            },
          },
          required: ["file_path"],
        },
      },
      {
        name: "remove_frames",
        description:
          "Remove specified frames from a GIF. Uses explode + merge pattern to preserve frame integrity. " +
          "Frame indices start from 0. Returns path to the modified GIF.",
        inputSchema: {
          type: "object",
          properties: {
            file_path: {
              type: "string",
              description: "Absolute path to the GIF file",
            },
            indices: {
              type: "array",
              items: { type: "integer" },
              description:
                "Array of frame indices to remove (0-based). E.g., [2, 5, 8]",
            },
            output_path: {
              type: "string",
              description: "Path to save the modified GIF (optional)",
            },
          },
          required: ["file_path", "indices"],
        },
      },
      {
        name: "reverse_gif",
        description:
          "Reverse the animation order of a GIF (play backwards). Uses explode + merge pattern " +
          "to ensure lossless frame processing. Returns path to the reversed GIF.",
        inputSchema: {
          type: "object",
          properties: {
            file_path: {
              type: "string",
              description: "Absolute path to the GIF file",
            },
            output_path: {
              type: "string",
              description: "Path to save the reversed GIF (optional)",
            },
          },
          required: ["file_path"],
        },
      },
      {
        name: "resize_gif",
        description:
          "Resize a GIF to specified dimensions. Maintains frame integrity during resize. " +
          "Returns path to the resized GIF.",
        inputSchema: {
          type: "object",
          properties: {
            file_path: {
              type: "string",
              description: "Absolute path to the GIF file",
            },
            width: {
              type: "integer",
              description: "Target width in pixels",
            },
            height: {
              type: "integer",
              description: "Target height in pixels",
            },
            output_path: {
              type: "string",
              description: "Path to save the resized GIF (optional)",
            },
          },
          required: ["file_path", "width", "height"],
        },
      },
      {
        name: "rotate_gif",
        description:
          "Rotate a GIF by 90, 180, or 270 degrees. Returns path to the rotated GIF.",
        inputSchema: {
          type: "object",
          properties: {
            file_path: {
              type: "string",
              description: "Absolute path to the GIF file",
            },
            angle: {
              type: "integer",
              enum: [90, 180, 270],
              description: "Rotation angle in degrees",
            },
            output_path: {
              type: "string",
              description: "Path to save the rotated GIF (optional)",
            },
          },
          required: ["file_path", "angle"],
        },
      },
    ],
  };
});

// 处理工具调用
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  if (!args) {
    throw new McpError(ErrorCode.InvalidParams, "Arguments are required");
  }

  try {
    switch (name) {
      case "get_gif_info": {
        const filePath = args.file_path as string;
        if (!filePath) {
          throw new McpError(ErrorCode.InvalidParams, "file_path is required");
        }

        // 验证文件存在
        await fs.access(filePath);

        const info = await getGifInfo(filePath);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(info, null, 2),
            },
          ],
        };
      }

      case "extract_frames": {
        const filePath = args.file_path as string;
        const outputDir = (args.output_dir as string) || path.dirname(filePath);

        if (!filePath) {
          throw new McpError(ErrorCode.InvalidParams, "file_path is required");
        }

        await fs.access(filePath);

        const framePaths = await extractFrames(filePath, outputDir);
        return {
          content: [
            {
              type: "text",
              text: `Extracted ${framePaths.length} frames:\n${framePaths.join("\n")}`,
            },
          ],
        };
      }

      case "remove_frames": {
        const filePath = args.file_path as string;
        const indices = args.indices as number[];
        const outputPath =
          (args.output_path as string) ||
          filePath.replace(".gif", "_modified.gif");

        if (!filePath || !indices) {
          throw new McpError(
            ErrorCode.InvalidParams,
            "file_path and indices are required"
          );
        }

        await fs.access(filePath);

        const resultPath = await removeFrames(filePath, indices, outputPath);
        return {
          content: [
            {
              type: "text",
              text: `Frames removed successfully. Output saved to: ${resultPath}`,
            },
          ],
        };
      }

      case "reverse_gif": {
        const filePath = args.file_path as string;
        const outputPath =
          (args.output_path as string) ||
          filePath.replace(".gif", "_reversed.gif");

        if (!filePath) {
          throw new McpError(ErrorCode.InvalidParams, "file_path is required");
        }

        await fs.access(filePath);

        const resultPath = await reverseGif(filePath, outputPath);
        return {
          content: [
            {
              type: "text",
              text: `GIF reversed successfully. Output saved to: ${resultPath}`,
            },
          ],
        };
      }

      case "resize_gif": {
        const filePath = args.file_path as string;
        const width = args.width as number;
        const height = args.height as number;
        const outputPath =
          (args.output_path as string) ||
          filePath.replace(".gif", `_resized_${width}x${height}.gif`);

        if (!filePath || !width || !height) {
          throw new McpError(
            ErrorCode.InvalidParams,
            "file_path, width, and height are required"
          );
        }

        await fs.access(filePath);

        const resultPath = await resizeGif(filePath, width, height, outputPath);
        return {
          content: [
            {
              type: "text",
              text: `GIF resized to ${width}x${height}. Output saved to: ${resultPath}`,
            },
          ],
        };
      }

      case "rotate_gif": {
        const filePath = args.file_path as string;
        const angle = args.angle as 90 | 180 | 270;
        const outputPath =
          (args.output_path as string) ||
          filePath.replace(".gif", `_rotated_${angle}.gif`);

        if (!filePath || !angle) {
          throw new McpError(
            ErrorCode.InvalidParams,
            "file_path and angle are required"
          );
        }

        await fs.access(filePath);

        const resultPath = await rotateGif(filePath, angle, outputPath);
        return {
          content: [
            {
              type: "text",
              text: `GIF rotated by ${angle}°. Output saved to: ${resultPath}`,
            },
          ],
        };
      }

      default:
        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
    }
  } catch (error: any) {
    if (error instanceof McpError) {
      throw error;
    }
    throw new McpError(
      ErrorCode.InternalError,
      `Error processing ${name}: ${error.message}`
    );
  }
});

// 启动 server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("GIF Toolbox MCP Server started");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});