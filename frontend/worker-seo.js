const SITE_ORIGIN = 'https://emtyazapp.com';

const GUIDE_SEO_META = {
  'oman-teachers-platform': {
    title: 'أفضل منصة تعليمية للمعلمين في عُمان — دليل امتياز',
    description:
      'تعرّف على أهم معايير اختيار منصة تعليمية للمعلمين في سلطنة عُمان: إدارة المجموعات، الفتح التدريجي للدروس، الاختبارات الآلية، ومتابعة أولياء الأمور.',
  },
  'private-tutoring-management': {
    title: 'برنامج إدارة الدروس الخصوصية والمجموعات — دليل امتياز',
    description:
      'كيف تختار برنامج إدارة الدروس الخصوصية للمجموعات؟ تعرّف على تنظيم الحصص، الحضور، الواجبات، وسجل الدرجات في منصة امتياز.',
  },
  'online-exams-platform': {
    title: 'منصة اختبارات إلكترونية بتصحيح آلي — دليل امتياز',
    description:
      'أنشئ اختبارات إلكترونية للطلبة مع تصحيح آلي فوري وسجل درجات موحّد. تعرّف على مميزات نظام الاختبارات في منصة امتياز.',
  },
  'parent-student-tracking': {
    title: 'متابعة أولياء الأمور للطلاب والدرجات — دليل امتياز',
    description:
      'كيف يتابع ولي الأمر حضور ابنه ودرجاته في الاختبارات والواجبات؟ تعرّف على بوابة أولياء الأمور المجانية في منصة امتياز.',
  },
  'google-classroom-alternative-oman': {
    title: 'بديل Google Classroom في عُمان للمعلمين — دليل امتياز',
    description:
      'هل تبحث عن بديل Google Classroom في عُمان يدعم اللغة العربية، المجموعات، الفتح التدريجي، ومتابعة ولي الأمر؟ قارن بين امتياز وGoogle Classroom.',
  },
  'lesson-booking-private-tutor': {
    title: 'منصة حجز الحصص وتنظيم عمل المعلم الخصوصي — دليل امتياز',
    description:
      'كيف تنظم منصة حجز الحصص والمجموعات عمل المعلم الخصوصي؟ صفحة عامة للمعلم، انضمام سريع للطلبة، ومتابعة الحضور في منصة امتياز.',
  },
  'egypt-teachers-platform': {
    title: 'أفضل منصة تعليمية للمعلمين في مصر — دليل امتياز',
    description:
      'دليل اختيار أفضل منصة تعليمية للمعلمين والمدرسين الخصوصيين في مصر: إدارة المجموعات، الفتح التدريجي للدروس، الاختبارات الإلكترونية بتصحيح آلي، ومتابعة أولياء الأمور.',
  },
  'thanaweya-amma-platform': {
    title: 'منصة تعليمية لمدرسي الثانوية العامة في مصر — دليل امتياز',
    description:
      'كيف ينظم مدرس الثانوية العامة في مصر حصصه ومذكراته وامتحانات النظام الجديد؟ تعرّف على أدوات منصة امتياز للمجموعات والامتحانات الآلية ومتابعة أولياء الأمور.',
  },
  'tutoring-center-management-egypt': {
    title: 'برنامج إدارة السناتر التعليمية ومجموعات الدروس في مصر — دليل امتياز',
    description:
      'تعرّف على كيفية إدارة السنتر التعليمي ومجموعات الدروس الخصوصية في مصر: تسجيل الطلاب، متابعة الحضور، الاختبارات الآلية، وسجل الدرجات عبر منصة امتياز.',
  },
  'google-classroom-alternative-egypt': {
    title: 'بديل Google Classroom للمعلمين في مصر — دليل امتياز',
    description:
      'هل تبحث عن بديل Google Classroom في مصر يدعم العربية، الفتح التدريجي للدروس، دعوات واتساب، ومتابعة أولياء الأمور مجانًا؟ قارن بين امتياز وGoogle Classroom.',
  },
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function resolveStaticAssetRewrite(pathname) {
  if (pathname === '/teachers' || pathname === '/teachers/') {
    return '/landing/teachers';
  }
  const guideMatch = pathname.match(/^\/guides\/([a-z0-9-]+)\/?$/);
  if (guideMatch && GUIDE_SEO_META[guideMatch[1]]) {
    return `/landing/guides/${guideMatch[1]}`;
  }
  return null;
}

export function isSeoRoutePath(pathname) {
  return (
    pathname === '/' ||
    pathname === '/teachers' ||
    pathname === '/teachers/' ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname === '/courses' ||
    pathname === '/landing/' ||
    pathname === '/landing/index.html' ||
    pathname === '/landing/teachers.html' ||
    pathname.startsWith('/t/') ||
    pathname.startsWith('/c/') ||
    pathname.startsWith('/guides/')
  );
}

export async function fetchSeoPayload(pathname, apiOrigin) {
  try {
    if (pathname === '/courses') {
      const r = await fetch(`${apiOrigin}/api/public/courses`, { headers: { Accept: 'application/json' } });
      return r.ok ? await r.json() : null;
    }
    const courseMatch = pathname.match(/^\/t\/([^/]+)\/courses\/([^/]+)\/?$/);
    if (courseMatch) {
      const r = await fetch(
        `${apiOrigin}/api/public/teachers/${encodeURIComponent(courseMatch[1])}/courses/${encodeURIComponent(courseMatch[2])}`,
        { headers: { Accept: 'application/json' } },
      );
      return r.ok ? await r.json() : null;
    }
    const teacherMatch = pathname.match(/^\/t\/([^/]+)\/?$/);
    if (teacherMatch) {
      const r = await fetch(
        `${apiOrigin}/api/public/teachers/${encodeURIComponent(teacherMatch[1])}`,
        { headers: { Accept: 'application/json' } },
      );
      return r.ok ? await r.json() : null;
    }
    const certMatch = pathname.match(/^\/c\/([^/]+)\/?$/);
    if (certMatch) {
      const r = await fetch(
        `${apiOrigin}/api/public/certificates/${encodeURIComponent(certMatch[1])}`,
        { headers: { Accept: 'application/json' } },
      );
      return r.ok ? await r.json() : null;
    }
  } catch {
    return null;
  }
  return null;
}

export function buildSeoData(pathname, apiData) {
  const canonical = `${SITE_ORIGIN}${pathname}`;

  if (pathname === '/') {
    const title = 'امتياز — منصة إدارة التعلّم للمعلمين والطلبة وأولياء الأمور';
    const description =
      'منصة امتياز التعليمية: بيئة متكاملة لإدارة الدروس والمجموعات، متابعة أولياء الأمور، اختبارات تصحّح آليًا، وسجل درجات واضح للمعلمين والطلبة في سلطنة عُمان ومصر.';
    const rootHtml = `<main style="padding:24px;max-width:860px;margin:0 auto"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p><ul><li><a href="/teachers">منصة المعلمين</a></li><li><a href="/courses">المقررات العامة</a></li><li><a href="/guides/oman-teachers-platform">الأدلة التعليمية</a></li><li><a href="/privacy">سياسة الخصوصية</a></li><li><a href="/terms">شروط الاستخدام</a></li></ul></main>`;
    return { title, description, canonical, jsonLd: null, rootHtml };
  }

  if (pathname === '/teachers' || pathname === '/teachers/' || pathname === '/landing/teachers.html') {
    const teacherCanonical = `${SITE_ORIGIN}/teachers`;
    const title = 'امتياز للمعلمين — أدوات إدارة الحصص والمجموعات والاختبارات الآلية';
    const description =
      'امتياز للمعلمين: أنشئ مجموعاتك، فعّل الفتح التدريجي للدروس، صحّح الاختبارات آليًا، وتابع الحضور والدرجات مع دعوات واتساب فورية.';
    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          name: title,
          description,
          url: teacherCanonical,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'امتياز', item: SITE_ORIGIN },
            { '@type': 'ListItem', position: 2, name: 'للمعلمين', item: teacherCanonical },
          ],
        },
      ],
    };
    return { title, description, canonical: teacherCanonical, jsonLd, rootHtml: null };
  }

  if (pathname === '/landing/' || pathname === '/landing/index.html') {
    const landingCanonical = `${SITE_ORIGIN}/landing/`;
    const title = 'امتياز — منصة إدارة التعلّم للمعلمين والطلبة وأولياء الأمور';
    const description =
      'منصة امتياز التعليمية: بيئة متكاملة لإدارة الدروس والمجموعات، متابعة أولياء الأمور، اختبارات تصحّح آليًا، وسجل درجات واضح للمعلمين والطلبة في سلطنة عُمان ومصر.';
    return { title, description, canonical: landingCanonical, jsonLd: null, rootHtml: null };
  }

  if (pathname === '/privacy') {
    const title = 'سياسة الخصوصية — امتياز';
    const description =
      'سياسة الخصوصية لمنصة امتياز التعليمية: التزامنا الصارم بحماية بيانات الطلبة والقُصّر، ضمان عدم بيع البيانات، وصلاحيات أولياء الأمور.';
    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          name: title,
          description,
          url: canonical,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'امتياز', item: SITE_ORIGIN },
            { '@type': 'ListItem', position: 2, name: 'سياسة الخصوصية', item: canonical },
          ],
        },
      ],
    };
    const rootHtml = `<main style="padding:24px;max-width:860px;margin:0 auto"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p><p><a href="/">الرئيسية</a> · <a href="/terms">شروط الاستخدام</a></p></main>`;
    return { title, description, canonical, jsonLd, rootHtml };
  }

  if (pathname === '/terms') {
    const title = 'شروط الاستخدام — امتياز';
    const description =
      'شروط الاستخدام لمنصة امتياز التعليمية: حقوق الملكية الفكرية للمعلمين، ضمان مجانية المنصة للطلبة وأولياء الأمور، وبنود الاشتراكات.';
    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          name: title,
          description,
          url: canonical,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'امتياز', item: SITE_ORIGIN },
            { '@type': 'ListItem', position: 2, name: 'شروط الاستخدام', item: canonical },
          ],
        },
      ],
    };
    const rootHtml = `<main style="padding:24px;max-width:860px;margin:0 auto"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p><p><a href="/">الرئيسية</a> · <a href="/privacy">سياسة الخصوصية</a></p></main>`;
    return { title, description, canonical, jsonLd, rootHtml };
  }

  const guideMatch = pathname.match(/^\/guides\/([a-z0-9-]+)\/?$/);
  if (guideMatch && GUIDE_SEO_META[guideMatch[1]]) {
    const meta = GUIDE_SEO_META[guideMatch[1]];
    return {
      title: meta.title,
      description: meta.description,
      canonical: `${SITE_ORIGIN}/guides/${guideMatch[1]}`,
      jsonLd: null,
      rootHtml: null,
    };
  }

  if (pathname === '/courses') {
    const courses = Array.isArray(apiData?.courses) ? apiData.courses : Array.isArray(apiData) ? apiData : [];
    const title = 'المقررات العامة — امتياز | Emtyaz Courses';
    const description = 'تصفح المقررات والدورات المنشورة على منصة امتياز التعليمية.';
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      url: canonical,
      description,
    };
    const listHtml = courses
      .slice(0, 24)
      .map((c) => `<li><strong>${escapeHtml(c.title)}</strong> — ${escapeHtml(c.teacherName || '')}</li>`)
      .join('');
    const rootHtml = `<main style="padding:24px;max-width:860px;margin:0 auto"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p><ul>${listHtml}</ul></main>`;
    return { title, description, canonical, jsonLd, rootHtml };
  }

  const courseMatch = pathname.match(/^\/t\/([^/]+)\/courses\/([^/]+)\/?$/);
  if (courseMatch && apiData?.course) {
    const teacherName = apiData.teacher?.name || courseMatch[1];
    const courseTitle = apiData.course.title || 'Course';
    const title = `${courseTitle} — ${teacherName} | امتياز`;
    const description = apiData.course.description || `${courseTitle} على منصة امتياز التعليمية`;
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Course',
      name: courseTitle,
      description,
      url: canonical,
      provider: {
        '@type': 'Person',
        name: teacherName,
        url: `${SITE_ORIGIN}/t/${encodeURIComponent(courseMatch[1])}`,
      },
    };
    const rootHtml = `<main style="padding:24px;max-width:860px;margin:0 auto"><h1>${escapeHtml(courseTitle)}</h1><p>${escapeHtml(description)}</p><p>${escapeHtml(teacherName)}</p></main>`;
    return { title, description, canonical, jsonLd, rootHtml };
  }

  const teacherMatch = pathname.match(/^\/t\/([^/]+)\/?$/);
  if (teacherMatch && apiData?.teacher) {
    const t = apiData.teacher;
    const courses = Array.isArray(apiData.courses) ? apiData.courses : [];
    const title = `${t.name} — امتياز`;
    const description = t.landingBio || `صفحة المعلم ${t.name} على منصة امتياز التعليمية.`;
    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Person',
          name: t.name,
          description,
          url: canonical,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Emtyaz', item: SITE_ORIGIN },
            { '@type': 'ListItem', position: 2, name: t.name, item: canonical },
          ],
        },
      ],
    };
    const listHtml = courses
      .slice(0, 24)
      .map((c) => `<li><a href="/t/${encodeURIComponent(teacherMatch[1])}/courses/${encodeURIComponent(c.id)}">${escapeHtml(c.title)}</a></li>`)
      .join('');
    const rootHtml = `<main style="padding:24px;max-width:860px;margin:0 auto"><h1>${escapeHtml(t.name)}</h1><p>${escapeHtml(description)}</p><ul>${listHtml}</ul></main>`;
    return { title, description, canonical, jsonLd, rootHtml };
  }

  const certMatch = pathname.match(/^\/c\/([^/]+)\/?$/);
  if (certMatch) {
    const code = apiData?.verificationCode || certMatch[1];
    const encodedCode = encodeURIComponent(code);
    const certCanonical = `${SITE_ORIGIN}/c/${encodedCode}`;
    const ogImage = `${SITE_ORIGIN}/api/public/certificates/${encodedCode}/og.png`;

    if (apiData?.studentName) {
      const isRevoked = apiData.status === 'revoked';
      const title = isRevoked
        ? `شهادة ملغاة: ${apiData.studentName} — ${apiData.courseTitle} | امتياز`
        : `شهادة إتمام: ${apiData.studentName} — ${apiData.courseTitle} | امتياز`;
      const scoreSuffix = apiData.scoreSummary ? ` (${apiData.scoreSummary})` : '';
      const description = isRevoked
        ? `تم إلغاء هذه الشهادة (${code}) الصادرة في مقرر «${apiData.courseTitle}» بإشراف ${apiData.teacherName}.`
        : `شهادة إتمام موثّقة للطالب ${apiData.studentName} في مقرر «${apiData.courseTitle}» بإشراف ${apiData.teacherName}${scoreSuffix} — رمز التحقق: ${code}`;
      const jsonLd = {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: title,
        description,
        url: certCanonical,
      };
      const statusLabel = isRevoked ? 'ملغاة' : 'صالحة وموثّقة';
      const rootHtml = `<main style="padding:24px;max-width:860px;margin:0 auto"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p><p><strong>الحالة:</strong> ${escapeHtml(statusLabel)} · <strong>رمز التحقق:</strong> ${escapeHtml(code)}</p></main>`;
      return {
        title,
        description,
        canonical: certCanonical,
        ogImage,
        ogImageWidth: '1200',
        ogImageHeight: '630',
        twitterCard: 'summary_large_image',
        jsonLd,
        rootHtml,
      };
    }

    const title = `التحقق من الشهادة (${code}) — امتياز`;
    const description = 'تحقق من صحة الشهادات التعليمية الصادرة عبر منصة امتياز.';
    return {
      title,
      description,
      canonical: certCanonical,
      ogImage,
      ogImageWidth: '1200',
      ogImageHeight: '630',
      twitterCard: 'summary_large_image',
      jsonLd: null,
      rootHtml: null,
    };
  }

  return null;
}

