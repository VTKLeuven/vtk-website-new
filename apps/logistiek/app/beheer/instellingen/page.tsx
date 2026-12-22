import { requireManage } from '@/lib/session';
import {
  adminVehicles,
  bezettingOpensPlanning,
  feedTokensForUser,
  getLogistiekSettings,
  getWeekDownloadFormat,
  isDriver,
} from '@/lib/uitleen-server';
import { AdminHead, Group, GroupTitle, Panel, Stack } from '@/components/kit';
import { PlanningShortcut } from './planning-shortcut';
import { FeedTokens } from '@/components/feed-tokens';
import { GeneralSettings, VehicleSettings } from './settings-forms';
import { WeekDownloadSetting } from './week-download-setting';
import { MyNotificationsCard } from './meldingen/my-notifications-card';

export const metadata = { title: 'Instellingen' };

export default async function BeheerInstellingenPage() {
  const session = await requireManage();
  const [vehicles, settings, tokens, driver, planningShortcut, weekDownload] = await Promise.all([
    adminVehicles(),
    getLogistiekSettings(),
    feedTokensForUser(session.user.id),
    isDriver(session.user.id),
    bezettingOpensPlanning(session.user.id),
    getWeekDownloadFormat(),
  ]);

  return (
    <Stack>
      <AdminHead title="Instellingen" note="Wat voor heel Logistiek geldt, en onderaan wat enkel voor jou geldt." />
      <VehicleSettings vehicles={vehicles} />
      <GeneralSettings
        showRentPrices={settings.showRentPrices}
        lastMinuteDays={settings.lastMinuteDays}
        externalRequestsOpen={settings.externalRequestsOpen}
        notifyEmails={settings.notifyEmails}
        tripHandover={settings.tripHandover}
        statsMaxTripHours={settings.statsMaxTripHours}
      />
      {/* M15: een eigen blok met een eigen opslaan, los van Algemeen. */}
      <WeekDownloadSetting format={weekDownload} />
      {/* Wat enkel voor jou geldt, apart van wat voor het hele team geldt. */}
      <Group labelledBy="voor-jezelf">
        <GroupTitle id="voor-jezelf" title="Voor jezelf" />
        <Panel label="Voor jezelf">
          <PlanningShortcut initial={planningShortcut} />
          <MyNotificationsCard userId={session.user.id} />
        </Panel>
      </Group>
      <FeedTokens
        canTeam
        canDriver={driver}
        tokens={tokens.map((token) => ({
          id: token.id,
          label: token.label,
          scope: token.scope,
          createdAt: token.createdAt.toISOString(),
          lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
          expired: token.expired,
        }))}
      />
    </Stack>
  );
}
