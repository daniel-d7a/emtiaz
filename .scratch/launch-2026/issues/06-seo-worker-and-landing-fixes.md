# 06: SEO Worker refactor and landing metadata fixes

**What to build:** Fix duplicate metadata across landing pages, extend Cloudflare Worker `HTMLRewriter` coverage to landing and legal pages while splitting SEO logic out of `worker.js`, and resolve E4 content-hub scope.

**Blocked by:** None (can start immediately).

**Status:** done

## Checklist

- [x] **E1 distinct landing metadata:** Give `landing/index.html` and `landing/teachers.html` distinct `<title>`, `<meta name="description">`, `og:title`, `og:description`, and canonical URLs pointing to `https://emtyazapp.com/...`.
- [x] **E3 Worker HTMLRewriter coverage:** Extend `frontend/worker.js` so landing and legal routes (`/`, `/teachers`, `/privacy`, `/terms`) also receive server-injected meta/JSON-LD/crawlable summary, not only `/courses` and `/t/*`.
- [x] **Extract Worker SEO module:** Move `fetchSeoPayload`, `buildSeoData`, and `HTMLRewriter` handlers out of `frontend/worker.js` into a dedicated `frontend/worker-seo.js` module so API proxying and SEO rendering are cleanly separated.
- [x] **E4 Content hub (6 Arabic-first SEO guide pages):** Build all 6 Arabic-first guide pages from `plan.md` E4 (H1 = question, answer in first paragraph, comparison table, visible FAQ, internal links, sitemap/canonical/JSON-LD Article markup):
  - منصة تعليمية للمعلمين في عمان
  - برنامج إدارة الدروس الخصوصية
  - منصة اختبارات إلكترونية
  - متابعة أولياء الأمور للطلاب
  - بديل Google Classroom في عمان
  - منصة حجز الحصص / معلم خصوصي
- [x] Verify Worker syntax/build and check rendered HTML/meta for `/`, `/teachers`, `/courses`, and `/t/<slug>`.
