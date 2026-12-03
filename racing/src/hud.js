// hud.js — DOM HUD for the 3D game: top bar, position tower, corner minimap,
// toasts, countdown, tutorial bar, title/results panels. No WebGL here.
import { buildTrack } from './track.js';
import { formatTime, ACHIEVEMENTS, loadUnlocked, loadBest } from './achievements.js';
import { t, LANGUAGES, getLang } from './i18n.js';
import { TOTAL_LAPS, RIVALS, pickTip } from './race.js';
import { driftTier } from './car.js';

export function formatGap(seconds) {
  if (!isFinite(seconds)) return '--';
  return (seconds >= 0 ? '+' : '-') + Math.abs(seconds).toFixed(1);
}

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.track = buildTrack();
    this.mm = $('minimap');
    this.mmCtx = this.mm.getContext('2d');
    // Normalised track outline for the minimap.
    const xs = this.track.xs, ys = this.track.ys;
    this.mmMinX = Math.min(...xs); this.mmMaxX = Math.max(...xs);
    this.mmMinY = Math.min(...ys); this.mmMaxY = Math.max(...ys);
    this.toastTimer = null;
    this.popupTimer = null;
    this.countShown = null;
    this.lastPos = null;
    // Gap-rate tracking (code-study pattern 3): the GAP and BEHIND numbers
    // carry their rate of change, so you see whether you are catching the
    // car ahead — or the car behind is catching you.
    this._prevGap = null;
    this._prevBehind = null;
    this._gapRate = 0;
    this._behindRate = 0;
  }

  // Rate suffix for a gap number: an arrow + per-second rate, coloured by
  // whether the change is good for the player. Hidden when the rate is
  // too small to matter (< 0.1 s/s).
  _rateSuffix(rate, good) {
    if (rate === null || Math.abs(rate) < 0.1) return '';
    const arrow = rate < 0 ? '▼' : '▲';
    const color = good ? '#7df9ff' : '#ff8a8a';
    return ` <small style="color:${color}">${arrow}${Math.abs(rate).toFixed(1)}/s</small>`;
  }

  showRace() {
    $('hud').classList.remove('hidden');
    $('title').classList.add('hidden');
    $('results').classList.add('hidden');
    $('pause').classList.add('hidden');
    // Fresh race, fresh gap rates.
    this._prevGap = null;
    this._prevBehind = null;
    this._gapRate = 0;
    this._behindRate = 0;
  }

  showTitle() {
    $('hud').classList.add('hidden');
    $('title').classList.remove('hidden');
    $('results').classList.add('hidden');
    $('pause').classList.add('hidden');
    this.renderTitle();
  }

  showResults(race, freshAchievements) {
    $('results').classList.remove('hidden');
    const r = race.results;
    $('resTitle').textContent = t('results');
    const hook = r.position === 1
      ? t('youWon')
      : t('youWere', { gap: r.gapToFirst.toFixed(1) });
    $('resHook').textContent = hook;
    // One concrete fix tip from this run's telemetry (hairpin / off-track /
    // contacts / draft / consistency), never a generic platitude.
    const tip = pickTip(r.tipStats || {
      hairpinLoss: 0, offTrackTime: 0, contacts: 0, draftTime: 99,
      lapTimes: [], bestLap: null, gapToFirst: r.gapToFirst,
    });
    r.tipKey = tip.key;
    $('resTip').textContent = `\u{1F4A1} ${t('tip')} — ${t(tip.key, tip.params)}`;
    $('resStats').innerHTML =
      `${t('totalTime')}: <b>${formatTime(r.totalTime)}</b> &nbsp;·&nbsp; ` +
      `${t('bestLap')}: <b>${formatTime(r.bestLap)}</b> &nbsp;·&nbsp; ` +
      `${t('fastestLap')}: <b>${formatTime(r.fastestLap)}</b> (${r.fastestLapBy})`;
    const rows = r.order.map((c, i) => {
      const gap = i === 0 ? '' : `+${c.gap.toFixed(1)}s`;
      const time = c.finished && c.finishTime ? formatTime(c.finishTime) : gap;
      const best = c.bestLap ? formatTime(c.bestLap) : '--';
      return `<tr class="${c.name === 'You' ? 'me' : ''}"><td>${i + 1}</td>` +
        `<td><span class="dot" style="background:#${c.color.toString(16).padStart(6, '0')}"></span>${c.name}</td>` +
        `<td>${time}</td><td>${best}</td></tr>`;
    }).join('');
    $('resTable').innerHTML =
      `<tr><th>#</th><th>${t('roster')}</th><th>${t('totalTime')}</th><th>${t('bestLap')}</th></tr>${rows}`;
    $('resAch').textContent = freshAchievements.length
      ? freshAchievements.map((id) => {
        const a = ACHIEVEMENTS.find((x) => x.id === id);
        return a ? `🏆 ${a.name}` : '';
      }).join('  ·  ')
      : '';
    $('againBtn').textContent = t('raceAgain');
    $('titleBtn').textContent = t('toTitle');
  }

  showPause(on) {
    $('pause').classList.toggle('hidden', !on);
  }

  renderTitle() {
    $('tagline').textContent = t('tagline');
    // One-sentence mechanic, bold and unmissable (retrospective item 1).
    $('mechanicLine').textContent = t('mechanic');
    // Content numbers as big colour blocks (retrospective item 3).
    const stats = [
      { n: 1, k: 'statTrack' }, { n: 5, k: 'statCars' }, { n: 3, k: 'statDiff' },
      { n: 8, k: 'statAch' }, { n: 9, k: 'statLang' }, { n: 4, k: 'statSkills' },
    ];
    $('statBlocks').innerHTML = stats.map((s) =>
      `<div class="stat"><b>${s.n}</b><span>${t(s.k)}</span></div>`).join('');
    $('startBtn').textContent = t('start');
    $('howto').textContent = t('howTo') + ' · C camera';
    $('rosterTitle').textContent = t('roster');
    $('achTitle').textContent = t('achievements');
    $('langBtn').textContent = `🌐 ${getLang()}`;
    const diffNames = { rookie: t('rookie'), pro: t('pro'), legend: t('legend') };
    document.querySelectorAll('#diffRow .diffbtn').forEach((b) => {
      b.textContent = diffNames[b.dataset.diff];
    });
    const roster = [
      { name: 'You', color: 0xff7a1a, style: 'Sunset Orange' },
      ...RIVALS,
    ];
    $('roster').innerHTML = roster.map((r) =>
      `<div class="row"><span class="dot" style="background:#${r.color.toString(16).padStart(6, '0')}"></span>` +
      `<b>${r.name}</b> — ${r.style}</div>`).join('');
    const unlocked = loadUnlocked();
    $('achList').innerHTML = ACHIEVEMENTS.map((a) =>
      `<div class="row">${unlocked.has(a.id) ? '<span class="unlocked">★</span>' : '☆'} ${a.name} — ${a.desc}</div>`).join('');
    const best = loadBest();
    $('bestList').innerHTML = Object.keys(best).length
      ? `<h3>${t('best')}</h3>` + Object.entries(best).map(([d, b]) =>
        `<div class="row">${d}: ${formatTime(b.total)} (${t('bestLap')} ${formatTime(b.lap)})</div>`).join('')
      : '';
    $('pauseTitle').textContent = t('paused');
    $('resumeBtn').textContent = t('resume');
    $('restartBtn').textContent = t('restart');
  }

  update(race, dt) {
    const p = race.player;
    const { order, pos } = race.positions();
    const myPos = pos.get(p);
    // Once the results panel is up, the in-race transient chips must stay
    // hidden: the per-frame update runs behind the panel, and a stale
    // "NITRO READY" chip showing through it reads as a layering bug.
    const done = !!race.results;
    $('hudLap').innerHTML = `${Math.min(p.lap + 1, TOTAL_LAPS)}<small>/${TOTAL_LAPS}</small>`;
    $('hudPos').innerHTML = `${myPos}<small>/5</small>`;
    const gap = race.gapToAhead(p);
    if (this._prevGap !== null && dt > 0) {
      const inst = (gap.seconds - this._prevGap) / dt;
      if (isFinite(inst)) this._gapRate += (inst - this._gapRate) * Math.min(1, dt * 1.5);
    }
    this._prevGap = gap.seconds;
    // For the gap ahead, shrinking is good — unless we are leading, in
    // which case a growing lead is good.
    const gapGood = gap.leading ? this._gapRate > 0 : this._gapRate < 0;
    $('hudGap').innerHTML = gap.leading
      ? `LEAD ${formatGap(gap.seconds)}<small>s</small>${this._rateSuffix(this._gapRate, gapGood)}`
      : `${formatGap(gap.seconds)}<small>s</small>${this._rateSuffix(this._gapRate, gapGood)}`;
    // Nearest threat: how far behind the car chasing you is.
    const behind = race.gapToBehind(p);
    if (behind.seconds !== null) {
      if (this._prevBehind !== null && dt > 0) {
        const inst = (behind.seconds - this._prevBehind) / dt;
        if (isFinite(inst)) this._behindRate += (inst - this._behindRate) * Math.min(1, dt * 1.5);
      }
      this._prevBehind = behind.seconds;
    } else {
      this._prevBehind = null;
      this._behindRate = 0;
    }
    // For the car behind, a shrinking gap is bad (they are catching you):
    // good only when the gap is growing.
    $('hudBehind').innerHTML = behind.seconds === null
      ? '—'
      : `+${behind.seconds.toFixed(1)}<small>s</small>${this._rateSuffix(this._behindRate, this._behindRate > 0)}`;
    // Top-bar multiplier chips: the next action's value, visible BEFORE the
    // player does it (retrospective item 2).
    const tier = driftTier(p.driftCharge, p.driftBoostT);
    const chipDrift = $('chipDrift');
    if (!done && tier > 0) {
      chipDrift.classList.remove('hidden');
      chipDrift.textContent = p.driftBoostT > 0 ? t('driftBoost') : `DRIFT x${tier}`;
      chipDrift.style.color = tier >= 3 ? '#ffd23e' : '#7df9ff';
    } else {
      chipDrift.classList.add('hidden');
    }
    // Nitro: a pad ahead is worth steering for (+25); otherwise READY means
    // a burst is banked — the value of pressing SPACE, shown up front.
    const chipNitro = $('chipNitro');
    const padDs = race.nextPadDs(p);
    if (!done && padDs !== null && padDs < 600) {
      chipNitro.classList.remove('hidden');
      chipNitro.textContent = t('padAhead', { d: Math.round(padDs) });
    } else if (!done && p.nitro >= 50 && !p.nitroActive) {
      chipNitro.classList.remove('hidden');
      chipNitro.textContent = t('nitroReady');
    } else {
      chipNitro.classList.add('hidden');
    }
    // Draft: only the "close in" hint lives in the chip row — the big
    // SLIPSTREAM indicator already celebrates the active tow.
    const chipDraft = $('chipDraft');
    if (!done && !p.drafting && race.carAheadOf(p, 300, 75)) {
      chipDraft.classList.remove('hidden');
      chipDraft.textContent = t('draftNear');
    } else {
      chipDraft.classList.add('hidden');
    }
    $('hudSpeed').innerHTML = `${Math.max(0, Math.round(Math.abs(p.v) * 0.6))}<small> km/h</small>`;
    $('nitroBar').style.width = `${p.nitro.toFixed(0)}%`;
    // Position tower.
    $('tower').innerHTML = order.map((c, i) => {
      const gapTo = i === 0 ? '' : ` +${((order[0].progress - c.progress) / Math.max(140, c.v)).toFixed(1)}s`;
      return `<div class="trow${c === p ? ' me' : ''}"><span>${i + 1}</span>` +
        `<span class="dot" style="background:#${c.color.toString(16).padStart(6, '0')}"></span>` +
        `<span>${c.name.split(' ')[0]}</span><span>${gapTo}</span></div>`;
    }).join('');
    // Drift meter.
    const driftOn = p.driftCharge > 0.02 || p.driftBoostT > 0;
    $('driftWrap').classList.toggle('hidden', done || !driftOn);
    if (driftOn) {
      $('driftBar').style.width = `${(p.driftBoostT > 0 ? 100 : p.driftCharge * 100).toFixed(0)}%`;
      $('driftLabel').textContent = p.driftBoostT > 0 ? t('driftBoost') : 'DRIFT BOOST';
    }
    // Slipstream + off-track indicators.
    $('draftInd').classList.toggle('hidden', done || !p.drafting);
    $('draftInd').textContent = `≫ ${t('draft')} ≪`;
    $('offTrackInd').classList.toggle('hidden', done || !p.offTrack);
    $('offTrackInd').textContent = t('offTrack');
    // Overtake / passed toasts from position changes.
    if (this.lastPos !== null && myPos !== this.lastPos && race.phase === 'racing') {
      if (myPos < this.lastPos) this.toast(`${t('overtake')} P${myPos}`, '#ffd23e');
      else this.toast(`${t('passed')} P${myPos}`, '#c9b8ff');
    }
    this.lastPos = myPos;
    this.drawMinimap(race);
  }

  drawMinimap(race) {
    const ctx = this.mmCtx;
    const W = 240, H = 160;
    ctx.clearRect(0, 0, W, H);
    const px = (x) => 12 + ((x - this.mmMinX) / (this.mmMaxX - this.mmMinX)) * (W - 24);
    const py = (y) => 12 + ((y - this.mmMinY) / (this.mmMaxY - this.mmMinY)) * (H - 24);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this.track.xs.forEach((x, i) => {
      if (i === 0) ctx.moveTo(px(x), py(this.track.ys[i]));
      else ctx.lineTo(px(x), py(this.track.ys[i]));
    });
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = '#ff7a1a';
    ctx.lineWidth = 2;
    ctx.stroke();
    for (const car of race.cars) {
      ctx.fillStyle = `#${car.color.toString(16).padStart(6, '0')}`;
      ctx.beginPath();
      ctx.arc(px(car.x), py(car.y), car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  toast(text, color = '#ffd23e', ms = 1400) {
    const el = $('toast');
    el.textContent = text;
    el.style.color = color;
    el.style.opacity = '1';
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { el.style.opacity = '0'; }, ms);
  }

  // Floating pickup popup ("+25 NITRO", "DRIFT BOOST!"): the juice that
  // makes collecting something feel rewarding. A separate element from
  // the toast so a pickup never clobbers an overtake/lap message.
  // The animation restarts by removing the class, forcing a reflow, and
  // re-adding it; the element hides again when the animation ends.
  popup(text, color = '#00fff0') {
    const el = $('pickupPop');
    el.textContent = text;
    el.style.color = color;
    el.classList.remove('hidden', 'show');
    void el.offsetWidth; // restart the animation
    el.classList.add('show');
    clearTimeout(this.popupTimer);
    this.popupTimer = setTimeout(() => el.classList.add('hidden'), 950);
  }

  // Flash the nitro bar on a pad pickup, so the meter itself celebrates.
  flashNitro() {
    const el = $('nitroBarWrap');
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 350);
  }

  setCountdown(value) {
    const el = $('countdown');
    if (value === null) {
      el.classList.add('hidden');
      this.countShown = null;
      return;
    }
    el.classList.remove('hidden');
    if (value !== this.countShown) {
      el.textContent = value;
      this.countShown = value;
    }
  }

  flashGo() {
    const el = $('goFlash');
    el.style.transition = 'none';
    el.style.opacity = '0.85';
    requestAnimationFrame(() => {
      el.style.transition = 'opacity 0.45s';
      el.style.opacity = '0';
    });
  }

  setTutorial(text) {
    const el = $('tutbar');
    if (!text) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.textContent = text;
  }

  setLabels() {
    $('lblLap').textContent = t('lap');
    $('lblPos').textContent = t('pos');
    $('lblGap').textContent = t('gap');
    $('lblBehind').textContent = t('behind');
    $('lblSpeed').textContent = t('speed');
    $('lblNitro').textContent = t('nitro');
  }
}

export { LANGUAGES };
