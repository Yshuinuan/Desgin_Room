import { useCallback, useEffect, useId, useState } from 'react';
import { RefreshCw } from 'lucide-react';

import { AI_DEFAULTS } from '../../../shared/ai';
import { getQws, toast } from '../../stores';
import { Button, Checkbox, Field, Input } from '../../ui';
import { KindsSection } from './KindsSection';
import {
  aiFormFromSettings,
  formAfterSave,
  toSettingsUpdate,
  validateAiForm,
  type AiFormField,
  type AiFormValues,
} from './settingsModel';
import './settings.css';

type PageStatus = 'loading' | 'ready' | 'error';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatClock(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}

/**
 * 设置页（P4b R1–R4、P4c R4）：
 * - 「AI 识图」：进入时 `settings.get()`，key 只显示 hasKey，不回显明文；保存走 `settings.save`；
 * - 「品类」：内置/自定义品类的显示名、预设清单、词条类型、AI 提示词与版本管理；
 * - 保存失败都保留表单并显示可读错误；保存只由按钮触发，不绑定 Enter（避免 IME 组合期误提交）。
 */
export function SettingsPage() {
  const [status, setStatus] = useState<PageStatus>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [values, setValues] = useState<AiFormValues | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const sectionTitleId = useId();
  const baseUrlId = useId();
  const modelId = useId();
  const maxTokensId = useId();
  const apiKeyId = useId();

  const load = useCallback(async (): Promise<void> => {
    setStatus('loading');
    setLoadError(null);
    try {
      const result = await getQws().settings.get();
      if (!result.ok) throw new Error(result.error.message);
      setValues(aiFormFromSettings(result.data.ai));
      setSavedAt(null);
      setStatus('ready');
    } catch (caught) {
      setLoadError(errorMessage(caught));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const update = <K extends AiFormField>(field: K, value: AiFormValues[K]): void => {
    setValues((current) => (current ? { ...current, [field]: value } : current));
    setSaveError(null);
    setSavedAt(null);
  };

  const save = async (): Promise<void> => {
    if (!values || saving) return;
    const validation = validateAiForm(values);
    if (!validation.ok) {
      setSaveError(validation.message);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const result = await getQws().settings.save(toSettingsUpdate(values));
      if (!result.ok) throw new Error(result.error.message);
      // 以主进程返回为准：key 输入清空、clearKey 复位、hasKey 更新。
      setValues(formAfterSave(result.data.ai));
      setSavedAt(new Date());
      toast('设置已保存', 'success');
    } catch (caught) {
      // 保留当前表单，方便用户修正后重试。
      setSaveError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  if (status === 'loading') {
    return (
      <div className="qws-settings qws-settings--state">
        <div className="qws-loading">正在读取设置…</div>
      </div>
    );
  }

  if (status === 'error' || !values) {
    return (
      <div className="qws-settings qws-settings--state">
        <div className="qws-error-panel" role="alert">
          <div className="qws-error-panel__title">设置读取失败</div>
          <div className="qws-error-panel__message">{loadError ?? '未知错误'}</div>
          <div className="qws-error-panel__message">
            设置文件可能损坏或被占用。可以重试；若持续失败，请检查数据目录里的「设置.json」。
          </div>
          <div className="qws-error-panel__actions">
            <Button variant="primary" onClick={() => void load()}>
              <RefreshCw size={14} aria-hidden="true" />
              重试
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="qws-settings">
      <header className="qws-settings__header">
        <h1 className="qws-settings__title">设置</h1>
        <p className="qws-settings__hint">
          全局设置与品类配置保存在数据目录。修改后点各区的保存按钮生效。
        </p>
      </header>

      <section className="qws-settings__section" aria-labelledby={sectionTitleId}>
        <div className="qws-settings__section-head">
          <h2 id={sectionTitleId} className="qws-settings__section-title">
            AI 识图
          </h2>
          <span
            className={`qws-settings__key-state${values.hasKey ? ' is-set' : ''}`}
            aria-live="polite"
          >
            {values.hasKey ? 'API key 已设置' : 'API key 未设置'}
          </span>
        </div>
        <p className="qws-settings__section-hint">
          启用后，在画布选中一张图片即可使用「识别标签」。识别时会把图片发送到你配置的服务地址；
          关闭后画布不提供识图入口。
        </p>

        <div className="qws-settings__form">
          <div className="qws-settings__checks">
            <Checkbox
              checked={values.enabled}
              onChange={(checked) => update('enabled', checked)}
              disabled={saving}
              label="启用识图"
            />
            <Checkbox
              checked={values.sendProviderExtras}
              onChange={(checked) => update('sendProviderExtras', checked)}
              disabled={saving}
              label="发送服务扩展参数"
            />
            <Checkbox
              checked={values.markAiInReport}
              onChange={(checked) => update('markAiInReport', checked)}
              disabled={saving}
              label="报告标记 AI 来源"
            />
          </div>

          <div className="qws-settings__row">
            <Field
              label="服务地址"
              htmlFor={baseUrlId}
              hint="http / https 地址；保存时会由主进程校验格式"
            >
              <Input
                id={baseUrlId}
                value={values.baseUrl}
                placeholder={AI_DEFAULTS.baseUrl}
                disabled={saving}
                onChange={(event) => update('baseUrl', event.target.value)}
              />
            </Field>
            <Field label="模型" htmlFor={modelId} hint={`默认 ${AI_DEFAULTS.model}`}>
              <Input
                id={modelId}
                value={values.model}
                placeholder={AI_DEFAULTS.model}
                disabled={saving}
                onChange={(event) => update('model', event.target.value)}
              />
            </Field>
          </div>

          <Field
            label="输出 token 上限"
            htmlFor={maxTokensId}
            hint={`非法值按默认 ${AI_DEFAULTS.maxTokens} 保存`}
          >
            <Input
              id={maxTokensId}
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={values.maxTokens}
              disabled={saving}
              onChange={(event) => update('maxTokens', event.target.value)}
            />
          </Field>

          <fieldset className="qws-settings__key" disabled={saving}>
            <legend>API key</legend>
            <p className="qws-settings__key-status">
              当前：{values.hasKey ? '已设置' : '未设置'}（只显示是否已设置，不回显明文）
            </p>
            <Field
              label="新 API key"
              htmlFor={apiKeyId}
              hint="留空 = 保留已保存的 key；填写后保存即替换"
            >
              <Input
                id={apiKeyId}
                type="password"
                autoComplete="new-password"
                value={values.apiKey}
                disabled={saving || values.clearKey}
                placeholder={values.hasKey ? '留空保留已保存的 key' : '未设置'}
                onChange={(event) => update('apiKey', event.target.value)}
              />
            </Field>
            <Checkbox
              checked={values.clearKey}
              onChange={(checked) => update('clearKey', checked)}
              disabled={saving || !values.hasKey}
              label="清除已保存的 key"
            />
          </fieldset>

          <div className="qws-settings__notice" role="note">
            key 明文保存在数据目录的「设置.json」中。分享或备份数据目录时，请保护这份文件。
          </div>

          {saveError && (
            <div className="qws-settings__error" role="alert">
              保存失败：{saveError}
            </div>
          )}

          <div className="qws-settings__actions">
            <Button variant="primary" onClick={() => void save()} disabled={saving}>
              {saving ? '保存中…' : '保存设置'}
            </Button>
            {savedAt && (
              <span className="qws-settings__saved" role="status">
                已保存 {formatClock(savedAt)}
              </span>
            )}
            <span className="qws-settings__spacer" />
            <span className="qws-settings__hint">保存后立即生效；重新进入本页会重新读取。</span>
          </div>
        </div>
      </section>

      <KindsSection />
    </div>
  );
}
