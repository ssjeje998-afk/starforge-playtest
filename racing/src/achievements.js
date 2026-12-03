// achievements.js — 8 milestones with real in-race tests. Unlocked ones are
// stored in localStorage and shown on the title screen and results screen.
export const ACHIEVEMENTS = [
  { id: 'first-finish', name: 'First Finish', desc: 'Complete your first race' },
  { id: 'podium', name: 'Podium', desc: 'Finish in the top 3' },
  { id: 'winner', name: 'Sunset Champion', desc: 'Win a race' },
  { id: 'holeshot', name: 'Holeshot', desc: 'Lead at the end of lap 1' },
  { id: 'fast-lap', name: 'Fastest Lap', desc: 'Set a lap under 19 seconds' },
  { id: 'pad-master', name: 'Pad Master', desc: 'Hit 4 nitro pads in one race' },
  { id: 'draft-king', name: 'Draft King', desc: 'Slipstream for 8 seconds in one race' },
  { id: 'clean', name: 'Clean Racer', desc: 'Finish a race with zero contact' },
];

const KEY = 'sunsetgp.achievements';

export function loadUnlocked() {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) || '[]'));
  } catch (e) {
    return new Set();
  }
}

export function saveUnlocked(set) {
  try { localStorage.setItem(KEY, JSON.stringify([...set])); } catch (e) { /* ignore */ }
}

// Called on race events and at the finish; returns newly unlocked ids.
export function checkAchievements(race, unlocked) {
  const fresh = [];
  const player = race.player;
  const grant = (id) => {
    if (!unlocked.has(id)) {
      unlocked.add(id);
      fresh.push(id);
    }
  };
  if (race.phase === 'finished' && race.results) {
    grant('first-finish');
    if (race.results.position <= 3) grant('podium');
    if (race.results.position === 1) grant('winner');
    if (player.bestLap !== null && player.bestLap < 19) grant('fast-lap');
    if (player.padsHit >= 4) grant('pad-master');
    if (player.draftTime >= 8) grant('draft-king');
    if (player.contacts === 0) grant('clean');
  }
  if (race.phase === 'racing' && player.lap >= 1 && race.positions().pos.get(player) === 1 && !race.holeshotChecked) {
    race.holeshotChecked = true;
    grant('holeshot');
  }
  if (fresh.length) saveUnlocked(unlocked);
  return fresh;
}

export function loadBest() {
  try {
    return JSON.parse(localStorage.getItem('sunsetgp.best') || '{}');
  } catch (e) {
    return {};
  }
}

export function saveBest(difficulty, totalTime, bestLap) {
  const best = loadBest();
  const prev = best[difficulty] || {};
  let improved = false;
  if (!prev.total || totalTime < prev.total) { prev.total = totalTime; improved = true; }
  if (!prev.lap || bestLap < prev.lap) { prev.lap = bestLap; improved = true; }
  best[difficulty] = prev;
  try { localStorage.setItem('sunsetgp.best', JSON.stringify(best)); } catch (e) { /* ignore */ }
  return improved;
}

export function formatTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
