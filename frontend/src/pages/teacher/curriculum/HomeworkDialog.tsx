import { useEffect, useState } from 'react';
import { FileUp } from 'lucide-react';
import { toast } from 'sonner';
import { api, teacherApi } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Button, Dialog, ErrorBox, Input, Select } from '../../../components/ui';
import type { HomeworkAttachmentType, HomeworkDto } from '../../../../../shared/api';

export function HomeworkDialog({
  open,
  onOpenChange,
  lessonId,
  courseId,
  editing,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lessonId: string;
  courseId: string;
  editing: HomeworkDto | null;
  onSaved: () => void;
}) {
  const { t } = useLang();
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [maxScore, setMaxScore] = useState(10);
  const [attachmentType, setAttachmentType] = useState<HomeworkAttachmentType>('NONE');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setInstructions(editing.instructions ?? '');
      setMaxScore(editing.maxScore);
      setAttachmentType(editing.attachmentType);
      setUrl(editing.url ?? '');
    } else {
      setTitle('');
      setInstructions('');
      setMaxScore(10);
      setAttachmentType('NONE');
      setUrl('');
    }
    setFile(null);
    setErr(null);
  }, [open, editing]);

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (!title.trim()) throw new Error(t('requiredField'));
      if (maxScore < 1) throw new Error(t('scoreInvalid'));
      if (attachmentType === 'LINK' && !/^https?:\/\//i.test(url.trim())) {
        throw new Error(t('invalidUrl'));
      }

      let r2ObjectKey = editing?.r2ObjectKey ?? null;
      let fileSizeBytes = editing?.fileSizeBytes ?? null;
      let mimeType = editing?.mimeType ?? null;

      if (['PDF', 'DOC', 'IMAGE'].includes(attachmentType)) {
        if (file) {
          const up = await api<{ objectKey: string; uploadUrl: string }>('/api/storage/presigned-upload', {
            body: {
              courseId,
              lessonId,
              fileName: file.name,
              mimeType: file.type || undefined,
              fileSizeBytes: file.size,
            },
          });
          const resp = await fetch(up.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': file.type || 'application/octet-stream' },
            body: file,
          });
          if (!resp.ok) throw new Error(`Upload failed: ${resp.status}`);
          r2ObjectKey = up.objectKey;
          fileSizeBytes = file.size;
          mimeType = file.type || null;
        }
      } else {
        r2ObjectKey = null;
        fileSizeBytes = null;
        mimeType = null;
      }

      const payload = {
        title: title.trim(),
        instructions: instructions.trim() || null,
        maxScore,
        attachmentType,
        r2ObjectKey,
        url: attachmentType === 'LINK' ? url.trim() : null,
        fileSizeBytes,
        mimeType,
      };

      if (editing) {
        await teacherApi.updateHomework(editing.id, payload);
      } else {
        await teacherApi.createHomework(lessonId, payload);
      }

      toast.success(t('saved'));
      onSaved();
      onOpenChange(false);
    } catch (e) {
      setErr(e as Error);
      toast.error((e as Error).message || t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? t('editHomework') : t('addHomework')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('cancel')}</Button>
          <Button onClick={save} disabled={busy || !title.trim()}>
            {busy ? '…' : t('save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label={t('homeworkTitle')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('homeworkTitle')}
          autoFocus
        />

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('homeworkInstructions')}</span>
          <textarea
            className="w-full rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none focus:border-primary"
            rows={3}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder={t('homeworkInstructionsPlaceholder')}
          />
        </label>

        <Input
          label={t('maxScore')}
          type="number"
          min={1}
          max={1000}
          value={maxScore}
          onChange={(e) => setMaxScore(Math.max(1, parseInt(e.target.value) || 10))}
        />

        <Select
          label={t('attachmentType')}
          value={attachmentType}
          onChange={(e) => setAttachmentType(e.target.value as HomeworkAttachmentType)}
        >
          <option value="NONE">{t('noAttachment')}</option>
          <option value="PDF">{t('pdfFile')}</option>
          <option value="DOC">{t('docFile')}</option>
          <option value="IMAGE">{t('imageFile')}</option>
          <option value="LINK">{t('link')}</option>
        </Select>

        {['PDF', 'DOC', 'IMAGE'].includes(attachmentType) && (
          <div className="flex flex-col gap-1.5">
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line bg-white px-4 py-3 text-sm font-semibold text-ink-soft hover:border-primary">
              <FileUp size={16} className="shrink-0" />
              <span className="min-w-0 truncate">
                {file?.name ?? (editing?.r2ObjectKey ? t('uploadFile') : t('uploadFile'))}
              </span>
              <input
                type="file"
                accept={
                  attachmentType === 'PDF'
                    ? 'application/pdf'
                    : attachmentType === 'IMAGE'
                      ? 'image/*'
                      : '.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                }
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0] ?? null;
                  setFile(picked);
                }}
              />
            </label>
            {editing?.r2ObjectKey && !file && (
              <span className="text-xs text-ink-soft">
                {t('referenceAttachment')}: {editing.mimeType ?? editing.attachmentType}
              </span>
            )}
          </div>
        )}

        {attachmentType === 'LINK' && (
          <Input
            label={t('materialUrl')}
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://"
            dir="ltr"
          />
        )}

        {err && <ErrorBox error={err} />}
      </div>
    </Dialog>
  );
}
