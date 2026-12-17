import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeResumeText,
  computeAtsMatch,
  extractSkillsFromText,
  smartInjectKeywordsLocally,
  buildLocalTailoredDocs,
  ensurePlainText,
  enrichJobMetadata,
  filterAndSortJobs,
} from './atsEngine.mjs';

const SAMPLE_RESUME = `AARAV SHARMA
Bengaluru, India
EXECUTIVE SUMMARY
Senior Operations Manager with 8+ years of experience improving SLA compliance to 97.4% and saving ₹3.8 Cr.

CORE COMPETENCIES
Operations | Supply Chain | SQL | Excel | Power BI | Stakeholder Management

PROFESSIONAL EXPERIENCE
Senior Manager — Operations | UrbanKart India | 2021 – Present
• Improved order fulfillment SLA from 86% to 97.4% using SQL and Lean Six Sigma.`;

test('analyzeResumeText extracts candidate name, years, domain, and canonical skills', () => {
  const profile = analyzeResumeText(SAMPLE_RESUME);
  assert.equal(profile.candidateName, 'AARAV SHARMA');
  assert.equal(profile.yearsExp, 8);
  assert.ok(profile.skills.includes('operations'));
  assert.ok(profile.skills.includes('sql'));
  assert.ok(profile.wordCount > 30);
});

test('computeAtsMatch scores 60/25/15 breakdown and includes Naukri/foundit verdict fields', () => {
  const job = {
    title: 'Senior Product Manager — FinTech Payments',
    company: 'PhonePe',
    location: 'Bengaluru',
    skills: ['Product Management', 'Strategy', 'SQL', 'Agile'],
  };
  const match = computeAtsMatch(job, SAMPLE_RESUME);
  assert.ok(match.matchedSkills.includes('SQL'));
  assert.ok(match.missingSkills.includes('Product Management'));
  assert.ok(match.missingSkills.includes('Agile'));
  assert.ok(match.totalScore >= 25 && match.totalScore <= 99);
  assert.equal(match.skillScore, Math.round((1 / 4) * 60));
  assert.ok(['Strong Match', 'Good Match', 'Moderate Match', 'Skill Gap'].includes(match.matchTier));
  assert.ok(match.verdictSummary.includes('key skills matched'));
});

test('smartInjectKeywordsLocally injects missing keywords and boosts ATS score', () => {
  const job = {
    title: 'Senior Product Manager — FinTech Payments',
    company: 'PhonePe',
    location: 'Bengaluru',
    skills: ['Product Management', 'Strategy', 'SQL', 'Agile'],
  };
  const before = computeAtsMatch(job, SAMPLE_RESUME);
  const { updatedResume, injectedKeywords } = smartInjectKeywordsLocally(
    SAMPLE_RESUME,
    before.missingSkills,
    job
  );
  assert.deepEqual(injectedKeywords, ['Product Management', 'Strategy', 'Agile']);
  assert.ok(updatedResume.includes('Product Management'));
  assert.ok(updatedResume.includes('Agile'));

  const after = computeAtsMatch(job, updatedResume);
  assert.ok(after.totalScore > before.totalScore, `Expected ${after.totalScore} > ${before.totalScore}`);
  assert.equal(after.missingSkills.length, 0);
});

test('buildLocalTailoredDocs produces non-empty tailoredResume and coverLetter', () => {
  const job = {
    title: 'Lead Technical Program Manager',
    company: 'Razorpay',
    location: 'Bengaluru',
    skills: ['Program Management', 'Agile', 'Jira'],
  };
  const docs = buildLocalTailoredDocs(job, SAMPLE_RESUME);
  assert.ok(docs.tailoredResume.includes('Agile'));
  assert.ok(docs.coverLetter.includes('Razorpay'));
  assert.ok(docs.injectedKeywords.length > 0);
});

