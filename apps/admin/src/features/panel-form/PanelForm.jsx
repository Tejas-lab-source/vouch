// @ts-check
import { ApiError, ENDPOINTS } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button, Modal } from '@vouch/ui-web';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { awaitAuditEntry, newestAuditEntry } from '../../entities/audit-entry/await.js';
import { describeAudit } from '../../entities/audit-entry/describe.js';
import { getPath, pathParams, rowId } from '../../shared/lib/panels.js';
import { uuidv7 } from '../../shared/lib/uuid7.js';

/**
 * @typedef {{ name: string, label: string, type: 'text' | 'select' | 'checkbox', required: boolean, maxLength?: number, list?: '|', options?: { value: string, label: string }[], optionsFrom?: { endpoint: string, valueField: string, labelField: string }, from?: string, default?: string | boolean }} FormField
 * @typedef {{ id: string, label: string, endpoint: string, target: 'panel' | 'row', idField?: string, body: Record<string, unknown>, fields: FormField[], showWhen?: { field: string, equals: boolean }, hideWhen?: { field: string, equals: boolean } }} PanelFormDef
 * @typedef {import('../../entities/audit-entry/describe.js').AuditEntry} AuditEntry
 */

/** @param {string} id */
const endpointOf = (id) => new Map(Object.entries(ENDPOINTS)).get(id);

/**
 * The starting value of a field: the row's value for a row form, else the field's default.
 * @param {FormField} field @param {Record<string, unknown> | null} row
 * @returns {string | boolean}
 */
function startValue(field, row) {
  const fromRow = row && field.from ? getPath(row, field.from) : undefined;
  if (field.type === 'checkbox')
    return typeof fromRow === 'boolean' ? fromRow : field.default === true;
  if (field.list && Array.isArray(fromRow)) return fromRow.join(' | ');
  if (typeof fromRow === 'string') return fromRow;
  return typeof field.default === 'string' ? field.default : '';
}

/**
 * A panel form (Phase 19 follow-up): create or edit through an admin endpoint, so staff do not
 * need the API. A new UUIDv7 is made for `idField` each time the dialog opens, so a double click
 * or a retry cannot create twice. The audit entry the change wrote is shown afterwards.
 * @param {{ client: import('@vouch/api-client').ApiClient, form: PanelFormDef, row?: Record<string, unknown>, onDone: () => void }} props
 */
export function PanelForm({ client, form, row, onDone }) {
  const [open, setOpen] = useState(false);
  const formId = useId();
  const endpoint = endpointOf(form.endpoint);
  const rowKey = row ? rowId(row) : null;
  const [values, setValues] = useState(/** @type {Record<string, string | boolean>} */ ({}));
  const [newId, setNewId] = useState(() => uuidv7());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [audit, setAudit] = useState(/** @type {AuditEntry | null} */ (null));
  const [saved, setSaved] = useState(false);
  const done = useRef(false);

  /** @param {FormField} field */
  const valueOf = (field) => values[field.name] ?? startValue(field, row ?? null);

  function reset() {
    setValues({});
    setNewId(uuidv7());
    setError(null);
    setAudit(null);
    setSaved(false);
  }
  function close() {
    if (done.current) {
      done.current = false;
      onDone();
    }
    setOpen(false);
    reset();
  }

  async function submit() {
    if (!endpoint) return;
    setBusy(true);
    setError(null);
    try {
      /** @type {Record<string, unknown>} */
      const body = { ...form.body };
      for (const field of form.fields) {
        const value = valueOf(field);
        if (
          field.type === 'text' &&
          typeof value === 'string' &&
          value.trim() === '' &&
          !field.required
        )
          continue;
        body[field.name] =
          typeof value === 'string' && field.list
            ? value
                .split(field.list)
                .map((item) => item.trim())
                .filter(Boolean)
            : typeof value === 'string' && field.type === 'text'
              ? value.trim()
              : value;
      }
      if (form.idField) body[form.idField] = newId;
      /** @type {Record<string, string>} */
      const params = Object.fromEntries(
        pathParams(endpoint.path).map((name) => [name, String(name === 'id' ? rowKey : '')]),
      );
      // Creates and versioned edits are audited under the new id; other edits under the row's.
      const auditTarget = form.idField ? newId : rowKey;
      const before = await newestAuditEntry(client, auditTarget);
      await client.call(endpoint, { params, body });
      const entry = await awaitAuditEntry(client, {
        targetId: auditTarget,
        beforeId: before?.id ?? null,
      });
      setAudit(/** @type {AuditEntry | null} */ (entry));
      setSaved(true);
      done.current = true;
    } catch (failure) {
      setError(
        t('admin.action.failed', { code: failure instanceof ApiError ? failure.code : 'INTERNAL' }),
      );
    } finally {
      setBusy(false);
    }
  }

  const missing = form.fields.some((f) => {
    if (!f.required || f.type === 'checkbox') return false;
    const v = valueOf(f);
    return typeof v !== 'string' || v.trim() === '';
  });

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => setOpen(true)}
        disabled={!endpoint || (form.target === 'row' && !rowKey)}
      >
        {form.label}
      </Button>
      <Modal open={open} onClose={close} title={form.label}>
        {saved ? (
          <div role="status">
            <p>{t('admin.form.saved')}</p>
            {audit ? <p className="a-audit">{describeAudit(audit)}</p> : null}
            <Button onClick={close}>{t('common.close')}</Button>
          </div>
        ) : (
          <form
            aria-label={form.label}
            onSubmit={(event) => {
              event.preventDefault();
              if (!missing) void submit();
            }}
          >
            {form.fields.map((field) => (
              <FieldInput
                key={field.name}
                client={client}
                idBase={`${formId}-${field.name}`}
                field={field}
                value={valueOf(field)}
                onChange={(v) => setValues((current) => ({ ...current, [field.name]: v }))}
              />
            ))}
            <p>{t('admin.action.confirmBody')}</p>
            {error ? (
              <p className="v-field__error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="a-row">
              <Button type="submit" variant="primary" loading={busy} disabled={missing}>
                {t('admin.form.save')}
              </Button>
              <Button variant="secondary" onClick={close}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}

/** @param {{ client: import('@vouch/api-client').ApiClient, idBase: string, field: FormField, value: string | boolean, onChange: (v: string | boolean) => void }} props */
function FieldInput({ client, idBase, field, value, onChange }) {
  const remote = field.optionsFrom;
  const loaded = useQuery({
    queryKey: ['admin', 'form-options', remote?.endpoint ?? ''],
    enabled: Boolean(remote),
    queryFn: async () => {
      const endpoint = remote ? endpointOf(remote.endpoint) : undefined;
      if (!endpoint) return [];
      const data = /** @type {{ items: Record<string, unknown>[] }} */ (
        await client.call(endpoint, {})
      );
      return data.items;
    },
  });
  const options =
    field.options ??
    (loaded.data ?? []).map((item) => ({
      value: String(remote ? getPath(item, remote.valueField) : ''),
      label: String(remote ? getPath(item, remote.labelField) : ''),
    }));

  if (field.type === 'checkbox') {
    return (
      <div className="v-field a-row">
        <input
          id={idBase}
          type="checkbox"
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
        />
        <label htmlFor={idBase}>{field.label}</label>
      </div>
    );
  }
  return (
    <div className="v-field">
      <label className="v-field__label" htmlFor={idBase}>
        {field.label}
      </label>
      {field.type === 'select' ? (
        <select
          id={idBase}
          className="v-input"
          required={field.required}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{t('admin.form.choose')}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={idBase}
          className="v-input"
          type="text"
          required={field.required}
          maxLength={field.maxLength}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}
