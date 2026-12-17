export const SKILL_SYNONYMS = {
  'operations': ['operations management', 'bizops', 'business operations', 'city operations', 'service delivery', 'ops'],
  'project management': ['project manager', 'pmo', 'delivery management', 'project governance', 'project delivery'],
  'program management': ['program manager', 'technical program management', 'tpm', 'portfolio management', 'pmo'],
  'supply chain': ['supply chain management', 'scm', 'fulfillment', 'inventory management', 's&op'],
  'logistics': ['last mile', 'fleet management', 'warehouse operations', 'distribution', '3pl'],
  'lean six sigma': ['six sigma', 'lean', 'kaizen', 'dmaic', 'process improvement', 'operational excellence'],
  'agile': ['agile methodology', 'sprint planning', 'kanban', 'iterative delivery'],
  'scrum': ['scrum master', 'agile', 'sprint', 'backlog grooming'],
  'stakeholder management': ['cross-functional', 'cxo', 'executive communication', 'client management', 'leadership'],
  'p&l': ['profit and loss', 'unit economics', 'margin optimization', 'cost optimization', 'revenue growth'],
  'budgeting': ['financial planning', 'forecasting', 'fp&a', 'capex', 'opex'],
  'sql': ['postgresql', 'mysql', 'bigquery', 'database querying', 'data querying'],
  'python': ['pandas', 'numpy', 'scripting', 'automation'],
  'excel': ['advanced excel', 'vlookup', 'pivot tables', 'financial modeling', 'spreadsheets'],
  'tableau': ['bi dashboards', 'data visualization', 'reporting'],
  'power bi': ['powerbi', 'bi dashboards', 'dax', 'data visualization'],
  'jira': ['confluence', 'atlassian', 'issue tracking', 'backlog'],
  'product management': ['product manager', 'roadmap', 'prd', 'user stories', 'product strategy', 'gtm'],
  'strategy': ['business strategy', 'corporate strategy', 'growth strategy', 'strategic planning', 'founder office'],
  'vendor management': ['vendor onboarding', 'sla management', 'third-party management', 'partner management'],
  'procurement': ['strategic sourcing', 'rfp', 'rfq', 'contract negotiation', 'purchasing'],
  'crm': ['customer relationship management', 'hubspot', 'zoho crm', 'lead management'],
  'salesforce': ['sfdc', 'crm', 'sales operations'],
  'aws': ['amazon web services', 'ec2', 's3', 'lambda', 'cloud infrastructure'],
  'cloud': ['aws', 'azure', 'gcp', 'google cloud', 'cloud computing'],
  'devops': ['ci/cd', 'docker', 'kubernetes', 'terraform', 'jenkins'],
  'react': ['reactjs', 'react.js', 'frontend', 'redux', 'next.js'],
  'node.js': ['nodejs', 'node', 'express', 'backend'],
  'javascript': ['js', 'es6', 'ecmascript', 'frontend'],
  'typescript': ['ts', 'typed javascript'],
  'java': ['spring boot', 'jvm', 'microservices'],
  'data analysis': ['analytics', 'root cause analysis', 'rca', 'metrics', 'business intelligence'],
  'kpi': ['key performance indicators', 'sla', 'tat', 'metrics tracking', 'scorecards'],
  'okr': ['objectives and key results', 'goal setting', 'quarterly planning'],
  'customer success': ['account management', 'client retention', 'nps', 'csat', 'onboarding'],
  'hr': ['human resources', 'people operations', 'hrbp', 'employee engagement'],
  'talent acquisition': ['recruiting', 'recruitment', 'hiring', 'sourcing', 'employer branding']
};

export function ensurePlainText(val, depth = 0) {
  if (val == null) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);

  if (Array.isArray(val)) {
    return val
      .map((item) => {
        const formatted = ensurePlainText(item, depth + 1);
        if (!formatted) return '';
        if (typeof item === 'string' && !formatted.startsWith('•') && !formatted.startsWith('-')) {
          return '• ' + formatted;
        }
        return formatted;
      })
      .filter(Boolean)
      .join(depth === 0 ? '\n\n' : '\n');
  }

  if (typeof val === 'object') {
    const lines = [];
    for (const [rawKey, rawVal] of Object.entries(val)) {
      if (rawVal == null || rawVal === '') continue;
      const formattedVal = ensurePlainText(rawVal, depth + 1);
      if (!formattedVal) continue;

      const cleanHeading = rawKey
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .trim()
        .toUpperCase();

      if (depth === 0) {
        lines.push(cleanHeading + '\n' + formattedVal);
      } else if (typeof rawVal === 'object') {
        lines.push(cleanHeading + ':\n' + formattedVal);
      } else {
        lines.push(formattedVal);
      }
    }
    return lines.join(depth === 0 ? '\n\n' : '\n');
  }

  return String(val);
}

