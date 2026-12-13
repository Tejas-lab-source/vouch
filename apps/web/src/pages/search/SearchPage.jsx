// @ts-check
import {
  searchErrorKind,
  searchViewState,
  useProfileCatalog,
  useSearchEnabled,
  useSearchFilters,
  useSearchPeople,
  useSearchSettings,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, EmptyState, Skeleton } from '@vouch/ui-web';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { DiscoverabilityChoice } from '../../features/search/DiscoverabilityChoice.jsx';
import { SearchForm } from '../../features/search/SearchForm.jsx';
import { SearchResults } from '../../widgets/search/SearchResults.jsx';

/**
 * The Search tab (Phase 21). Not in the tab bar while `search.v1` is off. The typed text lives in
 * the form only; results are held for this screen and dropped when it closes. No counts.
 */
export function SearchPage() {
  const enabled = useSearchEnabled();
  const settings = useSearchSettings({ enabled });
  const ready =
    enabled && settings.data?.enabled !== false && settings.data?.discoverability !== null;
  const filters = useSearchFilters({ enabled: ready });
  const catalog = useProfileCatalog();
  const search = useSearchPeople();
  // Phase 26: the College Hub's People tab opens Search preset to the student's college.
  const [params] = useSearchParams();
  const presetCollege = params.get('college') ?? undefined;
  const [last, setLast] = useState(
    /** @type {import('@vouch/features-core').SearchForm | null} */ (null),
  );
  const [pages, setPages] = useState(/** @type {any[][]} */ ([]));
  const [hasMore, setHasMore] = useState(false);

  const error = settings.error ?? filters.error ?? search.error;
  const kind = error ? searchErrorKind(error) : null;
  const view = searchViewState({
    enabled,
    settings: settings.data,
    loading: settings.isLoading,
    errorKind: kind === 'restricted' || kind === 'disabled' ? kind : null,
  });

  /** @param {import('@vouch/features-core').SearchForm} form @param {number} page */
  const run = (form, page) =>
    search.mutate(
      { form, page },
      {
        onSuccess: (res) => {
          setLast(form);
          setHasMore(res.hasMore);
          setPages(page === 1 ? [res.results] : [...pages, res.results]);
        },
      },
    );

  if (view === 'disabled') return <EmptyState title={t('search.state.disabled')} />;
  if (view === 'loading') return <Skeleton height={240} />;
  if (view === 'restricted') {
    return (
      <div className="w-page w-page--narrow w-stack">
        <EmptyState
          title={t('search.state.restricted')}
          action={
            <a className="v-button v-button--secondary" href="/safety/help">
              {t('search.state.restrictedContact')}
            </a>
          }
        />
      </div>
    );
  }
  if (view === 'choose') {
    return (
      <div className="w-page w-page--narrow w-stack">
        <h1 className="w-title">{t('search.title')}</h1>
        <p>{t('search.state.choose')}</p>
        <DiscoverabilityChoice value={null} name="search-choose" />
      </div>
    );
  }

  const results = pages.flat();
  const searched = last !== null && !search.isPending;
  return (
    <div className="w-page w-page--narrow w-stack">
      <h1 className="w-title">{t('search.title')}</h1>
      <p className="w-muted">{t('search.intro')}</p>
      <SearchForm
        initial={presetCollege ? { collegeId: presetCollege } : undefined}
        filters={filters.data}
        catalog={catalog.data}
        busy={search.isPending && pages.length === 0}
        onSearch={(form) => {
          setPages([]);
          setLast(null);
          run(form, 1);
        }}
      />
      {kind === 'limit' ||
      kind === 'invalid' ||
      kind === 'incomplete' ||
      kind === 'offline' ||
      kind === 'error' ? (
        <p role="alert">{t(`search.state.${kind}`)}</p>
      ) : null}
      {searched && results.length === 0 && !error ? (
        <EmptyState title={t('search.empty.title')} body={t('search.empty.body')} />
      ) : null}
      {results.length > 0 ? <SearchResults results={results} /> : null}
      {hasMore && pages.length === 1 && last ? (
        <Button variant="secondary" block loading={search.isPending} onClick={() => run(last, 2)}>
          {t('search.more')}
        </Button>
      ) : null}
    </div>
  );
}
