# AutoTranslationLLM

使用 OpenAI 兼容的 `/v1/chat/completions` 接口驱动本地 LLM（Ollama、LM Studio、llama.cpp、vLLM 等）进行网页翻译。采用 **Manifest V2** 规范，兼容 **Firefox 140** 与 **Chromium 120**，界面交互参考现代 Chromium <!--/ Firefox -->原生网页翻译。

本软件基于 **The Unlicense** 协议发布至公共领域（详见 `LICENSE`）。

## 安装方法

### Chromium 120+
1. 解压扩展 `.zip` 压缩包到一个固定目录（确保包含 `manifest.json`）。
2. 打开 `chrome://extensions/`（Edge 打开 `edge://extensions/`）。
3. 开启右上角 **开发者模式 (Developer mode)**。
4. 点击 **加载已解压的扩展程序 (Load unpacked)**，选择解压后的目录即可。

### Firefox 140+
- **临时载入（任意版本 Firefox）**：打开 `about:debugging#/runtime/this-firefox` → 点击 **临时载入附加组件** → 选择 `.xpi` 或解压后的 `manifest.json`。
- **永久安装已签名 `.xpi`**：在本地或 GitHub Actions 中使用 Mozilla AMO API 凭证运行签名命令（`npm run sign:xpi`），生成的已签名 `.xpi` 可直接拖入正式版 Firefox 永久安装；或在 Firefox Developer Edition / Nightly 中设置 `xpinstall.signatures.required = false` 后安装未签名 `.xpi`。

## 本地默认配置

- 默认 API 端点：`http://127.0.0.1:80/v1`
- 默认展示方式：`替换原文`（可在弹窗/设置中切换为 `双语对照`）
- 默认输入 Token 上限：`2048`
- 默认单批合并字符上限：`1024`
- 默认采样参数：`temperature = 1`，`top_p = 0.95`，请求超时 `360s`
