import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import { useLang } from '../../../lib/i18n';
import { Button, Input, Select } from '../../../components/ui';
import type { QuestionForm } from './quizForm';

export function QuizQuestionCard({
  question: q,
  index: qi,
  isUploading,
  error,
  cardRef,
  onUpdate,
  onRemove,
  onUploadImage,
}: {
  question: QuestionForm;
  index: number;
  isUploading: boolean;
  error?: string;
  cardRef?: (el: HTMLDivElement | null) => void;
  onUpdate: (patch: Partial<QuestionForm>) => void;
  onRemove: () => void;
  onUploadImage: (file: File) => void;
}) {
  const { t } = useLang();

  return (
    <div
      ref={cardRef}
      data-question-index={qi}
      className={`flex flex-col gap-3 rounded-xl border p-3 transition-colors ${
        error
          ? 'border-danger bg-danger/5 ring-2 ring-danger/20'
          : 'border-line bg-white'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold">{t('question')} {qi + 1}</span>
        <button
          type="button"
          aria-label={t('delete')}
          title={t('delete')}
          onClick={onRemove}
          className="text-ink-soft hover:text-danger"
        >
          <Trash2 size={15} />
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-danger/10 px-3 py-2 text-xs font-semibold text-danger"
        >
          {error}
        </p>
      )}
      <Select
        label={t('question')}
        value={q.questionType}
        onChange={(e) => {
          const newType = e.target.value as QuestionForm['questionType'];
          onUpdate({
            questionType: newType,
            correctIndex: null,
            correctBool: '',
            modelAnswer: '',
            points: newType === 'WRITTEN' ? 10 : 1,
          });
        }}
      >
        <option value="MCQ">{t('mcq')}</option>
        <option value="TRUE_FALSE">{t('trueFalse')}</option>
        <option value="WRITTEN">{t('writtenQuestion')}</option>
      </Select>
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('question')}</span>
        <textarea
          className="w-full rounded-xl border border-line bg-white px-4 py-3 outline-none focus:border-primary"
          rows={2}
          value={q.prompt}
          onChange={(e) => onUpdate({ prompt: e.target.value })}
          placeholder={t('question')}
        />
      </label>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold text-ink-soft">{t('questionImage')}</span>
        {q.imageUrl && (
          <div className="flex items-start gap-3">
            <img src={q.imageUrl} alt="" className="max-h-40 min-w-0 rounded-lg border border-line object-contain" />
            <button
              type="button"
              onClick={() => onUpdate({ imageKey: null, imageUrl: null })}
              className="shrink-0 text-sm font-semibold text-danger hover:underline"
            >
              {t('removeImage')}
            </button>
          </div>
        )}
        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line bg-background px-3 py-2 text-sm font-semibold text-ink-soft hover:border-primary">
          <ImagePlus size={16} className="shrink-0" />
          <span className="min-w-0 truncate">
            {isUploading ? '…' : t('uploadImage')}
          </span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadImage(file);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {q.questionType === 'MCQ' ? (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-ink-soft">{t('correctAnswer')}</span>
          {q.options.map((option, oi) => (
            <div key={oi} className="flex items-center gap-2">
              <input
                type="radio"
                name={`correct-${qi}`}
                aria-label={`${t('correctAnswer')} ${oi + 1}`}
                checked={q.correctIndex === oi}
                onChange={() => onUpdate({ correctIndex: oi })}
                className="h-4 w-4 shrink-0 accent-primary"
              />
              <input
                className="min-h-10 w-full min-w-0 rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-primary"
                value={option}
                aria-label={`${t('addOption')} ${oi + 1}`}
                placeholder={`${t('addOption')} ${oi + 1}`}
                onChange={(e) => {
                  const options = [...q.options];
                  options[oi] = e.target.value;
                  onUpdate({ options });
                }}
              />
              {q.options.length > 2 && (
                <button
                  type="button"
                  aria-label={t('delete')}
                  title={t('delete')}
                  onClick={() => onUpdate({ options: q.options.filter((_, i) => i !== oi), correctIndex: null })}
                  className="shrink-0 text-ink-soft hover:text-danger"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
          {q.options.length < 4 && (
            <Button variant="ghost" className="!min-h-9 self-start !px-3" onClick={() => onUpdate({ options: [...q.options, ''] })}>
              <Plus className="inline" size={14} /> {t('addOption')}
            </Button>
          )}
        </div>
      ) : q.questionType === 'WRITTEN' ? (
        <div className="flex flex-col gap-2">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('modelAnswer')}</span>
            <textarea
              className="w-full rounded-xl border border-line bg-white px-4 py-3 outline-none focus:border-primary"
              rows={2}
              value={q.modelAnswer}
              onChange={(e) => onUpdate({ modelAnswer: e.target.value })}
            />
          </label>
          <Input
            label={t('points')}
            type="number"
            min={1}
            max={1000}
            value={q.points ?? 10}
            onChange={(e) => onUpdate({ points: Math.max(1, parseInt(e.target.value) || 10) })}
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {(['true', 'false'] as const).map((value) => (
            <label
              key={value}
              className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${q.correctBool === value ? 'border-primary bg-primary-light font-semibold' : 'border-line'}`}
            >
              <input
                type="radio"
                name={`correct-${qi}`}
                checked={q.correctBool === value}
                onChange={() => onUpdate({ correctBool: value })}
                className="h-4 w-4 accent-primary"
              />
              {value === 'true' ? t('trueLabel') : t('falseLabel')}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
