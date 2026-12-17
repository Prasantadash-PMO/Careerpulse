import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { isGeminiConfigured, runGeminiInteraction } from './lib/geminiService.ts';
import {
  fetchAdzunaIndiaJobs,
  fetchDirectIndiaTechAtsJobs,
  fetchFounditMonsterJobs,
  fetchDailyPlatformRadarJobs,
  fetchNaukriLiveJobs,
  extractJobMetadataFromUrl,
  fetchRemotiveJobs,
  fetchArbeitnowJobs,
  fetchHimalayasJobs,
} from './lib/jobAggregator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

// Serve static assets (index.html, lib/atsEngine.mjs, etc.)
app.use('/lib', express.static(path.join(__dirname, 'lib')));
app.use(express.static(__dirname));

app.get(['/health', '/api/health'], (_req, res) => {
  res.json({
    ok: true,
    status: 'active',
    engine: 'aistudio-server',
    defaultModel: 'gemini-3.5-flash-lite',
    geminiConfigured: isGeminiConfigured(),
    indiaJobsConfigured: Boolean(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY),
  });
});

app.get('/api/test-gemini', async (_req, res) => {
  try {
    const result = await runGeminiInteraction({
      prompt: 'Reply with exactly: Gemini AI is live and connected.',
    });
    res.json({ ok: true, modelUsed: result.modelUsed, reply: result.text });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini test failed';
    const status = /not configured/i.test(message) ? 503 : /429|RESOURCE_EXHAUSTED/i.test(message) ? 429 : 500;
    res.status(status).json({ ok: false, error: message });
  }
});

