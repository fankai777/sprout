import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { resolve, join, sep } from 'node:path';

export const codexModelName = () => process.env.CODEX_MODEL?.trim() || 'gpt-6.1-terra';

export function responseSchema(kind) {
  const string = { type: 'string' };
  const strings = { type: 'array', items: string };
  const properties =
    kind === 'planner'
      ? { title: string, summary: string, steps: strings, acceptance: strings }
      : kind === 'builder'
        ? {
            summary: string,
            files: {
              type: 'object',
              additionalProperties: false,
              properties: { 'src/App.tsx': string, 'src/styles.css': string },
              required: ['src/App.tsx', 'src/styles.css'],
            },
          }
        : kind === 'advisor'
          ? {
              suggestions: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: { title: string, reason: string, prompt: string },
                  required: ['title', 'reason', 'prompt'],
                },
              },
            }
          : { ok: { type: 'boolean' } };
  return {
    type: 'object',
    additionalProperties: false,
    properties,
    required: Object.keys(properties),
  };
}

export async function callCodex(system, user, signal, kind = 'check') {
  const root = resolve('work/codex-runs');
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(join(root, 'call-'));
  const schemaFile = join(directory, 'schema.json');
  const outputFile = join(directory, 'response.json');
  await writeFile(schemaFile, JSON.stringify(responseSchema(kind)));
  const args = [
    'exec',
    '--model',
    codexModelName(),
    '--ignore-user-config',
    '--ephemeral',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '-c',
    'features.shell_tool=false',
    '-c',
    'features.multi_agent=false',
    '-c',
    'web_search="disabled"',
    '-C',
    directory,
    '--output-schema',
    schemaFile,
    '--output-last-message',
    outputFile,
    '-',
  ];
  // Authentication stays within the official CLI. Never read or copy auth.json.
  const environment = { ...process.env };
  delete environment.OPENAI_API_KEY;
  delete environment.CODEX_API_KEY;
  delete environment.MODEL_API_KEY;
  if (process.env.CODEX_PROXY_URL) {
    environment.HTTP_PROXY = process.env.CODEX_PROXY_URL;
    environment.HTTPS_PROXY = process.env.CODEX_PROXY_URL;
  }
  const timeout = AbortSignal.timeout(Number(process.env.CODEX_TIMEOUT_MS) || 300000);
  const combined = AbortSignal.any([signal, timeout]);
  try {
    combined.throwIfAborted();
    await new Promise((resolveCall, reject) => {
      const child = spawn(process.env.CODEX_EXECUTABLE || 'codex', args, {
        cwd: directory,
        env: environment,
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'ignore', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', (data) => {
        stderr = (stderr + data.toString()).slice(-8000);
      });
      const cancel = () => child.kill();
      combined.addEventListener('abort', cancel, { once: true });
      child.on('error', (error) => {
        combined.removeEventListener('abort', cancel);
        reject(
          new Error(
            error.code === 'ENOENT'
              ? '找不到 Codex CLI，请安装并登录，或设置 CODEX_EXECUTABLE。'
              : '无法启动本机 Codex CLI。',
          ),
        );
      });
      child.on('close', (code) => {
        combined.removeEventListener('abort', cancel);
        if (combined.aborted) return reject(combined.reason);
        if (code === 0) return resolveCall();
        if (/usage limit|rate limit|quota/i.test(stderr))
          return reject(new Error('Codex 订阅额度不足或被限流，请稍后重试。'));
        if (/unauthorized|not logged|401|authentication/i.test(stderr))
          return reject(new Error('Codex 登录已失效，请在本机执行 codex login。'));
        reject(
          new Error(
            `本机 Codex 调用失败（退出码 ${code}）。请用 codex login status 和连通性脚本检查。`,
          ),
        );
      });
      child.stdin.on('error', () => {});
      child.stdin.end(
        `你是应用内的纯文本生成组件。不要使用工具、读取文件、启动命令或委派任务。仅根据下面提供的完整资料返回符合 JSON Schema 的结果。\n\n角色要求：\n${system}\n\n用户与项目资料：\n${user}\n`,
      );
    });
    const output = await readFile(outputFile, 'utf8');
    if (output.length > 1000000) throw new Error('Codex 返回内容超过限制，请缩小需求。');
    return JSON.parse(output);
  } finally {
    if (resolve(directory).startsWith(root + sep))
      await rm(directory, { recursive: true, force: true });
  }
}
