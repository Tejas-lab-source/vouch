// @ts-check
import { ENDPOINTS } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button, EmptyState, Skeleton } from '@vouch/ui-web';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FieldValue } from '../../entities/field/FieldValue.jsx';
import { FlagToggle } from '../../features/flag-toggle/FlagToggle.jsx';
import { ActionButton } from '../../features/panel-action/ActionButton.jsx';
import { FaceSignupStatus } from '../../features/face-signup-status/FaceSignupStatus.jsx';
import { getPath, offeredOn, rowId } from '../../shared/lib/panels.js';
import { SealedImages } from '../../features/sealed-images/SealedImages.jsx';
import { ClubEvidence } from '../../features/club-evidence/ClubEvidence.jsx';
import { OrganiserDocument } from '../../features/organiser-document/OrganiserDocument.jsx';
import { PanelForm } from '../../features/panel-form/PanelForm.jsx';
import { CorpusExport } from '../../features/gossip-corpus/CorpusExport.jsx';
import { PostAsVouch } from '../../features/post-as-vouch/PostAsVouch.jsx';
import { PostHistory } from '../../features/post-history/PostHistory.jsx';

/**
 * @typedef {{ field: string, label: string, kind: 'text' | 'timestamp' | 'status' | 'user' | 'image' | 'json' | 'link' | 'clubLogo', plainWhen?: { field: string, equals: string, text?: string }[] }} PanelField
 * @typedef {{ id: string, module: string, title: string, list: { endpoint: string, columns: PanelField[], query?: Record<string, string>, alert?: { field: string, label: string } }, detail: { endpoint: string, fields: PanelField[] } | null, actions: import('../../features/panel-action/ActionButton.jsx').PanelAction[], forms?: import('../../features/panel-form/PanelForm.jsx').PanelFormDef[] }} Panel
 */

/** @param {string} id */
const endpointOf = (id) => new Map(Object.entries(ENDPOINTS)).get(id);

/**
 * Phase 26: the first `plainWhen` rule this row matches, as FieldValue props.
 * @param {PanelField} field @param {unknown} row
 * @returns {{ plain?: boolean, plainText?: string }}
 */
function plainFor(field, row) {
  const rule = field.plainWhen?.find((r) => String(getPath(row, r.field) ?? '') === r.equals);
  return rule ? { plain: true, ...(rule.text ? { plainText: rule.text } : {}) } : {};
}

/**
 * Renders any panel from its definition: the list (paged), an optional detail view and the
 * actions on each row. Nothing here knows which module a panel comes from.
 * @param {{ client: import('@vouch/api-client').ApiClient, panel: Panel, role?: 'moderator' | 'admin' }} props
 */