test('extractSkillsFromText and ensurePlainText handle edge cases safely', () => {
  const skills = extractSkillsFromText('Looking for React, TypeScript, and AWS experience');
  assert.ok(skills.some((s) => s.toLowerCase() === 'react'));
  assert.ok(skills.some((s) => s.toLowerCase() === 'aws'));

  const formatted = ensurePlainText({ summary: 'Built Ops', bullets: ['Saved 20%', 'Cut TAT'] });
  assert.ok(formatted.includes('Built Ops'));
  assert.ok(formatted.includes('• Saved 20%'));
});

test('enrichJobMetadata infers experience bands, LPA salary numbers, work mode, and department', () => {
  const meta = enrichJobMetadata({
    title: 'Senior Manager — Business Operations',
    company: 'Swiggy',
    location: 'Bengaluru',
    ctc: '₹26 - 35 LPA',
    sourceType: 'PAN_INDIA',
    description: 'Hybrid role managing city hubs and supply chain.'
  });
  assert.equal(meta.expMin, 5);
  assert.equal(meta.expMax, 10);
  assert.equal(meta.expLabel, '5-10 Yrs');
  assert.equal(meta.ctcMinLpa, 26);
  assert.equal(meta.ctcMaxLpa, 35);
  assert.equal(meta.workMode, 'Hybrid');
  assert.equal(meta.department, 'Operations & Supply Chain');
});

test('filterAndSortJobs filters by Naukri/foundit facets and sorts by salary or match', () => {
  const jobs = [
    { id: '1', title: 'Senior Operations Manager', company: 'Swiggy', location: 'Bengaluru', ctc: '₹26 - 35 LPA', sourceType: 'PAN_INDIA', skills: ['Operations', 'SQL'], posted: '2026-12-15', description: 'Hybrid ops' },
    { id: '2', title: 'Product Analyst', company: 'PhonePe', location: 'Mumbai', ctc: '₹14 - 18 LPA', sourceType: 'PAN_INDIA', skills: ['SQL'], posted: '2026-12-16', description: 'Work from office' },
    { id: '3', title: 'Remote React Engineer', company: 'GlobalTech', location: 'Remote', ctc: '$90k', sourceType: 'GLOBAL_REMOTE', skills: ['React', 'TypeScript'], posted: '2026-12-14', description: '100% remote' }
  ];

  const bySalary = filterAndSortJobs(jobs, { salaryBand: '20-30', sortBy: 'SALARY_DESC' }, SAMPLE_RESUME);
  assert.equal(bySalary.results.length, 1);
  assert.equal(bySalary.results[0].id, '1');

  const remoteOnly = filterAndSortJobs(jobs, { workMode: 'Remote' }, SAMPLE_RESUME);
  assert.equal(remoteOnly.results.length, 1);
  assert.equal(remoteOnly.results[0].id, '3');

  const recommended = filterAndSortJobs(jobs, { viewTab: 'recommended' }, SAMPLE_RESUME);
  assert.ok(recommended.results.every((j) => j.match.totalScore >= 65));
});

test('extractSkillsFromText avoids substring false positives and ranks Ops roles above unrelated remote AI/Support roles', () => {
  const aiSkills = extractSkillsFromText('AI Engineer — MLOps & LLM Infrastructure building clean cloud pipelines');
  assert.ok(!aiSkills.includes('Operations'), 'MLOps should not trigger Operations');
  assert.ok(!aiSkills.includes('Lean Six Sigma'), 'clean should not trigger Lean Six Sigma');

  const supportSkills = extractSkillsFromText('Customer Support Representative helping callers resolve billing questions');
  assert.ok(!supportSkills.includes('Operations'));

  const opsRole = {
    id: 'ops',
    title: 'Senior Operations Manager',
    company: 'Swiggy',
    location: 'Bengaluru',
    ctc: '₹26 - 35 LPA',
    skills: ['Operations', 'Supply Chain', 'SQL', 'Lean Six Sigma']
  };
  const aiRole = {
    id: 'ai',
    title: 'AI Engineer — MLOps & LLM Infrastructure',
    company: 'RemoteCo',
    location: 'Remote',
    ctc: '$140k',
    skills: aiSkills
  };

  const opsMatch = computeAtsMatch(opsRole, SAMPLE_RESUME);
  const aiMatch = computeAtsMatch(aiRole, SAMPLE_RESUME);
  assert.ok(opsMatch.totalScore >= 85, `Expected opsMatch >= 85, got ${opsMatch.totalScore}`);
  assert.ok(opsMatch.totalScore - aiMatch.totalScore >= 25, `Expected Ops (${opsMatch.totalScore}) to clearly outrank unrelated AI role (${aiMatch.totalScore})`);
});

