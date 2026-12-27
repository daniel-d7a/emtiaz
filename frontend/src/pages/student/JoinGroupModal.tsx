import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { Button, Dialog, ErrorBox, InfoHint, Input } from '../../components/ui';

type JoinGroupModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function JoinGroupModal({ open, onOpenChange }: JoinGroupModalProps) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const [entry, setEntry] = useState('');

  const join = useMutation({
    mutationFn: () =>
      api('/api/student/groups/join', {
        body: {
          joinCode: code.trim(),
          entryCode: entry.trim() || undefined,
        },
      }),
    onSuccess: () => {
      setCode('');
      setEntry('');
      toast.success(t('joinedOk'));
      void qc.invalidateQueries({ queryKey: ['student-home'] });
      void qc.invalidateQueries({ queryKey: ['student-groups'] });
      void qc.invalidateQueries({ queryKey: ['inbox'] });
      onOpenChange(false);
    },
  });

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      join.reset();
    }
    onOpenChange(nextOpen);
  };

  const canSubmit = code.trim().length >= 3 && !join.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={handleOpenChange}
      title={t('joinGroupModalTitle')}
      footer={
        <>
          <Button variant="ghost" onClick={() => handleOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button
            type="submit"
            form="join-group-form"
            disabled={!canSubmit}
          >
            <Plus size={18} />
            {join.isPending ? t('joining') : t('join')}
          </Button>
        </>
      }
    >
      <div className="mb-4 flex items-center gap-2 text-sm text-ink-soft">
        <span>{t('joinPrompt')}</span>
        <InfoHint
          title={t('hintStudentJoinTitle')}
          steps={[
            { title: t('hintStudentJoinStep1Title'), body: t('hintStudentJoinStep1Body') },
            { title: t('hintStudentJoinStep2Title'), body: t('hintStudentJoinStep2Body') },
            { title: t('hintStudentJoinStep3Title'), body: t('hintStudentJoinStep3Body') },
          ]}
        />
      </div>
      <form
        id="join-group-form"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) join.mutate();
        }}
      >
        <Input
          label={t('enterCode')}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={t('enterCodePlaceholder')}
          maxLength={16}
          dir="ltr"
          autoFocus
        />
        <Input
          label={t('entryCodeOptional')}
          value={entry}
          onChange={(e) => setEntry(e.target.value)}
          maxLength={8}
          dir="ltr"
        />
        {join.error && <ErrorBox error={join.error} />}
      </form>
    </Dialog>
  );
}
