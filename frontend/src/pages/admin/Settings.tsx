import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useLang, type Key } from '../../lib/i18n';
import { ErrorBox, Loading, Page } from '../../components/ui';
import { useAdminPermissions } from '../../lib/session';
import type { AdminPermission } from '../../../../shared/api';
import { BrandingTab } from './settings/BrandingTab';
import { NotificationsTab } from './settings/NotificationsTab';
import { PlansAndBillingTab } from './settings/PlansAndBillingTab';
import { PromoCodesTab } from './settings/PromoCodesTab';
import { RolesTab } from './settings/RolesTab';
import { SupportTab } from './settings/SupportTab';
import { TaxonomyTabs } from './settings/TaxonomyTab';
import type { NotificationSettings } from './settings/shared';

type SettingsTab =
  | 'notifications'
  | 'taxonomy'
  | 'branding'
  | 'support'
  | 'roles'
  | 'billing'
  | 'promoCodes';

const TAB_LABEL: Record<SettingsTab, Key> = {
  notifications: 'notifications',
  taxonomy: 'taxonomy',
  branding: 'branding',
  support: 'platformSupport',
  roles: 'rolesPermissions',
  billing: 'plansAndBilling',
  promoCodes: 'promoCodes',
};

const TAB_PERMISSION: Record<SettingsTab, AdminPermission> = {
  notifications: 'notifications',
  taxonomy: 'taxonomy',
  branding: 'settings',
  support: 'settings',
  roles: 'roles',
  billing: 'settings',
  promoCodes: 'settings',
};

export default function AdminSettings() {
  const { t } = useLang();
  const can = useAdminPermissions();
  const tabs = (Object.keys(TAB_LABEL) as SettingsTab[]).filter((item) => can(TAB_PERMISSION[item]));
  const [tab, setTab] = useState<SettingsTab>('notifications');
  const activeTab = tabs.includes(tab) ? tab : tabs[0];
  const needsSettings =
    activeTab === 'notifications' ||
    activeTab === 'branding' ||
    activeTab === 'support' ||
    activeTab === 'billing';
  const settings = useQuery({
    queryKey: ['notification-settings'],
    queryFn: () => api<NotificationSettings>('/api/admin/notification-settings'),
    enabled: needsSettings,
  });

  return (
    <Page title={t('settings')} wide>
      <div className="mb-4 flex flex-wrap gap-2">
        {tabs.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${activeTab === item ? 'bg-primary text-white' : 'border border-line'}`}
          >
            {t(TAB_LABEL[item])}
          </button>
        ))}
      </div>
      {activeTab === 'taxonomy' && <TaxonomyTabs />}
      {activeTab === 'roles' && <RolesTab />}
      {activeTab === 'promoCodes' && <PromoCodesTab />}
      {needsSettings && (settings.isLoading ? <Loading /> : settings.error ? <ErrorBox error={settings.error} /> : settings.data && (
        <>
          {activeTab === 'notifications' && <NotificationsTab settings={settings.data} />}
          {activeTab === 'branding' && <BrandingTab settings={settings.data} />}
          {activeTab === 'support' && <SupportTab settings={settings.data} />}
          {activeTab === 'billing' && <PlansAndBillingTab settings={settings.data} />}
        </>
      ))}
    </Page>
  );
}
