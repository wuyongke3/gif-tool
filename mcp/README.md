# GIF Toolbox MCP Server

MCP (Model Context Protocol) server for GIF Toolbox.
Provides professional GIF processing tools for AI assistants like Claude, Trae IDE, and other MCP-compatible clients.

## Features

All tools use the **explode + merge** pattern to ensure **lossless frame processing**:

- 🎨 **Lossless frame processing** - Each frame is a complete image, perfect color preservation
- 🖼️ **Frame extraction** - Extract all frames as individual GIF files
- ✂️ **Frame removal** - Remove specified frames while preserving integrity
- 🔄 **Reverse animation** - Play GIF backwards without quality loss
- 📐 **Resize** - Adjust dimensions while maintaining frame integrity
- 🔃 **Rotate** - Rotate by 90°/180°/270°

## Installation

### From npm (when published)

```bash
npm install -g gif-toolbox-mcp
```

### From source

```bash
cd mcp
npm install
npm run build
```

## Usage in Trae IDE

Add to your Trae IDE MCP configuration:

```json
{
  "mcpServers": {
    "gif-toolbox": {
      "command": "node",
      "args": ["path/to/gif-toolbox-mcp/dist/index.js"]
    }
  }
}
```

Or if installed globally:

```json
{
  "mcpServers": {
    "gif-toolbox": {
      "command": "gif-toolbox-mcp"
    }
  }
}
```

## Available Tools

### 1. get_gif_info

Get basic information about a GIF file.

**Parameters:**
- `file_path` (required): Absolute path to the GIF file

**Example:**
```
User: "Check this GIF: /path/to/animation.gif"
AI calls: get_gif_info(file_path="/path/to/animation.gif")
Returns: { width: 800, height: 600, frameCount: 24, loopCount: 0, duration: 2000 }
```

### 2. extract_frames

Extract all frames from a GIF as individual files.

**Parameters:**
- `file_path` (required): Absolute path to the GIF file
- `output_dir` (optional): Directory to save frames (default: same as input)

**Example:**
```
User: "Extract all frames from this GIF"
AI calls: extract_frames(file_path="/path/to/animation.gif")
Returns: Paths to 24 frame files
```

### 3. remove_frames

Remove specified frames from a GIF.

**Parameters:**
- `file_path` (required): Absolute path to the GIF file
- `indices` (required): Array of frame indices to remove (0-based)
- `output_path` (optional): Path to save modified GIF

**Example:**
```
User: "Remove frames 2, 5, and 8 from this GIF"
AI calls: remove_frames(file_path="/path/to/animation.gif", indices=[2, 5, 8])
Returns: "Frames removed successfully. Output saved to: /path/to/animation_modified.gif"
```

### 4. reverse_gif

Reverse the animation order (play backwards).

**Parameters:**
- `file_path` (required): Absolute path to the GIF file
- `output_path` (optional): Path to save reversed GIF

**Example:**
```
User: "Make this GIF play backwards"
AI calls: reverse_gif(file_path="/path/to/animation.gif")
Returns: "GIF reversed successfully. Output saved to: /path/to/animation_reversed.gif"
```

### 5. resize_gif

Resize a GIF to specified dimensions.

**Parameters:**
- `file_path` (required): Absolute path to the GIF file
- `width` (required): Target width in pixels
- `height` (required): Target height in pixels
- `output_path` (optional): Path to save resized GIF

**Example:**
```
User: "Resize this GIF to 400x300"
AI calls: resize_gif(file_path="/path/to/animation.gif", width=400, height=300)
Returns: "GIF resized to 400x300. Output saved to: /path/to/animation_resized_400x300.gif"
```

### 6. rotate_gif

Rotate a GIF by 90, 180, or 270 degrees.

**Parameters:**
- `file_path` (required): Absolute path to the GIF file
- `angle` (required): Rotation angle (90, 180, or 270)
- `output_path` (optional): Path to save rotated GIF

**Example:**
```
User: "Rotate this GIF 90 degrees"
AI calls: rotate_gif(file_path="/path/to/animation.gif", angle=90)
Returns: "GIF rotated by 90°. Output saved to: /path/to/animation_rotated_90.gif"
```

## Technical Details

This MCP server uses the same **explode + merge** pattern as the main GIF Toolbox application:

```
Step 1: gifsicle -U -e input.gif -o /out/frame
        (--unoptimize expands frames to complete images)
        (--explode exports each frame as independent file)

Step 2: Process frames as needed (remove, reverse, etc.)

Step 3: gifsicle --merge f0.gif f1.gif f2.gif -o output.gif
        (merge without optimization, no quality loss)
```

This ensures:
- No delta compression artifacts
- Perfect color preservation (matches PSD originals)
- No frame transparency overwriting issues

## Why GIF "Compression" is Always Lossy

This MCP server does NOT provide compression tools because:

| Parameter | Effect | Why it's lossy |
|-----------|--------|----------------|
| `-O1/-O2/-O3` | Frame optimization | Re-enables delta patches (breaks complete frames) |
| `--lossy` | Lossy compression | Explicitly discards pixel information |
| `--colors < 256` | Color reduction | GIF is already 256-color max, reducing loses colors |
| `--scale < 1` | Scale down | Reduces resolution, fewer pixels |

GIF is already at its format limit. To reduce file size, you must accept quality loss.
This MCP server focuses on **high-quality, lossless frame processing**.

## Related Projects

- [GIF Toolbox Desktop App](../README.md) - Electron + Vue 3 desktop application
- [gifsicle](https://www.lcdf.org/gifsicle/) - The GIF processing engine
- [gifsicle-wasm-browser](https://github.com/nicholasgao/gifsicle-wasm-browser) - WASM version for browser/Node.js

## License

MIT License - feel free to use and modify.

Copyright © 2026 [easygo](https://github.com/wuyongke3)

---

**Made with ❤️ by easygo**