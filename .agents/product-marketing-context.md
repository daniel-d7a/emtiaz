# Product Marketing Context — Emtyaz (امتياز)

## Product
- **Name**: Emtyaz (امتياز) — `https://emtyazapp.com`
- **Category**: Arabic-first RTL Learning Management System (LMS) for independent teachers, private tutors, and small tutoring centers (سناتر تعليمية).
- **Stack**: React + TanStack Router SPA + Cloudflare Workers edge SEO (`worker-seo.js`) + static Arabic guides (`landing/guides/`).

## Target Markets & ICP
1. **Egypt (مصر)**:
   - Private tutors for **الثانوية العامة** & **الإعدادية** (Math, Physics, Chemistry, Biology, English, Arabic).
   - Small/medium tutoring centers (**السناتر التعليمية**) and assistant teams (الأسستنت).
   - **Dialect**: Egyptian Arabic (عامية مصرية محترفة) in outreach & Reels; clean Modern Standard Arabic (فصحى بسيطة) in SEO pages.
   - **Pain points**: WhatsApp/Telegram group chaos, students leaking PDFs/videos, hours wasted correcting MCQ exams manually, parents constantly messaging about attendance & scores, managing 3-10 weekly groups.
2. **Oman (سلطنة عُمان)**:
   - Private tutors & institutes for **دبلوم التعليم العام** (Grade 12) & Grades 5-11.
   - **Dialect**: Polite Gulf/Omani Arabic in outreach; clean MSA in SEO pages.

## Core Features & Differentiators
- **Progressive/Drip Lesson Unlocking (الفتح التدريجي للدروس)** per group.
- **Auto-Graded Online Exams (اختبارات بتصحيح آلي)** — MCQ, True/False, short answer → instant gradebook.
- **Live Gradebook & Attendance (سجل درجات وحضور مباشر)**.
- **Free Parent Portal (متابعة مجانية لأولياء الأمور)** — linked per student, zero extra cost.
- **WhatsApp-Native Onboarding**: Join code / direct invite link, no complex setup.
- **Public Teacher Page (`/t/<slug>`)**: Branded tutor profile + course catalog.
- **Pricing**: Free for students & parents forever; free launch tier for teachers (no credit card).

## Distribution Assets
- **Outreach**: Personal manual outreach (no WhatsApp Business API) using Google Sheets lead tracker + pre-drafted dialect messages + `wa.me` click-to-chat links.
- **Video Content**: User has a local AI video editor (`local-ai-video-editor`) — use short 15-30s Arabic Reels/TikTok/YouTube Shorts scripts showing tutor pain → Emtyaz fix.