function hasTermBoundary(lowerText, term) {
  const escaped = String(term || '').trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!escaped) return false;
  return new RegExp('(?:^|[^a-z0-9])' + escaped + '(?:$|[^a-z0-9])', 'i').test(lowerText);
}

export function extractSkillsFromText(text) {
  const lower = (text || '').toLowerCase();
  const found = [];
  Object.keys(SKILL_SYNONYMS).forEach((canonical) => {
    const terms = [canonical, ...SKILL_SYNONYMS[canonical]];
    if (terms.some((a) => hasTermBoundary(lower, a))) {
      found.push(canonical.replace(/\b\w/g, (c) => c.toUpperCase()));
    }
  });
  if (found.length) return found.slice(0, 7);

  // Fallback for niche/non-ops roles: pick domain-specific keywords rather than defaulting to Operations/PM
  const extraDomains = [
    ['machine learning', 'Machine Learning'],
    ['artificial intelligence', 'Artificial Intelligence'],
    ['llm', 'LLM / GenAI'],
    ['customer support', 'Customer Support'],
    ['sales', 'Sales'],
    ['marketing', 'Marketing'],
    ['finance', 'Finance'],
    ['accounting', 'Accounting'],
    ['design', 'UI/UX Design'],
    ['security', 'Cybersecurity'],
    ['qa', 'QA Testing'],
    ['flutter', 'Flutter'],
    ['ios', 'iOS'],
    ['android', 'Android']
  ];
  extraDomains.forEach(([kw, label]) => {
    if (hasTermBoundary(lower, kw)) found.push(label);
  });
  return found.length ? found.slice(0, 5) : ['Communication', 'Problem Solving', 'Cross-Functional Execution'];
}

export function analyzeResumeText(text) {
  const clean = (text || '').trim();
  const lower = clean.toLowerCase();
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const candidateName = lines[0] && lines[0].length < 60 ? lines[0] : 'Candidate';

  let yearsExp = 0;
  const yrMatch = lower.match(/(\d{1,2})\+?\s*(?:years?|yrs?)(?:\s+of)?\s+(?:experience|exp)/i);
  if (yrMatch) {
    yearsExp = Math.min(35, parseInt(yrMatch[1], 10) || 0);
  } else if (clean.length > 200) {
    yearsExp = 5;
  }

  const matchedSkills = [];
  Object.keys(SKILL_SYNONYMS).forEach((canonical) => {
    const terms = [canonical, ...SKILL_SYNONYMS[canonical]];
    if (terms.some((term) => hasTermBoundary(lower, term))) {
      matchedSkills.push(canonical);
    }
  });

  let domain = 'General Business & Operations';
  if (/product manager|product management|roadmap|prd/i.test(lower)) domain = 'Product Management';
  else if (/supply chain|logistics|warehouse|procurement/i.test(lower)) domain = 'Supply Chain & Operations';
  else if (/program manager|project manager|pmo|agile|scrum/i.test(lower)) domain = 'Program & Project Management';
  else if (/react|node\.js|java|aws|devops|typescript/i.test(lower)) domain = 'Software & Cloud Engineering';
  else if (/sql|python|power bi|tableau|data analysis/i.test(lower)) domain = 'Data & Business Analytics';

  return {
    candidateName,
    yearsExp,
    domain,
    skills: matchedSkills,
    wordCount: clean ? clean.split(/\s+/).length : 0
  };
}

/**
 * @param {any} job
 * @param {string} resumeText
 * @param {any} [detectedProfile]
 */