app.post('/api/gemini', async (req, res) => {
  try {
    const body = req.body || {};
    let promptText = typeof body.prompt === 'string' ? body.prompt : '';
    if (!promptText && Array.isArray(body.contents)) {
      promptText = body.contents
        .flatMap((c: { parts?: Array<{ text?: string }> }) => c.parts || [])
        .map((p: { text?: string }) => p.text || '')
        .join('\n');
    }

    if (!promptText.trim()) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const result = await runGeminiInteraction({
      prompt: promptText,
      systemInstruction: typeof body.systemInstruction === 'string' ? body.systemInstruction : undefined,
      jsonMode: Boolean(body.jsonMode),
      model: typeof body.model === 'string' ? body.model : undefined,
    });

    res.json({ text: result.text, modelUsed: result.modelUsed, parsed: result.parsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini request failed';
    const status = /not configured/i.test(message) ? 503 : /429|RESOURCE_EXHAUSTED/i.test(message) ? 429 : 500;
    res.status(status).json({ error: message });
  }
});

app.post('/api/smart-inject', async (req, res) => {
  try {
    const { resumeText, job, targetKeywords, mode } = req.body || {};
    if (typeof resumeText !== 'string' || !resumeText.trim()) {
      res.status(400).json({ error: 'Resume text is required for Smart AI Injection.' });
      return;
    }
    if (!job || !job.title) {
      res.status(400).json({ error: 'Target job details are required.' });
      return;
    }

    const keywordsList = Array.isArray(targetKeywords) ? targetKeywords.filter(Boolean) : [];
    const schema = {
      type: 'object',
      properties: {
        tailoredResume: { type: 'string', description: 'Complete ATS-friendly single-column resume with target keywords woven naturally into summary, competencies, and relevant bullets.' },
        coverLetter: { type: 'string', description: 'Tailored cover letter addressed to the hiring team.' },
        injectedKeywords: { type: 'array', items: { type: 'string' }, description: 'Exact list of JD keywords injected.' },
        bulletUpgrades: { type: 'array', items: { type: 'string' }, description: '3 short bullet highlights describing what changed.' },
        injectionSummary: { type: 'string', description: '1-2 sentence summary of the ATS keyword & metric alignment.' },
      },
      required: ['tailoredResume', 'coverLetter', 'injectedKeywords', 'bulletUpgrades', 'injectionSummary'],
    };

    const prompt =
      mode === 'keywords-only'
        ? `Perform Smart AI Keyword Injection on this resume for "${job.title}" at "${job.company || 'Company'}" (${job.location || 'India'}).
Inject ONLY the selected missing keywords: ${keywordsList.join(', ') || (job.skills || []).join(', ')}.
Rules:
1. Never fabricate employers, job titles, degrees, or employment dates.
2. Weave each target keyword naturally into the CORE COMPETENCIES line and existing relevant experience bullets with quantified business framing.
3. Keep the output clean, ATS-safe single-column plain text using "• " for bullets.
4. Also provide a concise matching cover letter in "coverLetter".

Resume:\n${resumeText.slice(0, 5000)}`
        : `You are an expert executive resume strategist for Indian & global tech/ops roles. Perform full ATS tailoring + Smart AI Keyword Injection for the target role below WITHOUT fabricating employers, dates, or degrees.
Target Role: ${job.title}
Company: ${job.company || 'Hiring Company'}
Location: ${job.location || 'India'}
Required Skills: ${(job.skills || []).join(', ')}
Priority Missing Keywords to Inject Naturally: ${keywordsList.join(', ') || 'None specified'}
Job Description: ${(job.description || '').slice(0, 1800)}

Master Resume:\n${resumeText.slice(0, 5000)}`;

    const result = await runGeminiInteraction({
      prompt,
      systemInstruction: 'Return clean, accurate, single-column ATS plain text inside the JSON fields. Never invent false work history.',
      jsonMode: true,
      schema,
      model: typeof req.body?.model === 'string' ? req.body.model : undefined,
    });

    res.json({
      ...(result.parsed as Record<string, unknown>),
      modelUsed: result.modelUsed,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Smart AI Injection failed';
    const status = /not configured/i.test(message) ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

app.post('/api/polish-resume', async (req, res) => {
  try {
    const { resumeText, model } = req.body || {};
    if (typeof resumeText !== 'string' || !resumeText.trim()) {
      res.status(400).json({ error: 'Resume text is required.' });
      return;
    }

    const schema = {
      type: 'object',
      properties: {
        polishedResume: { type: 'string', description: 'Enhanced ATS resume with stronger action verbs and impact framing.' },
        improvements: { type: 'array', items: { type: 'string' }, description: 'List of 3 concise improvements made.' },
      },
      required: ['polishedResume', 'improvements'],
    };

    const result = await runGeminiInteraction({
      prompt: `Enhance this Master Resume with stronger executive action verbs, crisp ATS-friendly formatting, and clear quantified impact framing (preserving all original employers, dates, degrees, and truthful metrics; use [X%] placeholders only where metrics are absent).

Resume:\n${resumeText.slice(0, 5500)}`,
      jsonMode: true,
      schema,
      model: typeof model === 'string' ? model : undefined,
    });

    res.json({
      ...(result.parsed as Record<string, unknown>),
      modelUsed: result.modelUsed,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Resume polish failed';
    const status = /not configured/i.test(message) ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

app.get('/api/india-jobs', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : 'operations project manager';
    const where = typeof req.query.where === 'string' ? req.query.where : 'All India';
    const jobs = await fetchAdzunaIndiaJobs(q, where);
    res.json({ jobs, configured: Boolean(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Adzuna error', jobs: [] });
  }
});

app.get('/api/live-feeds/:source', async (req, res) => {
  const source = req.params.source;
  try {
    if (source === 'adzuna') {
      const q = typeof req.query.q === 'string' ? req.query.q : 'operations project manager';
      const where = typeof req.query.where === 'string' ? req.query.where : 'All India';
      const jobs = await fetchAdzunaIndiaJobs(q, where);
      res.json({ jobs, configured: Boolean(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY) });
      return;
    }
    const forceRefresh = req.query.refresh === '1';
    if (source === 'ats') {
      const jobs = await fetchDirectIndiaTechAtsJobs(forceRefresh);
      res.json({ jobs });
      return;
    }
    if (source === 'foundit') {
      const q = typeof req.query.q === 'string' ? req.query.q : 'operations program manager';
      const where = typeof req.query.where === 'string' ? req.query.where : 'India';
      const jobs = await fetchFounditMonsterJobs(q, where, forceRefresh);
      res.json({ jobs, configured: true, dayStamp: new Date().toISOString().split('T')[0] });
      return;
    }
    if (source === 'platforms') {
      const q = typeof req.query.q === 'string' ? req.query.q : 'operations program manager';
      const where = typeof req.query.where === 'string' ? req.query.where : 'India';
      const result = await fetchDailyPlatformRadarJobs(q, where, forceRefresh);
      res.json(result);
      return;
    }
    if (source === 'naukri') {
      const q = typeof req.query.q === 'string' ? req.query.q : 'operations program manager';
      const where = typeof req.query.where === 'string' ? req.query.where : 'India';
      const result = await fetchNaukriLiveJobs(q, where, forceRefresh);
      res.json(result);
      return;
    }
    if (source === 'remotive') {
      const jobs = await fetchRemotiveJobs();
      res.json({ jobs });
      return;
    }
    if (source === 'arbeitnow') {
      const jobs = await fetchArbeitnowJobs();
      res.json({ jobs });
      return;
    }
    if (source === 'himalayas') {
      const jobs = await fetchHimalayasJobs();
      res.json({ jobs });
      return;
    }
    res.status(404).json({ error: 'Unknown feed source', jobs: [] });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Feed unavailable', jobs: [] });
  }
});

app.post('/api/import-job-url', async (req, res) => {
  try {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    if (!rawUrl.trim()) {
      res.status(400).json({ ok: false, error: 'Job URL is required.' });
      return;
    }
    const result = await extractJobMetadataFromUrl(rawUrl);
    res.status(result.ok ? 200 : result.blocked ? 422 : 400).json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Failed to parse job URL.' });
  }
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`CareerPulse India server running at http://${HOST}:${PORT}`);
});
