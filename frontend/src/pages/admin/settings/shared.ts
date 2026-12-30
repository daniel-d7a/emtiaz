import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';

export type NotificationSettings = {
  whatsappEnabled: boolean;
  telegramEnabled?: boolean;
  emailEnabled: boolean;
  inAppEnabled: boolean;
  adminEnabled: boolean;
  adminWhatsappEnabled?: boolean;
  adminTelegramEnabled?: boolean;
  adminEmailEnabled?: boolean;
  adminInAppEnabled?: boolean;
  parentEnabled: boolean;
  teacherEnabled: boolean;
  supportEmail: string | null;
  supportPhone: string | null;
  supportWhatsapp: string | null;
  primaryColor: string;
  secondaryColor: string;
  logoUrl: string | null;
  yearlyPlanDiscountEnabled?: boolean;
  referralPlanSlug?: string;
  referralGiftDays?: number;
};

export function useSettingsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<NotificationSettings>) =>
      api('/api/admin/notification-settings', { method: 'PATCH', body: patch }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notification-settings'] });
      void qc.invalidateQueries({ queryKey: ['public-site'] });
    },
  });
}