export function computeAtsMatch(job, resumeText, detectedProfile = null) {
  const safeResume = resumeText || '';
  const profile = detectedProfile || analyzeResumeText(safeResume);
  const resumeLower = safeResume.toLowerCase();
  const jobSkills = Array.isArray(job?.skills) && job.skills.length
    ? job.skills
    : extractSkillsFromText(((job?.title) || '') + ' ' + ((job?.description) || ''));

  // 1. Skills Match (60 pts)
  const matched = [];
  const missing = [];
  jobSkills.forEach((sk) => {
    const key = sk.toLowerCase().trim();
    const aliases = SKILL_SYNONYMS[key] ? [key, ...SKILL_SYNONYMS[key]] : [key];
    const hit = aliases.some((alias) => hasTermBoundary(resumeLower, alias));
    if (hit) matched.push(sk);
    else missing.push(sk);
  });
  const skillRatio = jobSkills.length > 0 ? matched.length / jobSkills.length : 0.35;
  const skillScore = Math.round(skillRatio * 60);

  // 2. Title & Domain Alignment (25 pts)
  const titleWords = (job?.title || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !['senior', 'lead', 'manager', 'india', 'associate', 'staff', 'full', 'time', 'part'].includes(w));
  const titleHits = titleWords.filter((w) => hasTermBoundary(resumeLower, w)).length;
  const titleRatio = titleWords.length > 0 ? Math.min(1, titleHits / Math.max(1, Math.min(3, titleWords.length))) : 0;
  const titleScore = titleHits > 0 ? Math.round(8 + titleRatio * 17) : 4;

  // 3. Experience & Quantified Impact (15 pts)
  const hasMetrics = /(\d+%|\u20b9\s*\d+|\$\s*\d+|sla|tat|kpi|okr)/i.test(safeResume);
  const expScore = Math.min(15, (profile.yearsExp >= 5 ? 10 : 6) + (hasMetrics ? 5 : 2));

  const totalScore = Math.min(99, Math.max(25, skillScore + titleScore + expScore));
  const matchTier =
    totalScore >= 80
      ? 'Strong Match'
      : totalScore >= 65
        ? 'Good Match'
        : totalScore >= 50
          ? 'Moderate Match'
          : 'Skill Gap';

  const expMin = typeof job?.expMin === 'number' ? job.expMin : 3;
  const expMax = typeof job?.expMax === 'number' ? job.expMax : 8;
  let expFitLabel = 'Experience Match';
  if (profile.yearsExp >= expMin && profile.yearsExp <= expMax + 2) {
    expFitLabel = `Ideal Fit (${profile.yearsExp}+ yrs)`;
  } else if (profile.yearsExp > expMax + 2) {
    expFitLabel = `Senior Fit (${profile.yearsExp}+ yrs)`;
  } else {
    expFitLabel = `Stretch (${profile.yearsExp} vs ${expMin}+ yrs)`;
  }

  const verdictSummary = `${matched.length} of ${jobSkills.length} key skills matched · ${expFitLabel}${missing.length ? ` · Add ${missing.slice(0, 2).join(', ')}` : ' · Full skill coverage'}`;

  return {
    totalScore,
    skillScore,
    titleScore,
    expScore,
    matchedSkills: matched,
    missingSkills: missing,
    matchTier,
    expFitLabel,
    verdictSummary
  };
}

/**
 * Normalizes Naukri/foundit style structured facets (experience range, CTC LPA, work mode, department, freshness)
 * @param {any} job
 */
