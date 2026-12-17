import { gunzipSync } from 'zlib';
import { extractSkillsFromText } from './atsEngine.mjs';

export interface NormalizedJob {
  id: string;
  feedKey: 'adzuna' | 'ats' | 'remotive' | 'arbeitnow' | 'himalayas' | 'foundit' | 'platforms' | 'naukri';
  platform?: string;
  title: string;
  company: string;
  location: string;
  ctc: string;
  posted: string;
  expMin?: number;
  expMax?: number;
  expLabel?: string;
  sourceType: 'ADZUNA_INDIA' | 'DIRECT_INDIA_ATS' | 'GLOBAL_REMOTE' | 'FOUNDIT_MONSTER' | 'PLATFORM_RADAR';
  sourceLabel: string;
  url: string;
  skills: string[];
  description: string;
}

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
  dayStamp: string;
}

const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // Daily refresh window (12h + calendar day boundary)
const cache = new Map<string, CacheEntry<NormalizedJob[]>>();

function getTodayStamp(): string {
  return new Date().toISOString().split('T')[0];
}

function getDailyCached(key: string): NormalizedJob[] | null {
  const entry = cache.get(key);
  if (entry && entry.dayStamp === getTodayStamp() && entry.expiresAt > Date.now()) {
    return entry.data;
  }
  return null;
}

