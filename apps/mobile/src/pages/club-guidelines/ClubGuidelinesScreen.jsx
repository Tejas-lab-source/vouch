// @ts-check
import { clubGuidelines, LATEST_CLUB_GUIDELINES } from '@vouch/i18n/club-guidelines';
import { t } from '@vouch/i18n';
import { Card, Text, useTheme } from '@vouch/ui-native';
import { ScrollView, View } from 'react-native';

/** The club posting guidelines (Phase 15B). */
export function ClubGuidelinesScreen() {
  const { colors, space } = useTheme();
  const guidelines = clubGuidelines(LATEST_CLUB_GUIDELINES);
  if (!guidelines) return null;
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space[4], gap: space[3] }}
    >
      <Text muted>
        {t('clubGuidelines.version', {
          version: guidelines.version,
          date: guidelines.effectiveDate,
        })}
      </Text>
      {guidelines.sections.map((section) => (
        <Card key={section.heading}>
          <View style={{ gap: space[2] }}>
            <Text variant="h2">{section.heading}</Text>
            {section.points.map((point) => (
              <Text key={point}>• {point}</Text>
            ))}
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}