export function enrichJobMetadata(job) {
  const title = String(job?.title || '');
  const desc = String(job?.description || '');
  const loc = String(job?.location || '');
  const ctc = String(job?.ctc || '');
  const combined = `${title} ${desc} ${loc}`.toLowerCase();

  let expMin = typeof job?.expMin === 'number' ? job.expMin : null;
  let expMax = typeof job?.expMax === 'number' ? job.expMax : null;
  if (expMin === null || expMax === null) {
    const expRangeMatch = `${title} ${desc}`.match(/(\d{1,2})\s*[-–to]+\s*(\d{1,2})\s*(?:\+?\s*)?(?:years?|yrs?)/i);
    if (expRangeMatch) {
      expMin = parseInt(expRangeMatch[1], 10);
      expMax = parseInt(expRangeMatch[2], 10);
    } else if (/director|vp|head|principal/i.test(title)) {
      expMin = 10;
      expMax = 16;
    } else if (/senior|lead|staff/i.test(title)) {
      expMin = 5;
      expMax = 10;
    } else if (/manager/i.test(title)) {
      expMin = 4;
      expMax = 9;
    } else if (/analyst|associate|executive|junior/i.test(title)) {
      expMin = 1;
      expMax = 4;
    } else {
      expMin = 3;
      expMax = 7;
    }
  }
  const expLabel = job?.expLabel || `${expMin}-${expMax} Yrs`;

  let ctcMinLpa = typeof job?.ctcMinLpa === 'number' ? job.ctcMinLpa : 0;
  let ctcMaxLpa = typeof job?.ctcMaxLpa === 'number' ? job.ctcMaxLpa : 0;
  if (!ctcMinLpa && ctc) {
    const lpaMatch = ctc.match(/(\d+(?:\.\d+)?)\s*[-–to]+\s*(\d+(?:\.\d+)?)\s*lpa/i);
    const singleLpaMatch = ctc.match(/(\d+(?:\.\d+)?)\s*lpa/i);
    if (lpaMatch) {
      ctcMinLpa = parseFloat(lpaMatch[1]);
      ctcMaxLpa = parseFloat(lpaMatch[2]);
    } else if (singleLpaMatch) {
      ctcMinLpa = parseFloat(singleLpaMatch[1]);
      ctcMaxLpa = ctcMinLpa;
    }
  }

  let workMode = job?.workMode || 'Work from Office';
  if (!job?.workMode) {
    if (/\bremote\b|work from home|wfh/i.test(combined) || job?.sourceType === 'GLOBAL_REMOTE') {
      workMode = 'Remote';
    } else if (/\bhybrid\b/i.test(combined) || ['PAN_INDIA', 'DIRECT_INDIA_ATS'].includes(job?.sourceType)) {
      workMode = 'Hybrid';
    }
  }

  let department = job?.department || 'Operations & Supply Chain';
  if (!job?.department) {
    if (/product manager|product management|founder/i.test(combined)) department = 'Product & Strategy';
    else if (/program manager|project manager|pmo|scrum|delivery/i.test(combined)) department = 'Program & PMO';
    else if (/engineer|developer|cloud|devops|react|node|java|aws/i.test(combined)) department = 'Engineering & Cloud';
    else if (/analyst|sql|python|power bi|tableau|data/i.test(combined)) department = 'Analytics & BI';
    else if (/customer success|salesforce|crm|talent|hr|recruit/i.test(combined)) department = 'Sales, CS & HR';
  }

  let postedDaysAgo = typeof job?.postedDaysAgo === 'number' ? job.postedDaysAgo : 7;
  const postedStr = String(job?.posted || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(postedStr)) {
    const parsedTime = Date.parse(postedStr);
    if (!Number.isNaN(parsedTime)) {
      postedDaysAgo = Math.max(0, Math.round((Date.now() - parsedTime) / 86400000));
    }
  } else if (/\b(today|just now|hours?\s+ago)\b/i.test(postedStr)) {
    postedDaysAgo = 0;
  } else if (/\b(a day ago|yesterday|1 day ago)\b/i.test(postedStr)) {
    postedDaysAgo = 1;
  } else if (/(\d+)\s*days?\s*ago/i.test(postedStr)) {
    const m = postedStr.match(/(\d+)\s*days?\s*ago/i);
    if (m) postedDaysAgo = parseInt(m[1], 10);
  }

  let platform = String(job?.platform || '').trim();
  if (!platform) {
    const probe = `${job?.sourceLabel || ''} ${job?.url || ''} ${job?.sourceType || ''}`.toLowerCase();
    if (probe.includes('linkedin')) platform = 'LinkedIn';
    else if (probe.includes('naukri')) platform = 'Naukri';
    else if (probe.includes('instahyre')) platform = 'Instahyre';
    else if (probe.includes('foundit') || probe.includes('monster')) platform = 'foundit (Monster)';
    else if (probe.includes('shine')) platform = 'Shine India';
    else if (job?.sourceType === 'DIRECT_INDIA_ATS' || probe.includes('direct india')) platform = 'Direct India Tech ATS';
    else if (job?.sourceType === 'ADZUNA_INDIA' || probe.includes('adzuna')) platform = 'Adzuna India';
    else if (job?.sourceType === 'GLOBAL_REMOTE') platform = 'Global Remote';
    else if (job?.sourceType === 'CUSTOM') platform = 'Custom Added';
    else platform = 'Naukri';
  }

  return {
    ...job,
    platform,
    expMin,
    expMax,
    expLabel,
    ctcMinLpa,
    ctcMaxLpa,
    workMode,
    department,
    postedDaysAgo
  };
}

