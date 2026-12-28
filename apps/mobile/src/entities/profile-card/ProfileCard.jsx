// @ts-check
import { collegeChip, lockTeaser, useCardSignals, verificationKey } from '@vouch/features-core';
import { enumLabel, t, whyTexts } from '@vouch/i18n';
import {
  Button,
  Chip,
  GraduationCap,
  Icon,
  Lock,
  StatusBadge,
  Text,
  useTheme,
} from '@vouch/ui-native';
import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { CardDetails } from './CardDetails.jsx';

/**
 * Someone's profile card: the 400 px photo, name and age, the college as a chip and the start
 * of the bio; "View profile" shows the whole bio and every photo at 1080 px. Only fields we
 * have are shown. expo-image caches in memory and on disk.
 * `track` is set only for the deck: it reports how long the full profile was open (a bucket) and
 * whether 3 or more photos were looked at (ADR 0055), when the server has tracking on.
 * @param {{ card: import('@vouch/features-core').ProfileCard, badges?: import('react').ReactNode, actions?: import('react').ReactNode, track?: boolean, onPhotoError?: () => void }} props
 */
export function ProfileCard({ card, badges = null, actions = null, track = false, onPhotoError }) {
  const { colors, space, radius, shadow } = useTheme();
  const [open, setOpen] = useState(false);
  const signals = useCardSignals(card, track);
  /** Where each detail photo sits in the scroll content, to tell which have been scrolled to. */
  const layouts = useRef(/** @type {Map<number, { y: number, height: number }>} */ (new Map()));
  /** @param {{ nativeEvent: { contentOffset: { y: number }, layoutMeasurement: { height: number } } }} event */
  const onScroll = ({ nativeEvent }) => {
    const bottom = nativeEvent.contentOffset.y + nativeEvent.layoutMeasurement.height;
    for (const [index, box] of layouts.current) {
      if (box.y + box.height / 2 <= bottom) signals.photoSeen(index);
    }
  };
  const toggle = () => {
    if (open) signals.closed();
    else signals.opened();
    setOpen(!open);
  };
  const label = t('deck.card.label', { name: card.name, age: card.age });
  const main = card.photos.at(0);
  const teaser = lockTeaser(card);
  // The photo keeps the card, the Pass and Like buttons and the tab bar on one phone screen.
  const { height: screenHeight } = useWindowDimensions();
  const photo = { width: '100%', height: Math.round(screenHeight * 0.46) };
  return (
    <View
      accessibilityLabel={label}
      style={{
        // Phase 28: a raised paper card with a hairline edge and the card shadow.
        borderRadius: radius.modal,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        backgroundColor: colors.surfaceRaised,
        ...shadow.card,
      }}
    >
      <View
        style={{
          borderTopLeftRadius: radius.modal,
          borderTopRightRadius: radius.modal,
          overflow: 'hidden',
        }}
      >
        {main ? (
          <Image
            source={{ uri: main.w400 }}
            accessibilityLabel={t('deck.card.photo', { n: 1, name: card.name })}
            cachePolicy="memory-disk"
            contentFit="cover"
            onError={onPhotoError}
            style={{ ...photo, backgroundColor: colors.surfaceMuted }}
          />
        ) : (
          <View style={{ ...photo, backgroundColor: colors.surfaceMuted }} />
        )}
        {card.photos.length > 1 ? (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: 'absolute',
              top: space[3],
              right: space[3],
              paddingHorizontal: space[2],
              paddingVertical: 2,
              borderRadius: radius.pill,
              backgroundColor: colors.scrim,
            }}
          >
            <Text variant="caption" color={colors.onPrimary}>
              1 / {card.photos.length}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={{ padding: space[4], gap: space[2] }}>
        <Text variant="h2" style={{ fontSize: 24, lineHeight: 28 }}>
          {label}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {/* Phase 30 (D4): no college chip for a face-verified account. */}
          {collegeChip(card) ? <Chip icon={GraduationCap}>{collegeChip(card) ?? ''}</Chip> : null}
          {/* Phase 24 (ADR 0113, D1): someone from another campus in the cluster. */}
          {card.visiting && collegeChip(card) ? (
            <Chip>{t('discovery.visiting', { college: collegeChip(card) ?? '' })}</Chip>
          ) : null}
          {/* Phase 15A (ADR 0029): every card says how the student was verified. */}
          <StatusBadge status="verified">{t(verificationKey(card))}</StatusBadge>
          {badges}
        </View>
        {teaser ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon icon={Lock} size={16} />
            <Text accessibilityRole="text" variant="caption" muted>
              {t(teaser.key, { count: teaser.count })}
            </Text>
          </View>
        ) : null}
        {card.bio && !open ? <Text numberOfLines={2}>{card.bio}</Text> : null}
        {!open && card.lookingFor ? (
          <Text variant="caption" muted>
            {enumLabel('lookingFor', card.lookingFor)}
          </Text>
        ) : null}
        <View style={{ alignSelf: 'flex-start', marginLeft: -space[3] }}>
          <Button
            variant="ghost"
            compact
            title={open ? t('deck.card.less') : t('deck.card.more')}
            onPress={toggle}
          />
        </View>
        <WhyThisPerson why={card.why} />
        {open ? (
          <ScrollView
            style={{ maxHeight: 480 }}
            focusable
            onScroll={track ? onScroll : undefined}
            scrollEventThrottle={250}
          >
            {card.bio ? <Text style={{ marginBottom: space[3] }}>{card.bio}</Text> : null}
            <View style={{ marginBottom: space[3] }}>
              <CardDetails card={card} />
            </View>
            {card.photos.map((photo, i) => (
              <Image
                key={photo.w1080}
                onLayout={(event) => {
                  layouts.current.set(i, event.nativeEvent.layout);
                  // Visible without scrolling (the details box is at most 480 high).
                  const { y, height } = event.nativeEvent.layout;
                  if (track && y + height / 2 <= 480) signals.photoSeen(i);
                }}
                source={{ uri: photo.w1080 }}
                accessibilityLabel={t('deck.card.photo', { n: i + 1, name: card.name })}
                cachePolicy="memory-disk"
                contentFit="cover"
                style={{
                  width: '100%',
                  aspectRatio: 4 / 5,
                  marginBottom: space[2],
                  borderRadius: radius.md,
                }}
              />
            ))}
          </ScrollView>
        ) : null}
        {actions}
      </View>
    </View>
  );
}

/**
 * "Why this person?" (Phase 17, ADR 0059): one or two plain reasons the server chose, each from
 * what is on both cards. Nothing here is a score, and nothing says anyone liked you.
 * @param {{ why?: ReadonlyArray<{ kind: string, [key: string]: any }> }} props
 */
function WhyThisPerson({ why }) {
  const { space } = useTheme();
  const [shown, setShown] = useState(false);
  const texts = whyTexts(why);
  if (texts.length === 0) return null;
  return (
    <View>
      <View style={{ alignSelf: 'flex-start', marginLeft: -space[3] }}>
        <Button
          variant="ghost"
          compact
          title={t('deck.why.button')}
          onPress={() => setShown(!shown)}
        />
      </View>
      {shown ? (
        <View accessibilityLabel={t('deck.why.title')}>
          {texts.map((text) => (
            <Text key={text} variant="caption" muted>
              {`• ${text}`}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}
