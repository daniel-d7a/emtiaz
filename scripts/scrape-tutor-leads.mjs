#!/usr/bin/env node
/**
 * Free YouTube Tutor Lead Scraper for Emtyaz (Egypt & Oman)
 * Zero API keys, zero paid tools. Extracts tutor channels, WhatsApp/phone numbers,
 * social links, numeric view counts, and generates personal click-to-chat wa.me links.
 *
 * Usage:
 *   node scripts/scrape-tutor-leads.mjs --minViews=500 --maxViews=80000 --perQuery=12 --out=small-mid-leads.csv
 */

import fs from 'node:fs';
import path from 'node:path';

const QUERIES = [
  // Egypt - Thanaweya Amma & Prep (mid/small tutors)
  { country: 'Egypt', subject: 'فيزياء', query: 'شرح فيزياء تالتة ثانوي واتساب حجز' },
  { country: 'Egypt', subject: 'فيزياء', query: 'شرح فيزياء اولى ثانوي 2026 واتساب' },
  { country: 'Egypt', subject: 'كيمياء', query: 'شرح كيمياء تانية ثانوي 2026 واتساب' },
  { country: 'Egypt', subject: 'كيمياء', query: 'مستر كيمياء تالتة ثانوي للحجز واتساب' },
  { country: 'Egypt', subject: 'رياضيات', query: 'شرح رياضيات اولى ثانوي 2026 واتساب' },
  { country: 'Egypt', subject: 'رياضيات', query: 'شرح رياضيات تالتة اعدادي 2026 واتساب' },
  { country: 'Egypt', subject: 'إنجليزي', query: 'شرح انجليزي تانية ثانوي 2026 واتساب' },
  { country: 'Egypt', subject: 'إنجليزي', query: 'شرح انجليزي تالتة اعدادي 2026 واتساب' },
  { country: 'Egypt', subject: 'أحياء', query: 'شرح احياء تانية ثانوي 2026 واتساب' },
  { country: 'Egypt', subject: 'عربي', query: 'شرح نحو تالتة ثانوي 2026 واتساب' },
  { country: 'Egypt', subject: 'فرنساوي', query: 'شرح فرنساوي تالتة ثانوي 2026 واتساب' },
  // Oman - Grades 10-12 (دبلوم التعليم العام)
  { country: 'Oman', subject: 'رياضيات', query: 'رياضيات الصف الثاني عشر سلطنة عمان واتساب' },
  { country: 'Oman', subject: 'رياضيات', query: 'رياضيات متقدمة الصف الحادي عشر عمان' },
  { country: 'Oman', subject: 'فيزياء', query: 'فيزياء الصف الثاني عشر سلطنة عمان واتساب' },
  { country: 'Oman', subject: 'فيزياء', query: 'فيزياء الصف الحادي عشر سلطنة عمان' },
  { country: 'Oman', subject: 'كيمياء', query: 'كيمياء الصف الثاني عشر سلطنة عمان واتساب' },
  { country: 'Oman', subject: 'أحياء', query: 'احياء الصف الثاني عشر سلطنة عمان' },
  { country: 'Oman', subject: 'إنجليزي', query: 'انجليزي الصف الثاني عشر سلطنة عمان' },
];

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.slice(2).split('=');
      return [k, v ?? 'true'];
    }),
);

