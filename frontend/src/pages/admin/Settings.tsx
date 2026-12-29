import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useLang, type Key } from '../../lib/i18n';
import { ErrorBox, Loading, Page } from '../../components/ui';
import { useAdminPermissions } from '../../lib/session';
import type { AdminPermission } from '../../../../shared/api';
import { BrandingTab } from './settings/BrandingTab';
import { GoogleMeetTab } from './settings/GoogleMeetTab';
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
  | 'promoCodes'
  | 'integrations';

const TAB_LABEL: Record<SettingsTab, Key> = {
  notifications: 'notifications',
  taxonomy: 'taxonomy',
  branding: 'branding',
  support: 'platformSupport',
  roles: 'rolesPermissions',
  billing: 'plansAndBilling',
  promoCodes: 'promoCodes',
  integrations: 'googleMeetIntegration',
};

const TAB_PERMISSION: Record<SettingsTab, AdminPermission> = {
  notifications: 'notifications',
  taxonomy: 'taxonomy',
  branding: 'settings',
  support: 'settings',
  roles: 'roles',
  billing: 'settings',
  promoCodes: 'settings',
  integrations: 'settings',
};

function readInitialTab(): SettingsTab {
  if (typeof window === 'undefined') return 'notifications';
  const param = new URLSearchParams(window.location.search).get('tab');
  if (param && param in TAB_LABEL) return param as SettingsTab;
  return 'notifications';
}

export default function AdminSettings() {
  const { t } = useLang();
  const can = useAdminPermissions();
  const tabs = (Object.keys(TAB_LABEL) as SettingsTab[]).filter((item) => can(TAB_PERMISSION[item]));
  const [tab, setTab] = useState<SettingsTab>(readInitialTab);
  const activeTab = tabs.includes(tab) ? tab : tabs[0];

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const googleStatus = params.get('google');
    if (googleStatus === 'connected') {
      toast.success(t('googleCallbackConnected'));
      params.delete('google');
      const next = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    } else if (googleStatus === 'error') {
      toast.error(t('googleCallbackError'));
      params.delete('google');
      const next = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    }
  }, [t]);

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
      {activeTab === 'integrations' && <GoogleMeetTab />}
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
