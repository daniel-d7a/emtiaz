import { CourseBrowser } from '../../components/CourseBrowser';
import { Page } from '../../components/ui';
import { useLang } from '../../lib/i18n';

export default function StudentCourses() {
  const { t } = useLang();
  return (
    <Page title={t('browseCourses')} wide>
      <CourseBrowser />
    </Page>
  );
}