const MAX_VIDEOS_PER_QUERY = Number(args.perQuery || 10);
const MIN_VIEWS = Number(args.minViews ?? 0);
const MAX_VIEWS = Number(args.maxViews ?? Number.MAX_SAFE_INTEGER);
const OUT_FILE = args.out || path.resolve(process.cwd(), 'emtyaz-tutor-leads.csv');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchHtml(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

function extractJsonVar(html, varName) {
  const marker = `var ${varName} = `;
  let idx = html.indexOf(marker);
  if (idx === -1) {
    const alt = `window["${varName}"] = `;
    idx = html.indexOf(alt);
    if (idx === -1) return null;
    idx += alt.length;
  } else {
    idx += marker.length;
  }
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = idx; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(idx, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

function parseViewsText(text) {
  if (!text) return null;
  const western = String(text).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const digits = western.replace(/[^\d]/g, '');
  return digits ? Number(digits) : null;
}

function findVideosInSearch(data) {
  const videos = [];
  const sections =
    data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
  for (const sec of sections) {
    const items = sec?.itemSectionRenderer?.contents || [];
    for (const item of items) {
      const v = item?.videoRenderer;
      if (!v?.videoId) continue;
      const title = v.title?.runs?.map((r) => r.text).join('') || '';
      const channelName = (v.ownerText?.runs?.[0]?.text || '').trim();
      const channelBrowse = v.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint;
      const channelUrl = channelBrowse?.canonicalBaseUrl
        ? `https://www.youtube.com${channelBrowse.canonicalBaseUrl}`
        : channelBrowse?.browseId
          ? `https://www.youtube.com/channel/${channelBrowse.browseId}`
          : '';
      const viewsText = v.viewCountText?.simpleText || '';
      const approxViews = parseViewsText(viewsText);
      videos.push({ videoId: v.videoId, title, channelName, channelUrl, viewsText, approxViews });
    }
  }
  return videos;
}

function normalizePhone(raw, country) {
  const digits = raw.replace(/[^\d]/g, '');
  if (country === 'Egypt') {
    if (digits.startsWith('00201') && digits.length === 14) return digits.slice(2);
    if (digits.startsWith('201') && digits.length === 12) return digits;
    if (digits.startsWith('01') && digits.length === 11) return '2' + digits;
  } else if (country === 'Oman') {
    if (digits.startsWith('00968') && digits.length === 13) return digits.slice(2);
    if (digits.startsWith('968') && digits.length === 11) return digits;
    if ((digits.startsWith('9') || digits.startsWith('7')) && digits.length === 8) return '968' + digits;
  }
  if (digits.startsWith('201') && digits.length === 12) return digits;
  if (digits.startsWith('968') && digits.length === 11) return digits;
  return null;
}

function extractContacts(text, country) {
  const phones = new Set();
  const waMatches = text.matchAll(/(?:wa\.me|api\.whatsapp\.com\/send\?phone=)\/?\+?(\d{10,15})/gi);
  for (const m of waMatches) {
    const norm = normalizePhone(m[1], country) || m[1];
    phones.add(norm);
  }

  const western = text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const phoneRegex = /(?:\+?\s*(?:00)?(?:20|968)[\s.-]*)?(?:0?1[0125]\d[\s.-]*\d{3,4}[\s.-]*\d{3,4}|[79]\d{3}[\s.-]*\d{4})/g;
  for (const m of western.matchAll(phoneRegex)) {
    const norm = normalizePhone(m[0], country);
    if (norm) phones.add(norm);
  }

  const telegram = [...new Set([...text.matchAll(/https?:\/\/(?:t\.me|telegram\.me)\/[^\s)"'<>]+/gi)].map((m) => m[0]))];
  const facebook = [...new Set([...text.matchAll(/https?:\/\/(?:www\.|m\.)?(?:facebook\.com|fb\.com)\/[^\s)"'<>]+/gi)].map((m) => m[0]))];
  const instagram = [...new Set([...text.matchAll(/https?:\/\/(?:www\.)?instagram\.com\/[^\s)"'<>]+/gi)].map((m) => m[0]))];
  const emails = [...new Set([...text.matchAll(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g)].map((m) => m[0]))];

  return {
    phones: [...phones],
    telegram: telegram[0] || '',
    facebook: facebook[0] || '',
    instagram: instagram[0] || '',
    email: emails[0] || '',
  };
}

function buildPitch(name, subject, country) {
  if (country === 'Oman') {
    return `السلام عليكم أستاذ ${name}، شفت شرحك الممتاز لمادة ${subject} على يوتيوب. بنينا منصة "امتياز" (emtyazapp.com) للمعلمين لتنظيم المجموعات والاختبارات الآلية ومتابعة أولياء الأمور مجاناً للطلبة. تحب أجهز لك صفحة تجريبية باسمك خلال دقيقتين تشوفها؟`;
  }
  return `السلام عليكم يا مستر ${name}، شفت شرحك الممتاز في ${subject} على يوتيوب. إحنا عاملين منصة "امتياز" (emtyazapp.com) للمدرسين لتنظيم المجموعات والامتحانات بتصحيح آلي ومتابعة ولي الأمر مجاناً للطلاب. تحب أجهزلك صفحة تجريبية باسمك في دقيقتين تشوفها؟`;
}

function csvEscape(v) {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function main() {
  const seenChannels = new Set();
  const seenPhones = new Set();
  const leads = [];

  for (const q of QUERIES) {
    console.error(`[search] (${q.country} - ${q.subject}) ${q.query}`);
    let searchHtml;
    try {
      searchHtml = await fetchHtml(`https://www.youtube.com/results?search_query=${encodeURIComponent(q.query)}`);
    } catch (e) {
      console.error(`  failed search: ${e.message}`);
      continue;
    }

    const searchData = extractJsonVar(searchHtml, 'ytInitialData');
    const videos = findVideosInSearch(searchData)
      .filter((v) => {
        if (v.approxViews === null) return true;
        return v.approxViews >= MIN_VIEWS && v.approxViews <= MAX_VIEWS;
      })
      .slice(0, MAX_VIDEOS_PER_QUERY);

    for (const v of videos) {
      const nameKey = v.channelName.toLowerCase();
      const urlKey = v.channelUrl.toLowerCase();
      if ((!nameKey && !urlKey) || seenChannels.has(nameKey) || (urlKey && seenChannels.has(urlKey))) continue;
      if (nameKey) seenChannels.add(nameKey);
      if (urlKey) seenChannels.add(urlKey);

      try {
        await sleep(250);
        const videoHtml = await fetchHtml(`https://www.youtube.com/watch?v=${v.videoId}`);
        const player = extractJsonVar(videoHtml, 'ytInitialPlayerResponse');
        const exactViews = Number(player?.videoDetails?.viewCount ?? v.approxViews ?? 0);
        if (exactViews < MIN_VIEWS || exactViews > MAX_VIEWS) continue;

        const desc = player?.videoDetails?.shortDescription || '';
        const contacts = extractContacts(desc, q.country);

        const hasAnyContact =
          contacts.phones.length > 0 || contacts.telegram || contacts.facebook || contacts.instagram || contacts.email;
        if (!hasAnyContact) continue;

        const primaryPhone = contacts.phones[0] || '';
        if (primaryPhone && seenPhones.has(primaryPhone)) continue;
        if (primaryPhone) seenPhones.add(primaryPhone);

        const pitch = buildPitch(v.channelName, q.subject, q.country);
        const waLink = primaryPhone ? `https://wa.me/${primaryPhone}?text=${encodeURIComponent(pitch)}` : '';

        leads.push({
          status: 'New',
          country: q.country,
          subject: q.subject,
          tutorName: v.channelName,
          viewCount: exactViews,
          phoneWhatsApp: primaryPhone ? `+${primaryPhone}` : '',
          waClickToChat: waLink,
          telegram: contacts.telegram,
          facebook: contacts.facebook,
          instagram: contacts.instagram,
          email: contacts.email,
          youtubeChannel: v.channelUrl,
          sampleVideo: `https://www.youtube.com/watch?v=${v.videoId}`,
          suggestedMessage: pitch,
          notes: '',
        });
        console.error(`  + LEAD (${exactViews} views): ${v.channelName} | WA: ${primaryPhone || '-'}`);
      } catch (e) {
        console.error(`  skip ${v.videoId}: ${e.message}`);
      }
    }
  }

  // Sort lowest to highest view count
  leads.sort((a, b) => a.viewCount - b.viewCount);

  const headers = [
    'Status',
    'Country',
    'Subject',
    'Tutor / Channel Name',
    'Views',
    'WhatsApp / Phone',
    'Click-to-Chat (Personal WA)',
    'Telegram',
    'Facebook',
    'Instagram',
    'Email',
    'YouTube Channel',
    'Sample Video',
    'Suggested Message',
    'Notes',
  ];

  const rows = leads.map((l) =>
    [
      l.status,
      l.country,
      l.subject,
      l.tutorName,
      l.viewCount,
      l.phoneWhatsApp,
      l.waClickToChat,
      l.telegram,
      l.facebook,
      l.instagram,
      l.email,
      l.youtubeChannel,
      l.sampleVideo,
      l.suggestedMessage,
      l.notes,
    ]
      .map(csvEscape)
      .join(','),
  );

  const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  fs.writeFileSync(OUT_FILE, csv, 'utf8');
  console.log(JSON.stringify({ totalLeads: leads.length, outFile: OUT_FILE }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
