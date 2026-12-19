// @ts-check
import { REPORT_CATEGORIES, reportCategory } from '@vouch/domain';
import { useBlock, useReport } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import {
  Ban,
  Button,
  Flag,
  IconButton,
  icons,
  Input,
  Sheet,
  Text,
  useTheme,
} from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { DownloadChat } from '../../entities/conversation-export/DownloadChat.jsx';
import { Choice } from '../../shared/ui/Choice.jsx';

/**
 * Report and Block for someone's card. Blocking is confirmed first and never revealed to the
 * other person. `compact` shows one ⋮ menu (the chat header, Phase 28 C3) holding Report, Block
 * and Download.
 *
 * Phase 15A (ADR 0033): the precise categories (intimate images first), which photos (by
 * position on their card), "these are my photos" for a fake profile (impersonation), and in a
 * chat the last messages from them. The worst categories then offer the victim help screen.
 * In a chat, "Download this chat" (evidence) is in the header before any report, and in the
 * report sheet (decision 30).
 * @param {{ user: { userId: string, name: string, photos?: unknown[] }, onBlocked?: () => void, compact?: boolean, context?: 'profile' | 'chat' | 'radar', conversationId?: string, recentSeqs?: number[], openRequest?: { seq: number } | null }} props
 */
export function CardSafetyActions({
  user,
  onBlocked,
  compact = false,
  context = 'profile',
  conversationId,
  recentSeqs = [],
  openRequest = null,
}) {
  const { colors, space } = useTheme();
  const router = useRouter();
  const [dialog, setDialog] = useState(/** @type {null | 'report' | 'block'} */ (null));
  const [menu, setMenu] = useState(false);
  // Phase 22: a game card's Report opens this dialog from outside.
  useEffect(() => {
    if (openRequest) setDialog('report');
  }, [openRequest]);
  const [reason, setReason] = useState(/** @type {string | null} */ (null));
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState(/** @type {number[]} */ ([]));
  const [photosAreMine, setPhotosAreMine] = useState(false);
  const [withMessages, setWithMessages] = useState(true);
  const report = useReport();
  const block = useBlock();
  const category = reason ? reportCategory(reason) : null;
  const photoCount = Math.min(user.photos?.length ?? 0, 6);
  const close = () => {
    setDialog(null);
    setReason(null);
    setNote('');
    setPhotos([]);
    setPhotosAreMine(false);
    setWithMessages(true);
    report.reset();
  };
  /** @param {number} i */
  const togglePhoto = (i) =>
    setPhotos((current) =>
      current.includes(i) ? current.filter((p) => p !== i) : [...current, i],
    );
  const openHelp = () => {
    close();
    router.push(conversationId ? `/safety-help?c=${conversationId}` : '/safety-help');
  };
  const submit = () => {
    if (!reason) return;
    const seqs = category?.messages && withMessages ? recentSeqs.slice(-20) : [];
    report.mutate({
      targetId: user.userId,
      context,
      reason: /** @type {any} */ (reason),
      ...(conversationId ? { conversationId } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(category?.photos && photos.length > 0 ? { photoIndexes: photos } : {}),
      ...(context === 'chat' && seqs.length > 0 ? { messageSeqs: seqs } : {}),
      ...(reason === 'fake_profile' && photosAreMine ? { photosAreMine: true } : {}),
    });
  };
  return (
    <View style={{ flexDirection: 'row', gap: space[1] }}>
      {compact ? (
        <>
          {/* Phase 28 (C3): one ⋮ menu in the header holds Report, Block and Download. */}
          <IconButton icon={icons.more} label={t('safety.more')} onPress={() => setMenu(true)} />
          <Sheet open={menu} onClose={() => setMenu(false)} title={t('safety.more')}>
            <View style={{ gap: space[2] }}>
              <Button
                variant="ghost"
                block
                icon={Flag}
                title={t('safety.report')}
                onPress={() => {
                  setMenu(false);
                  setDialog('report');
                }}
              />
              <Button
                variant="ghost"
                block
                icon={Ban}
                title={t('safety.block')}
                onPress={() => {
                  setMenu(false);
                  setDialog('block');
                }}
              />
              {conversationId ? (
                <DownloadChat conversationId={conversationId} variant="ghost" />
              ) : null}
            </View>
          </Sheet>
        </>
      ) : (
        <>
          <Button
            variant="ghost"
            compact
            icon={Flag}
            title={t('safety.report')}
            onPress={() => setDialog('report')}
          />
          <Button
            variant="ghost"
            compact
            icon={Ban}
            title={t('safety.block')}
            onPress={() => setDialog('block')}
          />
          {conversationId ? <DownloadChat conversationId={conversationId} variant="ghost" /> : null}
        </>
      )}
      <Sheet
        open={dialog === 'report'}
        onClose={close}
        title={t('safety.report.title', { name: user.name })}
      >
        {report.isSuccess ? (
          <View style={{ gap: space[3] }}>
            <Text accessibilityLiveRegion="polite" color={colors.successText}>
              {t('safety.report.sent')}
            </Text>
            {conversationId ? <DownloadChat conversationId={conversationId} /> : null}
            {category?.help ? (
              <Button title={t('safety.report.getHelp')} onPress={openHelp} />
            ) : null}
          </View>
        ) : (
          <ScrollView style={{ maxHeight: 520 }}>
            <Text variant="label" style={{ marginBottom: space[2] }}>
              {t('safety.report.reason')}
            </Text>
            {REPORT_CATEGORIES.map(({ code, key }) => (
              <Choice
                key={code}
                wide
                label={t(/** @type {any} */ (key))}
                selected={reason === code}
                onPress={() => setReason(code)}
              />
            ))}
            {reason === 'intimate_image' || (reason === 'fake_profile' && photosAreMine) ? (
              <Text color={colors.warningText} style={{ marginBottom: space[2] }}>
                {t('safety.report.urgent')}
              </Text>
            ) : null}
            {reason === 'fake_profile' ? (
              <Choice
                wide
                kind="checkbox"
                label={t('safety.report.photosAreMine')}
                selected={photosAreMine}
                onPress={() => setPhotosAreMine(!photosAreMine)}
              />
            ) : null}
            {category?.photos && photoCount > 0 ? (
              <View>
                <Text variant="label" style={{ marginBottom: space[2] }}>
                  {t('safety.report.photos')}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {Array.from({ length: photoCount }, (_, i) => (
                    <Choice
                      key={i}
                      kind="checkbox"
                      label={t('safety.report.photoN', { n: i + 1 })}
                      selected={photos.includes(i)}
                      onPress={() => togglePhoto(i)}
                    />
                  ))}
                </View>
              </View>
            ) : null}
            {context === 'chat' && category?.messages && recentSeqs.length > 0 ? (
              <Choice
                wide
                kind="checkbox"
                label={t('safety.report.messages', { count: Math.min(recentSeqs.length, 20) })}
                selected={withMessages}
                onPress={() => setWithMessages(!withMessages)}
              />
            ) : null}
            <Input
              label={t('safety.report.note')}
              value={note}
              maxLength={500}
              multiline
              onChangeText={setNote}
            />
            {report.isError ? <Text color={colors.dangerText}>{t('common.error')}</Text> : null}
            <Button
              title={t('safety.report.submit')}
              disabled={!reason}
              loading={report.isPending}
              onPress={submit}
            />
            {conversationId ? (
              <DownloadChat conversationId={conversationId} variant="ghost" />
            ) : null}
            {category?.help ? (
              <Button variant="ghost" title={t('safety.report.getHelp')} onPress={openHelp} />
            ) : null}
          </ScrollView>
        )}
      </Sheet>
      <Sheet
        open={dialog === 'block'}
        onClose={close}
        title={t('safety.block.title', { name: user.name })}
      >
        <Text>{t('safety.block.body')}</Text>
        <Button
          variant="danger"
          title={t('safety.block.confirm')}
          loading={block.isPending}
          onPress={() =>
            block.mutate(user.userId, {
              onSuccess: () => {
                close();
                onBlocked?.();
              },
            })
          }
        />
      </Sheet>
    </View>
  );
}