test('enrichJobMetadata infers canonical platforms and parses relative posted timestamps', () => {
  const liJob = enrichJobMetadata({
    title: 'Lead Program Manager',
    company: 'Flipkart',
    location: 'Bengaluru',
    url: 'https://www.linkedin.com/jobs/view/12345',
    posted: '2 days ago',
    sourceType: 'PAN_INDIA',
  });
  assert.equal(liJob.platform, 'LinkedIn');
  assert.equal(liJob.postedDaysAgo, 2);

  const founditJob = enrichJobMetadata({
    title: 'Operations Lead',
    company: 'Delhivery',
    location: 'Gurugram',
    sourceType: 'FOUNDIT_MONSTER',
    posted: '5 hours ago',
  });
  assert.equal(founditJob.platform, 'foundit (Monster)');
  assert.equal(founditJob.postedDaysAgo, 0);

  const instahyreJob = enrichJobMetadata({
    title: 'Staff Product Manager',
    company: 'CRED',
    location: 'Bengaluru',
    url: 'https://www.instahyre.com/job-123',
    posted: 'Yesterday',
  });
  assert.equal(instahyreJob.platform, 'Instahyre');
  assert.equal(instahyreJob.postedDaysAgo, 1);
});

test('filterAndSortJobs filters cleanly by platform across LinkedIn, Naukri, foundit, and Instahyre', () => {
  const jobs = [
    { id: 'li1', title: 'Ops Manager', company: 'Uber', location: 'Bengaluru', platform: 'LinkedIn', sourceType: 'PAN_INDIA', skills: ['Operations'], posted: '1 day ago' },
    { id: 'nk1', title: 'Supply Chain Lead', company: 'Swiggy', location: 'Bengaluru', platform: 'Naukri', sourceType: 'PAN_INDIA', skills: ['Supply Chain'], posted: '2 days ago' },
    { id: 'fd1', title: 'Program Lead', company: 'Flipkart', location: 'Bengaluru', platform: 'foundit (Monster)', sourceType: 'FOUNDIT_MONSTER', skills: ['SQL'], posted: '3 hours ago' },
    { id: 'ih1', title: 'Product Lead', company: 'Razorpay', location: 'Bengaluru', platform: 'Instahyre', sourceType: 'PAN_INDIA', skills: ['SQL'], posted: '4 days ago' },
  ];

  const liRes = filterAndSortJobs(jobs, { platform: 'LinkedIn' }, SAMPLE_RESUME);
  assert.equal(liRes.results.length, 1);
  assert.equal(liRes.results[0].id, 'li1');

  const fdRes = filterAndSortJobs(jobs, { platform: 'foundit (Monster)', scope: 'INDIA_LIVE' }, SAMPLE_RESUME);
  assert.equal(fdRes.results.length, 1);
  assert.equal(fdRes.results[0].id, 'fd1');

  const nkRes = filterAndSortJobs(jobs, { query: 'Naukri' }, SAMPLE_RESUME);
  assert.equal(nkRes.results.length, 1);
  assert.equal(nkRes.results[0].id, 'nk1');
});
