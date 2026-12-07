import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2, FileImage, PackageCheck } from 'lucide-react';
import {
  type PackageFormat,
  type PackageMetadata,
  downloadExtensionPackage,
} from '../lib/clientDownload';

interface ExtensionFileItem {
  path: string;
  size: number;
  isBinary: boolean;
  content: string | null;
}

export default function ExtensionPackageView() {
  const [files, setFiles] = useState<ExtensionFileItem[]>([]);
  const [pkgMeta, setPkgMeta] = useState<PackageMetadata | null>(null);
  const [selectedPath, setSelectedPath] = useState<string>('manifest.json');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [downloadingFmt, setDownloadingFmt] = useState<PackageFormat | null>(null);
  const [dlMessage, setDlMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    let active = true;

    Promise.all([
      fetch('/api/extension/files').then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      }),
      fetch('/downloads/packages.json')
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ])
      .then(([fileData, metaData]) => {
        if (!active) return;
        const list: ExtensionFileItem[] = fileData.files || [];
        setFiles(list);
        if (metaData) setPkgMeta(metaData as PackageMetadata);
        if (list.length > 0 && !list.some((f) => f.path === 'manifest.json')) {
          setSelectedPath(list[0].path);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const selectedFile = files.find((f) => f.path === selectedPath) || null;

  const handleCopy = async () => {
    if (!selectedFile?.content) return;
    await navigator.clipboard.writeText(selectedFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = async (fmt: PackageFormat) => {
    setDownloadingFmt(fmt);
    setDlMessage(null);
    try {
      await downloadExtensionPackage(fmt);
      setDlMessage({
        kind: 'ok',
        text: `已校验二进制文件头并开始下载 autotranslationllm.${fmt}`,
      });
    } catch (err) {
      setDlMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDownloadingFmt(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Binary Packages Download Strip (.zip / .crx / .xpi) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              AutoTranslationLLM 构建产物下载（二进制校验）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              所有安装包均校验二进制魔数（PK / Cr24）后以 Blob 下载；源码与扩展包均以 Unlicense 协议进入公共领域。
            </p>
          </div>
          {pkgMeta && (
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              CRX3 ID: {pkgMeta.extensionId}
            </span>
          )}
        </div>

        {dlMessage && (
          <div
            role="status"
            className={`mb-4 rounded-lg border px-3.5 py-2 text-xs ${
              dlMessage.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/60 dark:text-rose-300'
            }`}
          >
            {dlMessage.text}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* ZIP */}
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  通用扩展源码包 (.zip)
                </span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {pkgMeta ? `${(pkgMeta.zipSize / 1024).toFixed(1)} KB` : 'ZIP'}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                解压后可直接用于 Chromium 120「加载已解压的扩展程序」或 Firefox 140 载入 <code className="font-mono">manifest.json</code>。
              </p>
              {pkgMeta && (
                <p className="truncate font-mono text-[11px] text-slate-400" title={pkgMeta.zipSha256}>
                  SHA256: {pkgMeta.zipSha256.slice(0, 16)}...
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={downloadingFmt !== null}
              onClick={() => handleDownload('zip')}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {downloadingFmt === 'zip' ? '正在下载...' : '下载 .zip 压缩包'}
            </button>
          </div>

          {/* CRX3 */}
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Chromium 包 (.crx · CRX3)
                </span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {pkgMeta ? `${(pkgMeta.crxSize / 1024).toFixed(1)} KB` : 'CRX3'}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                含标准 <code className="font-mono">Cr24 v3</code> Protobuf 头与 RSA-2048 签名；本地可用 <code className="font-mono">npm run build:crx</code> 指定私钥。
              </p>
              {pkgMeta && (
                <p className="truncate font-mono text-[11px] text-slate-400" title={pkgMeta.crxSha256}>
                  SHA256: {pkgMeta.crxSha256.slice(0, 16)}...
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={downloadingFmt !== null}
              onClick={() => handleDownload('crx')}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <PackageCheck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              {downloadingFmt === 'crx' ? '正在下载...' : '下载 .crx (CRX3)'}
            </button>
          </div>

          {/* XPI */}
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Firefox 包 (.xpi)
                </span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {pkgMeta ? `${(pkgMeta.xpiSize / 1024).toFixed(1)} KB` : 'XPI'}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                正式版 Firefox 永久安装需 Mozilla AMO 签名（可用 <code className="font-mono">npm run sign:xpi</code> 自动签名），未签名包用于临时载入。
              </p>
              {pkgMeta && (
                <p className="truncate font-mono text-[11px] text-slate-400" title={pkgMeta.xpiSha256}>
                  SHA256: {pkgMeta.xpiSha256.slice(0, 16)}...
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={downloadingFmt !== null}
              onClick={() => handleDownload('xpi')}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <PackageCheck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              {downloadingFmt === 'xpi' ? '正在下载...' : '下载 .xpi (Firefox)'}
            </button>
          </div>
        </div>
      </section>

      {/* Manual CLI Build, Firefox AMO Signing & GitHub CI/CD Guide */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              手动构建 .xpi / .crx 与 AMO 签名说明
            </h2>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">CLI + AMO API v5</span>
          </div>
          <div className="space-y-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
              <code>{`npm run build:zip                    # 构建通用 .zip
npm run build:xpi                    # 构建 Firefox .xpi
npm run build:crx -- --key=key.pem   # 使用固定私钥签名 CRX3
AMO_JWT_ISSUER=... AMO_JWT_SECRET=... npm run sign:xpi  # Mozilla AMO 签名`}</code>
            </pre>
            <p className="text-slate-600 dark:text-slate-400">
              <strong>为何未签名 XPI 无法在 Firefox 正式版永久安装：</strong>Firefox Release 140 强制要求通过 <code className="font-mono">about:addons</code> 安装的 <code className="font-mono">.xpi</code> 必须带 Mozilla 官方数字签名。本地可打开 <code className="font-mono">about:debugging#/runtime/this-firefox</code> 临时载入 <code className="font-mono">autotranslationllm.xpi</code>，或配置 AMO API 密钥运行 <code className="font-mono">npm run sign:xpi</code> 生成可永久安装的 <code className="font-mono">autotranslationllm-signed.xpi</code>。
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              GitHub Actions CI/CD 与 Unlicense 开源协议
            </h2>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">.github/workflows</span>
          </div>
          <ul className="space-y-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            <li>
              <strong>CI 自动验证 (<code className="font-mono">ci.yml</code>)：</strong>推送或 PR 时自动执行 TypeScript 检查、单元测试、ZIP/XPI/CRX 魔数验证并上传构件。
            </li>
            <li>
              <strong>自动发布 (<code className="font-mono">release.yml</code>)：</strong>推送 <code className="font-mono">v*</code> 标签时自动打包并创建 GitHub Release；在仓库 Secrets 中配置 <code className="font-mono">AMO_JWT_ISSUER</code> / <code className="font-mono">AMO_JWT_SECRET</code> 与可选 <code className="font-mono">CRX_PRIVATE_KEY_PEM</code> 即可自动完成签名发布。
            </li>
            <li>
              <strong>Chromium 开发者加载：</strong>打开 <code className="font-mono">chrome://extensions/</code> 开启开发者模式，加载解压后的 <code className="font-mono">.zip</code> 目录或按策略安装 <code className="font-mono">.crx</code>。
            </li>
            <li>
              <strong>开源协议：</strong>根目录与扩展包内均附带 <code className="font-mono">LICENSE</code>（The Unlicense，零限制公共领域授权）。
            </li>
          </ul>
        </div>
      </section>

      {/* Compatibility Matrix Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Manifest V2 跨浏览器兼容性清单
          </h2>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">Firefox 140 · Chromium 120</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
              <tr>
                <th className="px-6 py-3 font-medium">特性 / API</th>
                <th className="px-6 py-3 font-medium">Firefox 140</th>
                <th className="px-6 py-3 font-medium">Chromium 120</th>
                <th className="px-6 py-3 font-medium">实现细节</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
              <tr>
                <td className="px-6 py-3 font-medium">Manifest 规范</td>
                <td className="px-6 py-3">原生支持 MV2</td>
                <td className="px-6 py-3">支持已解压 / 策略 MV2</td>
                <td className="px-6 py-3 text-slate-500 dark:text-slate-400">
                  browser_action + non-persistent background + 右键菜单「使用 LLM 翻译此页」
                </td>
              </tr>
              <tr>
                <td className="px-6 py-3 font-medium">扩展 API 通信</td>
                <td className="px-6 py-3">chrome.* / browser.*</td>
                <td className="px-6 py-3">chrome.* 回调规范</td>
                <td className="px-6 py-3 text-slate-500 dark:text-slate-400">
                  shared/config.js 统一封装 Promise 兼容层
                </td>
              </tr>
              <tr>
                <td className="px-6 py-3 font-medium">本地网关与推理参数</td>
                <td className="px-6 py-3">无 CORS 限制直连</td>
                <td className="px-6 py-3">无 CORS 限制直连</td>
                <td className="px-6 py-3 text-slate-500 dark:text-slate-400">
                  默认 http://127.0.0.1:80/v1 · 360s 超时 · reasoning_effort · 2048 输入 Token / 1024 单批字符上限
                </td>
              </tr>
              <tr>
                <td className="px-6 py-3 font-medium">夜间友好主题</td>
                <td className="px-6 py-3">跟随系统 / 手动切换</td>
                <td className="px-6 py-3">跟随系统 / 手动切换</td>
                <td className="px-6 py-3 text-slate-500 dark:text-slate-400">
                  弹窗、设置页及 Shadow DOM 悬浮控制栏均支持暗色主题
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Extension Source Code Inspector */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">扩展包真实源码浏览</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              直接读取自工作区 <code className="font-mono">/extension/</code> 目录，与打包的 ZIP / XPI / CRX 内容完全一致
            </p>
          </div>
          {selectedFile && !selectedFile.isBinary && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? '已复制' : '复制当前文件'}
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-8 text-sm text-slate-500 dark:text-slate-400">正在加载扩展源码文件列表...</div>
        ) : error ? (
          <div className="p-8 text-sm text-rose-700 dark:text-rose-400">加载扩展文件失败：{error}</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-[240px_1fr]">
            <aside className="border-b border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60 md:border-b-0 md:border-r">
              <div className="space-y-1">
                {files.map((file) => {
                  const active = file.path === selectedPath;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'bg-white font-semibold text-blue-700 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                          : 'text-slate-700 hover:bg-white/70 dark:text-slate-300 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate font-mono">
                        {file.isBinary ? (
                          <FileImage className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        ) : (
                          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                        <span className="truncate">{file.path}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                        {file.size}B
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            <div className="min-w-0 bg-slate-950 p-5 text-slate-100">
              {selectedFile ? (
                selectedFile.isBinary ? (
                  <div className="flex flex-col items-start gap-2 text-xs text-slate-300">
                    <span className="font-mono text-slate-200">{selectedFile.path}</span>
                    <span>PNG 扩展图标资源（{selectedFile.size} bytes），已包含在导出的 ZIP / XPI / CRX 压缩包中。</span>
                  </div>
                ) : (
                  <pre className="max-h-[480px] overflow-auto font-mono text-xs leading-relaxed text-slate-100">
                    <code>{selectedFile.content}</code>
                  </pre>
                )
              ) : null}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
