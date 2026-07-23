# web-windows-packager

为已有 Web 构建产物追加 Windows 运行能力，不重新定义、移动、裁剪或优化项目文件。

## 环境要求

- 构建机器：Node.js 22 或更高版本，使用 npm 或 pnpm
- Windows 运行机器：Windows x64 和 Node.js 22 x64

不支持 Yarn 和 Bun。生成的 Windows 产物不需要 npm、pnpm、网络连接或全局安装的静态服务器。

## 安装

```bash
pnpm add --save-dev web-windows-packager
```

## 静态产物

业务项目自行选择构建工具和产物目录。本工具只向该目录追加 `start.cmd`、`README-Windows.txt` 和 `.web-windows-runtime/`。

```json
{
  "scripts": {
    "build": "vite build",
    "build:windows": "web-windows-packager --mode static --port 8000"
  }
}
```

如果产物目录不是默认的 `dist/`：

```bash
web-windows-packager --mode static --static-dir site-output --port 8000
```

默认启用 SPA 回退；传入 `--no-spa` 可以关闭。

## Next.js standalone 产物

先在业务项目的 Next.js 配置中设置 `output: "standalone"`，再添加：

```json
{
  "scripts": {
    "build": "next build",
    "build:windows": "web-windows-packager --mode next --port 8100 --env-file .env.local"
  }
}
```

增强目录仍是 `.next/standalone/`。本工具会追加启动器，补入 Next.js standalone 运行所需且当前缺失的 `public` 和 `.next/static`，物化 pnpm 链接；项目使用 Sharp 时，会将宿主机原生包替换为匹配的 Windows x64 包。发现其他原生 `.node` 模块时会拒绝打包。

`--env-file` 表示明确授权将指定文件复制为 `.next/standalone/.env.local`，请将包含该文件的产物视为敏感内容。

## CLI

```text
--mode <auto|static|next>   默认：auto
--port <1-65535>            默认：3000
--host <address>            默认：0.0.0.0
--build-script <name>       默认：build
--static-dir <path>         默认：dist
--env-file <path>           仅用于 next 模式
--no-spa                    仅用于 static 模式
--help
--version
```

生成的启动器会将配置的主机地址和端口作为默认值。在运行 `start.cmd` 前设置 `HOSTNAME` 或 `PORT`，可以覆盖默认值。

如果项目已经占用了工具预留的生成路径，打包会直接失败，不会覆盖项目文件。重复执行时，只会更新带有本工具生成标记的文件。

## 能力边界

本工具不会内置 Node.js、创建 ZIP/EXE/MSI、配置 Windows 防火墙、安装 Windows 服务、配置开机启动、执行代码签名、打包 Electron 应用，也不会修复 Sharp 以外的原生模块。

## 许可证

MIT
