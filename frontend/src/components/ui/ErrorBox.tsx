import { useLang } from '../../lib/i18n';
import { localizeError } from '../../lib/errors';

export function ErrorBox({ error }: { error: unknown }) {
  const { lang } = useLang();
  return (
    <div role="alert" className="rounded-xl bg-secondary-light px-4 py-3 text-sm text-ink">
      {localizeError(error, lang)}
    </div>
  );
}
