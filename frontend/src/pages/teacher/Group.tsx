import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { pacingQuery } from '../../lib/queries';
import { useLang } from '../../lib/i18n';
import { Page } from '../../components/ui';
import { TeacherLiveSessionsTab } from '../../features/live-sessions';
import { TeacherCertificatesTab } from '../../features/certificates';
import { PacingTab } from './group/PacingTab';
import { AttendanceTab } from './group/AttendanceTab';
import { GradebookTab } from './group/GradebookTab';
import { RosterTab } from './group/RosterTab';
import { StatsTab } from './group/StatsTab';
import { EntryCodesTab } from './group/EntryCodesTab';
import { PrintQrCodesDialog, PrintableEntryCard } from './group/PrintableEntryCodes';
import { SettingsTab } from './group/SettingsTab';

export type GroupTab =
  | 'pacing'
  | 'live-sessions'
  | 'attendance'
  | 'gradebook'
  | 'roster'
  | 'certificates'
  | 'stats'
  | 'entry-codes'
  | 'settings';

const GROUP_TABS: GroupTab[] = [
  'pacing',
  'live-sessions',
  'attendance',
  'gradebook',
  'roster',
  'certificates',
  'stats',
  'entry-codes',
  'settings',
];

const TAB_LABEL_KEYS = {
  pacing: 'pacing',
  'live-sessions': 'liveSessions',
  attendance: 'attendance',
  gradebook: 'gradebook',
  roster: 'roster',
  certificates: 'certificates',
  stats: 'stats',
  'entry-codes': 'entryCodes',
  settings: 'settings',
} as const satisfies Record<GroupTab, string>;

export default function TeacherGroup() {
  const { groupId } = useParams({ from: '/teacher/groups/$groupId' });
  const { tab: searchTab } = useSearch({ from: '/teacher/groups/$groupId' });
  const tab = searchTab ?? 'pacing';
  const { t } = useLang();
  const navigate = useNavigate();
  const pacing = useQuery(pacingQuery(groupId));

  return (
    <Page title={pacing.data?.group.name ?? t('groups')} wide>
      <div role="tablist" aria-label={t('groups')} className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1">
        {GROUP_TABS.map((key) => (
          <button
            key={key}
            role="tab"
            id={`group-tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`group-panel-${key}`}
            onClick={() =>
              navigate({
                to: '/teacher/groups/$groupId',
                params: { groupId },
                search: { tab: key },
              })
            }
            className={`min-h-10 shrink-0 rounded-lg px-3 py-2 text-sm font-semibold ${
              tab === key ? 'bg-primary text-white' : 'text-ink-soft hover:bg-primary-light'
            }`}
          >
            {t(TAB_LABEL_KEYS[key])}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`group-panel-${tab}`} aria-labelledby={`group-tab-${tab}`}>
        {tab === 'pacing' && <PacingTab groupId={groupId} />}
        {tab === 'live-sessions' && <TeacherLiveSessionsTab groupId={groupId} />}
        {tab === 'attendance' && <AttendanceTab groupId={groupId} />}
        {tab === 'gradebook' && <GradebookTab groupId={groupId} />}
        {tab === 'roster' && <RosterTab groupId={groupId} />}
        {tab === 'certificates' && <TeacherCertificatesTab groupId={groupId} />}
        {tab === 'stats' && <StatsTab groupId={groupId} />}
        {tab === 'entry-codes' && <EntryCodesTab groupId={groupId} />}
        {tab === 'settings' && <SettingsTab groupId={groupId} />}
      </div>
    </Page>
  );
}

export {
  AttendanceTab,
  EntryCodesTab,
  GradebookTab,
  PacingTab,
  PrintableEntryCard,
  PrintQrCodesDialog,
  RosterTab,
  SettingsTab,
  StatsTab,
};
