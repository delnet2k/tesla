// Energy card: stat tiles, a rate chart (Today / Tomorrow) and "cheap window" cards, drawn from the
// /api/meter payload. Shared by the dashboard Smart Home page, the phone Energy page and the away-from-home
// copy (tesla.delnet.co.uk/energy). Needs Chart.js 4 on the page. Colours: purple = cheap rate, orange = day
// rate, blue = car, grey = rest of the house (no green).
//
//   EnergyCard.render(containerElement, payload, {tiles:false})   - call again with each new payload; it updates in place.
//   (tiles:false leaves out the stat tiles, for the phone page that already has its own.)
(function () {
  const CSS = `
  .ec { --ec-panel:#171a21; --ec-tile:#1d212a; --ec-edge:#262b36; --ec-text:#e6e9ef; --ec-muted:#8b93a5;
        --ec-cheap:#9b8cff; --ec-peak:#ffb84a; --ec-car:#4aa8ff; --ec-house:#c9cfdc; color:var(--ec-text); }
  .ec * { box-sizing:border-box; }
  .ec-tiles { display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:10px; margin-bottom:12px; }
  .ec-tile { background:var(--ec-tile); border:1px solid var(--ec-edge); border-radius:12px; padding:12px 14px; min-width:0; }
  .ec-k { color:var(--ec-muted); font-size:.7rem; text-transform:uppercase; letter-spacing:.06em; }
  .ec-v { font-size:1.65rem; font-weight:700; font-variant-numeric:tabular-nums; margin-top:2px; line-height:1.15; }
  .ec-s { color:var(--ec-muted); font-size:.8rem; margin-top:2px; }
  .ec-cheap { color:var(--ec-cheap); } .ec-peak { color:var(--ec-peak); } .ec-car { color:var(--ec-car); }
  .ec-h { color:var(--ec-muted); font-size:.7rem; text-transform:uppercase; letter-spacing:.06em; margin:14px 0 6px; }
  .ec-wins { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; }
  .ec-win { background:var(--ec-tile); border:1px solid var(--ec-edge); border-left:3px solid var(--ec-cheap); border-radius:12px; padding:10px 12px; }
  .ec-win .ec-v { font-size:1.2rem; }
  .ec-chartbox { background:var(--ec-tile); border:1px solid var(--ec-edge); border-radius:12px; padding:12px; margin-top:12px; }
  .ec-top { display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; }
  .ec-tabs { display:flex; gap:4px; }
  .ec-tab { font:inherit; font-size:.8rem; color:var(--ec-muted); background:transparent; border:1px solid var(--ec-edge); border-radius:8px; padding:4px 12px; cursor:pointer; }
  .ec-tab.on { color:var(--ec-text); background:#262b36; }
  .ec-canvas { position:relative; height:230px; margin-top:8px; }
  .ec-note { color:var(--ec-muted); font-size:.75rem; margin-top:8px; }
  .ec-key span { display:inline-block; margin-right:12px; }
  `;
  let cssDone = false;
  const state = new WeakMap();
  const hm = d => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
  const pounds = v => v == null ? '-' : `£${v.toFixed(2)}`;
  const until = iso => {
    const m = Math.max(0, Math.round((new Date(iso) - Date.now()) / 60000));
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  };

  function labels(startIso, n) {
    const t0 = new Date(startIso).getTime();
    return Array.from({ length: n }, (_, i) => hm(new Date(t0 + i * 1800000)));
  }

  function build(root) {
    if (!cssDone) { const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); cssDone = true; }
    root.classList.add('ec');
    root.innerHTML = `
      <div class="ec-tiles" data-r="tiles"></div>
      <div class="ec-chartbox">
        <div class="ec-top">
          <div class="ec-k" data-r="title">Rate and usage</div>
          <div class="ec-tabs"><button class="ec-tab on" data-day="today">Today</button><button class="ec-tab" data-day="tomorrow">Tomorrow</button></div>
        </div>
        <div class="ec-canvas"><canvas></canvas></div>
        <div class="ec-note ec-key" data-r="key"></div>
        <div class="ec-note" data-r="note"></div>
      </div>
      <div class="ec-h">Cheap windows coming up</div>
      <div class="ec-wins" data-r="wins"></div>`;
    const st = { day: 'today', chart: null, data: null };
    root.querySelectorAll('.ec-tab').forEach(b => b.onclick = () => {
      st.day = b.dataset.day;
      root.querySelectorAll('.ec-tab').forEach(x => x.classList.toggle('on', x === b));
      draw(root, st);
    });
    state.set(root, st);
    return st;
  }

  function tiles(root, d) {
    const cheap = d.rate_p != null && d.rate_p <= d.night_p + 0.001;
    let rateSub = '';
    if (cheap && d.next_at) rateSub = `cheap until ${hm(new Date(d.next_at))}`;
    else if (!cheap && d.chart && d.chart.blocks.length) rateSub = `cheap from ${hm(new Date(d.chart.blocks[0].from))} (in ${until(d.chart.blocks[0].from)})`;
    const t = d.today, y = d.yesterday, c = d.car;
    const items = [
      ['Rate now', d.rate_p != null ? `<span class="${cheap ? 'ec-cheap' : 'ec-peak'}">${d.rate_p.toFixed(2)}p</span>` : '-', rateSub],
      ['Today so far', t ? pounds(t.cost) : '-', t ? `${t.kwh.toFixed(1)} kWh` : ''],
      ['Yesterday', y ? pounds(y.cost) : '-', y ? `${y.kwh.toFixed(1)} kWh` : ''],
    ];
    if (c && c.battery_pct != null) {
      items.push(['Car', `<span class="ec-car">${Math.round(c.battery_pct)}%</span>`,
        `${Math.round(c.range_mi)} mi` + (c.charging_state === 'Charging' ? ` · charging ${c.charger_kw} kW` : '')]);
    }
    if (d.live_w != null) {
      items.unshift(['Using now', d.live_w >= 1000 ? `${(d.live_w / 1000).toFixed(2)} kW` : `${Math.round(d.live_w)} W`,
        d.rate_p != null ? `${(d.live_w / 1000 * d.rate_p).toFixed(1)}p an hour` : '']);
    }
    root.querySelector('[data-r=tiles]').innerHTML = items.map(([k, v, s]) =>
      `<div class="ec-tile"><div class="ec-k">${k}</div><div class="ec-v">${v}</div><div class="ec-s">${s || ''}</div></div>`).join('');
  }

  function windows(root, d) {
    const blocks = ((d.chart && d.chart.blocks) || []).filter(b => new Date(b.from) - Date.now() < 30 * 3600 * 1000).slice(0, 3);
    const el = root.querySelector('[data-r=wins]');
    if (!blocks.length) { el.innerHTML = '<div class="ec-s">No cheap window planned yet.</div>'; return; }
    el.innerHTML = blocks.map(b => {
      const now = new Date(b.from) <= Date.now();
      return `<div class="ec-win"><div class="ec-k">${b.kind === 'smart' ? 'Smart-charge slot' : 'Overnight cheap rate'}</div>
        <div class="ec-v ec-cheap">${hm(new Date(b.from))} – ${hm(new Date(b.to))}</div>
        <div class="ec-s">${b.hours} h at ${d.night_p.toFixed(2)}p · ${now ? 'on now' : 'in ' + until(b.from)}</div></div>`;
    }).join('');
  }

  function draw(root, st) {
    const d = st.data, ch = d && d.chart;
    if (!ch || typeof Chart === 'undefined') return;
    const today = st.day === 'today';
    const part = today ? ch.today : ch.tomorrow;
    const startIso = today ? ch.starts : ch.tomorrow.starts;
    const rates = part.rates, n = rates.length;
    const cheapAt = i => rates[i] <= d.night_p + 0.001;
    const segColour = (ctx, a, b) => cheapAt(ctx.p0DataIndex) ? a : b;
    const nowIdx = today ? Math.floor((Date.now() - new Date(startIso)) / 1800000) : -1;
    const datasets = [{
      label: 'Rate (p/kWh)', data: rates, yAxisID: 'y', stepped: 'before', fill: true, pointRadius: 0, borderWidth: 2.2,
      borderColor: '#ffb84a', backgroundColor: 'rgba(255,184,74,0.10)',
      segment: { borderColor: c => segColour(c, '#9b8cff', '#ffb84a'), backgroundColor: c => segColour(c, 'rgba(155,140,255,0.18)', 'rgba(255,184,74,0.10)') },
    }];
    if (today) {
      datasets.push({ label: 'Car (kWh)', data: part.car_kwh, yAxisID: 'y1', stepped: 'before', borderColor: '#4aa8ff', borderDash: [5, 4], borderWidth: 1.8, pointRadius: 0, fill: false });
      datasets.push({ label: 'Rest of house (kWh)', data: part.house_kwh, yAxisID: 'y1', stepped: 'before', borderColor: '#c9cfdc', borderDash: [2, 3], borderWidth: 1.6, pointRadius: 0, fill: false, spanGaps: false });
    }
    const nowLine = { id: 'nowLine', afterDraw(c) {
      if (nowIdx < 0 || nowIdx >= n) return;
      const x = c.scales.x.getPixelForValue(nowIdx), { top, bottom } = c.chartArea, g = c.ctx;
      g.save(); g.strokeStyle = 'rgba(230,233,239,0.55)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.restore();
    } };
    const cfg = {
      type: 'line', data: { labels: labels(startIso, n), datasets }, plugins: [nowLine],
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => c.parsed.y == null ? null : `${c.dataset.label}: ${c.dataset.yAxisID === 'y' ? c.parsed.y.toFixed(2) + 'p' : c.parsed.y.toFixed(2) + ' kWh'}` } } },
        scales: {
          x: { ticks: { color: '#8b93a5', maxTicksLimit: 9, autoSkip: true }, grid: { color: 'rgba(255,255,255,0.05)' } },
          y: { min: 0, suggestedMax: 50, ticks: { color: '#8b93a5', callback: v => v + 'p' }, grid: { color: 'rgba(255,255,255,0.07)' } },
          y1: { display: today, position: 'right', min: 0, ticks: { color: '#8b93a5', callback: v => v + ' kWh' }, grid: { drawOnChartArea: false } },
        },
      },
    };
    if (st.chart) st.chart.destroy();
    st.chart = new Chart(root.querySelector('canvas'), cfg);
    root.querySelector('[data-r=title]').textContent = today ? 'Rate and usage, today' : 'Rate, tomorrow';
    root.querySelector('[data-r=key]').innerHTML =
      '<span><b class="ec-cheap">━</b> cheap rate</span><span><b class="ec-peak">━</b> day rate</span>' +
      (today ? '<span><b class="ec-car">┅</b> car</span><span><b style="color:#c9cfdc">┅</b> rest of house</span>' : '');
    root.querySelector('[data-r=note]').textContent = today
      ? 'Half-hourly figures from your smart meter and the charger. The meter reports a few hours behind, so the latest bars fill in later.'
      : (ch.tomorrow_planned ? "Includes tomorrow's smart-charge slots Octopus has planned so far; they can still change."
                             : 'Just the overnight cheap rate so far. Octopus adds smart-charge slots once it has planned them.');
  }

  window.EnergyCard = {
    render(root, d, opts) {
      const st = state.get(root) || build(root);
      st.data = d;
      if (opts && opts.tiles === false) root.querySelector('[data-r=tiles]').style.display = 'none';
      else tiles(root, d);
      windows(root, d);
      draw(root, st);
    },
  };
})();