function setDailyCached(key: string, data: NormalizedJob[]): void {
  if (data.length > 0) {
    cache.set(key, {
      data,
      dayStamp: getTodayStamp(),
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
  }
}

function stripHtml(html: string): string {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'Accept': 'application/json', 'User-Agent': 'CareerPulse-India/1.0' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAdzunaIndiaJobs(query = 'operations project manager', location = 'All India'): Promise<NormalizedJob[]> {
  const appId = process.env.ADZUNA_APP_ID?.trim();
  const appKey = process.env.ADZUNA_APP_KEY?.trim();
  if (!appId || !appKey) {
    return [];
  }

  const adzunaUrl = new URL('https://api.adzuna.com/v1/api/jobs/in/search/1');
  adzunaUrl.searchParams.set('app_id', appId);
  adzunaUrl.searchParams.set('app_key', appKey);
  adzunaUrl.searchParams.set('results_per_page', '20');
  adzunaUrl.searchParams.set('what', query || 'operations project manager');
  adzunaUrl.searchParams.set('sort_by', 'date');
  if (location && location.toLowerCase() !== 'all india') {
    adzunaUrl.searchParams.set('where', location);
  }

  const data = (await fetchJsonWithTimeout(adzunaUrl.toString())) as { results?: Array<Record<string, unknown>> };
  return (data.results || []).map((item, idx) => {
    const title = stripHtml(String(item.title || 'Untitled Role'));
    const description = stripHtml(String(item.description || ''));
    const salMin = typeof item.salary_min === 'number' ? item.salary_min : 0;
    const salMax = typeof item.salary_max === 'number' ? item.salary_max : 0;
    const companyObj = item.company as { display_name?: string } | undefined;
    const locObj = item.location as { display_name?: string } | undefined;

    return {
      id: `adzuna_${item.id || idx}`,
      feedKey: 'adzuna',
      title,
      company: stripHtml(companyObj?.display_name || 'Hiring Company'),
      location: stripHtml(locObj?.display_name || 'India'),
      ctc: salMin && salMax ? `₹${(salMin / 100000).toFixed(1)}–${(salMax / 100000).toFixed(1)} LPA` : 'Competitive (India)',
      posted: typeof item.created === 'string' ? item.created.split('T')[0] : 'Recent',
      sourceType: 'ADZUNA_INDIA',
      sourceLabel: 'Adzuna India',
      url: String(item.redirect_url || 'https://www.adzuna.in'),
      skills: extractSkillsFromText(`${title} ${description}`),
      description: description.slice(0, 320),
    };
  });
}

export async function fetchDirectIndiaTechAtsJobs(forceRefresh = false): Promise<NormalizedJob[]> {
  if (!forceRefresh) {
    const cached = getDailyCached('ats');
    if (cached) return cached;
  }

  const ghSlugs = ['razorpay', 'phonepe', 'groww', 'browserstack', 'postman', 'chargebee', 'clevertap', 'juspay'];
  const leverSlugs = ['meesho', 'cred', 'zepto', 'darwinbox', 'navi', 'sprinto'];
  const smartRecruiterSlugs = ['BoschGroup', 'Alstom', 'PublicisSapient', 'Nielsen'];
  const indiaLocRegex = /(india|bengaluru|bangalore|mumbai|delhi|ncr|gurgaon|gurugram|noida|hyderabad|pune|chennai|kolkata)/i;

  const ghTasks = ghSlugs.map(async (slug) => {
    const data = (await fetchJsonWithTimeout(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`)) as {
      jobs?: Array<Record<string, unknown>>;
    };
    return { board: slug, type: 'gh' as const, jobs: data.jobs || [] };
  });

  const leverTasks = leverSlugs.map(async (slug) => {
    const data = await fetchJsonWithTimeout(`https://api.lever.co/v0/postings/${slug}?mode=json`);
    return { board: slug, type: 'lever' as const, jobs: Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [] };
  });

  const srTasks = smartRecruiterSlugs.map(async (slug) => {
    const data = (await fetchJsonWithTimeout(
      `https://api.smartrecruiters.com/v1/companies/${slug}/postings?country=in&limit=12`
    )) as { content?: Array<Record<string, unknown>> };
    return { board: slug, type: 'sr' as const, jobs: data.content || [] };
  });

  const settled = await Promise.allSettled([...ghTasks, ...leverTasks, ...srTasks]);
  const collected: NormalizedJob[] = [];

  for (const outcome of settled) {
    if (outcome.status !== 'fulfilled') continue;
    const { board, type, jobs } = outcome.value;
    const companyName = board.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (c) => c.toUpperCase());

    for (const j of jobs) {
      if (type === 'gh') {
        const locObj = j.location as { name?: string } | undefined;
        const locName = locObj?.name || '';
        if (!indiaLocRegex.test(locName)) continue;
        const title = stripHtml(String(j.title || 'Role'));
        collected.push({
          id: `gh_${board}_${j.id}`,
          feedKey: 'ats',
          platform: 'Direct India Tech ATS',
          title,
          company: companyName,
          location: stripHtml(locName || 'India'),
          ctc: 'Competitive (India)',
          posted: typeof j.updated_at === 'string' ? j.updated_at.split('T')[0] : 'Recent',
          sourceType: 'DIRECT_INDIA_ATS',
          sourceLabel: 'Direct India Tech ATS',
          url: String(j.absolute_url || ''),
          skills: extractSkillsFromText(title),
          description: `Direct Greenhouse career posting at ${companyName} (${locName}).`,
        });
      } else if (type === 'lever') {
        const cats = j.categories as { location?: string } | undefined;
        const locName = cats?.location || '';
        if (!indiaLocRegex.test(locName)) continue;
        const title = stripHtml(String(j.text || 'Role'));
        const desc = stripHtml(String(j.descriptionPlain || '')).slice(0, 320);
        collected.push({
          id: `lever_${board}_${j.id}`,
          feedKey: 'ats',
          platform: 'Direct India Tech ATS',
          title,
          company: companyName,
          location: stripHtml(locName || 'India'),
          ctc: 'Competitive (India)',
          posted: typeof j.createdAt === 'number' ? new Date(j.createdAt).toISOString().split('T')[0] : 'Recent',
          sourceType: 'DIRECT_INDIA_ATS',
          sourceLabel: 'Direct India Tech ATS',
          url: String(j.hostedUrl || ''),
          skills: extractSkillsFromText(`${title} ${desc}`),
          description: desc || `Direct Lever career posting at ${companyName} (${locName}).`,
        });
      } else {
        const title = stripHtml(String(j.name || 'Role'));
        const locObj = j.location as { city?: string; region?: string; country?: string } | undefined;
        const cityStr = [locObj?.city, locObj?.region, 'India'].filter(Boolean).join(', ');
        const deptObj = j.department as { label?: string } | undefined;
        const deptLabel = deptObj?.label || '';
        collected.push({
          id: `sr_${board}_${j.id}`,
          feedKey: 'ats',
          platform: 'Direct India Tech ATS',
          title,
          company: companyName,
          location: stripHtml(cityStr || 'India'),
          ctc: 'Competitive (India)',
          posted: typeof j.releasedDate === 'string' ? j.releasedDate.split('T')[0] : 'Recent',
          sourceType: 'DIRECT_INDIA_ATS',
          sourceLabel: 'Direct India Tech ATS',
          url: `https://jobs.smartrecruiters.com/${board}/${j.id}`,
          skills: extractSkillsFromText(`${title} ${deptLabel}`),
          description: `Direct SmartRecruiters India posting at ${companyName}${deptLabel ? ` (${deptLabel})` : ''}.`,
        });
      }
    }
  }

  const sliced = collected.slice(0, 60);
  setDailyCached('ats', sliced);
  return sliced;
}

export async function fetchRemotiveJobs(): Promise<NormalizedJob[]> {
  const cached = getDailyCached('remotive');
  if (cached) return cached;

  const data = (await fetchJsonWithTimeout('https://remotive.com/api/remote-jobs?limit=20')) as {
    jobs?: Array<Record<string, unknown>>;
  };
  const jobs: NormalizedJob[] = (data.jobs || []).slice(0, 20).map((item) => {
    const title = stripHtml(String(item.title || 'Remote Role'));
    return {
      id: `remotive_${item.id}`,
      feedKey: 'remotive',
      title,
      company: stripHtml(String(item.company_name || 'Company')),
      location: stripHtml(String(item.candidate_required_location || 'Remote')),
      ctc: String(item.salary || 'Global Remote'),
      posted: typeof item.publication_date === 'string' ? item.publication_date.split('T')[0] : 'Recent',
      sourceType: 'GLOBAL_REMOTE',
      sourceLabel: 'Remotive Live',
      url: String(item.url || ''),
      skills: extractSkillsFromText(`${title} ${String(item.category || '')}`),
      description: stripHtml(String(item.description || '')).slice(0, 320),
    };
  });

  setDailyCached('remotive', jobs);
  return jobs;
}

export async function fetchArbeitnowJobs(): Promise<NormalizedJob[]> {
  const cached = getDailyCached('arbeitnow');
  if (cached) return cached;

  const data = (await fetchJsonWithTimeout('https://www.arbeitnow.com/api/job-board-api')) as {
    data?: Array<Record<string, unknown>>;
  };
  const jobs: NormalizedJob[] = (data.data || []).slice(0, 20).map((item, idx) => {
    const title = stripHtml(String(item.title || 'Role'));
    const tags = Array.isArray(item.tags) ? (item.tags as string[]).slice(0, 6) : [];
    return {
      id: `arbeitnow_${item.slug || idx}`,
      feedKey: 'arbeitnow',
      title,
      company: stripHtml(String(item.company_name || 'Company')),
      location: stripHtml(String(item.location || (item.remote ? 'Remote' : 'Global'))),
      ctc: item.remote ? 'Remote / Competitive' : 'Competitive',
      posted: typeof item.created_at === 'number' ? new Date(item.created_at * 1000).toISOString().split('T')[0] : 'Recent',
      sourceType: 'GLOBAL_REMOTE',
      sourceLabel: 'Arbeitnow Live',
      url: String(item.url || ''),
      skills: tags.length ? tags : extractSkillsFromText(title),
      description: stripHtml(String(item.description || '')).slice(0, 320),
    };
  });

  setDailyCached('arbeitnow', jobs);
  return jobs;
}

export async function fetchHimalayasJobs(): Promise<NormalizedJob[]> {
  const cached = getDailyCached('himalayas');
  if (cached) return cached;

  let jobs: NormalizedJob[] = [];
  try {
    const data = (await fetchJsonWithTimeout('https://himalayas.app/jobs/api?limit=20')) as {
      jobs?: Array<Record<string, unknown>>;
    };
    jobs = (data.jobs || []).slice(0, 20).map((item, idx) => {
      const title = stripHtml(String(item.title || 'Remote Role'));
      const locRest = Array.isArray(item.locationRestrictions) ? (item.locationRestrictions as string[]) : [];
      return {
        id: `himalayas_${item.guid || idx}`,
        feedKey: 'himalayas',
        title,
        company: stripHtml(String(item.companyName || 'Company')),
        location: locRest.length ? locRest.join(', ') : 'Remote Worldwide',
        ctc:
          item.minSalary && item.maxSalary
            ? `${item.currency || '$'}${item.minSalary} - ${item.maxSalary}`
            : 'Global Remote',
        posted: typeof item.pubDate === 'number' ? new Date(item.pubDate * 1000).toISOString().split('T')[0] : 'Recent',
        sourceType: 'GLOBAL_REMOTE',
        sourceLabel: 'Himalayas Live',
        url: String(item.applicationLink || item.guid || ''),
        skills: extractSkillsFromText(`${title} ${String(item.description || '')}`),
        description: stripHtml(String(item.description || '')).slice(0, 320),
      };
    });
  } catch {
    const fbData = (await fetchJsonWithTimeout('https://jobicy.com/api/v2/remote-jobs?count=20')) as {
      jobs?: Array<Record<string, unknown>>;
    };
    jobs = (fbData.jobs || []).slice(0, 20).map((item) => {
      const title = stripHtml(String(item.jobTitle || 'Remote Role'));
      return {
        id: `jobicy_${item.id}`,
        feedKey: 'himalayas',
        title,
        company: stripHtml(String(item.companyName || 'Company')),
        location: stripHtml(String(item.jobGeo || 'Remote')),
        ctc: 'Global Remote',
        posted: typeof item.pubDate === 'string' ? item.pubDate.split(' ')[0] : 'Recent',
        sourceType: 'GLOBAL_REMOTE',
        sourceLabel: 'Jobicy Remote',
        url: String(item.url || ''),
        skills: extractSkillsFromText(title),
        description: stripHtml(String(item.jobExcerpt || '')).slice(0, 320),
      };
    });
  }

  if (jobs.length > 0) {
    setDailyCached('himalayas', jobs);
  }
  return jobs;
}

function parseFounditRelativeDate(updatedAt: unknown, freshnessMs: unknown): string {
  const str = String(updatedAt || '').toLowerCase();
  const now = Date.now();
  if (/hour|just now|today/.test(str)) {
    return new Date(now).toISOString().split('T')[0];
  }
  if (/a day ago|yesterday|1 day ago/.test(str)) {
    return new Date(now - 86400000).toISOString().split('T')[0];
  }
  const m = str.match(/(\d+)\s*days?\s*ago/);
  if (m) {
    return new Date(now - parseInt(m[1], 10) * 86400000).toISOString().split('T')[0];
  }
  if (typeof freshnessMs === 'number' && freshnessMs > 0 && freshnessMs < now + 86400000 * 30) {
    const safeTs = freshnessMs > now ? now : freshnessMs;
    return new Date(safeTs).toISOString().split('T')[0];
  }
  return getTodayStamp();
}

export async function fetchFounditMonsterJobs(
  query = 'operations program manager',
  location = 'India',
  forceRefresh = false
): Promise<NormalizedJob[]> {
  const cleanLoc = !location || location.toLowerCase() === 'all india' ? 'India' : location;
  const cacheKey = `foundit_${query.toLowerCase()}_${cleanLoc.toLowerCase()}`;
  if (!forceRefresh) {
    const cached = getDailyCached(cacheKey);
    if (cached) return cached;
  }

  const primaryQ = query.trim() || 'operations program manager';
  const requests = [
    { q: primaryQ, start: '0', limit: '25' },
    { q: primaryQ, start: '25', limit: '25' },
    { q: 'program manager operations', start: '0', limit: '20' },
  ];

  const tasks = requests.map(async ({ q, start, limit }) => {
    const url = new URL('https://www.foundit.in/middleware/jobsearch');
    url.searchParams.set('query', q);
    url.searchParams.set('locations', cleanLoc);
    url.searchParams.set('limit', limit);
    url.searchParams.set('start', start);
    url.searchParams.set('sort', '2');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
          'Accept': 'application/json',
          'Origin': 'https://www.foundit.in',
          'Referer': 'https://www.foundit.in/',
        },
      });
      if (!res.ok) throw new Error(`Foundit HTTP ${res.status}`);
      return (await res.json()) as { jobSearchResponse?: { data?: Array<Record<string, unknown>> } };
    } finally {
      clearTimeout(timer);
    }
  });

  const settled = await Promise.allSettled(tasks);
  const seenIds = new Set<string>();
  const collected: NormalizedJob[] = [];
  const spamFilter = /(immigration\s+consultant|visa\s+consultant|study\s+abroad|canada\s+pr\b)/i;

  for (const outcome of settled) {
    if (outcome.status !== 'fulfilled') continue;
    const rows = outcome.value?.jobSearchResponse?.data || [];
    for (const row of rows) {
      const title = stripHtml(String(row.title || ''));
      const company = stripHtml(String(row.companyName || ''));
      if (!title || !company) continue;
      if (spamFilter.test(`${title} ${company}`)) continue;

      const jobId = String(row.jobId || row.id || `${company}_${title}`).trim();
      if (seenIds.has(jobId)) continue;
      seenIds.add(jobId);

      const redirectUrl = String(row.redirectUrl || '').trim();
      const seoUrl = row.seoJdUrl ? `https://www.foundit.in${String(row.seoJdUrl)}` : '';
      const finalUrl = redirectUrl || seoUrl || 'https://www.foundit.in';
      const isLinkedInRedirect = /linkedin\.com/i.test(redirectUrl);

      const expMinObj = row.minimumExperience as { years?: number } | undefined;
      const expMaxObj = row.maximumExperience as { years?: number } | undefined;
      const expMin = typeof expMinObj?.years === 'number' ? expMinObj.years : undefined;
      const expMax = typeof expMaxObj?.years === 'number' ? expMaxObj.years : undefined;
      const expLabel =
        expMin !== undefined && expMax !== undefined && (expMin > 0 || expMax > 0)
          ? `${expMin}-${expMax} Yrs`
          : undefined;

      const minSal = row.minimumSalary as { absoluteValue?: number } | undefined;
      const maxSal = row.maximumSalary as { absoluteValue?: number } | undefined;
      let ctc = 'Competitive (India)';
      if (minSal?.absoluteValue && maxSal?.absoluteValue && maxSal.absoluteValue > 50000) {
        ctc = `₹${Math.round(minSal.absoluteValue / 100000)} - ${Math.round(maxSal.absoluteValue / 100000)} LPA`;
      }

      const rawSkills = String(row.skills || '')
        .split(',')
        .map((s) => stripHtml(s))
        .filter((s) => s.length > 1 && s.length < 36)
        .slice(0, 7);
      const parsedSkills = rawSkills.length ? rawSkills : extractSkillsFromText(title);

      collected.push({
        id: `foundit_${jobId}`,
        feedKey: 'foundit',
        platform: isLinkedInRedirect ? 'LinkedIn' : 'foundit (Monster)',
        title,
        company,
        location: stripHtml(String(row.locations || cleanLoc || 'India')),
        ctc,
        posted: parseFounditRelativeDate(row.updatedAt, row.freshness),
        expMin,
        expMax,
        expLabel,
        sourceType: 'FOUNDIT_MONSTER',
        sourceLabel: isLinkedInRedirect ? 'LinkedIn Live' : 'foundit (Monster Live)',
        url: finalUrl,
        skills: parsedSkills,
        description: `Live posting indexed via ${isLinkedInRedirect ? 'LinkedIn / foundit' : 'foundit (Monster India)'} for ${title} at ${company}. Skills: ${parsedSkills.join(', ')}.`,
      });
    }
  }

  const sliced = collected.slice(0, 45);
  setDailyCached(cacheKey, sliced);
  return sliced;
}

