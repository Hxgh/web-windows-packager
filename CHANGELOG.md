# web-windows-packager

## 0.2.0

### Minor Changes

- 2fb023b: 增强或打包成功后，在项目根目录统一产出固定格式交付包 `<name>-vYYYYMMDDHHmm.zip`：本地时间、分钟精度、项目名取自 `package.json` 的 `name`（作用域包保留作用域，如 `@scope/app` → `scope-app-v202608121530.zip`）；压缩包内含同名根目录，同名文件已存在时拒绝覆盖。

  新增 `--package-only`：仅执行构建与固定格式打包，不追加 Windows 运行能力，用于替代业务项目自带的 zip 脚本。

## 0.1.0

### Minor Changes

- b0307b5: 发布首个稳定 CLI，为静态产物和 Next.js standalone 产物追加 Windows 运行能力。
