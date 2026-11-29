import React from 'react';
import { CheckCheck, ClipboardCheck } from 'lucide-react';

export type ReviewCheck = {
  position: number;
  label: string;
  passed: boolean;
  updated_at: string | null;
};

export function ReviewPanel({
  number,
  checks,
  pending,
  onChange,
}: {
  number: number;
  checks: ReviewCheck[];
  pending: boolean;
  onChange: (position: number, passed: boolean) => void;
}) {
  const passed = checks.filter((item) => item.passed).length;
  const complete = checks.length > 0 && passed === checks.length;
  return (
    <div className="review-panel">
      <div className={'review-summary ' + (complete ? 'complete' : '')}>
        {complete ? <CheckCheck size={25} /> : <ClipboardCheck size={25} />}
        <div>
          <strong>{complete ? '本版本已完成人工验收' : `v${number} · 等待功能验收`}</strong>
          <span>
            {passed} / {checks.length} 项已确认
          </span>
        </div>
      </div>
      <p className="modal-copy">
        请先在预览中实际操作，再勾选通过的项目。记录自动保存，仅适用于当前版本。
      </p>
      <div className="review-checks">
        {checks.map((item) => (
          <label key={item.position} className={item.passed ? 'passed' : ''}>
            <input
              type="checkbox"
              checked={item.passed}
              disabled={pending}
              onChange={(e) => onChange(item.position, e.target.checked)}
            />
            <span>{item.label}</span>
          </label>
        ))}
      </div>
      <p className="modal-note">这是人工确认记录。生成新版本或恢复历史代码后，需要重新验收。</p>
    </div>
  );
}