export function parseInstahyreMarkdown(md: string, fallbackLocation = 'India'): NormalizedJob[] {
  const jobs: NormalizedJob[] = [];
  const seen = new Set<string>();
  const dayStamp = getTodayStamp();
  const cardRegex = /##\s+([^\n!]+?)\s+-\s+([^\n!]+?)\s+!\[([\s\S]*?)\]\((https:\/\/www\.instahyre\.com\/job-(\d+)[^\)]+)\)/g;

  let m: RegExpExecArray | null;
  while ((m = cardRegex.exec(md)) !== null) {
    const company = stripHtml(m[1]);
    const title = stripHtml(m[2]);
    const body = m[3] || '';
    const url = m[4].trim();
    const jobNum = m[5];
    if (!company || !title || seen.has(jobNum)) continue;
    seen.add(jobNum);

    const locMatch = body.match(/location-orange\.svg\)\s*([^\n!]+?)(?:\s*!\[|\s*View job|$)/i);
    const location = stripHtml(locMatch?.[1] || fallbackLocation || 'Bengaluru');

    const descPart = body.split(/View job\s*»/i)[1] || '';
    const starIdx = descPart.search(/\s\*\s+/);
    const descTextRaw = starIdx >= 0 ? descPart.slice(0, starIdx) : descPart;
    const fullSkillsText = starIdx >= 0 ? descPart.slice(starIdx) : '';
    const description = stripHtml(descTextRaw || `${company} is hiring ${title} in ${location} on Instahyre.`).slice(0, 320);

    const rawSkills = fullSkillsText
      .split(/\s*\*\s+/)
      .map((s) => s.replace(/^"+|"+$/g, '').trim())
      .filter((s) => s.length > 1 && s.length < 36 && !/^\+\d+$/.test(s))
      .slice(0, 7);
    const skills = rawSkills.length ? rawSkills : extractSkillsFromText(`${title} ${description}`);

    jobs.push({
      id: `instahyre_${jobNum}`,
      feedKey: 'platforms',
      platform: 'Instahyre',
      title,
      company,
      location: location || 'Bengaluru',
      ctc: 'Competitive (India)',
      posted: dayStamp,
      sourceType: 'PLATFORM_RADAR',
      sourceLabel: 'Instahyre Live',
      url,
      skills,
      description,
    });
  }
  return jobs;
}