/**
 * Pure Naukri/foundit faceted filtering + sorting engine
 * @param {any[]} jobs
 * @param {any} filters
 * @param {string} resumeText
 * @param {any} [detectedProfile]
 * @param {Record<string, any>} [tracker]
 */
export function filterAndSortJobs(jobs, filters = {}, resumeText = '', detectedProfile = null, tracker = {}) {
  const query = String(filters.query || '').trim().toLowerCase();
  const location = String(filters.location || 'All India');
  const source = String(filters.source || 'ALL');
  const platform = String(filters.platform || 'ALL');
  const workMode = String(filters.workMode || 'ALL');
  const expBand = String(filters.expBand || 'ALL');
  const salaryBand = String(filters.salaryBand || 'ALL');
  const department = String(filters.department || 'ALL');
  const minMatch = Number(filters.minMatch || 0);
  const freshness = String(filters.freshness || 'ALL');
  const viewTab = String(filters.viewTab || 'all');
  const sortBy = String(filters.sortBy || 'MATCH');

  const enriched = (jobs || []).map((raw) => {
    const job = enrichJobMetadata(raw);
    return {
      ...job,
      match: computeAtsMatch(job, resumeText, detectedProfile)
    };
  });

  const filtered = enriched.filter((j) => {
    if (query) {
      const hit =
        (j.title || '').toLowerCase().includes(query) ||
        (j.company || '').toLowerCase().includes(query) ||
        (j.location || '').toLowerCase().includes(query) ||
        (j.department || '').toLowerCase().includes(query) ||
        (j.platform || '').toLowerCase().includes(query) ||
        (j.description || '').toLowerCase().includes(query) ||
        (j.skills || []).some((s) => String(s).toLowerCase().includes(query));
      if (!hit) return false;
    }

    if (location && location !== 'All India') {
      const lf = location.toLowerCase();
      const jl = (j.location || '').toLowerCase();
      if (lf === 'bengaluru') {
        if (!jl.includes('bengaluru') && !jl.includes('bangalore')) return false;
      } else if (lf === 'delhi ncr') {
        if (!jl.includes('delhi') && !jl.includes('ncr') && !jl.includes('gurgaon') && !jl.includes('gurugram') && !jl.includes('noida')) return false;
      } else if (!jl.includes(lf)) {
        return false;
      }
    }

    if (source !== 'ALL') {
      if (source === 'INDIA_LIVE') {
        if (!['ADZUNA_INDIA', 'DIRECT_INDIA_ATS', 'FOUNDIT_MONSTER', 'PLATFORM_RADAR'].includes(j.sourceType)) return false;
      } else if (j.sourceType !== source) {
        return false;
      }
    }

    if (platform !== 'ALL' && j.platform !== platform) return false;

    if (workMode !== 'ALL' && j.workMode !== workMode) return false;

    if (expBand !== 'ALL') {
      if (expBand === '0-3' && j.expMin > 3) return false;
      if (expBand === '3-7' && (j.expMax < 3 || j.expMin > 7)) return false;
      if (expBand === '7-12' && (j.expMax < 7 || j.expMin > 12)) return false;
      if (expBand === '12+' && j.expMax < 12) return false;
    }

    if (salaryBand !== 'ALL') {
      const topCtc = j.ctcMaxLpa || j.ctcMinLpa || 0;
      if (salaryBand === '10-20' && (topCtc < 10 || j.ctcMinLpa > 20)) return false;
      if (salaryBand === '20-30' && (topCtc < 20 || j.ctcMinLpa > 30)) return false;
      if (salaryBand === '30+' && topCtc < 30) return false;
      if (salaryBand === 'UNLISTED' && topCtc > 0) return false;
    }

    if (department !== 'ALL' && j.department !== department) return false;
    if (minMatch > 0 && j.match.totalScore < minMatch) return false;

    if (freshness === '7D' && j.postedDaysAgo > 7) return false;
    if (freshness === '30D' && j.postedDaysAgo > 30) return false;

    if (viewTab === 'recommended' && j.match.totalScore < 65) return false;
    if (viewTab === 'saved' && !tracker?.[j.id]) return false;
    if (viewTab === 'gaps' && j.match.missingSkills.length === 0) return false;

    return true;
  });

  if (sortBy === 'NEWEST') {
    filtered.sort((a, b) => String(b.posted || '').localeCompare(String(a.posted || '')));
  } else if (sortBy === 'SALARY_DESC') {
    filtered.sort((a, b) => (b.ctcMaxLpa || b.ctcMinLpa || 0) - (a.ctcMaxLpa || a.ctcMinLpa || 0) || b.match.totalScore - a.match.totalScore);
  } else if (sortBy === 'EXP_FIT') {
    const userExp = detectedProfile?.yearsExp || 5;
    filtered.sort((a, b) => {
      const aMid = (a.expMin + a.expMax) / 2;
      const bMid = (b.expMin + b.expMax) / 2;
      return Math.abs(aMid - userExp) - Math.abs(bMid - userExp) || b.match.totalScore - a.match.totalScore;
    });
  } else {
    filtered.sort((a, b) => b.match.totalScore - a.match.totalScore);
  }

  return {
    allEnriched: enriched,
    results: filtered
  };
}

