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
import { Button, EmptyState, Skeleton, Text, useTheme } from '@vouch/ui-native';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView } from 'react-native';
import { DiscoverabilityChoice } from '../../features/search/DiscoverabilityChoice.jsx';
import { SearchForm } from '../../features/search/SearchForm.jsx';
import { ScreenHeader } from '../../shared/ui/ScreenHeader.jsx';
import { SearchResults } from '../../widgets/search/SearchResults.jsx';

/**
 * The Search tab (Phase 21). Not in the tab bar while `search.v1` is off. The typed text lives in
 * the form only; results are held for this screen and dropped when it closes. No counts.
 */
export function SearchScreen() {
  const { space } = useTheme();
  const params = useLocalSearchParams();
  const presetCollege = typeof params.college === 'string' ? params.college : undefined;
  const enabled = useSearchEnabled();
  const settings = useSearchSettings({ enabled });
  const ready =
    enabled && settings.data?.enabled !== false && settings.data?.discoverability !== null;
  const filters = useSearchFilters({ enabled: ready });
  const catalog = useProfileCatalog();
  const search = useSearchPeople();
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
      <EmptyState
        title={t('search.state.restricted')}
        action={
          <Button
            variant="secondary"
            title={t('search.state.restrictedContact')}
            onPress={() => void Linking.openURL('mailto:support@vouch.app')}
          />
        }
      />
    );
  }
  if (view === 'choose') {
    return (
      <ScrollView contentContainerStyle={{ padding: space[4], gap: space[3] }}>
        <ScreenHeader title={t('search.title')} />
        <Text>{t('search.state.choose')}</Text>
        <DiscoverabilityChoice value={null} />
      </ScrollView>
    );
  }

  const results = pages.flat();
  const searched = last !== null && !search.isPending;
  return (
    <ScrollView
      contentContainerStyle={{ padding: space[4], gap: space[3] }}
      keyboardShouldPersistTaps="handled"
    >
      <ScreenHeader title={t('search.title')} />
      <Text muted>{t('search.intro')}</Text>
      <SearchForm
        initial={presetCollege ? { collegeId: presetCollege } : {}}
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
        <Text accessibilityRole="alert">{t(`search.state.${kind}`)}</Text>
      ) : null}
      {searched && results.length === 0 && !error ? (
        <EmptyState title={t('search.empty.title')} body={t('search.empty.body')} />
      ) : null}
      {results.length > 0 ? <SearchResults results={results} /> : null}
      {hasMore && pages.length === 1 && last ? (
        <Button
          variant="secondary"
          title={t('search.more')}
          loading={search.isPending}
          onPress={() => run(last, 2)}
        />
      ) : null}
    </ScrollView>
  );
}
