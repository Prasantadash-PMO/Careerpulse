import test from 'node:test';
import assert from 'node:assert/strict';
import { extractJobPostingFromHtml, parseInstahyreMarkdown, parseShineSearchHtml, parseNaukriSitemapXml } from './jobAggregator.js';

test('extractJobPostingFromHtml parses JSON-LD JobPosting from LinkedIn-style HTML', () => {
  const html = `
    <!doctype html>
    <html>
      <head>
        <title>Senior Operations Manager - Swiggy | LinkedIn</title>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org/",
            "@type": "JobPosting",
            "title": "Senior Operations Manager",
            "hiringOrganization": { "@type": "Organization", "name": "Swiggy" },
            "jobLocation": { "@type": "Place", "address": { "@type": "PostalAddress", "addressLocality": "Bengaluru" } },
            "description": "<p>Lead Pan-India hub operations using SQL, Lean Six Sigma, and Power BI.</p>"
          }
        </script>
      </head>
      <body></body>
    </html>
  `;

  const parsed = extractJobPostingFromHtml(html, 'https://www.linkedin.com/jobs/view/998877');
  assert.equal(parsed.platform, 'LinkedIn');
  assert.equal(parsed.title, 'Senior Operations Manager');
  assert.equal(parsed.company, 'Swiggy');
  assert.equal(parsed.location, 'Bengaluru');
  assert.ok(parsed.skills.some((s) => s.toLowerCase() === 'sql'));
  assert.ok(parsed.skills.some((s) => s.toLowerCase() === 'operations'));
});

test('extractJobPostingFromHtml falls back to OpenGraph / title for Naukri and Instahyre links', () => {
  const naukriHtml = `
    <html>
      <head>
        <title>Program Manager - Flipkart | Naukri.com</title>
        <meta property="og:description" content="Own Agile delivery, Jira workflows, and Stakeholder Management across supply chain." />
      </head>
    </html>
  `;
  const parsed = extractJobPostingFromHtml(naukriHtml, 'https://www.naukri.com/job-listings-program-manager-flipkart');
  assert.equal(parsed.platform, 'Naukri');
  assert.equal(parsed.title, 'Program Manager');
  assert.equal(parsed.company, 'Flipkart');
  assert.ok(parsed.skills.some((s) => s.toLowerCase() === 'agile'));
  assert.ok(parsed.skills.some((s) => s.toLowerCase() === 'jira'));
});

test('parseInstahyreMarkdown extracts company, title, location, skills, and direct Instahyre URL', () => {
  const md = `[![Image](https://media.instahyre.com/logo.webp) ## Cashfree - Engineering Manager ![Loc](https://static.instahyre.com/new-static/svg/design_system_icons/location-orange.svg)Bangalore, Gurgaon ![Flag](https://static.instahyre.com/flag.svg)Founded in 2015 View job » Cashfree helps businesses collect payments. * Java * SQL * Payments](https://www.instahyre.com/job-237197-engineering-manager-at-cashfree-bangalore-gurgaon/)`;
  const jobs = parseInstahyreMarkdown(md);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].platform, 'Instahyre');
  assert.equal(jobs[0].company, 'Cashfree');
  assert.equal(jobs[0].title, 'Engineering Manager');
  assert.equal(jobs[0].location, 'Bangalore, Gurgaon');
  assert.ok(jobs[0].skills.includes('SQL'));
  assert.equal(jobs[0].url, 'https://www.instahyre.com/job-237197-engineering-manager-at-cashfree-bangalore-gurgaon/');
});

test('parseShineSearchHtml extracts live Shine India job cards', () => {
  const html = `
    <article class="result-card_card__p42UB">
      <meta itemProp="url" content="https://www.shine.com/jobs/operations-manager/acme/20274393"/>
      <div><span class="result-card_company__V6mN_">ACME LOGISTICS</span><span class="result-card_posted__i_x9C">1 day ago</span></div>
      <h2 class="result-card_role__tUHBe"><a href="/jobs/operations-manager/acme/20274393">Operations Manager - Supply Chain</a></h2>
      <div><span class="result-card_meta-text__0KwLr">4 to 8 Yrs</span><span class="result-card_meta-text__0KwLr">₹18 - 25 LPA</span><span class="result-card_meta-text__0KwLr">Bengaluru</span></div>
    </article>
  `;
  const jobs = parseShineSearchHtml(html);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].platform, 'Shine India');
  assert.equal(jobs[0].company, 'ACME LOGISTICS');
  assert.equal(jobs[0].expLabel, '4-8 Yrs');
  assert.equal(jobs[0].ctc, '₹18 - 25 LPA');
  assert.equal(jobs[0].location, 'Bengaluru');
});

test('parseNaukriSitemapXml extracts clean title, company, location, exp, date, and filters by query/city', () => {
  const xml = `
    <urlset>
      <url>
        <loc>https://www.naukri.com/job-listings-sr-business-analyst-change-management-invesco-india-pvt-ltd-hyderabad-5-to-7-years-141226024750</loc>
        <lastmod>2026-12-15T01:41:32.488+05:30</lastmod>
      </url>
      <url>
        <loc>https://www.naukri.com/job-listings-program-manager-southern-electronics-bangalore-bengaluru-5-to-8-years-101226006243</loc>
        <lastmod>2026-12-15T01:41:32.488+05:30</lastmod>
      </url>
    </urlset>
  `;
  const allOps = parseNaukriSitemapXml(xml, 'program manager business analyst', 'All India');
  assert.equal(allOps.length, 2);
  assert.equal(allOps[0].platform, 'Naukri');
  assert.equal(allOps[0].sourceLabel, 'Naukri Live');
  assert.equal(allOps[0].company, 'Invesco India Pvt Ltd');
  assert.equal(allOps[0].location, 'Hyderabad');
  assert.equal(allOps[0].expLabel, '5-7 Yrs');
  assert.equal(allOps[0].posted, '2026-12-14');

  const blrOnly = parseNaukriSitemapXml(xml, 'program manager', 'Bengaluru');
  assert.equal(blrOnly.length, 1);
  assert.equal(blrOnly[0].location, 'Bengaluru');
  assert.equal(blrOnly[0].company, 'Southern Electronics');
});