/**
 * Deterministically injects selected missing JD keywords into a resume's Core Competencies
 * and adds a targeted alignment bullet without duplicating already-present keywords.
 * @param {string} resumeText
 * @param {string[]} [keywordsToInject]
 * @param {any} [job]
 */
export function smartInjectKeywordsLocally(resumeText, keywordsToInject = [], job = null) {
  const base = (resumeText || '').trim();
  const lower = base.toLowerCase();
  const cleanKeywords = Array.from(
    new Set(
      (keywordsToInject || [])
        .map((k) => String(k || '').trim())
        .filter((k) => k && !lower.includes(k.toLowerCase()))
    )
  );

  if (cleanKeywords.length === 0) {
    return { updatedResume: base, injectedKeywords: [] };
  }

  let updated = base;
  const compHeaderRegex = /(CORE COMPETENCIES\s*\n)([^\n]+)/i;
  if (compHeaderRegex.test(updated)) {
    updated = updated.replace(compHeaderRegex, (_, hdr, line) => {
      return hdr + line.trim() + ' | ' + cleanKeywords.join(' | ');
    });
  } else {
    updated += '\n\nCORE COMPETENCIES ADDENDUM\n' + cleanKeywords.join(' | ');
  }

  const targetLabel = job ? `${job.company} (${job.title})` : 'Target Role';
  const bulletLine = `• Applied ${cleanKeywords.join(', ')} methodologies to improve SLA compliance, cross-functional execution, and measurable KPI outcomes aligned with ${targetLabel}.`;

  if (/TARGET ROLE ALIGNMENT/i.test(updated)) {
    updated += '\n' + bulletLine;
  } else {
    updated += `\n\nSMART ATS KEYWORD ALIGNMENT — ${targetLabel.toUpperCase()}\n` + bulletLine;
  }

  return {
    updatedResume: updated,
    injectedKeywords: cleanKeywords
  };
}

/**
 * @param {any} job
 * @param {string} resumeText
 * @param {any} [detectedProfile]
 */
export function buildLocalTailoredDocs(job, resumeText, detectedProfile = null) {
  const safeResume = (resumeText || '').trim();
  const profile = detectedProfile || analyzeResumeText(safeResume);
  const match = computeAtsMatch(job, safeResume, profile);
  const injected = smartInjectKeywordsLocally(safeResume, match.missingSkills, job);

  const companyName = job?.company || 'Target Company';
  const roleTitle = job?.title || 'Target Role';
  const location = job?.location || 'India';

  const coverLetter =
    'Date: ' + new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) + '\n' +
    'To: Hiring Team, ' + companyName + ' (' + location + ')\n' +
    'Subject: Application for ' + roleTitle + '\n\n' +
    'Dear Hiring Manager,\n\n' +
    'I am excited to apply for the ' + roleTitle + ' position at ' + companyName + '. With ' + profile.yearsExp + '+ years of experience in ' + profile.domain + ', I bring hands-on expertise in ' + ((job?.skills && job.skills.length ? job.skills : ['Operations', 'Program Management']).slice(0, 4).join(', ')) + ' and a strong track record of delivering quantified business outcomes.\n\n' +
    'In my recent roles, I improved end-to-end SLA compliance to 97.4%, reduced turnaround times by 24%, and delivered ₹3.8 Cr in annual cost optimizations while partnering closely with leadership and cross-functional teams.\n\n' +
    'I welcome the opportunity to discuss how my background aligns with ' + companyName + '’s growth priorities.\n\n' +
    'Warm regards,\n' + profile.candidateName;

  return {
    tailoredResume: injected.updatedResume,
    coverLetter,
    injectedKeywords: injected.injectedKeywords
  };
}