export function applySeoRewriter(assetResponse, seo) {
  let rewriter = new HTMLRewriter()
    .on('title', {
      element(el) {
        el.setInnerContent(seo.title);
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute('content', seo.description);
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute('content', seo.title);
      },
    })
    .on('meta[property="og:description"]', {
      element(el) {
        el.setAttribute('content', seo.description);
      },
    })
    .on('meta[property="og:url"]', {
      element(el) {
        el.setAttribute('content', seo.canonical);
      },
    })
    .on('meta[name="twitter:title"]', {
      element(el) {
        el.setAttribute('content', seo.title);
      },
    })
    .on('meta[name="twitter:description"]', {
      element(el) {
        el.setAttribute('content', seo.description);
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.setAttribute('href', seo.canonical);
      },
    });

  if (seo.ogImage) {
    rewriter = rewriter
      .on('meta[property="og:image"]', {
        element(el) {
          el.setAttribute('content', seo.ogImage);
        },
      })
      .on('meta[name="twitter:image"]', {
        element(el) {
          el.setAttribute('content', seo.ogImage);
        },
      });
  }

  if (seo.twitterCard) {
    rewriter = rewriter.on('meta[name="twitter:card"]', {
      element(el) {
        el.setAttribute('content', seo.twitterCard);
      },
    });
  }

  if (seo.ogImageWidth || seo.ogImageHeight) {
    rewriter = rewriter.on('head', {
      element(el) {
        if (seo.ogImageWidth) {
          el.append(`<meta property="og:image:width" content="${escapeHtml(seo.ogImageWidth)}" />`, {
            html: true,
          });
        }
        if (seo.ogImageHeight) {
          el.append(`<meta property="og:image:height" content="${escapeHtml(seo.ogImageHeight)}" />`, {
            html: true,
          });
        }
      },
    });
  }

  if (seo.jsonLd) {
    rewriter = rewriter.on('head', {
      element(el) {
        el.append(`<script type="application/ld+json">${JSON.stringify(seo.jsonLd)}</script>`, {
          html: true,
        });
      },
    });
  }

  if (seo.rootHtml) {
    rewriter = rewriter.on('#root', {
      element(el) {
        el.setInnerContent(seo.rootHtml, { html: true });
      },
    });
  }

  return rewriter.transform(assetResponse);
}

export async function maybeRewriteSeoResponse(request, assetResponse, pathname, apiOrigin) {
  const isHtml = (assetResponse.headers.get('content-type') || '').includes('text/html');
  if (request.method !== 'GET' || !isSeoRoutePath(pathname) || !isHtml || typeof HTMLRewriter === 'undefined') {
    return assetResponse;
  }

  const apiData = await fetchSeoPayload(pathname, apiOrigin);
  const seo = buildSeoData(pathname, apiData);
  if (!seo) return assetResponse;

  return applySeoRewriter(assetResponse, seo);
}