export function PanelView({ client, panel, role = 'moderator' }) {
  const list = useInfiniteQuery({
    queryKey: ['admin', 'panel', panel.id],
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: async ({ pageParam }) => {
      const endpoint = endpointOf(panel.list.endpoint);
      if (!endpoint) throw new Error(`unknown endpoint ${panel.list.endpoint}`);
      return /** @type {{ items: Record<string, unknown>[], nextCursor?: string | null }} */ (
        await client.call(endpoint, {
          // Phase 15A: a panel may fix list parameters (e.g. only priority cases).
          query: { ...(panel.list.query ?? {}), ...(pageParam ? { cursor: pageParam } : {}) },
        })
      );
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const [openId, setOpenId] = useState(/** @type {string | null} */ (null));
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const refresh = () => void list.refetch();
  // Phase 15A: rows the panel marks (a possible ban evasion) are named at the top of the view.
  const alert = panel.list.alert;
  const alerted = alert ? rows.filter((row) => getPath(row, alert.field) === true) : [];

  return (
    <section aria-labelledby="panel-title">
      <div className="a-row a-row--between">
        <h1 id="panel-title">{panel.title}</h1>
        <Button variant="ghost" onClick={refresh}>
          {t('admin.panel.refresh')}
        </Button>
      </div>
      {panel.id === 'clubs.posts' && role === 'admin' ? (
        <PostAsVouch client={client} onDone={refresh} />
      ) : null}
      {panel.id === 'gossip.review' && role === 'admin' ? <CorpusExport client={client} /> : null}
      {panel.id === 'admin.flags' ? <FaceSignupStatus client={client} /> : null}
      {(panel.forms ?? []).some((f) => f.target === 'panel') ? (
        <div className="a-row">
          {(panel.forms ?? [])
            .filter((f) => f.target === 'panel')
            .map((f) => (
              <PanelForm key={f.id} client={client} form={f} onDone={refresh} />
            ))}
        </div>
      ) : null}
      {alert && alerted.length > 0 ? (
        <div className="a-alert" role="alert">
          <strong>{alert.label}</strong>
          <ul>
            {alerted.map((row) => (
              <li key={rowId(row) ?? ''}>
                <code>{String(getPath(row, 'userId') ?? rowId(row))}</code>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {list.isPending ? <Skeleton height={120} /> : null}
      {list.isError ? <EmptyState title={t('common.error')} /> : null}
      {list.isSuccess && rows.length === 0 ? <EmptyState title={t('admin.panel.empty')} /> : null}
      {rows.length > 0 ? (
        <table className="a-table">
          <thead>
            <tr>
              {panel.list.columns.map((c) => (
                <th key={c.field} scope="col">
                  {c.label}
                </th>
              ))}
              <th scope="col">
                <span className="v-visually-hidden">{t('admin.panel.details')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const id = rowId(row) ?? String(getPath(row, 'key') ?? i);
              return (
                <tr key={id} className={alerted.includes(row) ? 'a-row--alert' : undefined}>
                  {panel.list.columns.map((c) => (
                    <td key={c.field}>
                      <FieldValue
                        value={getPath(row, c.field)}
                        kind={c.kind}
                        label={c.label}
                        {...plainFor(c, row)}
                        row={row}
                      />
                    </td>
                  ))}
                  <td className="a-actions">
                    {panel.detail ? (
                      <Button variant="ghost" onClick={() => setOpenId(openId === id ? null : id)}>
                        {openId === id ? t('admin.panel.close') : t('admin.panel.open')}
                      </Button>
                    ) : null}
                    {panel.actions.map((a) => (
                      <ActionButton
                        key={a.id}
                        client={client}
                        action={a}
                        row={row}
                        onDone={refresh}
                      />
                    ))}
                    {(panel.forms ?? [])
                      .filter((f) => f.target === 'row' && offeredOn(row, f))
                      .map((f) => (
                        <PanelForm key={f.id} client={client} form={f} row={row} onDone={refresh} />
                      ))}
                    {panel.id === 'safety.verification-reviews' ||
                    panel.id === 'safety.verification-requests' ? (
                      <SealedImages client={client} row={row} />
                    ) : null}
                    {panel.id === 'clubs.club-requests' ? (
                      <ClubEvidence client={client} row={row} />
                    ) : null}
                    {panel.id === 'events.host-applications' ? (
                      <OrganiserDocument client={client} row={row} />
                    ) : null}
                    {panel.id === 'clubs.posts' && role === 'admin' ? (
                      <PostHistory client={client} row={row} />
                    ) : null}
                    {panel.id === 'admin.flags' ? (
                      <FlagToggle
                        client={client}
                        flag={/** @type {any} */ (row)}
                        onDone={refresh}
                      />
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
      {list.hasNextPage ? (
        <Button
          variant="secondary"
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t('admin.panel.more')}
        </Button>
      ) : null}
      {openId && panel.detail ? <Detail client={client} panel={panel} id={openId} /> : null}
    </section>
  );
}

/** @param {{ client: import('@vouch/api-client').ApiClient, panel: Panel, id: string }} props */
function Detail({ client, panel, id }) {
  const detail = /** @type {NonNullable<Panel['detail']>} */ (panel.detail);
  const query = useQuery({
    queryKey: ['admin', 'detail', panel.id, id],
    queryFn: async () => {
      const endpoint = endpointOf(detail.endpoint);
      if (!endpoint) throw new Error(`unknown endpoint ${detail.endpoint}`);
      return client.call(endpoint, { params: { id } });
    },
  });
  return (
    <section className="a-detail" aria-label={t('admin.panel.details')}>
      <h2>{t('admin.panel.details')}</h2>
      {query.isPending ? <Skeleton height={80} /> : null}
      {query.data ? (
        <dl>
          {detail.fields.map((f) => (
            <div key={f.field} className="a-detail__row">
              <dt>{f.label}</dt>
              <dd>
                <FieldValue
                  value={getPath(query.data, f.field)}
                  kind={f.kind}
                  label={f.label}
                  {...plainFor(f, query.data)}
                  row={query.data}
                />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}