export async function fetchInstahyreLiveJobs(
  query = 'operations program manager',
  location = 'India'
): Promise<NormalizedJob[]> {
  const qLower = query.toLowerCase();
  const locLower = location.toLowerCase();
  const paths = new Set<string>();

  if (/product/i.test(qLower)) paths.add('product-management-jobs');
  else if (/program|project|pmo/i.test(qLower)) paths.add('operations-jobs');
  else if (/data|analyst|sql|bi/i.test(qLower)) paths.add('data-science-and-analytics-jobs');
  else if (/engineer|react|node|java|cloud|devops/i.test(qLower)) paths.add('software-engineering-jobs');
  else paths.add('operations-jobs');

  if (locLower.includes('bengaluru') || locLower.includes('bangalore')) paths.add('jobs-in-bangalore');
  else if (locLower.includes('mumbai')) paths.add('jobs-in-mumbai');
  else if (locLower.includes('delhi') || locLower.includes('ncr') || locLower.includes('gurgaon') || locLower.includes('noida')) paths.add('jobs-in-delhi-ncr');
  else if (locLower.includes('hyderabad')) paths.add('jobs-in-hyderabad');
  else paths.add('jobs-in-bangalore');

  const tasks = Array.from(paths).slice(0, 2).map(async (slug) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(`https://r.jina.ai/https://www.instahyre.com/${slug}/`, {
        signal: controller.signal,
        headers: { 'Accept': 'text/plain', 'User-Agent': 'CareerPulse-India/1.0' },
      });
      if (!res.ok) throw new Error(`Instahyre bridge HTTP ${res.status}`);
      const md = await res.text();
      return parseInstahyreMarkdown(md, location === 'All India' ? 'Bengaluru' : location);
    } finally {
      clearTimeout(timer);
    }
  });

  const settled = await Promise.allSettled(tasks);
  const seen = new Set<string>();
  const out: NormalizedJob[] = [];
  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    for (const job of r.value) {
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      out.push(job);
    }
  }
  return out.slice(0, 30);
}

