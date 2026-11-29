import { callModel, modelConfig } from '../server/model.mjs';

if (!modelConfig().configured) {
  console.error('MODEL_API_KEY 未配置。请填写 .env 后重新执行。');
  process.exit(1);
}
try {
  const result = await callModel(
    'Return only valid JSON: {"ok":true}. Do not use markdown.',
    'Check connectivity.',
    new AbortController().signal,
  );
  if (result.ok !== true) throw new Error('模型已响应，但未遵循 JSON 输出约定。');
  console.log(`模型连接与 JSON 输出验证通过：${modelConfig().model}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
