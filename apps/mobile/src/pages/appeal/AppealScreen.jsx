// @ts-check
import { useAppeal } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Input, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { appealToken } from '../../shared/lib/appeal-token.js';

/** A ban appeal (Phase 15A, ADR 0035) with the in-memory appeal-only token. */
export function AppealScreen() {
  const { colors, space } = useTheme();
  const router = useRouter();
  const [token] = useState(appealToken);
  const { status, submit } = useAppeal(token);
  const [statement, setStatement] = useState('');
  const body = { marginBottom: space[3] };
  const back = (
    <Button variant="ghost" title={t('appeal.signIn')} onPress={() => router.replace('/sign-in')} />
  );
  if (!token || status.isError) {
    return (
      <ScrollView contentContainerStyle={{ padding: space[4] }}>
        <Text style={body}>{t('appeal.expired')}</Text>
        {back}
      </ScrollView>
    );
  }
  const current = submit.isSuccess ? 'pending' : status.data?.status;
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space[4] }}
    >
      <Text variant="h2" accessibilityRole="header" style={body}>
        {t('appeal.title')}
      </Text>
      {current === 'pending' ? <Text style={body}>{t('appeal.pending')}</Text> : null}
      {current === 'upheld' ? <Text style={body}>{t('appeal.upheld')}</Text> : null}
      {current === 'overturned' ? <Text style={body}>{t('appeal.overturned')}</Text> : null}
      {current === 'none' ? (
        <>
          <Text style={body}>{t('appeal.body')}</Text>
          <Input
            label={t('appeal.statement')}
            value={statement}
            maxLength={2000}
            multiline
            onChangeText={setStatement}
          />
          {submit.isError ? <Text color={colors.dangerText}>{t('common.error')}</Text> : null}
          <Button
            title={t('appeal.submit')}
            disabled={statement.trim().length < 10}
            loading={submit.isPending}
            onPress={() => submit.mutate(statement)}
          />
        </>
      ) : null}
      {back}
    </ScrollView>
  );
}