export function parseShineSearchHtml(html: string, fallbackLocation = 'India'): NormalizedJob[] {
  const jobs: NormalizedJob[] = [];
  const seen = new Set<string>();
  const blocks = html.split(/<article\s+class="result-card_card__/i).slice(1);

  for (const block of blocks) {
    const articleHtml = block.split(/<\/article>/i)[0] || '';
    const url = articleHtml.match(/<meta\s+itemProp="url"\s+content="([^"]+)"/i)?.[1]?.trim() || '';
    const company = stripHtml(articleHtml.match(/result-card_company__[^"]*">([\s\S]*?)<\/span>/i)?.[1] || '');
    const postedRaw = stripHtml(articleHtml.match(/result-card_posted__[^"]*">([\s\S]*?)<\/span>/i)?.[1] || '');
    const title = stripHtml(articleHtml.match(/<h2[^>]*result-card_role__[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i)?.[1] || '');
    if (!title || !company) continue;

    const idMatch = url.match(/\/(\d+)(?:\?|$)/);
    const id = `shine_${idMatch?.[1] || `${company}_${title}`.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 28)}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const metaTexts = Array.from(articleHtml.matchAll(/result-card_meta-text__[^"]*">([\s\S]*?)<\/span>/gi))
      .map((m) => stripHtml(m[1]))
      .filter(Boolean);

    const expText = metaTexts.find((t) => /yrs?|years?/i.test(t)) || '';
    const expMatch = expText.match(/(\d+)\s*(?:to|-|–)\s*(\d+)/i);
    const expMin = expMatch ? parseInt(expMatch[1], 10) : undefined;
    const expMax = expMatch ? parseInt(expMatch[2], 10) : undefined;
    const expLabel = expMin !== undefined && expMax !== undefined ? `${expMin}-${expMax} Yrs` : undefined;

    const salText = metaTexts.find((t) => /lpa|₹|lac|k\b/i.test(t) && !/not disclosed/i.test(t)) || 'Competitive (India)';
    const locText = metaTexts.find((t) => t !== expText && !/not disclosed|lpa|₹/i.test(t)) || fallbackLocation || 'India';
    const skills = extractSkillsFromText(`${title} ${company}`);

    jobs.push({
      id,
      feedKey: 'platforms',
      platform: 'Shine India',
      title,
      company,
      location: locText,
      ctc: salText,
      posted: parseFounditRelativeDate(postedRaw, null),
      expMin,
      expMax,
      expLabel,
      sourceType: 'PLATFORM_RADAR',
      sourceLabel: 'Shine Live',
      url: url || 'https://www.shine.com',
      skills,
      description: `Live posting on Shine India for ${title} at ${company} (${locText}).`,
    });
  }
  return jobs;
}

export async function fetchShineLiveJobs(
  query = 'operations manager',
  location = 'India'
): Promise<NormalizedJob[]> {
  const cleanQ = (query || 'operations manager')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'operations-manager';
  const locClean = !location || location.toLowerCase() === 'all india' || location.toLowerCase() === 'india'
    ? ''
    : location.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  const searchUrl = locClean
    ? `https://www.shine.com/job-search/${cleanQ}-jobs-in-${locClean}`
    : `https://www.shine.com/job-search/${cleanQ}-jobs`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(searchUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) throw new Error(`Shine HTTP ${res.status}`);
    const html = await res.text();
    return parseShineSearchHtml(html, location === 'All India' ? 'India' : location).slice(0, 20);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchDailyPlatformRadarJobs(
  query = 'operations program manager',
  location = 'India',
  forceRefresh = false
): Promise<{ jobs: NormalizedJob[]; configured: boolean; dayStamp: string; sources: { instahyre: number; shine: number } }> {
  const dayStamp = getTodayStamp();
  const cleanLoc = !location || location.toLowerCase() === 'all india' ? 'India' : location;
  const cacheKey = `radar_${(query || 'operations').toLowerCase()}_${cleanLoc.toLowerCase()}`;

  if (!forceRefresh) {
    const cached = getDailyCached(cacheKey);
    if (cached) {
      return {
        jobs: cached,
        configured: true,
        dayStamp,
        sources: {
          instahyre: cached.filter((j) => j.platform === 'Instahyre').length,
          shine: cached.filter((j) => j.platform === 'Shine India').length,
        },
      };
    }
  }

  const [ihRes, shineRes] = await Promise.allSettled([
    fetchInstahyreLiveJobs(query, cleanLoc),
    fetchShineLiveJobs(query, cleanLoc),
  ]);

  const ihJobs = ihRes.status === 'fulfilled' ? ihRes.value : [];
  const shineJobs = shineRes.status === 'fulfilled' ? shineRes.value : [];
  const merged = [...ihJobs, ...shineJobs];

  setDailyCached(cacheKey, merged);
  return {
    jobs: merged,
    configured: true,
    dayStamp,
    sources: {
      instahyre: ihJobs.length,
      shine: shineJobs.length,
    },
  };
}

const NAUKRI_MULTI_CITIES = [
  'all-areas',
  'bangalore-rural',
  'mumbai-suburban',
  'navi-mumbai',
  'greater-noida',
  'new-delhi',
  'delhi-ncr',
  'vasai-mira-road',
  'mira-road',
];

const NAUKRI_CITY_TOKENS = new Set([
  'all-areas',
  'bengaluru',
  'bangalore',
  'bangalore-rural',
  'mumbai',
  'mumbai-suburban',
  'navi-mumbai',
  'thane',
  'vasai',
  'panvel',
  'pune',
  'hyderabad',
  'secunderabad',
  'chennai',
  'gurugram',
  'gurgaon',
  'noida',
  'greater-noida',
  'new-delhi',
  'delhi-ncr',
  'delhi',
  'faridabad',
  'ghaziabad',
  'kolkata',
  'ahmedabad',
  'gandhinagar',
  'surat',
  'vadodara',
  'sanand',
  'jaipur',
  'chandigarh',
  'mohali',
  'panchkula',
  'indore',
  'kochi',
  'coimbatore',
  'nagpur',
  'lucknow',
  'bhubaneswar',
  'thiruvananthapuram',
  'visakhapatnam',
  'mysuru',
  'sonipat',
  'alibag',
  'alibaug',
  'jalandhar',
  'ludhiana',
  'udaipur',
  'siliguri',
  'patiala',
  'remote',
  'india',
]);

const NAUKRI_ROLE_WORDS = new Set([
  'manager',
  'lead',
  'director',
  'executive',
  'analyst',
  'engineer',
  'specialist',
  'consultant',
  'officer',
  'administrator',
  'coordinator',
  'intern',
  'associate',
  'developer',
  'architect',
  'supervisor',
  'planner',
  'head',
  'owner',
  'recruiter',
  'trainer',
  'representative',
  'designer',
]);

const NAUKRI_DOMAIN_CONTINUATIONS = new Set([
  'for',
  'and',
  'in',
  'at',
  'of',
  'with',
  'operations',
  'operation',
  'change',
  'management',
  'process',
  'planning',
  'finance',
  'service',
  'delivery',
  'sales',
  'strategy',
  'analytics',
  'custom',
  'back',
  'office',
  'branch',
  'banking',
  'field',
  'product',
  'supply',
  'chain',
  'contact',
  'centre',
  'c2h',
  'third',
  'party',
  'payroll',
  'retail',
  'healthcare',
  'domain',
  'sap',
  'oracle',
  'ebs',
  'wms',
  'head',
  'immediate',
  'joiner',
  'joiners',
  'uk',
  'us',
  'apac',
  'global',
  'technical',
]);

const NAUKRI_ACRONYMS = new Set(['it', 'hr', 'sap', 'bi', 'qa', 'uk', 'us', 'apac', 'fpna', 'mep', 'ar', 'c2h', 'ebs', 'wms', 'crm', 'erp']);

function formatNaukriTokens(tokens: string[]): string {
  return tokens
    .map((w, idx) => {
      if (NAUKRI_ACRONYMS.has(w)) return w.toUpperCase();
      if (idx > 0 && ['of', 'and', 'for', 'in', 'at'].includes(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

function normalizeNaukriCityToken(raw: string): string {
  const clean = raw.toLowerCase();
  if (clean === 'bangalore') return 'Bengaluru';
  if (clean === 'gurgaon') return 'Gurugram';
  if (clean === 'delhi-ncr') return 'Delhi NCR';
  return formatNaukriTokens(clean.split('-'));
}

export function parseNaukriSitemapXml(
  xml: string,
  query = 'operations program manager',
  location = 'India'
): NormalizedJob[] {
  const qTokens = (query || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !['and', 'or', 'in', 'for', 'the', 'jobs'].includes(t));

  const locLower = (location || '').toLowerCase().trim();
  const locMatchers: string[] = [];
  if (locLower && locLower !== 'all india' && locLower !== 'india') {
    if (locLower.includes('bengaluru') || locLower.includes('bangalore')) locMatchers.push('bengaluru', 'bangalore');
    else if (locLower.includes('delhi')) locMatchers.push('delhi', 'gurugram', 'gurgaon', 'noida', 'faridabad', 'ghaziabad');
    else locMatchers.push(locLower.replace(/[^a-z0-9]+/g, '-'));
  }

  const urlRegex = /<url>\s*<loc>(https:\/\/www\.naukri\.com\/job-listings-[^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?/gi;
  const candidates: Array<{ loc: string; lastmod: string; matchScore: number; posted: string }> = [];

  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(xml)) !== null) {
    const loc = match[1].trim();
    const lastmod = (match[2] || '').trim();
    const lowerLoc = loc.toLowerCase();

    if (locMatchers.length > 0 && !locMatchers.some((m) => lowerLoc.includes(m))) {
      continue;
    }

    let matchScore = 0;
    if (qTokens.length > 0) {
      for (const qt of qTokens) {
        if (lowerLoc.includes(qt)) matchScore += 1;
      }
      if (matchScore === 0) continue;
    } else {
      matchScore = 1;
    }

    const idMatch = loc.match(/(\d{12})$/);
    let posted = lastmod ? lastmod.slice(0, 10) : getTodayStamp();
    if (idMatch) {
      const numId = idMatch[1];
      const dd = Number(numId.slice(0, 2));
      const mm = Number(numId.slice(2, 4));
      const yy = Number(numId.slice(4, 6));
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 && yy >= 24 && yy <= 26) {
        posted = `20${String(yy).padStart(2, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
      }
    }

    candidates.push({ loc, lastmod, matchScore, posted });
  }

  candidates.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    return b.posted.localeCompare(a.posted);
  });

  const jobs: NormalizedJob[] = [];
  const seen = new Set<string>();

  for (const cand of candidates) {
    if (jobs.length >= 30) break;
    const slugMatch = cand.loc.match(/\/job-listings-(.+)-(\d+)-to-(\d+)-years-(\d{12})$/i);
    if (!slugMatch) continue;

    let body = slugMatch[1].toLowerCase();
    const expMin = parseInt(slugMatch[2], 10);
    const expMax = parseInt(slugMatch[3], 10);
    const jobNumId = slugMatch[4];
    const id = `naukri_live_${jobNumId}`;
    if (seen.has(id)) continue;

    const foundLocs: string[] = [];
    let stripped = true;
    while (stripped) {
      stripped = false;
      for (const mc of NAUKRI_MULTI_CITIES) {
        if (body.endsWith('-' + mc)) {
          if (mc !== 'all-areas') {
            const nice = normalizeNaukriCityToken(mc);
            if (!foundLocs.includes(nice)) foundLocs.unshift(nice);
          }
          body = body.slice(0, -(mc.length + 1));
          stripped = true;
          break;
        }
      }
      if (stripped) continue;
      const lastDash = body.lastIndexOf('-');
      if (lastDash > 0) {
        const tok = body.slice(lastDash + 1);
        if (NAUKRI_CITY_TOKENS.has(tok)) {
          if (tok !== 'all-areas' && tok !== 'india') {
            const nice = normalizeNaukriCityToken(tok);
            if (!foundLocs.includes(nice)) foundLocs.unshift(nice);
          }
          body = body.slice(0, lastDash);
          stripped = true;
        }
      }
    }

    const tokens = body.split('-').filter(Boolean);
    if (tokens.length < 3) continue;

    let splitIdx = -1;
    for (let i = tokens.length - 2; i >= 1; i--) {
      if (NAUKRI_ROLE_WORDS.has(tokens[i])) {
        let j = i + 1;
        while (j < tokens.length - 1 && NAUKRI_DOMAIN_CONTINUATIONS.has(tokens[j])) {
          j++;
        }
        if (j < tokens.length && tokens.length - j <= 5) {
          splitIdx = j;
          break;
        }
      }
    }
    if (splitIdx === -1) {
      const hasSuffix = ['ltd', 'limited', 'llp', 'inc', 'corp', 'solutions', 'technologies', 'services'].includes(tokens[tokens.length - 1]);
      splitIdx = Math.max(2, tokens.length - (hasSuffix ? 3 : 2));
    }

    const title = formatNaukriTokens(tokens.slice(0, splitIdx));
    const company = formatNaukriTokens(tokens.slice(splitIdx));
    if (!title || !company) continue;

    seen.add(id);
    const jobLoc = foundLocs.slice(0, 3).join(', ') || (location === 'All India' ? 'India' : location) || 'India';
    const skills = extractSkillsFromText(`${title} ${company}`);

    jobs.push({
      id,
      feedKey: 'naukri',
      platform: 'Naukri',
      title,
      company,
      location: jobLoc,
      ctc: 'Competitive (India)',
      posted: cand.posted,
      expMin,
      expMax,
      expLabel: `${expMin}-${expMax} Yrs`,
      sourceType: 'PLATFORM_RADAR',
      sourceLabel: 'Naukri Live',
      url: cand.loc,
      skills,
      description: `Live posting indexed on Naukri.com for ${title} at ${company} (${jobLoc}, ${expMin}-${expMax} Yrs).`,
    });
  }

  return jobs;
}

export async function fetchNaukriLiveJobs(
  query = 'operations program manager',
  location = 'India',
  forceRefresh = false
): Promise<{ jobs: NormalizedJob[]; configured: boolean; dayStamp: string }> {
  const dayStamp = getTodayStamp();
  const cleanLoc = !location || location.toLowerCase() === 'all india' ? 'India' : location;
  const cacheKey = `naukri_live_${(query || 'operations').toLowerCase()}_${cleanLoc.toLowerCase()}`;

  if (!forceRefresh) {
    const cached = getDailyCached(cacheKey);
    if (cached) {
      return { jobs: cached, configured: true, dayStamp };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch('https://www.naukri.com/sitemap/sitemap-latest-jd-pages-1.xml.gz', {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; CareerPulseIndia/1.0)',
        'Accept': 'application/xml, application/octet-stream, */*',
      },
    });
    if (!res.ok) throw new Error(`Naukri sitemap HTTP ${res.status}`);
    const rawBuf = Buffer.from(await res.arrayBuffer());
    const xml = (rawBuf[0] === 0x1f && rawBuf[1] === 0x8b ? gunzipSync(rawBuf) : rawBuf).toString('utf8');
    let jobs = parseNaukriSitemapXml(xml, query, cleanLoc);
    if (jobs.length === 0 && query) {
      jobs = parseNaukriSitemapXml(xml, 'manager operations analyst', cleanLoc);
    }
    setDailyCached(cacheKey, jobs);
    return { jobs, configured: true, dayStamp };
  } finally {
    clearTimeout(timer);
  }
}

function isPrivateOrDisallowedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.internal') ||
    h.endsWith('.local') ||
    h === '0.0.0.0' ||
    h === '::1'
  ) {
    return true;
  }
  const ipv4Match = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function extractJobPostingFromHtml(html: string, url: string): {
  title: string;
  company: string;
  location: string;
  ctc: string;
  platform: string;
  description: string;
  skills: string[];
} {
  const lowerUrl = url.toLowerCase();
  const platform = lowerUrl.includes('linkedin.com')
    ? 'LinkedIn'
    : lowerUrl.includes('naukri.com')
      ? 'Naukri'
      : lowerUrl.includes('instahyre.com')
        ? 'Instahyre'
        : lowerUrl.includes('foundit.in') || lowerUrl.includes('monster')
          ? 'foundit (Monster)'
          : 'Company Site';

  let title = '';
  let company = '';
  let location = 'India';
  let ctc = '';
  let description = '';

  // 1. Parse JSON-LD JobPosting blocks if present
  const ldRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = ldRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1]);
      const candidates = Array.isArray(parsed) ? parsed : [parsed];
      for (const obj of candidates) {
        if (obj && (obj['@type'] === 'JobPosting' || String(obj['@type']).includes('JobPosting'))) {
          title = title || stripHtml(String(obj.title || obj.name || ''));
          const org = obj.hiringOrganization as { name?: string } | undefined;
          company = company || stripHtml(String(org?.name || ''));
          const loc = obj.jobLocation as { address?: { addressLocality?: string; addressRegion?: string } } | Array<{ address?: { addressLocality?: string } }> | undefined;
          const locAddr = Array.isArray(loc) ? loc[0]?.address : loc?.address;
          if (locAddr?.addressLocality) location = stripHtml(locAddr.addressLocality);
          description = description || stripHtml(String(obj.description || '')).slice(0, 1800);
        }
      }
    } catch {
      // Ignore malformed JSON-LD block
    }
  }

  // 2. Fallback to OpenGraph / <title>
  if (!title) {
    const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1];
    const docTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    title = stripHtml(ogTitle || docTitle || '');
  }
  if (!description) {
    const ogDesc = html.match(/<meta[^>]+(?:property=["']og:description["']|name=["']description["'])[^>]+content=["']([^"']+)["']/i)?.[1];
    description = stripHtml(ogDesc || '');
  }

  // Split "Title - Company | Platform" patterns commonly used by LinkedIn / Naukri
  if (!company && title) {
    const cleanTitle = title.replace(/\s*\|\s*(LinkedIn|Naukri\.com|foundit.*|Instahyre).*$/i, '').trim();
    const atSplit = cleanTitle.split(/\s+(?:at|@|\-|–)\s+/i);
    if (atSplit.length >= 2) {
      title = atSplit[0].trim();
      company = atSplit[1].trim();
    } else {
      title = cleanTitle;
    }
  }

  const skills = extractSkillsFromText(`${title} ${description}`);
  return {
    title,
    company,
    location,
    ctc,
    platform,
    description,
    skills,
  };
}

export async function extractJobMetadataFromUrl(rawUrl: string): Promise<{
  ok: boolean;
  blocked?: boolean;
  message?: string;
  job?: ReturnType<typeof extractJobPostingFromHtml>;
}> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, message: 'Please enter a valid https:// job posting URL.' };
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || isPrivateOrDisallowedHost(parsed.hostname)) {
    return { ok: false, message: 'Only public web URLs are allowed.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) {
      return {
        ok: false,
        blocked: true,
        message: `Portal returned HTTP ${res.status} (login or bot protection). Please copy & paste the JD text below and click Smart Auto-Parse.`,
      };
    }
    const html = await res.text();
    const job = extractJobPostingFromHtml(html, parsed.toString());
    if (!job.title && !job.description) {
      return {
        ok: false,
        blocked: true,
        message: 'This portal requires sign-in to read full job text. Paste the JD text below and click Smart Auto-Parse.',
      };
    }
    return { ok: true, job };
  } catch (err) {
    return {
      ok: false,
      blocked: true,
      message: `Could not auto-fetch URL (${err instanceof Error ? err.message : 'timeout'}). Paste the JD text below instead.`,
    };
  } finally {
    clearTimeout(timer);
  }
}
