/* News backfill top-up — DOJ press releases via the justice.gov JSON API.

   The live aggregator only looks back ~30 days, and nothing it finds is
   stored. This script extends api/_lib/news-backfill.json forward from the
   newest DOJ item it already holds up to today, so the news page has no hole
   between the original Wayback backfill and the live window.

   Safe to re-run any time (e.g. monthly): it only adds URLs that are missing.

     node scripts/news-backfill/doj-api-topup.js

   Uses the same KEYWORDS, ids and geo-tagging as the live aggregator.
*/

'use strict';

var fs = require('fs');
var path = require('path');

var REPO_ROOT = path.join(__dirname, '..', '..');
var BACKFILL = path.join(REPO_ROOT, 'api', '_lib', 'news-backfill.json');
var core = require(path.join(REPO_ROOT, 'api', '_lib', 'fraud-news-core.js'));
var geo = require(path.join(REPO_ROOT, 'api', '_lib', 'geo-tagger.js'));
var I = core._internals;

var TERMS = ['fraud', 'check', 'embezzl', 'mail theft'];
var MAX_PAGES = 120;
var UA = 'AdvancedFraudAcademy/1.0 (+https://advancedfraudacademy.com)';

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function getPage(term, page) {
  var url = I.DOJ_API + '&parameters[title]=' + encodeURIComponent(term) + '&page=' + page;
  for (var attempt = 1; attempt <= 3; attempt++) {
    try {
      var res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json' } });
      if (res.ok) return I.parseDojApi(await res.text());
      console.warn('  ' + term + ' p' + page + ' HTTP ' + res.status + ' (attempt ' + attempt + ')');
    } catch (e) {
      console.warn('  ' + term + ' p' + page + ' ' + e.message + ' (attempt ' + attempt + ')');
    }
    await sleep(3000 * attempt);
  }
  throw new Error('gave up on ' + term + ' page ' + page);
}

async function main() {
  var data = JSON.parse(fs.readFileSync(BACKFILL, 'utf8'));
  var have = {};
  var newestMs = 0;
  data.items.forEach(function (it) {
    have[it.url] = true;
    if (it.source === 'DOJ' && it.publishedAt) {
      newestMs = Math.max(newestMs, Date.parse(it.publishedAt));
    }
  });
  // Re-scan two days before the newest item we hold, to catch late postings.
  var cutoffMs = newestMs - 2 * 24 * 60 * 60 * 1000;
  console.log('Backfill holds ' + data.items.length + ' items; newest DOJ ' +
    new Date(newestMs).toISOString().slice(0, 10) + '. Fetching forward from there.');

  var added = [];
  for (var t = 0; t < TERMS.length; t++) {
    for (var page = 0; page < MAX_PAGES; page++) {
      var rows = await getPage(TERMS[t], page);
      if (!rows.length) break;
      var oldest = Infinity;
      rows.forEach(function (r) {
        var iso = I.toIsoOrNull(r.pubDate);
        if (!iso) return;
        var ms = Date.parse(iso);
        oldest = Math.min(oldest, ms);
        if (ms < cutoffMs || !r.title || !r.url || have[r.url]) return;
        var item = { title: r.title, summary: r.summary || '' };
        var cats = I.tagItem(item);
        if (!cats.length) return;
        var out = {
          id: I.makeId(r.url),
          title: r.title,
          url: r.url,
          source: 'DOJ',
          publishedAt: iso,
          summary: (r.summary || '').slice(0, 400),
          categories: cats,
          backfill: true
        };
        var g = null;
        try { g = geo.tagGeo(out); } catch (e) { /* keep item untagged */ }
        if (g) {
          out.state = g.state; out.stateCode = g.stateCode; out.cities = g.cities;
          out.region = g.region; out.geoConfidence = g.confidence;
        }
        have[r.url] = true;
        added.push(out);
      });
      process.stdout.write('\r  "' + TERMS[t] + '" page ' + page + ' → back to ' +
        new Date(oldest).toISOString().slice(0, 10) + ', ' + added.length + ' new so far   ');
      if (oldest < cutoffMs) break;
      await sleep(400);
    }
    process.stdout.write('\n');
  }

  if (!added.length) { console.log('Nothing new. Backfill unchanged.'); return; }

  data.items = data.items.concat(added);
  data.items.sort(function (a, b) {
    return Date.parse(b.publishedAt || 0) - Date.parse(a.publishedAt || 0);
  });
  data.count = data.items.length;
  data.generatedAt = new Date().toISOString();
  if (data.window) data.window.to = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(BACKFILL, JSON.stringify(data, null, 2) + '\n');
  console.log('Added ' + added.length + ' DOJ items. Backfill now holds ' + data.count + '.');
}

main().catch(function (e) { console.error('FAILED:', e.message); process.exit(1); });
