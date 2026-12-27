import { useEffect, useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BookOpen, GraduationCap, PlayCircle, Star } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime, localizeName, useLang } from '../../lib/i18n';
import { applyPageMeta } from '../../lib/meta';
import { Card, ErrorBox, Loading } from '../../components/ui';
import { ThemeHero, ThemeSurface } from '../../components/TeacherTheme';
import { PublicFooter } from '../../components/PublicFooter';
import { embedUrl } from '../../../../shared/embed';
import type { CourseType, PublicTeacherPage } from '../../../../shared/api';

export default function TeacherLanding() {
  const { slug } = useParams({ from: '/t/$slug' });
  const { t, lang } = useLang();
  const [filter, setFilter] = useState<'ALL' | CourseType>('ALL');
  const { data, isLoading, error } = useQuery({
    queryKey: ['public-teacher', slug],
    queryFn: () => api<PublicTeacherPage>(`/api/public/teachers/${slug}`),
  });

  useEffect(() => {
    if (!data) return;
    const title = `${data.teacher.name} — ${t('appName')}`;
    const description =
      data.teacher.bio ??
      `${data.teacher.name} — ${t('coursesBy')} ${data.teacher.name}`;
    return applyPageMeta({
      title,
      description,
      image: data.teacher.avatarUrl ? `/api/public/teachers/${slug}/avatar` : null,
      type: 'profile',
      locale: lang,
    });
  }, [data, slug, t, lang]);

  if (isLoading) return <Loading />;
  if (error) return <div className="mx-auto max-w-3xl p-4"><ErrorBox error={error} /></div>;
  if (!data) return null;

  const academic = data.courses.filter((c) => c.courseType === 'ACADEMIC');
  const general = data.courses.filter((c) => c.courseType === 'GENERAL');
  const visible = data.courses.filter((c) => filter === 'ALL' || c.courseType === filter);
  const videoEmbed = data.teacher.introVideoUrl ? embedUrl(data.teacher.introVideoUrl) : null;
  const reviews = data.reviews ?? [];

  return (
    <ThemeSurface theme={data.teacher.theme} className="mx-auto flex max-w-5xl flex-col gap-6 p-4">
      <ThemeHero
        theme={data.teacher.theme}
        bannerUrl={data.teacher.bannerUrl}
        name={data.teacher.name}
        subject={data.teacher.subject ? localizeName(data.teacher.subject, lang) : null}
        bio={data.teacher.bio}
        avatarUrl={data.teacher.avatarUrl}
        isTopTeacher={data.teacher.isTopTeacher}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/register/$role"
            params={{ role: 'student' }}
            search={{}}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white"
          >
            <GraduationCap size={18} /> {t('registerInterest')}
          </Link>
          {data.teacher.ratingCount > 0 && data.teacher.ratingAverage !== null && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-3 py-1.5 text-sm font-bold text-ink shadow-sm">
              <Star size={15} className="fill-amber-400 text-amber-400" />
              {data.teacher.ratingAverage.toFixed(1)}
              <span className="text-xs font-normal text-ink-soft">({data.teacher.ratingCount})</span>
            </span>
          )}
        </div>
      </ThemeHero>

      {videoEmbed && (
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-primary-dark">
            <PlayCircle size={20} className="text-primary" />
            {t('introVideoTitle')}
          </h2>
          <Card className="overflow-hidden !p-0">
            <div className="aspect-video w-full bg-black">
              <iframe
                src={videoEmbed}
                title={`${data.teacher.name} — ${t('introVideoTitle')}`}
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          </Card>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {(['ALL', 'ACADEMIC', 'GENERAL'] as const).map((value) => (
          <button
            key={value}
            onClick={() => setFilter(value)}
            className={`rounded-xl px-4 py-2 text-sm font-semibold ${
              filter === value ? 'bg-primary text-white' : 'border border-line bg-surface'
            }`}
          >
            {value === 'ALL' ? t('all') : value === 'ACADEMIC' ? t('academic') : t('general')}
          </button>
        ))}
        <Link to="/courses" className="ms-auto text-sm font-semibold text-primary underline">
          {t('browseCourses')}
        </Link>
      </div>

      {filter !== 'GENERAL' && academic.length > 0 && (
        <CourseSection
          title={t('academic')}
          slug={slug}
          courses={filter === 'ALL' ? academic : visible}
        />
      )}
      {filter !== 'ACADEMIC' && general.length > 0 && (
        <CourseSection
          title={t('general')}
          slug={slug}
          courses={filter === 'ALL' ? general : visible}
        />
      )}
      {visible.length === 0 && <p className="text-sm text-ink-soft">{t('noCoursesFilter')}</p>}

      {reviews.length > 0 && (
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-primary-dark">{t('studentReviews')}</h2>
            {data.teacher.ratingAverage !== null && (
              <span className="inline-flex items-center gap-1 text-sm font-bold text-ink">
                <Star size={16} className="fill-amber-400 text-amber-400" />
                {data.teacher.ratingAverage.toFixed(1)} ({data.teacher.ratingCount})
              </span>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {reviews.map((rev) => (
              <Card key={rev.id} className="flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-ink">{rev.authorName}</span>
                    <span className="inline-flex items-center gap-0.5">
                      {Array.from({ length: rev.rating }).map((_, idx) => (
                        <Star key={idx} size={13} className="fill-amber-400 text-amber-400" />
                      ))}
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-ink">{rev.comment}</p>
                </div>
                <div className="flex items-center justify-between text-xs text-ink-soft">
                  {rev.verified ? (
                    <span className="font-medium text-primary">{t('verifiedStudent')}</span>
                  ) : (
                    <span />
                  )}
                  <span>{formatDateTime(rev.createdAt, lang)}</span>
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}

      <PublicFooter teacher={data.teacher} support={data.support} />
    </ThemeSurface>
  );
}

function CourseSection({
  title,
  slug,
  courses,
}: {
  title: string;
  slug: string;
  courses: PublicTeacherPage['courses'];
}) {
  const { t } = useLang();
  if (courses.length === 0) return null;
  return (
    <section>
      <h2 className="mb-3 text-lg font-bold text-primary-dark">{title}</h2>
      <div className="flex flex-col gap-3">
        {courses.map((c) => (
          <Link key={c.id} to="/t/$slug/courses/$courseId" params={{ slug, courseId: c.id }}>
            <Card className="flex flex-col gap-4 transition hover:border-primary sm:flex-row sm:items-center">
              {c.imageUrl ? (
                <img
                  src={c.imageUrl}
                  alt=""
                  className="h-32 w-full rounded-xl object-cover sm:w-48"
                />
              ) : (
                <div className="flex h-32 w-full items-center justify-center rounded-xl bg-primary-light text-primary sm:w-48">
                  <BookOpen size={28} />
                </div>
              )}
              <div className="min-w-0 grow">
                <span className="text-xs font-semibold uppercase tracking-wide text-primary">
                  {c.courseType === 'ACADEMIC' ? t('academic') : t('general')}
                </span>
                <h3 className="text-lg font-bold">{c.title}</h3>
                {c.description && (
                  <p className="mt-1 line-clamp-2 text-sm text-ink-soft">{c.description}</p>
                )}
              </div>
              <ArrowRight size={18} className="shrink-0 text-ink-soft rtl:rotate-180" />
            </Card>
          </Link>
        ))}
      </div>
    </section>
  );
}
